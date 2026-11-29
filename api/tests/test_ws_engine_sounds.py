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
from clipfactory_api.workspaces import catalog, config, tasks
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
    assert {s["id"]: s["label"] for s in TABLE["sounds"]} == rules.ENGINE_LABELS
    assert rules.MAX_VIDEO_BYTES == 524288000
    if "videoBytes" in limits:
        assert limits["videoBytes"] == rules.MAX_VIDEO_BYTES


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
        ({"contentType": "video/x-msvideo"}, 400, rules.WRONG_TYPE),
        ({"size": 500 * 1024 * 1024 + 1}, 413, rules.TOO_BIG),
        ({"contentType": "video/mp4", "size": 524288001}, 413, rules.TOO_BIG_VIDEO),
        ({"hintFromRpm": 900}, 400, rules.HINT_BOTH),
        ({"hintToRpm": 900}, 400, rules.HINT_BOTH),
        ({"hintFromRpm": 900, "hintToRpm": 20001}, 400, rules.HINT_RANGE),
        ({"hintFromRpm": -1, "hintToRpm": 900}, 400, rules.HINT_RANGE),
        ({"hintFromRpm": 900, "hintToRpm": 900}, 400, rules.HINT_ORDER),
        ({"hintFromRpm": 900.5, "hintToRpm": 2000}, 400, rules.HINT_RANGE),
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
    assert saved == {"hiddenSounds": ["i3", "w16"], "hiddenPresets": ["tesla"], "ownFor": {}, "names": {}, "version": 1}
    assert call("PUT", LIBRARY, body)[0] == 409  # version 0 again
    status, saved = call("PUT", LIBRARY, {"version": 1, "hiddenSounds": [], "hiddenPresets": []})
    assert saved == {"hiddenSounds": [], "hiddenPresets": [], "ownFor": {}, "names": {}, "version": 2}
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


# --- round 2: the check (engine_sound_check), hints, videos ----------------------------------------------------


def _task(store: db.Store, sound: dict[str, Any]) -> dict[str, Any]:
    item = store.get(pk(), f"ENGSND#{sound['soundId']}")
    assert item is not None
    task = store.get(pk(), f"TASK#{item['check']['taskId']}")
    assert task is not None
    return task


def _finish(store: db.Store, task: dict[str, Any], result: dict[str, Any], status: str = "done") -> None:
    store.put({**task, "status": status, "result": result})


def _bands(sound_id: str, rpms: tuple[int, ...] = (4000, 900, 7000)) -> list[dict[str, Any]]:
    return [
        {"rpm": r, "key": f"{prefix()}engine-sounds/{sound_id}/band-{k}.wav", "seconds": 2.0}
        for k, r in enumerate(rpms)
    ]


def test_the_check_is_a_task_that_is_not_ai() -> None:
    assert "engine_sound_check" in tasks.KINDS
    assert "engine_sound_check" in tasks.NOT_AI
    assert config.agent_for_task("engine_sound_check") is None  # no agent owns it: the AI-off switch never applies


def test_complete_starts_the_check_and_a_read_settles_it(
    call: Call, s3_client: FakeS3, store: db.Store, agentcore: FakeAgentCore
) -> None:
    # Every agent switched off: the check still runs (it is not AI).
    for agent in config.agents():
        seed_item(store, f"AGENT#{agent['agentId']}", ws.TYPE_AGENT, agentId=agent["agentId"], active=False)
    done = _ready(call, s3_client, like="flat6", hintFromRpm=900, hintToRpm=9000)
    assert (done["source"], done["hintFromRpm"], done["hintToRpm"], done["typeWords"]) == (
        "audio", 900, 9000, "Flat 6 (boxer)"
    )  # fmt: skip
    assert done["check"] == {"status": "checking"}
    task = _task(store, done)
    assert task["kind"] == "engine_sound_check"
    assert task["input"] == {
        "soundId": done["soundId"], "key": f"{prefix()}engine-sounds/{done['soundId']}.mp3",
        "contentType": "audio/mpeg", "like": "flat6", "kind": "engine", "hintFromRpm": 900, "hintToRpm": 9000,
    }  # fmt: skip
    assert "override" not in task
    assert "agentId" not in task
    assert agentcore.calls[-1]["payload"]["action"] == "run_task"
    assert agentcore.calls[-1]["payload"]["taskId"] == task["taskId"]
    # Still running: the list shows checking.
    assert call("GET", SOUNDS)[1]["sounds"][0]["check"]["status"] == "checking"
    _finish(store, task, {"bands": _bands(done["soundId"]), "rpmMin": 900, "rpmMax": 7000, "single": False})
    status, listed = call("GET", SOUNDS)
    assert status == 200
    check = listed["sounds"][0]["check"]
    assert (check["status"], check["rpmMin"], check["rpmMax"], check["single"]) == ("ready", 900, 7000, False)
    assert [b["rpm"] for b in check["bands"]] == [900, 4000, 7000]
    assert all(b["url"].split("?")[0].endswith(".wav") and "key" not in b for b in check["bands"])
    assert "taskId" not in check
    stored = store.get(pk(), f"ENGSND#{done['soundId']}")
    assert stored is not None
    assert stored["version"] == done["version"]  # settling does not bump: an edit on the version read still works


@pytest.mark.parametrize(
    ("result", "status", "problem"),
    [
        ({"problem": "too_windy"}, "done", "too_windy"),
        ({"problem": "made_up"}, "done", "unreadable"),
        ({"bands": []}, "done", "unreadable"),
        ({"bands": [{"rpm": 900, "key": "ws/other/band-0.wav", "seconds": 2}]}, "done", "unreadable"),
        (None, "failed", "unreadable"),
    ],
)
def test_a_problem_shows_its_words(
    call: Call, s3_client: FakeS3, store: db.Store, result: Any, status: str, problem: str
) -> None:
    done = _ready(call, s3_client)
    _finish(store, _task(store, done), result, status)
    check = call("GET", SOUNDS)[1]["sounds"][0]["check"]
    assert (check["status"], check["problem"], check["problemWords"]) == (
        "problem",
        problem,
        rules.PROBLEM_WORDS[problem],
    )


def test_a_dead_check_is_unreadable(call: Call, s3_client: FakeS3, store: db.Store, clock: Clock) -> None:
    done = _ready(call, s3_client)
    clock.now += timedelta(minutes=4)  # queued with no heartbeat: the helper stopped
    check = call("GET", SOUNDS)[1]["sounds"][0]["check"]
    assert (check["status"], check["problem"]) == ("problem", "unreadable")
    assert _task(store, done)["status"] == "failed"
    # A check whose task was never written is let go after its grace minute.
    other = _ready(call, s3_client)
    store.delete(pk(), f"TASK#{_task(store, other)['taskId']}")
    assert call("GET", SOUNDS)[1]["sounds"][1]["check"]["status"] == "checking"
    clock.now += timedelta(minutes=2)
    assert call("GET", SOUNDS)[1]["sounds"][1]["check"]["problem"] == "unreadable"


def test_a_video_keeps_only_its_sound(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    size = 300 * 1024 * 1024
    body = {"filename": "lap.mov", "contentType": "video/quicktime", "size": size, "name": "Lap"}
    status, up = call("POST", SOUNDS, body)
    assert status == 200, up
    sound = up["sound"]
    assert sound["source"] == "video"
    video = f"{prefix()}engine-sounds/{sound['soundId']}.mov"
    assert up["uploadUrl"].split("?")[0].endswith(video)
    s3_client.objects[video] = b"\0" * 16
    status, done = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")
    assert status == 200, done
    assert "url" not in done  # the video itself is never played
    audio = f"{prefix()}engine-sounds/{sound['soundId']}/sound.m4a"
    s3_client.objects[audio] = b"\0" * 8
    result = {"bands": _bands(sound["soundId"], (1200,)), "rpmMin": 1200, "rpmMax": 1200, "single": True}
    _finish(store, _task(store, done), {**result, "audioKey": audio, "audioContentType": "audio/mp4", "audioBytes": 8})
    assert video in s3_client.objects  # the agent never deletes it: only the API's settle does
    got = call("GET", SOUNDS)[1]["sounds"][0]
    assert (got["contentType"], got["bytes"], got["source"], got["check"]["single"]) == ("audio/mp4", 8, "video", True)
    assert got["url"].split("?")[0].endswith("sound.m4a")
    assert video not in s3_client.objects
    stored = store.get(pk(), f"ENGSND#{sound['soundId']}")
    assert stored is not None
    assert stored["key"] == audio
    # Check again reads the sound track, not the video.
    status, again = call("POST", f"{SOUNDS}/{sound['soundId']}/check")
    assert status == 202, again
    assert _task(store, again)["input"]["key"] == audio


def test_a_video_with_no_sound(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    body = {"filename": "a.mkv", "contentType": "video/x-matroska", "size": 16, "name": "Quiet"}
    sound = call("POST", SOUNDS, body)[1]["sound"]
    s3_client.objects[f"{prefix()}engine-sounds/{sound['soundId']}.mkv"] = b"\0" * 16
    done = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")[1]
    _finish(store, _task(store, done), {"problem": "no_audio"})
    video = f"{prefix()}engine-sounds/{sound['soundId']}.mkv"
    assert video in s3_client.objects
    check = call("GET", SOUNDS)[1]["sounds"][0]["check"]
    assert check["problemWords"] == "That video has no sound."
    assert video not in s3_client.objects  # nothing to keep: the settle deletes it
    # Check again would read a file that is gone: refused with what to do instead.
    status, body = call("POST", f"{SOUNDS}/{sound['soundId']}/check")
    assert (status, body["error"]["message"]) == (409, rules.NO_AUDIO_AGAIN)
    assert rules.NO_AUDIO_AGAIN == "That video has no sound. Delete it and add another one."
    assert call("DELETE", f"{SOUNDS}/{sound['soundId']}") == (204, None)


def test_a_failed_settle_write_keeps_the_video(
    call: Call, s3_client: FakeS3, store: db.Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    from clipfactory_api.workspaces.routes import engine_sounds as routes

    body = {"filename": "lap.mp4", "contentType": "video/mp4", "size": 16, "name": "Lap"}
    sound = call("POST", SOUNDS, body)[1]["sound"]
    video = f"{prefix()}engine-sounds/{sound['soundId']}.mp4"
    s3_client.objects[video] = b"\0" * 16
    done = call("POST", f"{SOUNDS}/{sound['soundId']}/complete")[1]
    audio = f"{prefix()}engine-sounds/{sound['soundId']}/sound.m4a"
    s3_client.objects[audio] = b"\0" * 8
    result = {"bands": _bands(sound["soundId"], (1200,)), "rpmMin": 1200, "rpmMax": 1200, "single": True}
    _finish(store, _task(store, done), {**result, "audioKey": audio, "audioContentType": "audio/mp4", "audioBytes": 8})
    real = routes.Update.run

    def refused(self: Any, store_: db.Store) -> Any:
        raise db.ConditionFailed()

    monkeypatch.setattr(routes.Update, "run", refused)
    call("GET", SOUNDS)
    assert video in s3_client.objects  # the item still names the video: it is kept
    monkeypatch.setattr(routes.Update, "run", real)
    assert call("GET", SOUNDS)[1]["sounds"][0]["contentType"] == "audio/mp4"
    assert video not in s3_client.objects


def test_delete_while_checking_gives_the_check_up_first(
    call: Call, s3_client: FakeS3, store: db.Store, agentcore: FakeAgentCore
) -> None:
    done = _ready(call, s3_client)
    task = _task(store, done)
    store.put({**task, "status": "running", "heartbeatAt": task.get("createdAt")})
    band = f"{prefix()}engine-sounds/{done['soundId']}/band-0.wav"
    s3_client.objects[band] = b"1"
    assert call("DELETE", f"{SOUNDS}/{done['soundId']}") == (204, None)
    after = store.get(pk(), f"TASK#{task['taskId']}")
    assert after is not None
    assert after["status"] == "failed"
    assert after["sessionId"] != task["sessionId"]  # the agent's fence trips
    assert task["sessionId"] in agentcore.stopped
    assert store.get(pk(), f"ENGSND#{done['soundId']}") is None
    assert [k for k in s3_client.objects if done["soundId"] in k] == []


def test_check_again_hints_and_delete(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    done = _ready(call, s3_client)
    url = f"{SOUNDS}/{done['soundId']}"
    status, body = call("POST", f"{url}/check")
    assert (status, body["error"]["message"]) == (409, rules.STILL_CHECKING)
    first = _task(store, done)
    _finish(store, first, {"bands": _bands(done["soundId"]), "rpmMin": 900, "rpmMax": 7000, "single": False})
    # A change of engine type or hint does not check again by itself.
    status, changed = call(
        "PATCH", url, {"version": done["version"], "like": "v12", "hintFromRpm": 800, "hintToRpm": 9000}
    )
    assert status == 200, changed
    assert (changed["like"], changed["typeWords"], changed["hintFromRpm"], changed["check"]["status"]) == (
        "v12", "V12", 800, "ready"
    )  # fmt: skip
    assert _task(store, done)["taskId"] == first["taskId"]
    status, body = call("PATCH", url, {"version": changed["version"], "hintFromRpm": 800})
    assert (status, body["error"]["message"]) == (400, rules.HINT_BOTH)
    status, again = call("POST", f"{url}/check")
    assert status == 202, again
    assert again["check"] == {"status": "checking"}
    task = _task(store, again)
    assert task["taskId"] != first["taskId"]
    assert task["input"]["like"] == "v12"
    assert (task["input"]["hintFromRpm"], task["input"]["hintToRpm"]) == (800, 9000)
    status, cleared = call("PATCH", url, {"version": again["version"], "hintFromRpm": None, "hintToRpm": None})
    assert status == 200, cleared
    assert "hintFromRpm" not in cleared
    assert "hintToRpm" not in cleared
    # Delete: the file and every band file go; another sound's files stay.
    other = _ready(call, s3_client)
    keep = f"{prefix()}engine-sounds/{other['soundId']}/band-0.wav"
    for band in _bands(done["soundId"]):
        s3_client.objects[band["key"]] = b"1"
    s3_client.objects[keep] = b"1"
    assert call("DELETE", url) == (204, None)
    assert [k for k in s3_client.objects if done["soundId"] in k] == []
    assert keep in s3_client.objects
    assert call("POST", f"{url}/check")[0] == 404


def test_check_needs_a_sent_file(call: Call, s3_client: FakeS3) -> None:
    sound = _upload(call, s3_client)
    status, body = call("POST", f"{SOUNDS}/{sound['soundId']}/check")
    assert (status, body["error"]["message"]) == (400, rules.UNFINISHED)
    assert call("POST", f"{SOUNDS}/not-an-id/check")[0] == 404


def test_an_old_sound_with_no_check_keeps_working(call: Call, store: db.Store) -> None:
    old = "01J0000000000000000000000Q"
    seed_item(store, f"ENGSND#{old}", ws.TYPE_ENGINE_SOUND, soundId=old, name="Old", recordedRpm=3000, like="v8_cross", key=f"{prefix()}engine-sounds/{old}.mp3", contentType="audio/mpeg", bytes=10, status="ready", version=2, createdAt="2026-11-01T00:00:00.000Z")  # fmt: skip
    got = call("GET", SOUNDS)[1]["sounds"][0]
    assert "check" not in got
    assert "source" not in got
    assert got["url"].split("?")[0].endswith(".mp3")
    status, again = call("POST", f"{SOUNDS}/{old}/check")  # Check again works on an old one too
    assert status == 202, again
    assert again["check"]["status"] == "checking"


# --- round 3 (§45.56): replace or rename any built-in, sfx-kind sounds, the gearbox ----------------------------


GEARBOX: dict[str, Any] = {
    "ratios": [3.9, 2.6, 1.9, 1.5, 1.2, 1.0, 0.85],
    "finalDrive": 3.9,
    "tyreM": 2.05,
    "shiftRpm": 8400,
}


def test_a_car_keeps_its_gearbox(call: Call, store: db.Store) -> None:
    status, made = call("POST", f"{BASE}/characters", _car({**ENGINE, "gearbox": GEARBOX}))
    assert status == 201, made
    assert made["character"]["voice"]["engine"]["gearbox"] == GEARBOX
    status, some = call("POST", f"{BASE}/characters", _car({**ENGINE, "gearbox": {"shiftRpm": 7000}}, "Some"))
    assert status == 201, some
    assert some["character"]["voice"]["engine"]["gearbox"] == {"shiftRpm": 7000}
    status, none = call("POST", f"{BASE}/characters", _car(ENGINE, "None"))
    assert "gearbox" not in none["character"]["voice"]["engine"]  # missing = the family's defaults


@pytest.mark.parametrize(
    ("gearbox", "message"),
    [
        ({"ratios": []}, rules.RATIOS_RANGE),
        ({"ratios": [3.0] * 11}, rules.RATIOS_RANGE),
        ({"ratios": [3.6, 2.2, 2.2]}, rules.RATIOS_RANGE),
        ({"ratios": [2.2, 3.6]}, rules.RATIOS_RANGE),
        ({"ratios": [7.0, 2.0]}, rules.RATIOS_RANGE),
        ({"ratios": [3.0, 0.2]}, rules.RATIOS_RANGE),
        ({"ratios": [3.0, True]}, rules.RATIOS_RANGE),
        ({"ratios": "3.6, 2.2"}, rules.RATIOS_RANGE),
        ({"finalDrive": 0.5}, rules.FINAL_RANGE),
        ({"finalDrive": 13}, rules.FINAL_RANGE),
        ({"tyreM": 1.1}, rules.TYRE_RANGE),
        ({"tyreM": 3.5}, rules.TYRE_RANGE),
        ({"shiftRpm": 900}, rules.shift_range(9000)),
        ({"shiftRpm": 7000.5}, rules.shift_range(9000)),  # a whole number, like the web
        ({"shiftRpm": 9100}, rules.shift_range(9000)),  # above this car's 9,000 redline
        ({"gears": 6}, "Unknown field: gears."),
    ],
)
def test_a_bad_gearbox_is_refused(call: Call, gearbox: dict[str, Any], message: str) -> None:
    status, body = call("POST", f"{BASE}/characters", _car({**ENGINE, "gearbox": gearbox}))
    assert (status, body["error"]["message"]) == (400, message)


def test_an_sfx_sound_is_checked_into_one_trimmed_file(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    status, body = call("POST", SOUNDS, {"filename": "a.mp3", "contentType": "audio/mpeg", "size": 9, "name": "A", "kind": "horn"})  # fmt: skip
    assert (status, body["error"]["message"]) == (400, rules.PICK_KIND)
    done = _ready(call, s3_client, name="My horn", kind="sfx")
    assert done["kind"] == "sfx"
    assert "url" not in done  # not until its sfx.wav is ready
    task = _task(store, done)
    assert (task["kind"], task["input"]["kind"]) == ("engine_sound_check", "sfx")
    folder = f"{prefix()}engine-sounds/{done['soundId']}/"
    _finish(store, task, {"sfxKey": f"{folder}sfx.wav", "seconds": 1.25})
    got = call("GET", SOUNDS)[1]["sounds"][0]
    assert got["kind"] == "sfx"
    assert got["check"]["status"] == "ready"
    assert got["check"]["seconds"] == 1.25
    assert "bands" not in got["check"]
    assert got["url"].split("?")[0].endswith(f"{folder}sfx.wav")
    stored = store.get(pk(), f"ENGSND#{done['soundId']}")
    assert stored is not None
    assert stored["kind"] == "sfx"
    assert stored["check"]["sfxKey"] == f"{folder}sfx.wav"
    # An engine upload with no kind is an engine (and an old item with none too).
    engine = _ready(call, s3_client)
    assert engine["kind"] == "engine"
    assert _task(store, engine)["input"]["kind"] == "engine"


@pytest.mark.parametrize(
    ("result", "problem"),
    [
        ({"sfxKey": "elsewhere/sfx.wav", "seconds": 1}, "unreadable"),
        ({"sfxKey": "{folder}band-0.wav", "seconds": 1}, "unreadable"),
        ({"sfxKey": "{folder}sfx.wav", "seconds": 0}, "unreadable"),
        ({"sfxKey": "{folder}sfx.wav", "seconds": 9}, "unreadable"),
        ({"bands": []}, "unreadable"),
        ({"problem": "too_short"}, "too_short"),
        ({"problem": "too_quiet"}, "too_quiet"),
        ({"problem": "not_engine"}, "unreadable"),  # an effect is never "not an engine"
    ],
)
def test_an_sfx_check_that_does_not_check_is_a_problem(
    call: Call, s3_client: FakeS3, store: db.Store, result: dict[str, Any], problem: str
) -> None:
    done = _ready(call, s3_client, kind="sfx")
    folder = f"{prefix()}engine-sounds/{done['soundId']}/"
    if isinstance(result.get("sfxKey"), str):
        result = {**result, "sfxKey": result["sfxKey"].format(folder=folder)}
    _finish(store, _task(store, done), result)
    got = call("GET", SOUNDS)[1]["sounds"][0]
    assert (got["check"]["status"], got["check"]["problem"]) == ("problem", problem)
    assert got["check"]["problemWords"] == rules.SFX_PROBLEM_WORDS[problem]
    assert "url" not in got


def test_a_preset_never_uses_an_effect_as_its_engine(call: Call, s3_client: FakeS3) -> None:
    horn = _ready(call, s3_client, kind="sfx")
    body = {
        "name": "P",
        "sound": "flat6",
        "ownSoundId": horn["soundId"],
        "idleRpm": 900,
        "redlineRpm": 9000,
        "pitch": 1,
    }
    status, err = call("POST", PRESETS, body)
    assert (status, err["error"]["message"]) == (400, rules.NOT_AN_ENGINE)


def test_any_built_in_is_replaced_renamed_and_given_back(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    engine = _ready(call, s3_client, name="My flat six")
    horn = _ready(call, s3_client, name="My horn", kind="sfx")
    own_for = {"engine:flat6": engine["soundId"], "sfx:honk": horn["soundId"]}
    names = {"engine:flat6": "  Boxer   six ", "sfx:honk": "Beep beep"}
    body = {"version": 0, "hiddenSounds": [], "hiddenPresets": [], "ownFor": own_for, "names": names}
    status, saved = call("PUT", LIBRARY, body)
    assert status == 200, saved
    assert saved["ownFor"] == own_for
    assert saved["names"] == {"engine:flat6": "Boxer six", "sfx:honk": "Beep beep"}
    assert saved["version"] == 1
    listed = call("GET", SOUNDS)[1]
    assert (listed["ownFor"], listed["names"], listed["version"]) == (own_for, saved["names"], 1)
    # Left out, ownFor and names keep what is stored (hiding a built-in does not undo a replacement).
    status, saved = call("PUT", LIBRARY, {"version": 1, "hiddenSounds": ["w16"], "hiddenPresets": []})
    assert status == 200, saved
    assert (saved["ownFor"], saved["hiddenSounds"]) == (own_for, ["w16"])
    # Back to the built-in sound and Reset name: the slot leaves the map.
    status, saved = call("PUT", LIBRARY, {"version": 2, "hiddenSounds": [], "hiddenPresets": [], "ownFor": {"sfx:honk": horn["soundId"]}, "names": {}})  # fmt: skip
    assert status == 200, saved
    assert (saved["ownFor"], saved["names"], saved["version"]) == ({"sfx:honk": horn["soundId"]}, {}, 3)
    stored = store.get(pk(), "ENGLIB")
    assert stored is not None
    assert stored["ownFor"] == {"sfx:honk": horn["soundId"]}


@pytest.mark.parametrize(
    ("own_for", "names", "message"),
    [
        ({"engine:v99": "{engine}"}, {}, rules.BAD_SLOT),
        ({"sfx:kazoo": "{horn}"}, {}, rules.BAD_SLOT),
        ({"flat6": "{engine}"}, {}, rules.BAD_SLOT),
        ({"engine:flat6": "{horn}"}, {}, rules.WRONG_KIND_ENGINE),
        ({"sfx:honk": "{engine}"}, {}, rules.WRONG_KIND_SFX),
        ({"engine:flat6": "01J0000000000000000000000Z"}, {}, rules.OWN_GONE),
        ({"engine:flat6": "not-a-ulid"}, {}, rules.OWN_GONE),
        ({}, {"engine:flat6": " "}, rules.NO_NAME),
        ({}, {"engine:flat6": "x" * 41}, rules.NAME_LONG),
        ({}, {"sfx:nope": "Mine"}, rules.BAD_SLOT),
        ({}, {"engine:flat6": 3}, rules.NO_NAME),
    ],
)
def test_a_bad_replacement_or_name_is_refused(
    call: Call, s3_client: FakeS3, own_for: dict[str, str], names: dict[str, Any], message: str
) -> None:
    engine = _ready(call, s3_client)
    horn = _ready(call, s3_client, kind="sfx")
    own_for = {k: v.format(engine=engine["soundId"], horn=horn["soundId"]) for k, v in own_for.items()}
    body = {"version": 0, "hiddenSounds": [], "hiddenPresets": [], "ownFor": own_for, "names": names}
    status, err = call("PUT", LIBRARY, body)
    assert (status, err["error"]["message"]) == (400, message)


def test_another_owners_sound_never_replaces_a_built_in(call: Call, store: db.Store) -> None:
    theirs = "01J0000000000000000000000T"
    seed_item(store, f"ENGSND#{theirs}", ws.TYPE_ENGINE_SOUND, userId=OTHER, soundId=theirs, status="ready", version=1)  # fmt: skip
    body = {"version": 0, "hiddenSounds": [], "hiddenPresets": [], "ownFor": {"engine:flat6": theirs}}
    status, err = call("PUT", LIBRARY, body)
    assert (status, err["error"]["message"]) == (400, rules.OWN_GONE)


def test_deleting_a_sound_gives_its_slots_back(call: Call, s3_client: FakeS3, store: db.Store) -> None:
    engine = _ready(call, s3_client)
    other = _ready(call, s3_client)
    own_for = {"engine:flat6": engine["soundId"], "engine:v12": engine["soundId"], "engine:v10": other["soundId"]}
    assert call("PUT", LIBRARY, {"version": 0, "hiddenSounds": [], "hiddenPresets": [], "ownFor": own_for})[0] == 200
    assert call("DELETE", f"{SOUNDS}/{engine['soundId']}") == (204, None)
    stored = store.get(pk(), "ENGLIB")
    assert stored is not None
    assert (stored["ownFor"], stored["version"]) == ({"engine:v10": other["soundId"]}, 2)
    listed = call("GET", SOUNDS)[1]
    assert (listed["ownFor"], listed["version"]) == ({"engine:v10": other["soundId"]}, 2)
    # A slot left naming a gone sound (a lost race) is not shown.
    store.put({**stored, "ownFor": {"engine:v10": other["soundId"], "engine:i3": "01J0000000000000000000000Z"}})
    assert call("GET", SOUNDS)[1]["ownFor"] == {"engine:v10": other["soundId"]}


def test_deleting_a_sound_retries_once_on_a_library_race(
    call: Call, s3_client: FakeS3, store: db.Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    from clipfactory_api.workspaces.expr import Update

    engine = _ready(call, s3_client)
    assert call("PUT", LIBRARY, {"version": 0, "hiddenSounds": [], "hiddenPresets": [], "ownFor": {"engine:flat6": engine["soundId"]}})[0] == 200  # fmt: skip
    real = Update.run
    raced = {"n": 0}

    def run(self: Update, s: db.Store) -> Any:
        if self.sk == "ENGLIB" and raced["n"] == 0:
            raced["n"] += 1
            raise db.ConditionFailed("raced")
        return real(self, s)

    monkeypatch.setattr(Update, "run", run)
    assert call("DELETE", f"{SOUNDS}/{engine['soundId']}") == (204, None)
    stored = store.get(pk(), "ENGLIB")
    assert stored is not None
    assert stored["ownFor"] == {}
    assert raced["n"] == 1


def test_a_new_scene_length_keeps_the_drive_in_place() -> None:
    from clipfactory_api.workspaces import stories

    scene: dict[str, Any] = {
        "durationSec": 4,
        "beats": [],
        "drive": {"rosso": [{"at": 0, "dur": 2, "do": "launch", "toKmh": 80}, {"at": 2, "dur": 2, "do": "brake"}]},
    }
    stories._scale_scene(scene, 8)
    assert scene["drive"] == {
        "rosso": [{"at": 0.0, "dur": 4.0, "do": "launch", "toKmh": 80}, {"at": 4.0, "dur": 4.0, "do": "brake"}]
    }
    old: dict[str, Any] = {"durationSec": 4, "beats": []}
    stories._scale_scene(old, 8)
    assert "drive" not in old  # a script without one stays without one
