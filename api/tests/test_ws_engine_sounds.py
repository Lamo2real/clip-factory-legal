"""Engine sounds (§45.54): a vehicle's ``voice.engine``, the owner's own sound files, own rev presets and the
built-ins they removed. Every own thing can be added, changed and deleted; a built-in is hidden and brought back.
Another owner's items are a 404, a changed item is a 409, and files stay under ``ws/{u}/{w}/engine-sounds/``.
Offline: the repo's fakes.
"""

from __future__ import annotations

import copy
import json
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.workspaces import catalog
from clipfactory_api.workspaces import engine_sounds as rules
from clipfactory_api.workspaces import types as ws
from conftest import OTHER, Call, Clock
from fakes import FakeAgentCore, FakeS3
from ws_support import BASE, caller, character_body, install, pk, prefix, seed_item

ROOT = Path(__file__).resolve().parents[2]
TABLE = json.loads((ROOT / "web/src/stories/engine/engineSounds.json").read_text())
SOUNDS = f"{BASE}/engine-sounds"
PRESETS = f"{BASE}/engine-presets"
LIBRARY = f"{BASE}/engine-library"
ENGINE: dict[str, Any] = {"sound": "flat6", "idleRpm": 950, "redlineRpm": 9000, "pitch": 1.1, "presetId": "gt3rs"}
CAR: dict[str, Any] = {
    "body": "sports", "length": 1, "height": 1, "paint": "#d8352a", "accent": "#f4f1ea", "pattern": "plain",
    "windows": "clear", "wheels": {"style": "alloy", "rim": "#c9ccd2", "size": 1},
    "lights": {"front": "round", "rear": "bar"}, "extra": "none",
    "face": {"eyes": "none", "color": "#1c1842", "mouth": "none"}, "outline": "#1c1842",
}  # fmt: skip


@pytest.fixture(autouse=True)
def wired(app: App, agentcore: FakeAgentCore, s3_client: FakeS3) -> None:
    install(app, agentcore, s3_client)


@pytest.fixture
def call(app: App) -> Call:
    return caller(app)


def _car(engine: Any = None, name: str = "Rosso") -> dict[str, Any]:
    body = {**character_body(name), "kind": "car", "expressions": ["neutral"], "look": None, "car": CAR}
    body["voice"] = {"style": "none", "pitch": 1, "noises": [], "sfx": ["engine"]}
    if engine is not None:
        body["voice"]["engine"] = engine
    return body


def _upload(call: Call, s3_client: FakeS3, *, size: int = 2048, **extra: Any) -> dict[str, Any]:
    body = {"filename": "gt3.mp3", "contentType": "audio/mpeg", "size": size, "name": "My GT3", **extra}
    status, up = call("POST", SOUNDS, body)
    assert status == 200, up
    sound = up["sound"]
    key = f"{prefix()}engine-sounds/{sound['soundId']}.mp3"
    assert up["uploadUrl"].split("?")[0].endswith(key)
    assert up["headers"] == {"Content-Type": "audio/mpeg"}
    s3_client.objects[key] = b"\0" * size
    return sound  # type: ignore[no-any-return]


def _ready(call: Call, s3_client: FakeS3, **extra: Any) -> dict[str, Any]:
    sound = _upload(call, s3_client, **extra)
    status, done = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")
    assert status == 200, done
    return done  # type: ignore[no-any-return]


# --- the catalogue -------------------------------------------------------------------------------------------


def test_the_ids_match_the_engine_table() -> None:
    assert list(catalog.ENGINE_SOUNDS) == [s["id"] for s in TABLE["sounds"]]
    assert list(catalog.ENGINE_PRESETS) == [p["id"] for p in TABLE["presets"]]
    assert {p["sound"] for p in TABLE["presets"]} <= set(catalog.ENGINE_SOUNDS)
    limits = TABLE["limits"]
    assert (limits["idleMin"], limits["idleMax"]) == (rules.IDLE_MIN, rules.IDLE_MAX)
    assert (limits["redlineMin"], limits["redlineMax"]) == (rules.REDLINE_MIN, rules.REDLINE_MAX)
    assert limits["gapMin"] == rules.GAP_MIN
    assert (limits["pitchMin"], limits["pitchMax"]) == (rules.PITCH_MIN, rules.PITCH_MAX)
    assert (limits["ownSounds"], limits["presets"]) == (rules.MAX_OWN_SOUNDS, rules.MAX_PRESETS)
    assert (limits["ownBytes"], limits["nameMax"]) == (rules.MAX_BYTES, rules.NAME_MAX)
    for preset in TABLE["presets"]:  # every built-in preset passes the API's own check
        rules.rev(preset, "")


# --- a vehicle's engine ----------------------------------------------------------------------------------------


def test_a_car_keeps_its_engine_and_an_old_car_has_none(call: Call, store: db.Store) -> None:
    status, made = call("POST", f"{BASE}/characters", _car(ENGINE))
    assert status == 201, made
    assert made["character"]["voice"]["engine"] == ENGINE
    stored = store.get(pk(), f"CHAR#{made['character']['characterId']}")
    assert stored is not None
    assert stored["voice"]["engine"] == ENGINE
    own = {**ENGINE, "ownSoundId": "01J0000000000000000000000S"}
    assert call("POST", f"{BASE}/characters", _car(own, "Own"))[0] == 201
    status, plain = call("POST", f"{BASE}/characters", _car(name="Plain"))
    assert status == 201
    assert "engine" not in plain["character"]["voice"]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"sound": "v99"}, rules.PICK_ENGINE),
        ({"idleRpm": 3050}, rules.IDLE_RANGE),
        ({"idleRpm": 900.5}, rules.IDLE_RANGE),
        ({"redlineRpm": 25000}, rules.REDLINE_RANGE),
        ({"idleRpm": 2000, "redlineRpm": 2500}, rules.GAP),
        ({"pitch": 3}, rules.PITCH_RANGE),
        ({"pitch": True}, rules.PITCH_RANGE),
        ({"ownSoundId": "not-a-ulid"}, rules.OWN_GONE),
        ({"presetId": "nope"}, "voice.engine.presetId must be a preset id."),
        ({"rpm": [[0, 900]]}, "Unknown field: rpm."),
    ],
)
def test_a_bad_engine_is_refused(call: Call, change: dict[str, Any], message: str) -> None:
    status, body = call("POST", f"{BASE}/characters", _car({**ENGINE, **change}))
    assert (status, body["error"]["message"]) == (400, message)


def test_only_a_vehicle_has_an_engine(call: Call) -> None:
    person = character_body("Pip")
    person["voice"] = {**person["voice"], "engine": copy.deepcopy(ENGINE)}
    status, body = call("POST", f"{BASE}/characters", person)
    assert (status, body["error"]["message"]) == (400, rules.ONLY_VEHICLE)


# --- own sounds ------------------------------------------------------------------------------------------------


def test_an_own_sound_uploads_completes_changes_and_deletes(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    sound = _upload(call, s3_client, recordedRpm=3000, like="flat6")
    assert (sound["status"], sound["recordedRpm"], sound["like"], sound["version"]) == ("uploading", 3000, "flat6", 1)
    assert "url" not in sound
    assert "key" not in sound
    status, listed = call("GET", SOUNDS)
    assert status == 200
    assert [s["soundId"] for s in listed["sounds"]] == [sound["soundId"]]
    status, done = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")
    assert status == 200
    assert (done["status"], done["version"], done["bytes"]) == ("ready", 2, 2048)
    assert "engine-sounds/" in done["url"]
    assert s3_client.presigned[-1][2] == 3600
    assert call("POST", f"{SOUNDS}/{sound['soundId']}/complete")[1]["status"] == "ready"  # again: same answer
    # Change it, on the version read; an old version is a 409.
    status, changed = call(
        "PATCH", f"{SOUNDS}/{sound['soundId']}", {"version": 2, "name": " Loud  GT3 ", "like": "v8_flat"}
    )
    assert status == 200, changed
    assert (changed["name"], changed["like"], changed["version"]) == ("Loud GT3", "v8_flat", 3)
    status, body = call("PATCH", f"{SOUNDS}/{sound['soundId']}", {"version": 2, "name": "Old"})
    assert (status, body["error"]["message"]) == (409, rules.SOUND_CHANGED)
    assert call("PATCH", f"{SOUNDS}/{sound['soundId']}", {"version": 3, "recordedRpm": 100})[0] == 400
    # Delete: the item and the file go; again is still 204.
    key = f"{prefix()}engine-sounds/{sound['soundId']}.mp3"
    assert call("DELETE", f"{SOUNDS}/{sound['soundId']}") == (204, None)
    assert key not in s3_client.objects
    assert store.get(pk(), f"ENGSND#{sound['soundId']}") is None
    assert call("DELETE", f"{SOUNDS}/{sound['soundId']}")[0] == 204
    assert call("PATCH", f"{SOUNDS}/{sound['soundId']}", {"version": 3, "name": "x"})[0] == 404


@pytest.mark.parametrize(
    ("change", "status", "message"),
    [
        ({"contentType": "video/mp4"}, 400, rules.WRONG_TYPE),
        ({"size": 15 * 1024 * 1024 + 1}, 413, rules.TOO_BIG),
        ({"size": 0}, 400, rules.UNUSABLE),
        ({"name": "  "}, 400, rules.NO_NAME),
        ({"name": "x" * 41}, 400, rules.NAME_LONG),
        ({"recordedRpm": 200}, 400, rules.RECORDED_RANGE),
        ({"like": "v99"}, 400, rules.PICK_ENGINE),
        ({"key": "ws/other"}, 400, "Unknown field: key."),
    ],
)
def test_a_bad_upload_is_refused(call: Call, change: dict[str, Any], status: int, message: str) -> None:
    body = {"filename": "a.wav", "contentType": "audio/wav", "size": 10, "name": "A", **change}
    got, answer = call("POST", SOUNDS, body)
    assert (got, answer["error"]["message"]) == (status, message)


def test_a_file_that_did_not_arrive_or_is_too_big_is_refused(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    sound = _upload(call, s3_client)
    key = f"{prefix()}engine-sounds/{sound['soundId']}.mp3"
    del s3_client.objects[key]
    status, body = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")
    assert (status, body["error"]["message"]) == (400, rules.UNFINISHED)
    s3_client.objects[key] = b"\0" * (rules.MAX_BYTES + 1)
    status, body = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")
    assert (status, body["error"]["message"]) == (400, rules.UNUSABLE)
    assert key not in s3_client.objects
    assert store.get(pk(), f"ENGSND#{sound['soundId']}") is None


def test_at_most_30_sounds_and_a_stale_upload_is_let_go(
    call: Call, s3_client: FakeS3, store: db.Store, clock: Clock
) -> None:
    first = _upload(call, s3_client)
    for _ in range(29):
        _upload(call, s3_client, size=1)
    status, body = call("POST", SOUNDS, {"filename": "a.mp3", "contentType": "audio/mpeg", "size": 1, "name": "A"})
    assert (status, body["error"]["message"]) == (409, rules.TOO_MANY_SOUNDS)
    clock.now += timedelta(hours=2)  # none was completed: all let go
    status, listed = call("GET", SOUNDS)
    assert listed["sounds"] == []
    assert store.get(pk(), f"ENGSND#{first['soundId']}") is None
    assert f"{prefix()}engine-sounds/{first['soundId']}.mp3" not in s3_client.objects
    _upload(call, s3_client)


# --- presets and the library -----------------------------------------------------------------------------------


def test_a_preset_is_made_changed_and_deleted(call: Call, s3_client: FakeS3) -> None:
    rev = {"sound": "flat6", "idleRpm": 900, "redlineRpm": 7200, "pitch": 0.95}
    status, preset = call("POST", PRESETS, {"name": "My Turbo S", **rev})
    assert status == 201, preset
    assert preset["version"] == 1
    assert "ownSoundId" not in preset
    status, body = call("POST", PRESETS, {"name": "Bad", **rev, "redlineRpm": 1500})
    assert (status, body["error"]["message"]) == (400, rules.GAP)
    status, body = call("POST", PRESETS, {"name": "Gone", **rev, "ownSoundId": "01J0000000000000000000000S"})
    assert (status, body["error"]["message"]) == (400, rules.OWN_GONE)
    own = _ready(call, s3_client)
    url = f"{PRESETS}/{preset['presetId']}"
    status, changed = call("PATCH", url, {"version": 1, "redlineRpm": 8000, "ownSoundId": own["soundId"]})
    assert status == 200, changed
    assert (changed["redlineRpm"], changed["ownSoundId"], changed["version"], changed["name"]) == (
        8000, own["soundId"], 2, "My Turbo S"
    )  # fmt: skip
    status, dropped = call("PATCH", url, {"version": 2, "ownSoundId": None})
    assert status == 200
    assert "ownSoundId" not in dropped
    assert call("PATCH", url, {"version": 2, "name": "Old"})[0] == 409
    assert call("PATCH", url, {"version": 3, "idleRpm": 7500})[0] == 400  # too close to the redline
    status, listed = call("GET", SOUNDS)
    assert [p["presetId"] for p in listed["presets"]] == [preset["presetId"]]
    assert call("DELETE", url) == (204, None)
    assert call("GET", SOUNDS)[1]["presets"] == []
    assert call("PATCH", url, {"version": 3, "name": "x"})[0] == 404


def test_at_most_50_presets(call: Call, store: db.Store) -> None:
    for n in range(50):
        seed_item(store, f"ENGPRE#01J00000000000000000{n:05d}", ws.TYPE_ENGINE_PRESET, presetId=f"01J00000000000000000{n:05d}", name="P", sound="v8_cross", idleRpm=800, redlineRpm=6500, pitch=1, version=1, createdAt="2026-11-01T00:00:00.000Z")  # fmt: skip
    rev = {"name": "One more", "sound": "v8_cross", "idleRpm": 800, "redlineRpm": 6500, "pitch": 1}
    status, body = call("POST", PRESETS, rev)
    assert (status, body["error"]["message"]) == (409, rules.TOO_MANY_PRESETS)


def test_built_ins_are_hidden_and_brought_back(call: Call) -> None:
    status, listed = call("GET", SOUNDS)
    assert (listed["hiddenSounds"], listed["hiddenPresets"], listed["version"]) == ([], [], 0)
    body = {"version": 0, "hiddenSounds": ["w16", "i3", "i3"], "hiddenPresets": ["tesla"]}
    status, saved = call("PUT", LIBRARY, body)
    assert status == 200, saved
    assert saved == {"hiddenSounds": ["i3", "w16"], "hiddenPresets": ["tesla"], "version": 1}
    assert call("PUT", LIBRARY, body)[0] == 409  # version 0 again
    status, saved = call("PUT", LIBRARY, {"version": 1, "hiddenSounds": [], "hiddenPresets": []})
    assert saved == {"hiddenSounds": [], "hiddenPresets": [], "version": 2}
    assert call("GET", SOUNDS)[1]["version"] == 2
    status, _err = call("PUT", LIBRARY, {"version": 2, "hiddenSounds": ["v99"], "hiddenPresets": []})
    assert status == 400


def test_another_owners_items_are_never_reached(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    theirs = "01J0000000000000000000000T"
    seed_item(store, f"ENGSND#{theirs}", ws.TYPE_ENGINE_SOUND, user=OTHER, soundId=theirs, status="ready", key=f"{prefix(OTHER)}engine-sounds/{theirs}.mp3", version=1)  # fmt: skip
    seed_item(store, f"ENGPRE#{theirs}", ws.TYPE_ENGINE_PRESET, user=OTHER, presetId=theirs, version=1)
    # The same keys in my partition but with another owner's userId: never mine.
    seed_item(store, f"ENGSND#{theirs}", ws.TYPE_ENGINE_SOUND, userId=OTHER, soundId=theirs, status="ready", version=1)  # fmt: skip
    _status, listed = call("GET", SOUNDS)
    assert listed["sounds"] == []
    assert listed["presets"] == []
    assert call("POST", f"{SOUNDS}/{theirs}/complete")[0] == 404
    assert call("PATCH", f"{SOUNDS}/{theirs}", {"version": 1, "name": "Mine"})[0] == 404
    assert call("PATCH", f"{PRESETS}/{theirs}", {"version": 1, "name": "Mine"})[0] == 404
    assert call("DELETE", f"{SOUNDS}/{theirs}")[0] == 204
    assert store.get(pk(OTHER), f"ENGSND#{theirs}") is not None
    assert store.get(pk(), f"ENGSND#{theirs}") is not None
