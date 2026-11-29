"""Engine sounds for a vehicle (docs/CONTRACTS.md §45.54): the rules, the stored items and what the web sees.

A car's ``voice.engine`` names a built-in engine sound (``catalog.ENGINE_SOUNDS``, the same ids as
``web/src/stories/engine/engineSounds.json``), optionally one of the owner's own sound files, and its idle RPM, top
RPM (redline) and pitch. Three new item types, new fields only:

* ``ENGSND#{soundId}`` (``ws_engine_sound``): an own sound file at ``ws/{u}/{w}/engine-sounds/{soundId}.{ext}``,
  ``uploading`` until the file is checked, then ``ready``. At most 30, each at most 15 MB.
* ``ENGPRE#{presetId}`` (``ws_engine_preset``): an own rev preset. At most 50.
* ``ENGLIB`` (``ws_engine_library``, one item): the built-in sounds and presets the owner removed ("deleting" a
  built-in hides it; "Bring back" shows it again).

Pure: the routes are in ``routes/engine_sounds.py``.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping
from typing import Any, Final, Protocol

from .. import validate
from ..errors import bad_request, too_large
from ..ids import is_ulid
from . import catalog
from . import types as ws

Item = dict[str, Any]

# engineSounds.json ``limits`` (the test checks them against the JSON)
IDLE_MIN: Final = 0
IDLE_MAX: Final = 3000
REDLINE_MIN: Final = 1500
REDLINE_MAX: Final = 20000
GAP_MIN: Final = 1000
PITCH_MIN: Final = 0.5
PITCH_MAX: Final = 2.0
MAX_OWN_SOUNDS: Final = 30
MAX_PRESETS: Final = 50
MAX_BYTES: Final = 15 * 1024 * 1024
NAME_MAX: Final = 40
RECORDED_MIN: Final = 300
RECORDED_MAX: Final = 20000
RECORDED_DEFAULT: Final = 1000
LIKE_DEFAULT: Final = "v8_cross"
UPLOAD_SECONDS: Final = 15 * 60
URL_SECONDS: Final = 60 * 60
UPLOAD_GRACE_SECONDS: Final = 60 * 60  # an upload never completed is let go after an hour

SOUND_TYPES: Final = {
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/ogg": "ogg",
    "audio/webm": "webm",
    "audio/flac": "flac",
}
ENGINE_KEYS: Final = ("sound", "ownSoundId", "idleRpm", "redlineRpm", "pitch", "presetId")
PRESET_FIELDS: Final = ("name", "sound", "ownSoundId", "idleRpm", "redlineRpm", "pitch")

TOO_BIG: Final = "That sound file is too big. Pick one under 15 MB."
WRONG_TYPE: Final = "Pick an MP3, WAV, M4A, AAC, OGG, WebM or FLAC sound."
UNUSABLE: Final = "That sound could not be used. Pick an MP3, WAV, M4A, AAC, OGG, WebM or FLAC sound under 15 MB."
UNFINISHED: Final = "The sound did not finish sending. Try again."
TOO_MANY_SOUNDS: Final = "You have 30 sounds. Delete one first."
TOO_MANY_PRESETS: Final = "You have 50 presets. Delete one first."
GAP: Final = "The redline must be at least 1,000 RPM above idle."
NO_SOUND: Final = "That sound is gone."
NO_PRESET: Final = "That preset is gone."
OWN_GONE: Final = "That sound is gone. Pick another."
SOUND_CHANGED: Final = "This sound changed on another screen. Reload and try again."
PRESET_CHANGED: Final = "This preset changed on another screen. Reload and try again."
LIBRARY_CHANGED: Final = "Your engine sounds changed on another screen. Reload and try again."
ONLY_VEHICLE: Final = "Only a vehicle has an engine."
NO_NAME: Final = "Give it a name."
NAME_LONG: Final = "Keep the name to 40 letters or fewer."
PICK_ENGINE: Final = "Pick an engine sound."
IDLE_RANGE: Final = "Idle RPM must be between 0 and 3,000."
REDLINE_RANGE: Final = "Redline RPM must be between 1,500 and 20,000."
PITCH_RANGE: Final = "Pitch must be between 0.5 and 2."
RECORDED_RANGE: Final = "Recorded RPM must be between 300 and 20,000."


class EngineCtx(Protocol):
    @property
    def user_id(self) -> str: ...

    @property
    def ws_id(self) -> str: ...

    @property
    def pk(self) -> str: ...

    def at(self) -> str: ...


def sound_sk(sound_id: str) -> str:
    return f"{ws.ENGINE_SOUND_SK}{sound_id}"


def preset_sk(preset_id: str) -> str:
    return f"{ws.ENGINE_PRESET_SK}{preset_id}"


def sounds_prefix(user_id: str, workspace_id: str) -> str:
    """``ws/{userId}/{workspaceId}/engine-sounds/``: every own engine sound file, nothing else."""
    return f"{ws.s3_prefix(user_id, workspace_id)}engine-sounds/"


def sound_key(user_id: str, workspace_id: str, sound_id: str, content_type: str) -> str:
    return f"{sounds_prefix(user_id, workspace_id)}{sound_id}.{SOUND_TYPES[content_type]}"


# --- checks ----------------------------------------------------------------------------------------------------


def _int(value: Any, field: str, lo: int, hi: int, message: str) -> int:
    number = validate.whole_number(value)
    if number is None or not lo <= number <= hi:
        raise bad_request(message, field)
    return number


def _pitch(value: Any, field: str) -> float | int:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise bad_request(PITCH_RANGE, field)
    if not PITCH_MIN <= value <= PITCH_MAX:
        raise bad_request(PITCH_RANGE, field)
    return value


def name(value: Any, field: str = "name") -> str:
    if not isinstance(value, str) or not value.strip():
        raise bad_request(NO_NAME, field)
    text = " ".join(value.split())
    if len(text) > NAME_MAX:
        raise bad_request(NAME_LONG, field)
    return text


def sound_id(value: Any, field: str) -> str:
    if value not in catalog.ENGINE_SOUNDS:
        raise bad_request(PICK_ENGINE, field)
    return str(value)


def own_sound_id(value: Any, field: str) -> str:
    if not isinstance(value, str) or not is_ulid(value):
        raise bad_request(OWN_GONE, field)
    return value


def recorded_rpm(value: Any, field: str = "recordedRpm") -> int:
    return _int(value, field, RECORDED_MIN, RECORDED_MAX, RECORDED_RANGE)


def rev(body: Mapping[str, Any], field: str) -> Item:
    """``{sound, ownSoundId?, idleRpm, redlineRpm, pitch}`` checked (the shared part of an engine and a preset)."""
    out: Item = {"sound": sound_id(body.get("sound"), f"{field}sound")}
    if body.get("ownSoundId") is not None:
        out["ownSoundId"] = own_sound_id(body.get("ownSoundId"), f"{field}ownSoundId")
    idle = _int(body.get("idleRpm"), f"{field}idleRpm", IDLE_MIN, IDLE_MAX, IDLE_RANGE)
    redline = _int(body.get("redlineRpm"), f"{field}redlineRpm", REDLINE_MIN, REDLINE_MAX, REDLINE_RANGE)
    if redline < idle + GAP_MIN:
        raise bad_request(GAP, f"{field}redlineRpm")
    out.update(idleRpm=idle, redlineRpm=redline, pitch=_pitch(body.get("pitch"), f"{field}pitch"))
    return out


def engine(value: Any) -> Item:
    """A vehicle's ``voice.engine`` (VehicleEngine), checked and kept as given; an unknown key is a 400."""
    body = validate.obj(value, "voice.engine")
    validate.only_keys(body, ENGINE_KEYS)
    out = rev(body, "voice.engine.")
    preset = body.get("presetId")
    if preset is not None:
        if not isinstance(preset, str) or not (preset in catalog.ENGINE_PRESETS or is_ulid(preset)):
            raise bad_request("voice.engine.presetId must be a preset id.", "voice.engine.presetId")
        out["presetId"] = preset
    return out


def upload_body(body: Mapping[str, Any]) -> tuple[str, int, str, int, str]:
    """``{filename, contentType, size, name, recordedRpm?, like?}`` → (type, size, name, recordedRpm, like)."""
    validate.only_keys(body, {"filename", "contentType", "size", "name", "recordedRpm", "like"})
    validate.required_string(body, "filename", max_len=255)
    content_type = str(body.get("contentType") or "").lower()
    if content_type not in SOUND_TYPES:
        raise bad_request(WRONG_TYPE, "contentType")
    size = validate.whole_number(body.get("size"))
    if size is not None and size > MAX_BYTES:
        raise too_large(TOO_BIG)
    if size is None or size < 1:
        raise bad_request(UNUSABLE, "size")
    recorded = RECORDED_DEFAULT if body.get("recordedRpm") is None else recorded_rpm(body.get("recordedRpm"))
    like = LIKE_DEFAULT if body.get("like") is None else sound_id(body.get("like"), "like")
    return content_type, size, name(body.get("name")), recorded, like


def sound_patch(body: Mapping[str, Any]) -> tuple[int, Item]:
    """``{version, name?, recordedRpm?, like?}`` → (version, the sets)."""
    validate.only_keys(body, {"version", "name", "recordedRpm", "like"})
    version = validate.integer(body.get("version"), "version", lo=1, hi=10**9)
    sets: Item = {}
    if body.get("name") is not None:
        sets["name"] = name(body.get("name"))
    if body.get("recordedRpm") is not None:
        sets["recordedRpm"] = recorded_rpm(body.get("recordedRpm"))
    if body.get("like") is not None:
        sets["like"] = sound_id(body.get("like"), "like")
    return version, sets


def preset_body(body: Mapping[str, Any]) -> Item:
    """A new preset: ``{name, sound, ownSoundId?, idleRpm, redlineRpm, pitch}`` checked."""
    validate.only_keys(body, PRESET_FIELDS)
    return {"name": name(body.get("name")), **rev(body, "")}


def preset_patch(body: Mapping[str, Any], current: Mapping[str, Any]) -> tuple[int, Item, bool]:
    """``{version, ...}`` merged over the stored preset and checked whole → (version, the fields, drop ownSoundId).
    ``ownSoundId: null`` removes it."""
    validate.only_keys(body, {"version", *PRESET_FIELDS})
    version = validate.integer(body.get("version"), "version", lo=1, hi=10**9)
    merged: Item = {k: current.get(k) for k in PRESET_FIELDS}
    drop = "ownSoundId" in body and body.get("ownSoundId") is None
    merged.update({k: v for k, v in body.items() if k != "version" and v is not None})
    if drop:
        merged["ownSoundId"] = None
    fields = {"name": name(merged.get("name")), **rev(merged, "")}
    return version, fields, drop and current.get("ownSoundId") is not None


def library_body(body: Mapping[str, Any]) -> tuple[int, list[str], list[str]]:
    """``{version, hiddenSounds, hiddenPresets}`` → (version, the two lists, deduplicated, in catalogue order)."""
    validate.only_keys(body, {"version", "hiddenSounds", "hiddenPresets"})
    version = validate.integer(body.get("version"), "version", lo=0, hi=10**9)
    return (
        version,
        _known(body.get("hiddenSounds"), "hiddenSounds", catalog.ENGINE_SOUNDS),
        _known(body.get("hiddenPresets"), "hiddenPresets", catalog.ENGINE_PRESETS),
    )


def _known(value: Any, field: str, options: tuple[str, ...]) -> list[str]:
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise bad_request(f"{field} must be a list.", field)
    if any(v not in options for v in value):
        raise bad_request(f"{field} names one that is not built in.", field)
    wanted = set(value)
    return [o for o in options if o in wanted]


# --- stored items ----------------------------------------------------------------------------------------------


def _base(ctx: EngineCtx, sk: str, kind: str) -> Item:
    return {"pk": ctx.pk, "sk": sk, "type": kind, "userId": ctx.user_id, "workspaceId": ctx.ws_id}


def new_sound(
    ctx: EngineCtx, *, new_id: str, content_type: str, size: int, label: str, recorded: int, like: str
) -> Item:
    at = ctx.at()
    return {
        **_base(ctx, sound_sk(new_id), ws.TYPE_ENGINE_SOUND),
        "soundId": new_id,
        "name": label,
        "recordedRpm": recorded,
        "like": like,
        "key": sound_key(ctx.user_id, ctx.ws_id, new_id, content_type),
        "contentType": content_type,
        "bytes": size,
        "status": "uploading",
        "version": 1,
        "createdAt": at,
        "updatedAt": at,
    }


def new_preset(ctx: EngineCtx, *, new_id: str, fields: Mapping[str, Any]) -> Item:
    at = ctx.at()
    return {
        **_base(ctx, preset_sk(new_id), ws.TYPE_ENGINE_PRESET),
        "presetId": new_id,
        **fields,
        "version": 1,
        "createdAt": at,
        "updatedAt": at,
    }


def new_library(ctx: EngineCtx, hidden_sounds: list[str], hidden_presets: list[str]) -> Item:
    return {
        **_base(ctx, ws.ENGINE_LIBRARY_SK, ws.TYPE_ENGINE_LIBRARY),
        "hiddenSounds": hidden_sounds,
        "hiddenPresets": hidden_presets,
        "version": 1,
        "updatedAt": ctx.at(),
    }


# --- what the web sees -----------------------------------------------------------------------------------------

SOUND_PUBLIC: Final = (
    "soundId",
    "name",
    "recordedRpm",
    "like",
    "contentType",
    "bytes",
    "status",
    "version",
    "createdAt",
    "updatedAt",
)
PRESET_PUBLIC: Final = ("presetId", *PRESET_FIELDS, "version", "createdAt", "updatedAt")


def public_sound(item: Mapping[str, Any], presign: Callable[[str], str]) -> Item:
    """OwnEngineSound; a ready one has ``url`` (a GET for an hour). The key never leaves the API."""
    out = {k: item.get(k) for k in SOUND_PUBLIC}
    if item.get("status") == "ready" and isinstance(item.get("key"), str):
        out["url"] = presign(str(item["key"]))
    return out


def public_preset(item: Mapping[str, Any]) -> Item:
    return {k: item[k] for k in PRESET_PUBLIC if item.get(k) is not None}


def public_library(item: Mapping[str, Any] | None) -> Item:
    item = item or {}
    return {
        "hiddenSounds": [s for s in item.get("hiddenSounds") or [] if s in catalog.ENGINE_SOUNDS],
        "hiddenPresets": [p for p in item.get("hiddenPresets") or [] if p in catalog.ENGINE_PRESETS],
        "version": int(item.get("version") or 0),
    }
