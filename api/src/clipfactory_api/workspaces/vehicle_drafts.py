"""Designs with AI (``VDESIGN#{draftId}``): the stored draft that owns a ``character_design`` task.

"Design with AI" already runs as a server-side task. What was missing was something stored that remembers it, so
leaving the screen kept nothing. A vehicle draft is that memory: it claims a task id, the task is made and started, and
every read settles the draft from its task (``designing`` -> ``ready`` or ``failed``) even when no screen is open.
Nothing is charged or posted here. An older draft is never saved as a character by itself: the owner checks it and
saves it (``POST /characters``), and the web then deletes the draft. A new vehicle made from photos only (``autoSave``,
set at create: one option, no words, no saved character) is saved by the API itself once it is ready: option 1 becomes
a vehicle with the draft's photos as its references, ``savedCharacterId`` is stored once (``saveProblem`` when it could
not be saved; the owner's Keep it is then the way).

§66 (ADR-126): every Design with AI on Characters is such a draft (a design job): a new vehicle, a new person, or a
redesign of a saved character (``characterId``). ``kind`` and ``characterId`` were added later (a draft without
``kind`` is a car). A designing draft's ``stage``, ``progress`` and ``stageAt`` are read from its task on every read
and never stored.

Pure: the routes are in ``routes/vehicle_drafts.py``.
"""

from __future__ import annotations

import contextlib
import math
from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any, Final, Protocol

from ..clock import iso, parse
from ..errors import ApiError
from . import characters, shapes
from . import types as ws
from .design import MAX_AVOID, MAX_COUNT, DesignAsk
from .types import VEHICLE_DRAFT_SK

Item = dict[str, Any]

MAX_DRAFTS: Final = 20
MAX_DESIGNING: Final = 3
NAME_MAX: Final = 60
MAX_OPTIONS: Final = MAX_COUNT  # 4
MORE_COUNT: Final = 3
TOO_LONG: Final = timedelta(minutes=15)
START_GRACE: Final = timedelta(seconds=60)  # a draft claims its task id a moment before the task is written

TOO_MANY: Final = "You have 20 designs. Delete one first."
TOO_MANY_DESIGNING: Final = "3 designs are running. Wait for one to finish."
STILL_DESIGNING: Final = "It is still designing. Wait for it."
NO_DRAFT: Final = "That vehicle draft is gone."
FULL: Final = "You have 4 designs already. Pick one."
STOPPED: Final = "The helper stopped. Tap Try again."
CANCELLED: Final = "Stopped. Tap Try again."  # §66: the owner tapped Cancel
DELETED: Final = "Deleted."  # §66: a designing draft deleted ends its task with this
TOOK_TOO_LONG: Final = "It took too long. Tap Try again."
EMPTY: Final = "The helper made no vehicle. Tap Try again."
EMPTY_PERSON: Final = "The helper made no character. Tap Try again."
KINDS: Final = ("person", "car")
STAGES: Final = ("looking", "drawing", "checking")  # what the agent writes on the task (§66)
NAMELESS: Final = "Vehicle"  # the name a vehicle that saves itself takes when its option has none
SAVED_ALREADY: Final = "It is saved already. Tap Make more for others."


class DraftCtx(Protocol):
    @property
    def user_id(self) -> str: ...

    @property
    def ws_id(self) -> str: ...

    @property
    def pk(self) -> str: ...

    def at(self) -> str: ...


def draft_sk(draft_id: str) -> str:
    return f"{VEHICLE_DRAFT_SK}{draft_id}"


def kind_of(draft: Mapping[str, Any]) -> str:
    """``person`` or ``car``: an older draft has no ``kind`` and is a car."""
    return "person" if draft.get("kind") == "person" else "car"


def stored_design(ask: DesignAsk) -> Item:
    """The checked request, as much as is needed to run it again (never a null: the store drops them). ``kind`` and
    ``characterId`` (§66) are carried so Try again designs the same kind of thing for the same character."""
    out: Item = {"referenceAssetIds": list(ask.asset_ids), "kind": ask.kind or "car"}
    if ask.character_id:
        out["characterId"] = ask.character_id
    if ask.description:
        out["description"] = ask.description
    if ask.sides is not None:
        out["referenceSides"] = list(ask.sides)
    if ask.vehicle:
        out["vehicle"] = ask.vehicle
    if ask.count is not None:
        out["count"] = ask.count
    if ask.override:
        out["override"] = dict(ask.override)
    return out


def photos_of(ask: DesignAsk, assets: list[Item]) -> list[Item]:
    """What the draft shows of its photos: ``{assetId, side, key}`` (the key never leaves the API)."""
    sides = ask.sides or ["outside"] * len(assets)
    return [
        {"assetId": str(a["assetId"]), "side": side, "key": str(a["key"])}
        for a, side in zip(assets, sides, strict=True)
    ]


def new_item(
    ctx: DraftCtx,
    *,
    draft_id: str,
    task_id: str,
    name: str,
    ask: DesignAsk,
    assets: list[Item],
    vehicle: str | None = None,
    model: str | None = None,
) -> Item:
    """A new draft. ``name`` is what the owner typed (a redesign passes the saved character's name and is never
    ``named``: its name stamps nothing). ``vehicle`` is the family a car redesign starts from."""
    at = ctx.at()
    kind = ask.kind or "car"
    item: Item = {
        "pk": ctx.pk,
        "sk": draft_sk(draft_id),
        "type": ws.TYPE_VEHICLE_DRAFT,
        "userId": ctx.user_id,
        "workspaceId": ctx.ws_id,
        "draftId": draft_id,
        "name": name,
        # §45.53: the owner named it before Design it (its vehicles all take that name); an older draft has no key
        "named": bool(name.strip()) and not ask.character_id,
        "kind": kind,
        "design": stored_design(ask),
        "photos": photos_of(ask, assets),
        "status": "designing",
        "taskId": task_id,
        "more": False,
        "options": [],
        "startedAt": at,
        "version": 1,
        "createdAt": at,
        "updatedAt": at,
    }
    if kind == "car":
        item["vehicle"] = ask.vehicle or vehicle or "car"
    if ask.character_id:
        item["characterId"] = ask.character_id
    if auto_saves(ask):
        item["autoSave"] = True
    return item


def auto_saves(ask: DesignAsk) -> bool:
    """A new vehicle from photos only (one option, no words, no saved character) is saved by the API once it is ready."""
    return (ask.kind or "car") == "car" and not ask.character_id and ask.count == 1 and not ask.description


def wants_save(draft: Mapping[str, Any]) -> bool:
    """A ready draft the API saves now: made to save itself, not saved yet, and no problem written."""
    return (
        draft.get("status") == "ready"
        and draft.get("autoSave") is True
        and kind_of(draft) == "car"
        and not draft.get("characterId")
        and not draft.get("savedCharacterId")
        and not draft.get("saveProblem")
        and any(isinstance(o, Mapping) for o in draft.get("options") or [])
    )


def counts_toward_cap(draft: Mapping[str, Any]) -> bool:
    """Whether a draft counts toward ``MAX_DRAFTS``: a job that saved itself as a vehicle and has nothing left to pick
    does not (its vehicle is in the cast; otherwise 20 vehicles from photos would refuse the 21st)."""
    options = [o for o in draft.get("options") or [] if isinstance(o, Mapping)]
    return not (draft.get("savedCharacterId") and draft.get("status") == "ready" and len(options) <= 1)


def unique_name(name: Any, taken: list[Any]) -> str:
    """``name`` made unique against the workspace's names (the same match ``POST /characters`` refuses): "Bolt",
    then "Bolt 2", "Bolt 3"; always within the character name limit. Empty stays empty (the save then refuses)."""
    base = " ".join(str(name or "").split())[: characters.NAME_MAX].rstrip()
    if not base:
        return ""
    used = {" ".join(str(t or "").lower().split()) for t in taken}
    if base.lower() not in used:
        return base
    n = 2
    while True:
        tail = f" {n}"
        candidate = base[: characters.NAME_MAX - len(tail)].rstrip() + tail
        if candidate.lower() not in used:
            return candidate
        n += 1


def progress_of(task: Mapping[str, Any] | None) -> int | None:
    """How far a designing draft's task got (0 to 99), as the agent wrote it; None when it wrote nothing."""
    value = (task or {}).get("progress")
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        return None
    return max(0, min(99, int(value)))


def stage_at_of(task: Mapping[str, Any] | None) -> str | None:
    """When the task's current stage began: its ``stageAt``, else the ``updatedAt`` of a task that wrote a stage;
    None while it wrote no stage."""
    if task is None or task.get("status") == "queued" or not task.get("stage"):
        return None
    for key in ("stageAt", "updatedAt"):
        value = task.get(key)
        if isinstance(value, str) and parse(value) is not None:
            return value
    return None


def claim_sets(*, task_id: str, at: str, more: bool, design: Mapping[str, Any]) -> Item:
    """What a redesign writes (conditional on ``status`` being ready or failed and the version read)."""
    return {
        "status": "designing",
        "taskId": task_id,
        "more": more,
        "startedAt": at,
        "updatedAt": at,
        "design": dict(design),
    }


def options_of(result: Any, kind: str) -> list[Item]:
    """The options of a finished design task: ``result.characters``, else ``result.character`` (the same pick the
    web's ``designsOf`` makes), only kind car for a car and only the others for a person."""
    if not isinstance(result, Mapping):
        return []
    many = result.get("characters")
    raw = many if isinstance(many, list) and many else [result.get("character")]
    return [dict(c) for c in raw if isinstance(c, Mapping) and ((c.get("kind") == "car") == (kind == "car"))]


def picture_of(result: Any, draft: Mapping[str, Any]) -> Item | None:
    """The checked ``result.picture`` of a car design (§68): ``{best, boxes: {assetId: {x, y, w, h, aspect}}}``, only
    for this draft's outside photos. None when there is nothing usable (the picture is optional extra)."""
    raw = result.get("picture") if isinstance(result, Mapping) else None
    if not isinstance(raw, Mapping):
        return None
    outside = {
        str(p.get("assetId"))
        for p in draft.get("photos") or []
        if isinstance(p, Mapping) and p.get("assetId") and p.get("side") != "inside"
    }
    boxes: Item = {}
    raw_boxes = raw.get("boxes")
    given: Mapping[str, Any] = raw_boxes if isinstance(raw_boxes, Mapping) else {}
    for asset_id, value in given.items():
        box = shapes.photo_box(value)
        if str(asset_id) not in outside or box is None:
            continue
        aspect = shapes.photo_aspect(value.get("aspect"))
        boxes[str(asset_id)] = {**box, **({"aspect": aspect} if aspect is not None else {})}
    best = raw.get("best")
    best = str(best) if isinstance(best, str) and best in outside else None
    if best is None and not boxes:
        return None
    return {"best": best, "boxes": boxes}


def stage_of(task: Mapping[str, Any] | None) -> str:
    """A designing draft's stage (§66), from its task: ``waiting`` while queued or not there yet, else what the agent
    wrote (``looking``, ``drawing``, ``checking``), ``drawing`` when it wrote nothing."""
    if task is None or task.get("status") == "queued":
        return "waiting"
    stage = task.get("stage")
    return stage if isinstance(stage, str) and stage in STAGES else "drawing"


def avoid_of(options: list[Any]) -> list[Item]:
    """The last 8 options' looks, for "Make more" to avoid; a look that does not check is left out."""
    out: list[Item] = []
    for option in options[-MAX_AVOID:]:
        with contextlib.suppress(ApiError):  # a loose answer from the agent is simply not avoided
            out.append(characters.car_look(option.get("car")))
    return out


def more_count(options: list[Any]) -> int:
    return min(MORE_COUNT, MAX_OPTIONS - len(options))


def settle_sets(draft: Mapping[str, Any], task: Mapping[str, Any] | None, now: datetime) -> Item | None:
    """What a ``designing`` draft becomes given its (already settled) task: None while it is still going."""
    at = iso(now)
    started = parse(draft.get("startedAt"))
    if task is None:
        if started is not None and now - started <= START_GRACE:
            return None
        return _failed(at, STOPPED)
    status = task.get("status")
    if status == "failed":
        return _failed(at, str(task.get("error") or STOPPED), task)
    if status == "done":
        kind = kind_of(draft)
        cars = options_of(task.get("result"), kind)
        # §45.53: a name the owner gave before Design it is every vehicle's name (not one copied from option 1); §66:
        # the same for a person; a redesign (``characterId``) is never named this way
        given = " ".join(str(draft.get("name") or "").split())[: characters.NAME_MAX].rstrip()
        if given and draft.get("named") is True and not draft.get("characterId"):
            cars = [{**c, "name": given} for c in cars]
        if not cars:
            return _failed(at, EMPTY if kind == "car" else EMPTY_PERSON, task)
        previous = [o for o in draft.get("options") or [] if isinstance(o, Mapping)]
        options = ([dict(o) for o in previous] + cars)[:MAX_OPTIONS] if draft.get("more") else cars[:MAX_OPTIONS]
        sets: Item = {
            "status": "ready",
            "options": options,
            "finishedAt": at,
            "updatedAt": at,
            **_used(task),
        }
        if not str(draft.get("name") or "").strip() and not draft.get("characterId"):
            first = " ".join(str(options[0].get("name") or "").split())[:NAME_MAX].rstrip()
            if first:
                sets["name"] = first
        # §68: the photo picture (a crop of an outside photo) is kept from the first design; a Make more never
        # replaces it, but a job that had none takes the new one
        picture = picture_of(task.get("result"), draft) if kind == "car" and not draft.get("picture") else None
        if picture is not None:
            sets["picture"] = picture
        return sets
    if started is not None and now - started > TOO_LONG:
        return _failed(at, TOOK_TOO_LONG)
    return None


def _used(task: Mapping[str, Any]) -> Item:
    out: Item = {}
    for key in ("model", "effort"):
        if isinstance(task.get(key), str) and task[key]:
            out[key] = task[key]
    return out


def _failed(at: str, message: str, task: Mapping[str, Any] | None = None) -> Item:
    return {"status": "failed", "message": message, "finishedAt": at, "updatedAt": at, **(_used(task) if task else {})}
