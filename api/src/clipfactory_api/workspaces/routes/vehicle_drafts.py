"""Vehicle draft routes: a design with AI keeps running when the owner leaves the screen.

§66 (ADR-126): every Design with AI on Characters is a draft here (a design job): a new vehicle, a new person, or a
redesign of a saved character (``design.characterId``). Cancel ends a designing draft and its task; deleting a
designing draft ends its task too.

A draft owns one ``character_design`` task and mirrors it. Every read settles a ``designing`` draft from its task, so
the state is right even when no screen is open. Only one design runs per draft: starting is a conditional write that
claims the task id before the task is made, so a second tap or a lost race is a 409 and never a second task. Nothing is
charged or posted. A finished vehicle is saved by the owner (``POST /characters``), after which the web deletes the
draft, except a new vehicle from photos only (``autoSave``): the first read that finds it ready saves option 1 as a
vehicle with the draft's photos (copied inside the bucket) as its references, in one transaction that also stores
``savedCharacterId`` on the draft only while it has none, so it is saved once however many readers race. Deleting the
draft never deletes that vehicle. Same guards as every route: ``core._ctx`` (another owner's workspace is a 404) and
``ctx.owned``.
"""

from __future__ import annotations

import dataclasses
import re
from typing import Any

from ... import db, validate
from ...app import App
from ...errors import ApiError, bad_request, conflict, not_found
from ...http import Request, Response, Route, no_content, ok, route
from ...ids import is_ulid, ulid
from ...log import log
from ...workspaces import characters, design, guard, jobs, overrides, shapes, tasks
from ...workspaces import types as ws
from ...workspaces import vehicle_drafts as rules
from ...workspaces.expr import Update
from . import core

Item = dict[str, Any]
Ctx = core.Ctx


def _draft_id(req: Request) -> str:
    value = req.params["draftId"]
    if not is_ulid(value):
        raise not_found(rules.NO_DRAFT)
    return value


def find(ctx: Ctx, draft_id: str) -> Item | None:
    return ctx.owned(ctx.store.get(ctx.pk, rules.draft_sk(draft_id)), ws.TYPE_VEHICLE_DRAFT)


def _get_draft(ctx: Ctx, draft_id: str) -> Item:
    found = find(ctx, draft_id)
    if found is None:
        raise not_found(rules.NO_DRAFT)
    return found


def settle(ctx: Ctx, draft: Item) -> Item | None:
    """The draft as it really is: a ``designing`` one follows its task, and a ready one that saves itself is saved.
    None when the draft was deleted meanwhile."""
    settled = _follow(ctx, draft)
    if settled is not None and rules.wants_save(settled):
        return _auto_save(ctx, settled)
    return settled


def _follow(ctx: Ctx, draft: Item) -> Item | None:
    """A ``designing`` draft follows its task. Idempotent: the write is conditional on the draft still designing that
    same task, so concurrent readers agree and the loser just reads the winner's result."""
    if draft.get("status") != "designing":
        return draft
    task = None
    if draft.get("taskId"):
        task = ctx.owned(ctx.store.get(ctx.pk, tasks.task_sk(str(draft["taskId"]))), ws.TYPE_TASK)
    settled = jobs.settle_task(ctx.store, task, ctx.now, stop=ctx.stop()) if task is not None else None
    sets = rules.settle_sets(draft, settled, ctx.now)
    if sets is None:  # §66: read from the task, never stored
        return {
            **draft,
            "stage": rules.stage_of(settled),
            "progress": rules.progress_of(settled),
            "stageAt": rules.stage_at_of(settled),
        }
    if settled is not None and sets.get("status") == "failed":
        # Past the draft's time limit while the task still runs: end the task too, so it costs nothing more.
        jobs.give_up_task(ctx.store, settled, ctx.now, str(sets.get("message") or rules.TOOK_TOO_LONG), stop=ctx.stop())
    update = Update(ctx.pk, str(draft["sk"]), sets=sets).bump()
    update.equals("status", "designing").equals("taskId", draft.get("taskId")).equals("userId", ctx.user_id)
    try:
        return update.run(ctx.store)
    except db.ConditionFailed:
        return find(ctx, str(draft["draftId"]))


def _auto_save(ctx: Ctx, draft: Item) -> Item | None:
    """Saves option 1 of a ready self-saving draft as a vehicle (the same checks and name rule as ``POST
    /characters``; a clash takes " 2", " 3"), its photos copied inside the bucket as the vehicle's references. Once
    only: the character, its reference assets and the draft's ``savedCharacterId`` are one transaction, conditional on
    the draft being ready with no saved vehicle, so a lost race writes nothing and reads the winner. An option that
    cannot be saved leaves the draft ready with ``saveProblem``; a file that could not be copied is tried again on the
    next read."""
    option = next(o for o in draft.get("options") or [] if isinstance(o, dict))
    taken = [c.get("name") for c in core._all(ctx, ws.CHAR_SK, ws.TYPE_CHARACTER)]
    body = {k: option[k] for k in characters.CHARACTER_KEYS if k in option}
    body["name"] = rules.unique_name(option.get("name") or draft.get("name") or rules.NAMELESS, taken)
    try:
        fields = characters.character_input(body)
        if fields["kind"] != "car":
            raise bad_request("The helper made no vehicle.")
    except ApiError as e:
        return _save_problem(ctx, draft, e.message)
    character_id = ulid()
    refs, assets, copied, ids = _copy_photos(ctx, draft, character_id)
    if refs is None:
        return draft
    refs, pick = _with_picture(refs, ids, draft.get("picture"))
    character = core.new_character(ctx, character_id, fields, refs)
    if pick is not None:
        character["photoPick"] = pick  # §68: the outside photo used as the vehicle's picture (same transaction)
    at = ctx.at()
    update = Update(ctx.pk, str(draft["sk"]), sets={"savedCharacterId": character_id, "updatedAt": at}).bump()
    update.equals("status", "ready").absent_or_null("savedCharacterId").equals("userId", ctx.user_id)
    try:
        ctx.store.transact(puts=[character, *assets], updates=[update.request()])
    except db.ConditionFailed:
        _forget_files(ctx, copied)
        return find(ctx, str(draft["draftId"]))
    log("info", "stories.vehicle_saved_itself", draftId=draft.get("draftId"), characterId=character_id)
    return {**draft, "savedCharacterId": character_id, "updatedAt": at, "version": int(draft.get("version") or 1) + 1}


def _with_picture(refs: list[Item], ids: dict[str, str], picture: Any) -> tuple[list[Item], str | None]:
    """§68: each copied outside photo the design boxed gets its ``box`` and ``aspect``; the pick is the copied
    ``best``, else the first copied outside photo with a box, else none (the read then shows the first outside
    photo whole)."""
    if not isinstance(picture, dict):
        return refs, None
    raw = picture.get("boxes")
    boxes: dict[str, Any] = raw if isinstance(raw, dict) else {}
    by_new = {new: old for old, new in ids.items()}
    out: list[Item] = []
    boxed: list[str] = []
    for ref in refs:
        stored = boxes.get(by_new.get(str(ref["assetId"]), ""))
        box = shapes.photo_box(stored)
        if box is None or ref.get("side") == "inside" or not isinstance(stored, dict):
            out.append(ref)
            continue
        extra: Item = {"box": box}
        aspect = shapes.photo_aspect(stored.get("aspect"))
        if aspect is not None:
            extra["aspect"] = aspect
        out.append({**ref, **extra})
        boxed.append(str(ref["assetId"]))
    outside = {str(r["assetId"]) for r in refs if r.get("side") != "inside"}
    best = ids.get(str(picture.get("best") or ""))
    pick = best if best in outside else next(iter(boxed), None)
    return out, pick


def _copy_photos(
    ctx: Ctx, draft: Item, character_id: str
) -> tuple[list[Item] | None, list[Item], list[str], dict[str, str]]:
    """The draft's photos copied under the new vehicle (``…/characters/{id}/refs/{assetId}.{ext}``), each with its
    side, as ``reference_complete`` stores them: (references, their assets, the copied keys, draft assetId -> new
    assetId). A photo whose file is gone is left out; a copy that fails gives None references (nothing is kept; the
    next read tries again)."""
    prefix = shapes.character_prefix(ctx.user_id, ctx.ws_id, character_id)
    types = {ext: content_type for content_type, ext in characters.REFERENCE_TYPES.items()}
    refs: list[Item] = []
    assets: list[Item] = []
    copied: list[str] = []
    ids: dict[str, str] = {}
    sides = {"outside": 0, "inside": 0}
    try:
        for photo in draft.get("photos") or []:
            source = str((photo or {}).get("key") or "")
            content_type = types.get(source.rsplit(".", 1)[-1].lower())
            side = "inside" if photo.get("side") == "inside" else "outside"
            if (
                content_type is None
                or not source.startswith(ws.s3_prefix(ctx.user_id, ctx.ws_id))
                or len(refs) >= characters.MAX_REFERENCES
                or sides[side] >= core.SIDE_LIMITS[side]
            ):
                continue
            head = ctx.app.media.head(source)
            size = int((head or {}).get("ContentLength") or 0)
            if head is None or not 0 < size <= characters.MAX_REFERENCE_BYTES:
                continue
            asset_id = ulid()
            key = characters.reference_key(prefix, asset_id, content_type)
            ctx.app.media.copy(source, key)
            copied.append(key)
            if photo.get("assetId"):
                ids[str(photo["assetId"])] = asset_id
            refs.append(
                {"assetId": asset_id, "key": key, "contentType": content_type, "createdAt": ctx.at(), "side": side}
            )
            assets.append(
                core.reference_asset(ctx, character_id, asset_id, key=key, content_type=content_type, size=size)
            )
            sides[side] += 1
    except Exception as e:  # S3 had a moment: keep nothing, the next read saves it
        log("warning", "stories.vehicle_photos_not_copied", draftId=draft.get("draftId"), error=type(e).__name__)
        _forget_files(ctx, copied)
        return None, [], [], {}
    return refs, assets, copied, ids


def _forget_files(ctx: Ctx, keys: list[str]) -> None:
    for key in keys:
        try:
            ctx.app.media.delete(key)
        except Exception as e:  # best effort: an unused copy under a vehicle that was never saved
            log("warning", "stories.vehicle_copy_not_deleted", error=type(e).__name__)


def _save_problem(ctx: Ctx, draft: Item, message: str) -> Item | None:
    """The draft stays ready with why it could not be saved (the owner's Keep it is then the way)."""
    update = Update(ctx.pk, str(draft["sk"]), sets={"saveProblem": message, "updatedAt": ctx.at()}).bump()
    update.equals("status", "ready").absent_or_null("savedCharacterId").equals("userId", ctx.user_id)
    try:
        return update.run(ctx.store)
    except db.ConditionFailed:
        return find(ctx, str(draft["draftId"]))


def save_waiting(ctx: Ctx) -> None:
    """Settles the drafts that save themselves and are not saved yet, so the character list shows a new vehicle as
    soon as it is ready (the rest are left alone)."""
    for found in ctx.store.query_all(ctx.pk, ws.VEHICLE_DRAFT_SK, consistent=True):
        draft = ctx.owned(found, ws.TYPE_VEHICLE_DRAFT)
        if draft is None or draft.get("autoSave") is not True or draft.get("savedCharacterId"):
            continue
        if draft.get("status") == "designing" or rules.wants_save(draft):
            settle(ctx, draft)


# §83: the agent's one call when a design task is done. Only these characters may form a user id (a Cognito sub).
_USER_ID = re.compile(r"^[A-Za-z0-9-]{1,128}$")


def settle_for_task(app: App, event: Any) -> dict[str, Any]:
    """§83: a ``character_design`` task is done (the agent says so with ``{"settleDesign": {userId, workspaceId,
    taskId}}``), so the draft that owns it is settled now: a vehicle that saves itself is saved at once instead of on
    the next read. Exactly what a read does (``settle``), with the same checks: the workspace must be a Clips Funded
    one of that user, the task a done ``character_design`` of that workspace, and the draft owned and on that task.
    Never raises: anything wrong is logged and the next read settles it as before. Answers ``{"settled": n}``."""
    try:
        return {"settled": _settle_for_task(app, event)}
    except Exception as e:
        log("warning", "stories.settle_for_task_failed", error=type(e).__name__)
        return {"settled": 0}


def _settle_for_task(app: App, event: Any) -> int:
    body = event if isinstance(event, dict) else {}
    user_id, ws_id, task_id = (str(body.get(k) or "") for k in ("userId", "workspaceId", "taskId"))
    if not _USER_ID.match(user_id) or not ws.WORKSPACE_ID.match(ws_id) or not is_ulid(task_id):
        log("info", "stories.settle_for_task_refused", reason="bad_ids")
        return 0
    workspace = guard.find_workspace(app.store, user_id, ws_id)
    if workspace is None or workspace.get("workspaceType") != ws.STORIES:
        log("info", "stories.settle_for_task_refused", reason="no_workspace")
        return 0
    guard.require_workspace(app.store, user_id, ws_id)  # binds this workspace's own models, as a request does
    req = Request(method="EVENT", path="", query={}, raw_body=b"", user_id=user_id, claims={}, token="",
                  request_id="", params={"ws": ws_id})  # fmt: skip
    ctx = core.Ctx(app, req, workspace, app.clock())
    task = ctx.owned(ctx.store.get(ctx.pk, tasks.task_sk(task_id)), ws.TYPE_TASK)
    if task is None or task.get("kind") != "character_design" or task.get("status") != "done":
        log("info", "stories.settle_for_task_refused", reason="no_task", taskId=task_id)
        return 0
    settled = 0
    for found in ctx.store.query_all(ctx.pk, ws.VEHICLE_DRAFT_SK, consistent=True):
        draft = ctx.owned(found, ws.TYPE_VEHICLE_DRAFT)
        if draft is None or str(draft.get("taskId") or "") != task_id:
            continue
        after = settle(ctx, draft)
        settled += 1
        log("info", "stories.settled_for_task", draftId=draft.get("draftId"), taskId=task_id,
            saved=bool(after and after.get("savedCharacterId")))  # fmt: skip
    return settled


def all_drafts(ctx: Ctx) -> list[Item]:
    """This workspace's vehicle drafts, newest first, each settled."""
    # a strongly consistent read: the 3-designing and 20-draft caps count what this returns
    found = ctx.store.query_all(ctx.pk, ws.VEHICLE_DRAFT_SK, consistent=True)
    items = [i for i in (ctx.owned(x, ws.TYPE_VEHICLE_DRAFT) for x in found) if i is not None]
    items.sort(key=lambda d: (str(d.get("createdAt") or ""), str(d.get("draftId"))), reverse=True)
    return [d for d in (settle(ctx, i) for i in items) if d is not None]


def _public(ctx: Ctx, draft: Item) -> dict[str, Any]:
    return shapes.public_vehicle_draft(draft, ctx.presign, ctx.user_id)


def _check_start(ctx: Ctx, drafts: list[Item], override: Any) -> None:
    """The agent is on and the model usable (as ``core._task_reply`` checks), and fewer than 3 are designing."""
    tasks.refuse_if_off(ctx.store, ctx.user_id, ctx.ws_id, "character_design")
    core._refuse_unusable(ctx, project=None, request=override, field="override", kinds=("character_design",))
    if sum(1 for d in drafts if d.get("status") == "designing") >= rules.MAX_DESIGNING:
        raise conflict(rules.TOO_MANY_DESIGNING)


def _run(ctx: Ctx, draft: Item, ask: design.DesignAsk, assets: list[Item], current: Item | None) -> Item:
    """Makes and starts the task the draft already claimed, then settles (a refused start is a failed task)."""
    task_input = design.task_input(ask, assets, current)
    task = tasks.new_task(
        ctx.user_id,
        ctx.ws_id,
        kind="character_design",
        task_input=task_input,
        override=ask.override,
        now=ctx.now,
        task_id=str(draft["taskId"]),
    )
    tasks.start(ctx.store, ctx.deps.agent, task, ctx.now, started=ctx.req.started, stop=ctx.stop())
    settled = settle(ctx, draft)
    if settled is None:
        raise not_found(rules.NO_DRAFT)
    return settled


def _ask(ctx: Ctx, design_body: Any) -> tuple[design.DesignAsk, Item | None]:
    """The checked design (the same ``design.parse`` as ``POST …/characters/design``): ``kind`` person or car (missing
    is a car), and for a redesign the saved character of this workspace (else 404) whose kind matches (else 400)."""
    body = validate.obj(design_body, "design")
    ask = design.parse(body)
    kind = ask.kind or "car"
    current = None
    if ask.character_id:
        current = core._get(ctx, ws.CHAR_SK, ask.character_id, ws.TYPE_CHARACTER, core.NO_CHARACTER)
        saved = str(current.get("kind") or "person")
        if saved != kind:
            raise bad_request(f"Keep the same kind: this character is a {saved}.", "design.kind")
    return dataclasses.replace(ask, kind=kind), current


def _vehicle(current: Item | None) -> str | None:
    """The vehicle family a car redesign starts from."""
    if current is None or current.get("kind") != "car":
        return None
    return characters.vehicle_of(current.get("car"))


def list_drafts(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    return ok({"items": [_public(ctx, d) for d in all_drafts(ctx)]})


def create_draft(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    body = req.json()
    validate.only_keys(body, {"design", "name"})
    ask, current = _ask(ctx, body.get("design"))
    name = validate.string(body, "name", required=False, max_len=rules.NAME_MAX) or ""
    if current is not None:  # a redesign is shown under the saved character's name, and stamps no name
        name = " ".join(str(current.get("name") or "").split())[: rules.NAME_MAX].rstrip()
    assets = [core._design_picture(ctx, a) for a in ask.asset_ids]
    design.task_input(ask, assets, current)  # a photo or words are needed; nothing is written yet
    drafts = all_drafts(ctx)
    if sum(1 for d in drafts if rules.counts_toward_cap(d)) >= rules.MAX_DRAFTS:
        raise conflict(rules.TOO_MANY)
    _check_start(ctx, drafts, ask.override)
    item = rules.new_item(
        ctx, draft_id=ulid(), task_id=ulid(), name=name, ask=ask, assets=assets, vehicle=_vehicle(current)
    )
    ctx.store.put(item, if_absent=True)
    return ok(_public(ctx, _run(ctx, item, ask, assets, current)), 201)


def get_draft(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    settled = settle(ctx, _get_draft(ctx, _draft_id(req)))
    if settled is None:
        raise not_found(rules.NO_DRAFT)
    return ok(_public(ctx, settled))


def redesign_draft(app: App, req: Request) -> Response:
    """Try again, Design it again, or Make more: runs the stored design once more. 409 while it is still designing."""
    ctx = core._ctx(app, req)
    draft_id = _draft_id(req)
    body = req.json()
    validate.only_keys(body, {"more", "override"})
    more = validate.boolean(body["more"], "more") if body.get("more") is not None else False
    override = overrides.model_override(body.get("override"))
    draft = settle(ctx, _get_draft(ctx, draft_id))
    if draft is None:
        raise not_found(rules.NO_DRAFT)
    if draft.get("status") == "designing":
        raise conflict(rules.STILL_DESIGNING)
    if not more and draft.get("savedCharacterId"):
        # a fresh design of a job that saved itself would never be saved (it is saved once) nor shown: Make more only
        raise conflict(rules.SAVED_ALREADY)
    stored = dict(draft.get("design") or {})
    if override:
        stored["override"] = override
    if "kind" not in stored:  # an older draft: a car
        stored["kind"] = rules.kind_of(draft)
    ask, current = _ask(ctx, stored)
    options = [o for o in draft.get("options") or [] if isinstance(o, dict)]
    if more:
        if len(options) >= rules.MAX_OPTIONS:
            raise conflict(rules.FULL)
        ask = dataclasses.replace(ask, count=rules.more_count(options), avoid=rules.avoid_of(options))
    assets = [core._design_picture(ctx, a) for a in ask.asset_ids]
    design.task_input(ask, assets, current)
    _check_start(ctx, all_drafts(ctx), ask.override)
    task_id = ulid()
    sets = rules.claim_sets(task_id=task_id, at=ctx.at(), more=more, design=stored)
    # Try again or Design it again on a draft that could not save itself tries the save again; Make more keeps the
    # problem (the owner picks one of the options then)
    removes = ["message", "finishedAt", "model", "effort", *([] if more else ["saveProblem"])]
    update = Update(ctx.pk, str(draft["sk"]), sets=sets, removes=removes).bump()
    update.one_of("status", ["ready", "failed"]).equals("version", int(draft.get("version") or 1))
    update.equals("userId", ctx.user_id)
    try:
        claimed = update.run(ctx.store)
    except db.ConditionFailed as e:
        if find(ctx, draft_id) is None:
            raise not_found(rules.NO_DRAFT) from e
        raise conflict(rules.STILL_DESIGNING) from e
    return ok(_public(ctx, _run(ctx, claimed, ask, assets, current)), 202)


# An owner's stop is tried this many times: the fenced write is refused when the agent's heartbeat lands in between.
GIVE_UP_TRIES = 3


def _give_up(ctx: Ctx, draft: Item, message: str) -> None:
    """Ends a designing draft's task (if it still runs), so it spends nothing more and a late answer is not written.
    The write is fenced on the heartbeat just read, so a heartbeat landing in between refuses it: the task is read
    again and the stop tried again while it still runs (Cancel and Delete have already changed the draft, so nothing
    else would ever retry it)."""
    if draft.get("status") != "designing" or not draft.get("taskId"):
        return
    sk = tasks.task_sk(str(draft["taskId"]))
    for _ in range(GIVE_UP_TRIES):
        task = ctx.owned(ctx.store.get(ctx.pk, sk), ws.TYPE_TASK)
        if task is None or str(task.get("status")) not in jobs.TASK_ACTIVE:
            return
        jobs.give_up_task(ctx.store, task, ctx.now, message, stop=ctx.stop())
    task = ctx.owned(ctx.store.get(ctx.pk, sk), ws.TYPE_TASK)
    if task is not None and str(task.get("status")) in jobs.TASK_ACTIVE:
        log("warning", "stories.task_not_given_up", taskId=task.get("taskId"), was=task.get("status"))


def end_for_character(ctx: Ctx, character_id: str) -> None:
    """§66: a saved character that is deleted takes its redesign jobs with it; a running one's task is ended first, so
    it costs nothing more and never settles to a Ready card that opens a page that is gone."""
    for draft in ctx.store.query_all(ctx.pk, ws.VEHICLE_DRAFT_SK, consistent=True):
        found = ctx.owned(draft, ws.TYPE_VEHICLE_DRAFT)
        # the job that saved this vehicle by itself goes too (it would open a page that is gone)
        if found is None or character_id not in (found.get("characterId"), found.get("savedCharacterId")):
            continue
        _give_up(ctx, found, rules.DELETED)
        ctx.store.delete(ctx.pk, str(found["sk"]))


def cancel_draft(app: App, req: Request) -> Response:
    """§66 Cancel: a designing draft becomes ``failed`` ("Stopped. Tap Try again.") and its task ends. A draft that is
    not designing is returned as it is; a gone one is a 404."""
    ctx = core._ctx(app, req)
    draft_id = _draft_id(req)
    draft = settle(ctx, _get_draft(ctx, draft_id))
    if draft is None:
        raise not_found(rules.NO_DRAFT)
    if draft.get("status") != "designing":
        return ok(_public(ctx, draft))
    at = ctx.at()
    sets = {"status": "failed", "message": rules.CANCELLED, "finishedAt": at, "updatedAt": at}
    update = Update(ctx.pk, str(draft["sk"]), sets=sets).bump()
    update.equals("status", "designing").equals("taskId", draft.get("taskId")).equals("userId", ctx.user_id)
    try:
        stopped = update.run(ctx.store)
    except db.ConditionFailed as e:  # it finished, failed or was deleted meanwhile: show it as it is now
        found = find(ctx, draft_id)
        now = settle(ctx, found) if found is not None else None
        if now is None:
            raise not_found(rules.NO_DRAFT) from e
        return ok(_public(ctx, now))
    _give_up(ctx, draft, rules.CANCELLED)
    return ok(_public(ctx, stopped))


def delete_draft(app: App, req: Request) -> Response:
    """204 whether or not it was still there. A designing draft's task is ended first (§66), so it costs nothing more."""
    ctx = core._ctx(app, req)
    found = find(ctx, _draft_id(req))
    if found is not None:
        _give_up(ctx, found, rules.DELETED)
        ctx.store.delete(ctx.pk, str(found["sk"]))
    return no_content()


W = core.W

ROUTES: list[Route] = [
    route("GET", W + "/vehicle-drafts", list_drafts),
    route("POST", W + "/vehicle-drafts", create_draft),
    route("GET", W + "/vehicle-drafts/{draftId}", get_draft),
    route("POST", W + "/vehicle-drafts/{draftId}/design", redesign_draft),
    route("POST", W + "/vehicle-drafts/{draftId}/cancel", cancel_draft),
    route("DELETE", W + "/vehicle-drafts/{draftId}", delete_draft),
]
