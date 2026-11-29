"""Engine sounds for a vehicle (docs/CONTRACTS.md §45.54): the rules, the stored items and what the web sees.

A car's ``voice.engine`` names a built-in engine sound (``catalog.ENGINE_SOUNDS``, the same ids as
``web/src/stories/engine/engineSounds.json``), optionally one of the owner's own sound files, and its idle RPM, top
RPM (redline) and pitch. Three new item types, new fields only:

* ``ENGSND#{soundId}`` (``ws_engine_sound``): an own sound file at ``ws/{u}/{w}/engine-sounds/{soundId}.{ext}``,
  ``uploading`` until the file is checked, then ``ready``. At most 30, each at most 500 MB.
  Round 2 (owner request 2026-11-29) adds, new fields only: ``source`` (audio or video), the optional rev hint
  ``hintFromRpm``/``hintToRpm`` and ``check`` (the agent task ``engine_sound_check``: ``checking`` → ``ready`` with
  steady RPM bands at ``ws/{u}/{w}/engine-sounds/{soundId}/band-{k}.wav``, or a ``problem``). A video is not kept: the
  check takes its sound track to ``…/{soundId}/sound.m4a`` and the item's ``key``/``contentType``/``bytes`` follow it;
  the API deletes the video only once that item write went through (a video with no sound is deleted then too, and
  is not checked again).
* ``ENGPRE#{presetId}`` (``ws_engine_preset``): an own rev preset. At most 50.
* ``ENGLIB`` (``ws_engine_library``, one item): the built-in sounds and presets the owner removed ("deleting" a
  built-in hides it; "Bring back" shows it again).

Round 3 (§45.56, owner request 2026-11-29), new fields only: ``ENGLIB`` gains ``ownFor`` (slot → own soundId: the
owner's file plays instead of that built-in) and ``names`` (slot → the owner's name for it); a slot is
``"engine:{EngineSoundId}"`` or ``"sfx:{SfxId}"``. ``ENGSND#`` gains ``kind`` (``engine``, the default when missing,
or ``sfx``): an sfx sound's check keeps one trimmed ``…/{soundId}/sfx.wav`` (at most 8 s) instead of RPM bands. A
vehicle's ``voice.engine`` gains the optional ``gearbox`` (``ratios``, ``finalDrive``, ``tyreM``, ``shiftRpm``).

Pure: the routes are in ``routes/engine_sounds.py``.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping
from datetime import datetime, timedelta
from itertools import pairwise
from typing import Any, Final, Protocol

from .. import validate
from ..clock import iso, parse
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
MAX_BYTES: Final = 500 * 1024 * 1024  # a long phone WAV is well over 15 MB
MAX_VIDEO_BYTES: Final = 500 * 1024 * 1024  # 524288000: only its sound track is kept
HINT_MIN: Final = 0
HINT_MAX: Final = 20000
MAX_BANDS: Final = 6
CHECK_KIND: Final = "engine_sound_check"
CHECK_TOO_LONG: Final = timedelta(minutes=15)
CHECK_START_GRACE: Final = timedelta(seconds=60)  # the item claims its task id a moment before the task is written
PROBLEMS: Final = ("too_short", "too_quiet", "clipped", "too_windy", "not_engine", "no_audio", "unreadable")
NAME_MAX: Final = 40
RECORDED_MIN: Final = 300
RECORDED_MAX: Final = 20000
RECORDED_DEFAULT: Final = 1000
LIKE_DEFAULT: Final = "v8_cross"
UPLOAD_SECONDS: Final = 15 * 60
URL_SECONDS: Final = 60 * 60
UPLOAD_GRACE_SECONDS: Final = 60 * 60  # an upload never completed is let go after an hour
KINDS: Final = ("engine", "sfx")  # an ENGSND# with no ``kind`` is an engine
SFX_MAX_SECONDS: Final = 8.0
SFX_FILE: Final = "sfx.wav"
SFX_PROBLEMS: Final = ("too_short", "too_quiet", "no_audio", "unreadable")
ENGINE_SLOT: Final = "engine:"
SFX_SLOT: Final = "sfx:"
GEARS_MAX: Final = 10
RATIO_MIN: Final = 0.3
RATIO_MAX: Final = 6.0
FINAL_MIN: Final = 1.0
FINAL_MAX: Final = 12.0
TYRE_MIN: Final = 1.2
TYRE_MAX: Final = 3.0
SHIFT_MIN: Final = 1000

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
VIDEO_TYPES: Final = {
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/x-m4v": "m4v",
    "video/webm": "webm",
    "video/x-matroska": "mkv",
}
FILE_TYPES: Final = {**SOUND_TYPES, **VIDEO_TYPES}
# engineSounds.json ``sounds[].label`` (the test checks them): the engine type in words, ``typeWords`` on each sound
ENGINE_LABELS: Final = {
    "i3": "3-cylinder",
    "i4": "4-cylinder",
    "i5": "5-cylinder",
    "i6": "Inline 6",
    "v6": "V6",
    "v8_cross": "V8 muscle",
    "v8_super": "V8 supercharged",
    "v8_flat": "V8 racing",
    "v10": "V10",
    "v12": "V12",
    "w12": "W12",
    "w16": "W16",
    "flat4": "Flat 4 (boxer)",
    "flat6": "Flat 6 (boxer)",
    "rotary": "Rotary",
    "single": "1-cylinder bike",
    "vtwin": "V-twin bike",
    "i4_bike": "4-cylinder bike",
    "diesel": "Diesel",
    "electric": "Electric",
}
HINT_FIELDS: Final = ("hintFromRpm", "hintToRpm")
ENGINE_KEYS: Final = ("sound", "ownSoundId", "idleRpm", "redlineRpm", "pitch", "presetId", "gearbox")
GEARBOX_KEYS: Final = ("ratios", "finalDrive", "tyreM", "shiftRpm")
PRESET_FIELDS: Final = ("name", "sound", "ownSoundId", "idleRpm", "redlineRpm", "pitch")

TOO_BIG: Final = "That file is too big. Pick one under 500 MB."
TOO_BIG_VIDEO: Final = "That file is too big. Pick one under 500 MB."
WRONG_TYPE: Final = "Pick a sound or video file: MP3, WAV, M4A, AAC, OGG, FLAC, MP4, MOV, MKV or WebM."
UNUSABLE: Final = "That file could not be used. Pick a sound or video under 500 MB."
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
HINT_BOTH: Final = "Fill in both RPMs, or neither."
HINT_RANGE: Final = "RPM must be between 0 and 20,000."
HINT_ORDER: Final = "The second RPM must be higher than the first."
STILL_CHECKING: Final = "Still checking this sound. Try again in a moment."
NO_AUDIO_AGAIN: Final = "That video has no sound. Delete it and add another one."
PICK_KIND: Final = "kind must be engine or sfx."
BAD_SLOT: Final = "That is not a built-in sound."
WRONG_KIND_ENGINE: Final = "Pick an engine recording for an engine sound."
WRONG_KIND_SFX: Final = "Pick a sound effect file for this sound."
NOT_AN_ENGINE: Final = "That sound is an effect, not an engine. Pick an engine recording."
RATIOS_RANGE: Final = "Gear ratios: 1 to 10 numbers from 0.3 to 6, each smaller than the one before."
FINAL_RANGE: Final = "Final drive must be between 1 and 12."
TYRE_RANGE: Final = "Wheel size must be between 1.2 and 3 m."


def shift_range(redline: int) -> str:
    """The Shift at problem, in the web's words (checkGearbox in web/src/stories/engine/engineSounds.ts)."""
    return f"Shift at must be a whole number from {SHIFT_MIN:,} RPM to the redline ({redline:,} RPM)."


PROBLEM_WORDS: Final = {
    "too_short": "Too short. Use 10 seconds or more.",
    "too_quiet": "Too quiet. Record closer to the engine.",
    "clipped": "Too loud: it crackles. Record a bit further away.",
    "too_windy": "Too much wind. Record out of the wind.",
    "not_engine": "We can't hear an engine clearly. Record close to it, with no talking or music.",
    "no_audio": "That video has no sound.",
    "unreadable": "That file could not be read. Try another one.",
}
SFX_PROBLEM_WORDS: Final = {**PROBLEM_WORDS, "too_short": "Too short. Pick a sound you can hear."}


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
    return f"{sounds_prefix(user_id, workspace_id)}{sound_id}.{FILE_TYPES[content_type]}"


def bands_prefix(user_id: str, workspace_id: str, sound_id: str) -> str:
    """``ws/{u}/{w}/engine-sounds/{soundId}/``: the check's band files and a video's sound track."""
    return f"{sounds_prefix(user_id, workspace_id)}{sound_id}/"


def is_video(content_type: Any) -> bool:
    return content_type in VIDEO_TYPES


def max_bytes(content_type: Any) -> int:
    return MAX_VIDEO_BYTES if is_video(content_type) else MAX_BYTES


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
    if body.get("gearbox") is not None:
        out["gearbox"] = gearbox(body.get("gearbox"), int(out["redlineRpm"]))
    return out


def _real(value: Any, field: str, lo: float, hi: float, message: str) -> float | int:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        raise bad_request(message, field)
    if not lo <= value <= hi:
        raise bad_request(message, field)
    return value


def gearbox(value: Any, redline: int) -> Item:
    """``voice.engine.gearbox`` (§45.56): every key optional (missing = the engine family's default). ``ratios`` 1..10
    numbers 0.3..6, strictly decreasing; ``finalDrive`` 1..12; ``tyreM`` (the wheel's circumference) 1.2..3.0 m;
    ``shiftRpm`` a whole number 1,000..the redline. Kept as given."""
    body = validate.obj(value, "voice.engine.gearbox")
    validate.only_keys(body, GEARBOX_KEYS)
    out: Item = {}
    ratios = body.get("ratios")
    if ratios is not None:
        field = "voice.engine.gearbox.ratios"
        if not isinstance(ratios, list) or not 1 <= len(ratios) <= GEARS_MAX:
            raise bad_request(RATIOS_RANGE, field)
        checked = [_real(r, field, RATIO_MIN, RATIO_MAX, RATIOS_RANGE) for r in ratios]
        if any(b >= a for a, b in pairwise(checked)):
            raise bad_request(RATIOS_RANGE, field)
        out["ratios"] = checked
    if body.get("finalDrive") is not None:
        out["finalDrive"] = _real(
            body.get("finalDrive"), "voice.engine.gearbox.finalDrive", FINAL_MIN, FINAL_MAX, FINAL_RANGE
        )
    if body.get("tyreM") is not None:
        out["tyreM"] = _real(body.get("tyreM"), "voice.engine.gearbox.tyreM", TYRE_MIN, TYRE_MAX, TYRE_RANGE)
    if body.get("shiftRpm") is not None:
        out["shiftRpm"] = _int(
            body.get("shiftRpm"), "voice.engine.gearbox.shiftRpm", SHIFT_MIN, redline, shift_range(redline)
        )
    return out


def hints(body: Mapping[str, Any]) -> Item | None:
    """``hintFromRpm``/``hintToRpm`` ("It revs from … to … RPM"): both or neither, 0..20,000, to above from.
    None when neither is given (or both are null: on a PATCH that clears them), else ``{hintFromRpm, hintToRpm}``."""
    low, high = body.get("hintFromRpm"), body.get("hintToRpm")
    if low is None and high is None:
        return None
    if low is None or high is None:
        raise bad_request(HINT_BOTH, "hintFromRpm" if low is None else "hintToRpm")
    low_rpm = _int(low, "hintFromRpm", HINT_MIN, HINT_MAX, HINT_RANGE)
    high_rpm = _int(high, "hintToRpm", HINT_MIN, HINT_MAX, HINT_RANGE)
    if high_rpm <= low_rpm:
        raise bad_request(HINT_ORDER, "hintToRpm")
    return {"hintFromRpm": low_rpm, "hintToRpm": high_rpm}


def upload_body(body: Mapping[str, Any]) -> tuple[str, int, str, int, str]:
    """``{filename, contentType, size, name, recordedRpm?, like?, hintFromRpm?, hintToRpm?}`` → (type, size, name,
    recordedRpm, like); the hints are read with ``hints``. A sound or a video is at most 500 MB."""
    validate.only_keys(body, {"filename", "contentType", "size", "name", "recordedRpm", "like", "kind", *HINT_FIELDS})
    validate.required_string(body, "filename", max_len=255)
    content_type = str(body.get("contentType") or "").lower()
    if content_type not in FILE_TYPES:
        raise bad_request(WRONG_TYPE, "contentType")
    size = validate.whole_number(body.get("size"))
    if size is not None and size > max_bytes(content_type):
        raise too_large(TOO_BIG_VIDEO if is_video(content_type) else TOO_BIG)
    if size is None or size < 1:
        raise bad_request(UNUSABLE, "size")
    recorded = RECORDED_DEFAULT if body.get("recordedRpm") is None else recorded_rpm(body.get("recordedRpm"))
    like = LIKE_DEFAULT if body.get("like") is None else sound_id(body.get("like"), "like")
    return content_type, size, name(body.get("name")), recorded, like


def kind_of(body: Mapping[str, Any]) -> str:
    """An upload's ``kind`` (§45.56): ``engine`` (the default) or ``sfx``."""
    value = body.get("kind")
    if value is None:
        return "engine"
    if value not in KINDS:
        raise bad_request(PICK_KIND, "kind")
    return str(value)


def sound_kind(item: Mapping[str, Any]) -> str:
    """A stored sound's kind: an item from before round 3 (no ``kind``) is an engine."""
    return "sfx" if item.get("kind") == "sfx" else "engine"


def sound_patch(body: Mapping[str, Any]) -> tuple[int, Item, bool]:
    """``{version, name?, recordedRpm?, like?, hintFromRpm?, hintToRpm?}`` → (version, the sets, drop the hints).
    Both hints null removes them. A change of ``like`` or the hints does not run the check again (the web asks)."""
    validate.only_keys(body, {"version", "name", "recordedRpm", "like", *HINT_FIELDS})
    version = validate.integer(body.get("version"), "version", lo=1, hi=10**9)
    sets: Item = {}
    if body.get("name") is not None:
        sets["name"] = name(body.get("name"))
    if body.get("recordedRpm") is not None:
        sets["recordedRpm"] = recorded_rpm(body.get("recordedRpm"))
    if body.get("like") is not None:
        sets["like"] = sound_id(body.get("like"), "like")
    drop = False
    if any(k in body for k in HINT_FIELDS):
        given = hints(body)
        if given is None:
            drop = True
        else:
            sets.update(given)
    return version, sets, drop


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


def library_body(
    body: Mapping[str, Any],
) -> tuple[int, list[str], list[str], dict[str, str] | None, dict[str, str] | None]:
    """``{version, hiddenSounds, hiddenPresets, ownFor?, names?}`` → (version, the two lists, deduplicated, in
    catalogue order, ownFor, names). ``ownFor``/``names`` left out (None) keep what is stored; given, they replace it
    (``{}`` clears). The route checks ``ownFor``'s sounds (this workspace's, the slot's kind)."""
    validate.only_keys(body, {"version", "hiddenSounds", "hiddenPresets", "ownFor", "names"})
    version = validate.integer(body.get("version"), "version", lo=0, hi=10**9)
    own_for = None if body.get("ownFor") is None else _own_for(body.get("ownFor"))
    names = None if body.get("names") is None else _names(body.get("names"))
    return (
        version,
        _known(body.get("hiddenSounds"), "hiddenSounds", catalog.ENGINE_SOUNDS),
        _known(body.get("hiddenPresets"), "hiddenPresets", catalog.ENGINE_PRESETS),
        own_for,
        names,
    )


def slot_kind(slot: Any) -> str | None:
    """``"engine:{id}"`` (the 20 engines) → ``engine``, ``"sfx:{id}"`` (every catalogue effect) → ``sfx``, else None."""
    if not isinstance(slot, str):
        return None
    if slot.startswith(ENGINE_SLOT) and slot[len(ENGINE_SLOT) :] in catalog.ENGINE_SOUNDS:
        return "engine"
    if slot.startswith(SFX_SLOT) and slot[len(SFX_SLOT) :] in catalog.SFX:
        return "sfx"
    return None


def _slot_map(value: Any, field: str) -> Mapping[str, Any]:
    if not isinstance(value, Mapping):
        raise bad_request(f"{field} must be an object.", field)
    for slot in value:
        if slot_kind(slot) is None:
            raise bad_request(BAD_SLOT, f"{field}.{slot}")
    return value


def _own_for(value: Any) -> dict[str, str]:
    raw = _slot_map(value, "ownFor")
    out: dict[str, str] = {}
    for slot, sound in raw.items():
        out[str(slot)] = own_sound_id(sound, f"ownFor.{slot}")
    return out


def _names(value: Any) -> dict[str, str]:
    raw = _slot_map(value, "names")
    return {str(slot): name(label, f"names.{slot}") for slot, label in raw.items()}


def own_for_problem(own_for: Mapping[str, str], sounds: Mapping[str, Mapping[str, Any]]) -> tuple[str, str] | None:
    """(message, field) when a slot names a sound this workspace does not have, or one of the other kind."""
    for slot, sound in own_for.items():
        found = sounds.get(sound)
        if found is None:
            return OWN_GONE, f"ownFor.{slot}"
        if sound_kind(found) != slot_kind(slot):
            return (WRONG_KIND_ENGINE if slot_kind(slot) == "engine" else WRONG_KIND_SFX), f"ownFor.{slot}"
    return None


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
    ctx: EngineCtx,
    *,
    new_id: str,
    content_type: str,
    size: int,
    label: str,
    recorded: int,
    like: str,
    hint: Mapping[str, Any] | None = None,
    kind: str = "engine",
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
        "source": "video" if is_video(content_type) else "audio",
        "kind": kind,
        **(dict(hint) if hint else {}),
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


def new_library(
    ctx: EngineCtx,
    hidden_sounds: list[str],
    hidden_presets: list[str],
    own_for: Mapping[str, str] | None = None,
    names: Mapping[str, str] | None = None,
) -> Item:
    return {
        **_base(ctx, ws.ENGINE_LIBRARY_SK, ws.TYPE_ENGINE_LIBRARY),
        "hiddenSounds": hidden_sounds,
        "hiddenPresets": hidden_presets,
        **({"ownFor": dict(own_for)} if own_for else {}),
        **({"names": dict(names)} if names else {}),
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
    "source",
    "hintFromRpm",
    "hintToRpm",
    "status",
    "version",
    "createdAt",
    "updatedAt",
)
PRESET_PUBLIC: Final = ("presetId", *PRESET_FIELDS, "version", "createdAt", "updatedAt")


def public_sound(item: Mapping[str, Any], presign: Callable[[str], str]) -> Item:
    """OwnEngineSound; a ready one has ``url`` (a GET for an hour; never for a video, which is not kept) and, once
    checked, ``check`` with each band's ``url``. The keys never leave the API. Absent optional fields stay out.
    ``kind`` is always given (``engine`` when stored without one); an sfx sound's ``url`` is its checked ``sfx.wav``
    (none until the check is ready)."""
    out = {k: item.get(k) for k in SOUND_PUBLIC if k not in OPTIONAL_PUBLIC or item.get(k) is not None}
    kind = sound_kind(item)
    out["kind"] = kind
    if kind == "sfx":
        check_item = item.get("check")
        if isinstance(check_item, Mapping) and check_item.get("status") == "ready" and check_item.get("sfxKey"):
            out["url"] = presign(str(check_item["sfxKey"]))
    elif item.get("status") == "ready" and isinstance(item.get("key"), str) and not is_video(item.get("contentType")):
        out["url"] = presign(str(item["key"]))
    out["typeWords"] = ENGINE_LABELS.get(str(item.get("like")), ENGINE_LABELS[LIKE_DEFAULT])
    check = public_check(item.get("check"), presign, kind)
    if check is not None:
        out["check"] = check
    return out


OPTIONAL_PUBLIC: Final = ("source", "hintFromRpm", "hintToRpm")


def public_check(check: Any, presign: Callable[[str], str], kind: str = "engine") -> Item | None:
    """``{status, problem?, problemWords?, bands?: {rpm, seconds, url}[], rpmMin?, rpmMax?, single?, checkedAt?}``;
    an sfx sound's ready check is ``{status, seconds, checkedAt}`` (its file is the sound's ``url``)."""
    if not isinstance(check, Mapping) or check.get("status") not in CHECK_STATUSES:
        return None
    out: Item = {"status": check["status"]}
    if check["status"] == "problem":
        problem = check.get("problem") if check.get("problem") in PROBLEMS else "unreadable"
        words = SFX_PROBLEM_WORDS if kind == "sfx" else PROBLEM_WORDS
        out.update(problem=problem, problemWords=words[str(problem)])
    if check["status"] == "ready" and kind == "sfx":
        if check.get("seconds") is not None:
            out["seconds"] = check["seconds"]
    elif check["status"] == "ready":
        out["bands"] = [
            {"rpm": int(b["rpm"]), "seconds": b["seconds"], "url": presign(str(b["key"]))}
            for b in check.get("bands") or []
            if isinstance(b, Mapping) and isinstance(b.get("key"), str)
        ]
        for k in ("rpmMin", "rpmMax", "single"):
            if check.get(k) is not None:
                out[k] = check[k]
    if check.get("checkedAt"):
        out["checkedAt"] = check["checkedAt"]
    return out


# --- the check (agent task ``engine_sound_check``: no model, no AI switch, no usage) ----------------------------

CHECK_STATUSES: Final = ("checking", "ready", "problem")


def check_input(item: Mapping[str, Any]) -> Item:
    """The task's input: ``{soundId, key, contentType, like, kind, hintFromRpm?, hintToRpm?}`` (``kind`` ``sfx``:
    keep one trimmed ``sfx.wav``, no bands)."""
    out: Item = {
        "soundId": str(item["soundId"]),
        "key": str(item["key"]),
        "contentType": str(item.get("contentType") or ""),
        "like": str(item.get("like") or LIKE_DEFAULT),
        "kind": sound_kind(item),
    }
    for k in HINT_FIELDS:
        if item.get(k) is not None:
            out[k] = int(item[k])
    return out


def checking(task_id: str, at: str) -> Item:
    """What ``check`` becomes when a check starts (claimed before the task is written)."""
    return {"status": "checking", "taskId": task_id, "startedAt": at}


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value):
        return None
    return float(value)


def bands_of(result: Mapping[str, Any], prefix: str) -> list[Item] | None:
    """The task's ``bands``, checked: 1..6 of ``{rpm, key, seconds}``, every key under the sound's own folder, sorted
    by rpm. None when they do not check (the sound is then ``unreadable``)."""
    raw = result.get("bands")
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_BANDS:
        return None
    out: list[Item] = []
    for band in raw:
        if not isinstance(band, Mapping):
            return None
        rpm = validate.whole_number(band.get("rpm"))
        seconds = _number(band.get("seconds"))
        key = band.get("key")
        if rpm is None or not 1 <= rpm <= HINT_MAX or seconds is None or seconds <= 0:
            return None
        if not isinstance(key, str) or not key.startswith(prefix) or "/" in key[len(prefix) :] or ".." in key:
            return None
        out.append({"rpm": rpm, "key": key, "seconds": round(seconds, 3)})
    out.sort(key=lambda b: int(b["rpm"]))
    return out


def sfx_of(result: Mapping[str, Any], prefix: str) -> Item | None:
    """An sfx check's ``{sfxKey, seconds}``: the key is exactly ``{prefix}sfx.wav``, 0 < seconds ≤ 8 (a hair over is
    rounding). None when it does not check (the sound is then ``unreadable``)."""
    key, seconds = result.get("sfxKey"), _number(result.get("seconds"))
    if key != f"{prefix}{SFX_FILE}" or seconds is None or not 0 < seconds <= SFX_MAX_SECONDS + 0.05:
        return None
    return {"sfxKey": key, "seconds": round(min(seconds, SFX_MAX_SECONDS), 3)}


def audio_of(result: Any, prefix: str) -> Item:
    """A video's extracted sound track (``audioKey``, ``audioContentType``, ``audioBytes``) as the item's new
    ``key``/``contentType``/``bytes``; empty when the result has none or it does not check."""
    if not isinstance(result, Mapping):
        return {}
    key, content_type = result.get("audioKey"), result.get("audioContentType")
    size = validate.whole_number(result.get("audioBytes"))
    if not isinstance(key, str) or not key.startswith(prefix) or "/" in key[len(prefix) :] or ".." in key:
        return {}
    if content_type not in SOUND_TYPES or size is None or not 0 < size <= MAX_VIDEO_BYTES:
        return {}
    return {"key": key, "contentType": content_type, "bytes": size}


def settle_check(item: Mapping[str, Any], task: Mapping[str, Any] | None, now: datetime, prefix: str) -> Item | None:
    """What a ``checking`` sound's fields become given its (already settled) task: None while it is still going.
    A dead or failed task, or a result that does not check, is ``problem: unreadable``."""
    check = item.get("check")
    if not isinstance(check, Mapping) or check.get("status") != "checking":
        return None
    at = iso(now)
    started = parse(check.get("startedAt"))
    if task is None:
        if started is not None and now - started <= CHECK_START_GRACE:
            return None
        return {"check": _problem(check, "unreadable", at)}
    status = task.get("status")
    if status == "failed":
        return {"check": _problem(check, "unreadable", at)}
    if status != "done":
        if started is not None and now - started > CHECK_TOO_LONG:
            return {"check": _problem(check, "unreadable", at)}
        return None
    found = task.get("result")
    result: Mapping[str, Any] = found if isinstance(found, Mapping) else {}
    sets: Item = audio_of(result, prefix)
    if result.get("problem") is not None:
        problem = str(result["problem"]) if result.get("problem") in PROBLEMS else "unreadable"
        if sound_kind(item) == "sfx" and problem not in SFX_PROBLEMS:
            problem = "unreadable"
        return {**sets, "check": _problem(check, problem, at)}
    if sound_kind(item) == "sfx":
        sfx = sfx_of(result, prefix)
        if sfx is None:
            return {**sets, "check": _problem(check, "unreadable", at)}
        ready: Item = {"status": "ready", "taskId": check.get("taskId"), **sfx, "checkedAt": at}
        return {**sets, "check": {k: v for k, v in ready.items() if v is not None}}
    bands = bands_of(result, prefix)
    if bands is None:
        return {**sets, "check": _problem(check, "unreadable", at)}
    rpms = [int(b["rpm"]) for b in bands]
    done: Item = {
        "status": "ready",
        "taskId": check.get("taskId"),
        "bands": bands,
        "rpmMin": min(rpms),
        "rpmMax": max(rpms),
        "single": len(bands) == 1,
        "checkedAt": at,
    }
    return {**sets, "check": {k: v for k, v in done.items() if v is not None}}


def _problem(check: Mapping[str, Any], problem: str, at: str) -> Item:
    out: Item = {"status": "problem", "problem": problem, "checkedAt": at}
    if check.get("taskId"):
        out["taskId"] = check["taskId"]
    return out


def public_preset(item: Mapping[str, Any]) -> Item:
    return {k: item[k] for k in PRESET_PUBLIC if item.get(k) is not None}


def public_library(item: Mapping[str, Any] | None, sound_ids: set[str] | None = None) -> Item:
    """``{hiddenSounds, hiddenPresets, ownFor, names, version}``; given this workspace's sound ids, a slot naming a
    sound that is gone is left out (it plays the built-in again)."""
    item = item or {}
    found_own, found_names = item.get("ownFor"), item.get("names")
    own: Mapping[str, Any] = found_own if isinstance(found_own, Mapping) else {}
    names: Mapping[str, Any] = found_names if isinstance(found_names, Mapping) else {}
    return {
        "hiddenSounds": [s for s in item.get("hiddenSounds") or [] if s in catalog.ENGINE_SOUNDS],
        "hiddenPresets": [p for p in item.get("hiddenPresets") or [] if p in catalog.ENGINE_PRESETS],
        "ownFor": {
            str(k): str(v)
            for k, v in own.items()
            if slot_kind(k) is not None and isinstance(v, str) and (sound_ids is None or v in sound_ids)
        },
        "names": {str(k): str(v) for k, v in names.items() if slot_kind(k) is not None and isinstance(v, str)},
        "version": int(item.get("version") or 0),
    }


def without_sound(item: Mapping[str, Any] | None, sound: str) -> dict[str, str] | None:
    """The library's ``ownFor`` with every slot of this sound taken out; None when no slot named it."""
    own = (item or {}).get("ownFor")
    if not isinstance(own, Mapping) or sound not in own.values():
        return None
    return {str(k): str(v) for k, v in own.items() if v != sound}
