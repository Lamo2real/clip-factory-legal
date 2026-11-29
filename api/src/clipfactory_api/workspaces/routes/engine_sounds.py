"""Engine sound routes (docs/CONTRACTS.md §45.54): the owner's own engine sound files, own rev presets, and the
built-in ones they removed. Easy add, change and delete on everything: an own sound or preset is deleted for good,
a built-in one is hidden and can be brought back.

Same guards as every route: ``core._ctx`` (another owner's workspace is a 404, Lamo Clips a 409) and ``ctx.owned``.
Every change after creation is conditional on the version the screen read (409 when it changed meanwhile). Files
live only under ``ws/{u}/{w}/engine-sounds/``; a presigned PUT signs the type and the exact length (15 minutes).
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


def _drop_file(ctx: Ctx, item: Item) -> None:
    if _in_prefix(ctx, item.get("key")):
        ctx.app.media.delete(str(item["key"]))


def _stale(ctx: Ctx, item: Item) -> bool:
    """An upload never completed within the hour: let go (it no longer counts or shows)."""
    if item.get("status") != "uploading":
        return False
    started = parse(item.get("createdAt"))
    return started is None or ctx.now - started > timedelta(seconds=rules.UPLOAD_GRACE_SECONDS)


def _sound(ctx: Ctx, sound_id: str) -> Item | None:
    return ctx.owned(ctx.store.get(ctx.pk, rules.sound_sk(sound_id)), ws.TYPE_ENGINE_SOUND)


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
        out.append(item)
    out.sort(key=lambda s: (str(s.get("createdAt") or ""), str(s.get("soundId"))))
    return out


def all_presets(ctx: Ctx) -> list[Item]:
    found = ctx.store.query_all(ctx.pk, ws.ENGINE_PRESET_SK, consistent=True)  # the 50-preset cap counts these
    items = [i for i in (ctx.owned(x, ws.TYPE_ENGINE_PRESET) for x in found) if i is not None]
    items.sort(key=lambda p: (str(p.get("createdAt") or ""), str(p.get("presetId"))))
    return items


def _check_own(ctx: Ctx, fields: Item) -> None:
    """A preset's ``ownSoundId`` is one of this workspace's own sounds."""
    own = fields.get("ownSoundId")
    if own is not None and _sound(ctx, str(own)) is None:
        raise bad_request(rules.OWN_GONE, "ownSoundId")


# --- the list --------------------------------------------------------------------------------------------------


def list_engine_sounds(app: App, req: Request) -> Response:
    ctx = core._ctx(app, req)
    url = _url(ctx)
    return ok(
        {
            "sounds": [rules.public_sound(s, url) for s in all_sounds(ctx)],
            "presets": [rules.public_preset(p) for p in all_presets(ctx)],
            **rules.public_library(_library(ctx)),
        }
    )


# --- own sounds ------------------------------------------------------------------------------------------------


def sound_upload(app: App, req: Request) -> Response:
    """``{filename, contentType, size, name, recordedRpm?, like?}`` → ``{sound, uploadUrl, headers}``."""
    ctx = core._ctx(app, req)
    content_type, size, label, recorded, like = rules.upload_body(validate.obj(req.json()))
    if len(all_sounds(ctx)) >= rules.MAX_OWN_SOUNDS:
        raise conflict(rules.TOO_MANY_SOUNDS)
    item = rules.new_sound(
        ctx, new_id=ulid(), content_type=content_type, size=size, label=label, recorded=recorded, like=like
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
    """The file arrived: checked (size, type), then ``ready``. Already ready: the same answer again."""
    ctx = core._ctx(app, req)
    sound_id = _param_id(req, "soundId", rules.NO_SOUND)
    item = _sound(ctx, sound_id)
    if item is None:
        raise not_found(rules.NO_SOUND)
    if item.get("status") == "ready":
        return ok(rules.public_sound(item, _url(ctx)))
    key = item.get("key")
    if not _in_prefix(ctx, key):
        raise not_found(rules.NO_SOUND)
    head = app.media.head(str(key))
    if head is None:
        raise bad_request(rules.UNFINISHED)
    size = int(head.get("ContentLength") or 0)
    stored_type = str(head.get("ContentType") or item.get("contentType")).lower()
    if not 0 < size <= rules.MAX_BYTES or stored_type != item.get("contentType"):
        app.media.delete(str(key))
        ctx.store.delete(ctx.pk, str(item["sk"]))
        raise bad_request(rules.UNUSABLE)
    update = Update(ctx.pk, str(item["sk"]), sets={"status": "ready", "bytes": size, "updatedAt": ctx.at()}).bump()
    update.equals("status", "uploading").equals("version", int(item.get("version") or 1))
    update.equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed as e:
        again = _sound(ctx, sound_id)
        if again is None:
            raise not_found(rules.NO_SOUND) from e
        if again.get("status") == "ready":
            return ok(rules.public_sound(again, _url(ctx)))
        raise conflict(rules.SOUND_CHANGED) from e
    return ok(rules.public_sound(done, _url(ctx)))


def sound_update(app: App, req: Request) -> Response:
    """``{version, name?, recordedRpm?, like?}`` → the sound (409 when it changed meanwhile)."""
    ctx = core._ctx(app, req)
    sound_id = _param_id(req, "soundId", rules.NO_SOUND)
    version, sets = rules.sound_patch(validate.obj(req.json()))
    item = _sound(ctx, sound_id)
    if item is None:
        raise not_found(rules.NO_SOUND)
    if int(item.get("version") or 1) != version:
        raise conflict(rules.SOUND_CHANGED)
    if not sets:
        return ok(rules.public_sound(item, _url(ctx)))
    update = Update(ctx.pk, str(item["sk"]), sets={**sets, "updatedAt": ctx.at()}).bump()
    update.equals("version", version).equals("userId", ctx.user_id)
    try:
        done = update.run(ctx.store)
    except db.ConditionFailed as e:
        if _sound(ctx, sound_id) is None:
            raise not_found(rules.NO_SOUND) from e
        raise conflict(rules.SOUND_CHANGED) from e
    return ok(rules.public_sound(done, _url(ctx)))


def sound_delete(app: App, req: Request) -> Response:
    """204 whether or not it was still there; its file goes too. Vehicles and presets that named it play their
    built-in ``sound`` instead (the synth's fallback)."""
    ctx = core._ctx(app, req)
    item = _sound(ctx, _param_id(req, "soundId", rules.NO_SOUND))
    if item is not None:
        ctx.store.delete(ctx.pk, str(item["sk"]))
        _drop_file(ctx, item)
    return no_content()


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
    """``{version, hiddenSounds, hiddenPresets}`` → the same with the new version (409 when it changed meanwhile)."""
    ctx = core._ctx(app, req)
    version, hidden_sounds, hidden_presets = rules.library_body(validate.obj(req.json()))
    current = _library(ctx)
    if int((current or {}).get("version") or 0) != version:
        raise conflict(rules.LIBRARY_CHANGED)
    try:
        if current is None:
            item = rules.new_library(ctx, hidden_sounds, hidden_presets)
            ctx.store.put(item, if_absent=True)
            saved: Item = item
        else:
            sets = {"hiddenSounds": hidden_sounds, "hiddenPresets": hidden_presets, "updatedAt": ctx.at()}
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
    route("PATCH", W + "/engine-sounds/{soundId}", sound_update),
    route("DELETE", W + "/engine-sounds/{soundId}", sound_delete),
    route("POST", W + "/engine-presets", preset_create),
    route("PATCH", W + "/engine-presets/{presetId}", preset_update),
    route("DELETE", W + "/engine-presets/{presetId}", preset_delete),
    route("PUT", W + "/engine-library", library_save),
]
