"""Engine sounds round 3 (owner request 2026-11-29): the drive's throttle and overrun pops in the sound (the same as
the web app's ``engineSynth.ts`` and ``engineBands.ts``, the golden fixture ``engine-drive-golden.json`` the TS test
writes), the owner's own files instead of built-in engines and effects in a video's mix (``ENGLIB.ownFor``), the
check of an own effect (kind ``sfx``), and the writer's ``scene.drive``."""

from __future__ import annotations

import asyncio
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from lamostories_agent import audio, engine_bands, engine_check, engine_sound, keys, writer
from lamostories_agent.data import JobFence, StoryData
from lamostories_agent.providers import BuiltinSynth, ProviderContext, replaced_engines
from ls_fakes import ENGINE_DIR, PK, USER, WS, FakeStore, tool

SR = engine_sound.SR
GOLDEN = ENGINE_DIR / "fixtures" / "engine-drive-golden.json"
FLAT6 = {"sound": "flat6", "idleRpm": 950, "redlineRpm": 10000, "pitch": 1.1}
CURVE = [[0, 950], [0.5, 7000], [1.2, 9300], [1.45, 6800], [2.0, 2000]]
LOAD = [[0, 0.0], [0.4, 1.0], [1.2, 1.0], [1.25, 0.0], [2.0, 0.0]]


def tones(seconds: float, parts: list[list[float]]) -> np.ndarray:
    t = np.arange(round(seconds * SR)) / SR
    return sum((a * np.sin(2 * math.pi * hz * t) for hz, a in parts), np.zeros(len(t))).astype(np.float32)


# --- the sound with load and pops ---------------------------------------------------------------------------------


def test_the_golden_fixture_matches_the_web_app() -> None:
    if not GOLDEN.exists():
        pytest.skip("engine-drive-golden.json is written by the web engine test (drive.ts)")
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))
    synth = g["synth"]
    out = engine_sound.render(synth["spec"], float(synth["seconds"]), int(synth.get("seed", 7)))
    assert len(out) == round(float(synth["seconds"]) * SR)
    for at, want in zip(synth["at"], synth["samples"], strict=True):
        assert abs(float(out[at]) - want) < 2e-4, ("synth", at, float(out[at]), want)
    bands_g = g["bands"]
    bands = [(float(b["rpm"]), tones(float(b["seconds"]), b["tones"])) for b in bands_g["bands"]]
    got = engine_bands.render_bands(bands, bands_g["spec"], bands_g.get("curve"), float(bands_g["seconds"]))
    for at, want in zip(bands_g["at"], bands_g["samples"], strict=True):
        assert abs(float(got[at]) - want) < 2e-4, ("bands", at, float(got[at]), want)


def test_without_load_the_sound_is_exactly_as_before() -> None:
    old = engine_sound.render({**FLAT6, "rpm": CURVE}, 2.0, 7)
    assert np.array_equal(old, engine_sound.render({**FLAT6, "rpm": CURVE, "load": None, "pops": []}, 2.0, 7))
    src = tones(0.5, [[80, 1]])
    a = engine_bands.render_bands([(3000.0, src)], {**FLAT6, "rpm": CURVE}, None, 2.0)
    b = engine_bands.render_bands([(3000.0, src)], {**FLAT6, "rpm": CURVE, "load": []}, None, 2.0)
    assert np.array_equal(a, b)


def test_the_throttle_is_linear_and_held_at_its_ends() -> None:
    t = np.array([-1.0, 0.0, 0.2, 1.0, 1.225, 5.0])
    th = engine_sound.throttle({"load": LOAD}, t)
    assert th is not None
    assert np.allclose(th, [0.0, 0.0, 0.5, 1.0, 0.5, 0.0])
    assert engine_sound.throttle({}, t) is None


def test_load_makes_full_throttle_louder_than_lifting_off_at_the_same_rpm() -> None:
    steady = [[0, 6000]]
    on = engine_sound.render({**FLAT6, "rpm": steady, "load": [[0, 1.0], [0.5, 1.0], [0.5001, 0.0]]}, 1.0, 7)
    x = on.astype(np.float64)
    rms = [float(np.sqrt(np.mean(x[a : a + 9600] ** 2))) for a in (4800, 33600)]
    assert rms[0] > 1.1 * rms[1]  # 0.80 against 0.50 before the soft clip
    assert not np.array_equal(on, engine_sound.render({**FLAT6, "rpm": steady}, 1.0, 7))


def test_pops_crackle_for_40_ms_at_their_times() -> None:
    x = np.zeros(SR)
    engine_sound.add_pops(x, [0.5], 7)
    at, end = round(0.5 * SR), round(0.54 * SR)
    assert not np.any(x[:at]) and not np.any(x[end:])
    assert np.allclose(
        x[at:end], 0.6 * np.exp(-(np.arange(at, end) / SR - 0.5) / 0.006) * engine_sound.noise(end - at, 7, at)
    )
    quiet = {**FLAT6, "rpm": [[0, 950]], "load": [[0, 0.0]]}
    assert not np.array_equal(engine_sound.render(quiet, 1.0, 7), engine_sound.render({**quiet, "pops": [0.5]}, 1.0, 7))
    src = tones(0.5, [[80, 0.01]])
    band = engine_bands.render_bands([(950.0, src)], {**quiet, "pops": [0.5]}, None, 1.0).astype(np.float64)
    assert np.argmax(np.abs(band)) in range(at, at + round(0.04 * SR))


# --- the owner's files instead of built-in sounds -----------------------------------------------------------------

FENCE = JobFence(USER, WS, "job-1", "sess-1")


def own_item(sid: str, **kw: Any) -> dict[str, Any]:
    item = {"pk": PK, "sk": keys.engine_sound_sk(sid), "type": "ws_engine_sound", "userId": USER, "workspaceId": WS,
            "soundId": sid, "status": "ready", "key": f"{keys.ws_prefix(USER, WS)}engine-sounds/{sid}.wav"}  # fmt: skip
    item.update(kw)
    return item


def test_the_library_and_an_own_effect_are_read_from_the_workspace() -> None:
    store = FakeStore()
    store.table.seed({"pk": PK, "sk": "ENGLIB", "type": "ws_engine_library", "userId": USER, "workspaceId": WS,
                      "ownFor": {"engine:flat6": "E1", "sfx:horn": "H1", "bad slot": "X", "sfx:door": "../x"}})  # fmt: skip
    sfx_key = keys.engine_sfx_key(USER, WS, "H1")
    store.table.seed(own_item("H1", kind="sfx", check={"status": "ready", "sfxKey": sfx_key, "seconds": 1.2}))
    store.table.seed(own_item("H2", kind="sfx", check={"status": "checking"}))
    store.table.seed(own_item("H3", kind="sfx", check={"status": "ready", "sfxKey": "ws/other/stories/x/sfx.wav"}))
    store.objects[sfx_key] = (b"horn", "audio/wav")
    data = StoryData(store)  # type: ignore[arg-type]
    assert asyncio.run(data.engine_library(FENCE)) == {"engine:flat6": "E1", "sfx:horn": "H1"}
    assert asyncio.run(data.engine_sounds(FENCE, ["H1", "H2", "H3"])) == {"H1": {"sfx": b"horn"}}
    assert asyncio.run(StoryData(FakeStore()).engine_library(FENCE)) == {}  # type: ignore[arg-type]


def test_a_replaced_built_in_engine_plays_the_own_sound_only_without_its_own_pick() -> None:
    plain = {"kind": "sfx", "id": "engine", "engine": {**FLAT6, "rpm": CURVE}}
    picked = {"kind": "sfx", "id": "engine", "engine": {**FLAT6, "ownSoundId": "MINE"}}
    other = {"kind": "sfx", "id": "engine", "engine": {**FLAT6, "sound": "v8_cross"}}
    horn = {"kind": "sfx", "id": "horn"}
    events = [plain, picked, other, horn]
    got = replaced_engines(events, {"engine:flat6": "E1", "sfx:horn": "H1"})
    assert got[0]["engine"]["ownSoundId"] == "E1" and "ownSoundId" not in plain["engine"]
    assert got[1] is picked and got[2] is other and got[3] is horn
    assert replaced_engines(events, {"sfx:horn": "H1"}) is events


class FakeEngine:
    def __init__(self, events: list[dict[str, Any]]) -> None:
        self.events = events

    async def audio(self, path: Path) -> list[dict[str, Any]]:
        return self.events


@pytest.mark.skipif(not tool("ffmpeg"), reason="needs ffmpeg")
def test_the_mix_plays_the_owners_files_for_replaced_slots(tmp_path: Path, monkeypatch: Any) -> None:
    lo = engine_check.wav_bytes(tones(0.4, [[55, 0.8]]))
    hi = engine_check.wav_bytes(tones(0.4, [[260, 0.8]]))
    horn = engine_check.wav_bytes(tones(0.6, [[440, 0.8]]))
    asked: list[list[str]] = []

    async def sounds(ids: list[str]) -> dict[str, Any]:
        asked.append(list(ids))
        found = {"E1": {"bands": [(950.0, lo), (8000.0, hi)]}, "H1": {"sfx": horn}}
        return {i: found[i] for i in ids if i in found}

    async def library() -> dict[str, str]:
        return {"engine:flat6": "E1", "sfx:horn": "H1"}

    events = [
        {"kind": "sfx", "id": "engine", "at": 0.0, "dur": 1.0, "volume": 1.0, "engine": {**FLAT6, "rpm": CURVE}},
        {"kind": "sfx", "id": "horn", "at": 1.0, "volume": 1.0},
    ]
    seen: dict[str, Any] = {}

    def fake_mix(evs: list[dict[str, Any]], seconds: float, **kw: Any) -> np.ndarray:
        seen.update(events=evs, **kw)
        return np.zeros((2, round(seconds * SR)), dtype=np.float32)

    async def fake_master(stereo: Any, wav: Path, out: Path) -> float:
        out.write_bytes(b"m4a")
        return -14.0

    monkeypatch.setattr(audio, "mix", fake_mix)
    monkeypatch.setattr(audio, "master", fake_master)
    ctx = ProviderContext(engine=FakeEngine(events), workdir=tmp_path,  # type: ignore[arg-type]
                          extra={"engine_sounds": sounds, "engine_library": library})  # fmt: skip
    script = {"scenes": [{"durationSec": 2}], "seed": 3, "fps": 30}
    asyncio.run(BuiltinSynth(ctx).mix(script, tmp_path / "out.m4a"))
    assert seen["events"][0]["engine"]["ownSoundId"] == "E1"
    assert [r for r, _ in seen["engines"]["E1"]["bands"]] == [950.0, 8000.0]
    assert len(seen["effects"]["horn"]) == round(0.6 * SR)
    assert ["H1"] in asked and ["E1"] in asked


def test_the_owners_effect_wins_over_a_made_one_in_the_mix() -> None:
    events = [{"kind": "sfx", "id": "horn", "at": 0.0, "volume": 1.0}]
    mine = tones(0.5, [[440, 0.8]]).astype(np.float64)
    built_in = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1)
    with_mine = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1, effects={"horn": mine})
    assert not np.allclose(built_in, with_mine)
    spec = np.abs(np.fft.rfft(with_mine[0, 2400:21600].astype(np.float64)))
    assert abs(np.fft.rfftfreq(19200, 1 / SR)[np.argmax(spec)] - 440) < 5


# --- an own effect's check ----------------------------------------------------------------------------------------


def test_an_own_effect_is_trimmed_capped_and_peaked() -> None:
    pad = np.zeros(SR // 2)
    horn = tones(1.0, [[440, 0.2]]).astype(np.float64)
    got = engine_check.effect_clip(np.concatenate((pad, horn, pad)))
    assert got.problem is None and got.samples is not None
    assert abs(got.seconds - 1.0) < 0.01
    assert float(np.max(np.abs(got.samples))) == pytest.approx(0.9, abs=1e-6)
    long = engine_check.effect_clip(tones(12.0, [[300, 0.5]]))
    assert long.seconds == pytest.approx(8.0, abs=1e-3)
    assert engine_check.effect_clip(np.zeros(SR)).problem == "too_quiet"
    assert engine_check.effect_clip(tones(1.0, [[300, 0.004]])).problem == "too_quiet"  # under -45 dBFS RMS
    assert engine_check.effect_clip(np.concatenate((pad, tones(0.05, [[300, 0.5]]), pad))).problem == "too_short"


needs_ffmpeg = pytest.mark.skipif(not (tool("ffmpeg") and tool("ffprobe")), reason="needs ffmpeg and ffprobe")


@needs_ffmpeg
def test_the_check_task_writes_an_own_effect(tmp_path: Path) -> None:
    from test_engine_check import SOUNDS, run, world
    from test_tasks_support import PK as TASK_PK

    pad = np.zeros(SR // 4, dtype=np.float32)
    data = engine_check.wav_bytes(np.concatenate((pad, tones(0.8, [[440, 0.3]]), pad)))
    svc, db, s3, model = world(tmp_path, f"{SOUNDS}S1.wav", data, kind="sfx", like="")
    assert run(svc) == "done"
    result = db.get(TASK_PK, "TASK#T1")["result"]
    assert result["sfxKey"] == f"{SOUNDS}S1/sfx.wav" and abs(result["seconds"] - 0.8) < 0.02
    assert "bands" not in result and model.calls == []
    assert len(engine_check.read_wav(s3.objects[result["sfxKey"]])) / SR == pytest.approx(result["seconds"], abs=1e-3)
    svc, db, _, _ = world(tmp_path / "q", f"{SOUNDS}S1.wav", engine_check.wav_bytes(np.zeros(SR)), kind="sfx")
    assert run(svc) == "done"
    assert db.get(TASK_PK, "TASK#T1")["result"] == {"problem": "too_quiet"}


# --- the writer's drive -------------------------------------------------------------------------------------------

CATALOG = {
    "sets": [{"id": "city"}],
    "actions": [{"id": "idle"}],
    "propActions": [{"id": "move"}],
    "props": [{"id": "car"}],
    "expressions": [{"id": "neutral"}],
    "bubbles": [],
    "noises": [],
    "sfx": [{"id": "horn"}],
    "musicMoods": [{"id": "calm"}],
    "cameras": [{"id": "wide"}],
}


def test_the_prompt_and_schema_carry_the_drive_only_with_a_car() -> None:
    car = {"castId": "c2", "kind": "car", "vehicle": "car"}
    person = {"castId": "c1", "kind": "person"}
    assert writer.DRIVE_RULE in writer.system_for("classic", [person, car])
    assert "Never write RPM" in writer.DRIVE_RULE
    assert writer.DRIVE_RULE not in writer.system_for("classic", [person])
    assert "drive" not in writer.scene_schema(CATALOG, ["c1"])["properties"]
    drive = writer.scene_schema(CATALOG, ["c1"], car_ids=["c2"])["properties"]["drive"]
    step = drive["items"]["properties"]["steps"]["items"]
    assert drive["items"]["properties"]["castId"]["enum"] == ["c2"]
    assert step["properties"]["do"]["enum"] == list(writer.DRIVE_DOS)
    assert "rpm" not in json.dumps(step).lower()


def test_the_writer_turns_a_model_answer_with_a_drive_into_the_scripts_drive() -> None:
    answer = {  # what a mocked model answered for "Zip floors it, cruises through the city, then slams the brakes"
        "title": "Zip",
        "scenes": [
            {
                "sceneId": "s1",
                "title": "Zip floors it",
                "durationSec": 8,
                "set": "city",
                "view": "side",
                "camera": "wide",
                "actors": [],
                "caption": None,
                "note": None,
                "props": [{"propId": "zip", "kind": "car", "castId": "c2", "x": 0.2, "y": 0.7, "scale": 1, "rot": 0}],
                "beats": [{"at": 0, "dur": 6, "who": "zip", "do": "move", "to": {"x": 0.9, "y": 0.7}}],
                "drive": [
                    {
                        "castId": "c2",
                        "steps": [
                            {"at": 5.5, "dur": 2.5, "do": "brake", "toKmh": 0},
                            {"at": 0, "dur": 3, "do": "launch", "toKmh": 120},
                            {"at": 3, "dur": 2.5, "do": "cruise", "toKmh": 50},
                            {"at": 1, "dur": 1, "do": "fly"},
                        ],
                    },
                    {"castId": "c9", "steps": [{"at": 0, "dur": 1, "do": "idle"}]},
                ],
            },
            {
                "sceneId": "s2",
                "title": "Home",
                "durationSec": 3,
                "set": "city",
                "view": "side",
                "camera": "wide",
                "actors": [],
                "props": [],
                "beats": [{"at": 0, "dur": 1, "who": "c1", "do": "idle"}],
                "caption": None,
                "drive": None,
            },
        ],
        "captions": [],
    }
    script = writer.script_from(answer, title="Zip", engine_version=1, seed=1, cast={}, captions_on=False,
                                music=None, topic=None, cars={"c2": {"name": "Zip"}})  # fmt: skip
    first, second = script["scenes"]
    assert first["drive"] == {"c2": [
        {"at": 0.0, "dur": 3.0, "do": "launch", "toKmh": 120.0},
        {"at": 3.0, "dur": 2.5, "do": "cruise", "toKmh": 50.0},
        {"at": 5.5, "dur": 2.5, "do": "brake", "toKmh": 0.0},
    ]}  # fmt: skip
    assert "drive" not in second
    assert writer.drive_of({"c2": [{"at": 0, "dur": 1, "do": "cruise", "toKmh": 999}]}, first) == {
        "c2": [{"at": 0.0, "dur": 1.0, "do": "cruise", "toKmh": 400.0}]
    }
