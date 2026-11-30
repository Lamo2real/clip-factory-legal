"""Engine sound routes (docs/CONTRACTS.md §45.54): the owner's own engine sound files, own rev presets, and the
built-in ones they removed. Easy add, change and delete on everything: an own sound or preset is deleted for good,
a built-in one is hidden and can be brought back.

Same guards as every route: ``core._ctx`` (another owner's workspace is a 404, Lamo Clips a 409) and ``ctx.owned``.
Every change after creation is conditional on the version the screen read (409 when it changed meanwhile). Files
live only under ``ws/{u}/{w}/engine-sounds/``; a presigned PUT signs the type and the exact length (15 minutes).

Round 2 (owner request 2026-11-29): a finished upload starts the check, an agent task ``engine_sound_check`` that is
not AI (no model, no override, no AI-off refusal, no usage). ``POST …/check`` runs it again; every read settles a
``checking`` sound from its task (a conditional write on the version read, so concurrent readers agree).

Round 3 (§45.56): an upload may be ``kind: sfx`` (its check keeps one trimmed ``sfx.wav``); ``PUT engine-library``
also takes ``ownFor`` (a built-in's slot → an own sound of that kind) and ``names``; deleting a sound frees its slots.
"""

from __future__ import annotations

import contextlib
from datetime import timedelta
from typing import Any

from ... import db, validate
from ...app import App
from ...clock import parse
from ...errors import bad_request, conflict, not_found
from ...http import Request, Response, Route, no_content, ok, route
from ...ids import is_ulid, ulid
from ...workspaces import engine_sounds as rules
from ...workspaces import jobs, tasks
from ...workspaces import types as ws
from ...workspaces.expr import Update
from . import core

Item = dict[str, Any]
Ctx = core.Ctx


def _param_id(req: Request, name: str, message: str) -> str:
    value = req.params[name]
    if not is_ulid(value):
        raise not_found(message)
    return value


def _url(ctx: Ctx) -> Any:
    return lambda key: ctx.app.media.presign_get(key, seconds=rules.URL_SECONDS)


def _in_prefix(ctx: Ctx, key: Any) -> bool:
    return isinstance(key, str) and key.startswith(rules.sounds_prefix(ctx.user_id, ctx.ws_id))


def _bands_prefix(ctx: Ctx, item: Item) -> str:
    return rules.bands_prefix(ctx.user_id, ctx.ws_id, str(item["soundId"]))


def _drop_file(ctx: Ctx, item: Item) -> None:
    """The sound's file and its folder (the check's band files and a video's sound track)."""
    if _in_prefix(ctx, item.get("key")):
        ctx.app.media.delete(str(item["key"]))
    if is_ulid(item.get("soundId")):
        ctx.app.media.delete_prefix(_bands_prefix(ctx, item))


def _stale(ctx: Ctx, item: Item) -> bool:
    """An upload never completed within the hour: let go (it no longer counts or shows)."""
    if item.get("status") != "uploading":
        return False
    started = parse(item.get("createdAt"))
    return started is None or ctx.now - started > timedelta(seconds=rules.UPLOAD_GRACE_SECONDS)


def _sound(ctx: Ctx, sound_id: str) -> Item | None:
    return ctx.owned(ctx.store.get(ctx.pk, rules.sound_sk(sound_id)), ws.TYPE_ENGINE_SOUND)


def settle(ctx: Ctx, item: Item) -> Item | None:
    """The sound as it really is: a ``checking`` one follows its task. The write is conditional on the version read
    (a new check or a change meanwhile wins; the next read settles again) and does not bump it, so a screen's edit
    on the version it read still goes through. None when the sound was deleted meanwhile."""
    check = item.get("check")
    if not isinstance(check, dict) or check.get("status") != "checking":
        return item
    task = None
    if check.get("taskId"):
        task = ctx.owned(ctx.store.get(ctx.pk, tasks.task_sk(str(check["taskId"]))), ws.TYPE_TASK)
    settled = jobs.settle_task(ctx.store, task, ctx.now, stop=ctx.stop()) if task is not None else None
    sets = rules.settle_check(item, settled, ctx.now, _bands_prefix(ctx, item))
    if sets is None:
        return item
    if settled is not None and settled.get("status") in jobs.TASK_ACTIVE:  # past its time: end it, it costs nothing
        jobs.give_up_task(ctx.store, settled, ctx.now, jobs.TASK_STOPPED, stop=ctx.stop())
    update = Update(ctx.pk, str(item["sk"]), sets={**sets, "updatedAt": ctx.at()})
    update.equals("version", int(item.get("version") or 1)).equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed:
        return _sound(ctx, str(item["soundId"]))
    # Only now that the item names its sound track is the uploaded video deleted (the agent never deletes it, so a
    # failed check leaves it for Check again). A video with no sound has nothing to keep: it goes too.
    old = item.get("key")
    moved = bool(sets.get("key")) and sets["key"] != old
    if (moved or _no_audio(sets)) and rules.is_video(item.get("contentType")) and _in_prefix(ctx, old):
        with contextlib.suppress(Exception):
            ctx.app.media.delete(str(old))
    return done


def _no_audio(item: Item) -> bool:
    check = item.get("check")
    return isinstance(check, dict) and check.get("status") == "problem" and check.get("problem") == "no_audio"


def _settled(ctx: Ctx, item: Item) -> Item:
    found = settle(ctx, item)
    if found is None:
        raise not_found(rules.NO_SOUND)
    return found


def _start_check(ctx: Ctx, item: Item) -> Item:
    """Makes and starts the check the sound already claimed (``check.taskId``), then settles: a refused start is a
    failed task, so the sound shows ``unreadable`` with Check again. Not AI: no switch, model or override applies."""
    task = tasks.new_task(
        ctx.user_id,
        ctx.ws_id,
        kind=rules.CHECK_KIND,
        task_input=rules.check_input(item),
        override=None,
        now=ctx.now,
        task_id=str(item["check"]["taskId"]),
    )
    tasks.start(ctx.store, ctx.deps.agent, task, ctx.now, started=ctx.req.started, stop=ctx.stop())
    return _settled(ctx, item)


def _preset(ctx: Ctx, preset_id: str) -> Item | None:
    return ctx.owned(ctx.store.get(ctx.pk, rules.preset_sk(preset_id)), ws.TYPE_ENGINE_PRESET)


def _library(ctx: Ctx) -> Item | None:
    return ctx.owned(ctx.store.get(ctx.pk, ws.ENGINE_LIBRARY_SK), ws.TYPE_ENGINE_LIBRARY)


def all_sounds(ctx: Ctx) -> list[Item]:
    """This workspace's own sounds, oldest first; a stale upload is deleted (best effort) and left out."""
    found = ctx.store.query_all(ctx.pk, ws.ENGINE_SOUND_SK, consistent=True)  # the 30-sound cap counts these
    out: list[Item] = []
    for item in (ctx.owned(x, ws.TYPE_ENGINE_SOUND) for x in found):
        if item is None:
            continue
        if _stale(ctx, item):
            with contextlib.suppress(Exception):  # best effort: the next read tries again
                if ctx.store.delete_if(ctx.pk, str(item["sk"]), {"status": ["uploading"]}):
                    _drop_file(ctx, item)
            continue
        settled = settle(ctx, item)
        if settled is not None:
            out.append(settled)
    out.sort(key=lambda s: (str(s.get("createdAt") or ""), str(s.get("soundId"))))
    return out


def all_presets(ctx: Ctx) -> list[Item]:
    found = ctx.store.query_all(ctx.pk, ws.ENGINE_PRESET_SK, consistent=True)  # the 50-preset cap counts these
    items = [i for i in (ctx.owned(x, ws.TYPE_ENGINE_PRESET) for x in found) if i is not None]
    items.sort(key=lambda p: (str(p.get("createdAt") or ""), str(p.get("presetId"))))
    return items


def _check_own(ctx: Ctx, fields: Item) -> None:
    """A preset's ``ownSoundId`` is one of this workspace's own engine sounds (not an effect)."""
    own = fields.get("ownSoundId")
    if own is None:
        return
    found = _sound(ctx, str(own))
    if found is None:
        raise bad_request(rules.OWN_GONE, "ownSoundId")
    if rules.sound_kind(found) != "engine":
        raise bad_request(rules.NOT_AN_ENGINE, "ownSoundId")


# --- the list --------------------------------------------------------------------------------------------------


def list_engine_sounds(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    url = _url(ctx)
    sounds = all_sounds(ctx)
    return ok(
        {
            "sounds": [rules.public_sound(s, url) for s in sounds],
            "presets": [rules.public_preset(p) for p in all_presets(ctx)],
            **rules.public_library(_library(ctx), {str(s.get("soundId")) for s in sounds}),
        }
    )


# --- own sounds ------------------------------------------------------------------------------------------------


def sound_upload(app: App, req: Request) -> Response:
    """``{filename, contentType, size, name, recordedRpm?, like?, hintFromRpm?, hintToRpm?, kind?}`` →
    ``{sound, uploadUrl, headers}``. A sound or a video (≤ 500 MB; only a video's sound track is kept); ``kind``
    ``engine`` (the default) or ``sfx``."""
    ctx = core._ctx(app, req)
    body = validate.obj(req.json())
    content_type, size, label, recorded, like = rules.upload_body(body)
    kind = rules.kind_of(body)
    hint = rules.hints(body)
    if len(all_sounds(ctx)) >= rules.MAX_OWN_SOUNDS:
        raise conflict(rules.TOO_MANY_SOUNDS)
    item = rules.new_sound(
        ctx,
        new_id=ulid(),
        content_type=content_type,
        size=size,
        label=label,
        recorded=recorded,
        like=like,
        hint=hint,
        kind=kind,
    )
    ctx.store.put(item, if_absent=True)
    upload = app.media.presign_put_sized(str(item["key"]), content_type, size, seconds=rules.UPLOAD_SECONDS)
    return ok(
        {
            "sound": rules.public_sound(item, _url(ctx)),
            "uploadUrl": upload,
            "headers": {"Content-Type": content_type},
        }
    )


def sound_complete(app: App, req: Request) -> Response:
    """The file arrived: checked (size, type), then ``ready`` and its check started (``check.status: checking``).
    Already ready: the same answer again (settled)."""
    ctx = core._ctx(app, req)
    sound_id = _param_id(req, "soundId", rules.NO_SOUND)
    item = _sound(ctx, sound_id)
    if item is None:
        raise not_found(rules.NO_SOUND)
    if item.get("status") == "ready":
        return ok(rules.public_sound(_settled(ctx, item), _url(ctx)))
    key = item.get("key")
    if not _in_prefix(ctx, key):
        raise not_found(rules.NO_SOUND)
    head = app.media.head(str(key))
    if head is None:
        raise bad_request(rules.UNFINISHED)
    size = int(head.get("ContentLength") or 0)
    stored_type = str(head.get("ContentType") or item.get("contentType")).lower()
    if not 0 < size <= rules.max_bytes(item.get("contentType")) or stored_type != item.get("contentType"):
        app.media.delete(str(key))
        ctx.store.delete(ctx.pk, str(item["sk"]))
        raise bad_request(rules.UNUSABLE)
    at = ctx.at()
    sets = {"status": "ready", "bytes": size, "updatedAt": at, "check": rules.checking(ulid(), at)}
    update = Update(ctx.pk, str(item["sk"]), sets=sets).bump()
    update.equals("status", "uploading").equals("version", int(item.get("version") or 1))
    update.equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed as e:
        again = _sound(ctx, sound_id)
        if again is None:
            raise not_found(rules.NO_SOUND) from e
        if again.get("status") == "ready":
            return ok(rules.public_sound(_settled(ctx, again), _url(ctx)))
        raise conflict(rules.SOUND_CHANGED) from e
    return ok(rules.public_sound(_start_check(ctx, done), _url(ctx)))


def sound_check(app: App, req: Request) -> Response:
    """Check again (after a change of engine type or rev hint, or after a problem): a new ``engine_sound_check`` on
    the stored file. 409 while a check still runs (one at a time: they share the band files); the agent deletes the
    old band files."""
    ctx = core._ctx(app, req)
    sound_id = _param_id(req, "soundId", rules.NO_SOUND)
    found = _sound(ctx, sound_id)
    if found is None:
        raise not_found(rules.NO_SOUND)
    item = _settled(ctx, found)
    if item.get("status") != "ready" or not _in_prefix(ctx, item.get("key")):
        raise bad_request(rules.UNFINISHED)
    if (item.get("check") or {}).get("status") == "checking":
        raise conflict(rules.STILL_CHECKING)
    if rules.is_video(item.get("contentType")) and _no_audio(item):  # its video was deleted: nothing to check
        raise conflict(rules.NO_AUDIO_AGAIN)
    at = ctx.at()
    update = Update(ctx.pk, str(item["sk"]), sets={"check": rules.checking(ulid(), at), "updatedAt": at}).bump()
    update.equals("version", int(item.get("version") or 1)).equals("status", "ready").equals("userId", ctx.user_id)
    try:
        claimed = update.run(ctx.store)
    except db.ConditionFailed as e:
        if _sound(ctx, sound_id) is None:
            raise not_found(rules.NO_SOUND) from e
        raise conflict(rules.SOUND_CHANGED) from e
    return ok(rules.public_sound(_start_check(ctx, claimed), _url(ctx)), 202)


def sound_update(app: App, req: Request) -> Response:
    """``{version, name?, recordedRpm?, like?, hintFromRpm?, hintToRpm?}`` → the sound (409 when it changed
    meanwhile). Both hints null removes them. It does not check again: the web calls ``…/check`` after saving."""
    ctx = core._ctx(app, req)
    sound_id = _param_id(req, "soundId", rules.NO_SOUND)
    version, sets, drop = rules.sound_patch(validate.obj(req.json()))
    item = _sound(ctx, sound_id)
    if item is None:
        raise not_found(rules.NO_SOUND)
    if int(item.get("version") or 1) != version:
        raise conflict(rules.SOUND_CHANGED)
    removes = [k for k in rules.HINT_FIELDS if drop and item.get(k) is not None]
    if not sets and not removes:
        return ok(rules.public_sound(_settled(ctx, item), _url(ctx)))
    update = Update(ctx.pk, str(item["sk"]), sets={**sets, "updatedAt": ctx.at()}, removes=removes).bump()
    update.equals("version", version).equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed as e:
        if _sound(ctx, sound_id) is None:
            raise not_found(rules.NO_SOUND) from e
        raise conflict(rules.SOUND_CHANGED) from e
    return ok(rules.public_sound(_settled(ctx, done), _url(ctx)))


def _give_up_check(ctx: Ctx, item: Item) -> None:
    """A check still running is given up first (its session asked to end, a new ``sessionId``), so the agent's fence
    stops it before it writes more files into the folder that is about to go."""
    check = item.get("check")
    if not isinstance(check, dict) or check.get("status") != "checking" or not check.get("taskId"):
        return
    task = ctx.owned(ctx.store.get(ctx.pk, tasks.task_sk(str(check["taskId"]))), ws.TYPE_TASK)
    if task is not None:
        jobs.give_up_task(ctx.store, task, ctx.now, jobs.TASK_STOPPED, stop=ctx.stop())


def sound_delete(app: App, req: Request) -> Response:
    """204 whether or not it was still there; a running check is given up first, then its file and its folder (band
    files, sound track) go too. Vehicles and presets that named it play their built-in ``sound`` instead, and every
    built-in slot it replaced (``ownFor``) goes back to the built-in, in the same request."""
    ctx = core._ctx(app, req)
    item = _sound(ctx, _param_id(req, "soundId", rules.NO_SOUND))
    if item is not None:
        _give_up_check(ctx, item)
        ctx.store.delete(ctx.pk, str(item["sk"]))
        _drop_file(ctx, item)
        _free_slots(ctx, str(item["soundId"]))
    return no_content()


def _free_slots(ctx: Ctx, sound_id: str) -> None:
    """Takes the sound out of ``ownFor`` (version bump, conditional on the version read; a race reads and tries once
    more). If both lose, the list still leaves a slot naming a gone sound out."""
    for attempt in range(2):
        library = _library(ctx)
        own_for = rules.without_sound(library, sound_id)
        if library is None or own_for is None:
            return
        update = Update(ctx.pk, ws.ENGINE_LIBRARY_SK, sets={"ownFor": own_for, "updatedAt": ctx.at()}).bump()
        update.equals("version", int(library.get("version") or 0)).equals("userId", ctx.user_id)
        try:
            update.run(ctx.store)
            return
        except db.ConditionFailed:
            if attempt:
                return


# --- own presets -----------------------------------------------------------------------------------------------


def preset_create(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    fields = rules.preset_body(validate.obj(req.json()))
    _check_own(ctx, fields)
    if len(all_presets(ctx)) >= rules.MAX_PRESETS:
        raise conflict(rules.TOO_MANY_PRESETS)
    item = rules.new_preset(ctx, new_id=ulid(), fields=fields)
    ctx.store.put(item, if_absent=True)
    return ok(rules.public_preset(item), 201)


def preset_update(app: App, req: Request) -> Response:
    """``{version, name?, sound?, ownSoundId?, idleRpm?, redlineRpm?, pitch?}`` (``ownSoundId: null`` removes it)."""
    ctx = core._ctx(app, req)
    preset_id = _param_id(req, "presetId", rules.NO_PRESET)
    body = validate.obj(req.json())
    item = _preset(ctx, preset_id)
    if item is None:
        raise not_found(rules.NO_PRESET)
    version, fields, drop = rules.preset_patch(body, item)
    if int(item.get("version") or 1) != version:
        raise conflict(rules.PRESET_CHANGED)
    if fields.get("ownSoundId") != item.get("ownSoundId"):
        _check_own(ctx, fields)
    update = Update(
        ctx.pk, str(item["sk"]), sets={**fields, "updatedAt": ctx.at()}, removes=["ownSoundId"] if drop else []
    ).bump()
    update.equals("version", version).equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed as e:
        if _preset(ctx, preset_id) is None:
            raise not_found(rules.NO_PRESET) from e
        raise conflict(rules.PRESET_CHANGED) from e
    return ok(rules.public_preset(done))


def preset_delete(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    item = _preset(ctx, _param_id(req, "presetId", rules.NO_PRESET))
    if item is not None:
        ctx.store.delete(ctx.pk, str(item["sk"]))
    return no_content()


# --- the built-ins the owner removed ---------------------------------------------------------------------------


def library_save(app: App, req: Request) -> Response:
    """``{version, hiddenSounds, hiddenPresets, ownFor?, names?}`` → ``{hiddenSounds, hiddenPresets, ownFor, names,
    version}`` with the new version (409 when it changed meanwhile). ``ownFor``/``names`` left out keep what is
    stored. Each ``ownFor`` sound is one of this workspace's own, of the slot's kind (engine slot ← engine sound)."""
    ctx = core._ctx(app, req)
    version, hidden_sounds, hidden_presets, own_for, names = rules.library_body(validate.obj(req.json()))
    current = _library(ctx)
    if int((current or {}).get("version") or 0) != version:
        raise conflict(rules.LIBRARY_CHANGED)
    if own_for:
        found = {s: _sound(ctx, s) for s in set(own_for.values())}
        problem = rules.own_for_problem(own_for, {k: v for k, v in found.items() if v is not None})
        if problem is not None:
            raise bad_request(*problem)
    try:
        if current is None:
            item = rules.new_library(ctx, hidden_sounds, hidden_presets, own_for, names)
            ctx.store.put(item, if_absent=True)
            saved: Item = item
        else:
            sets: Item = {"hiddenSounds": hidden_sounds, "hiddenPresets": hidden_presets, "updatedAt": ctx.at()}
            if own_for is not None:
                sets["ownFor"] = own_for
            if names is not None:
                sets["names"] = names
            update = Update(ctx.pk, ws.ENGINE_LIBRARY_SK, sets=sets).bump()
            update.equals("version", version).equals("userId", ctx.user_id)
            saved = update.run(ctx.store)
    except db.ConditionFailed as e:
        raise conflict(rules.LIBRARY_CHANGED) from e
    return ok(rules.public_library(saved))


W = core.W

ROUTES: list[Route] = [
    route("GET", W + "/engine-sounds", list_engine_sounds),
    route("POST", W + "/engine-sounds", sound_upload),
    route("POST", W + "/engine-sounds/{soundId}/complete", sound_complete),
    route("POST", W + "/engine-sounds/{soundId}/check", sound_check),
    route("PATCH", W + "/engine-sounds/{soundId}", sound_update),
    route("DELETE", W + "/engine-sounds/{soundId}", sound_delete),
    route("POST", W + "/engine-presets", preset_create),
    route("PATCH", W + "/engine-presets/{presetId}", preset_update),
    route("DELETE", W + "/engine-presets/{presetId}", preset_delete),
    route("PUT", W + "/engine-library", library_save),
]
