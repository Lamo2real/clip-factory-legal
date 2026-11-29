"""A vehicle's engine sound (engine_sound.py, owner request 2026-11-29): the synth is the web app's step for step
(the golden fixture), deterministic, fast enough for a long driving bed; the mix plays a vehicle's engine and leaves
old events as they were; the synth maker loads the owner's own sounds of the workspace only."""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from lamostories_agent import audio, engine_sound, keys
from lamostories_agent.data import JobFence, StoryData
from lamostories_agent.providers import BuiltinSynth, ProviderContext, own_engine_ids
from ls_fakes import ENGINE_DIR, PK, USER, WS, FakeStore

SR = engine_sound.SR
GOLDEN = ENGINE_DIR / "fixtures" / "engine-golden.json"
GOLDEN_SOUNDS = ("v8_cross", "flat6", "electric", "rotary")
GOLDEN_AT = (0, 1000, 12345, 48000, 96000, 150000, 191999)


def spec(sound: str = "v8_cross", **kw: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"sound": sound, "idleRpm": 900, "redlineRpm": 9000, "pitch": 1}
    out.update(kw)
    return out


def preview(sound: str) -> dict[str, Any]:
    s = spec(sound)
    s["rpm"] = [list(p) for p in engine_sound.preview_curve(s)]
    return s


def rms(x: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.asarray(x, dtype=np.float64) ** 2)))


# --- the table ---------------------------------------------------------------------------------------------------


def test_the_table_is_the_engine_folders_json() -> None:
    raw = json.loads((ENGINE_DIR / "engineSounds.json").read_text())
    assert [s["id"] for s in raw["sounds"]] == list(engine_sound.sounds())
    assert engine_sound.sound("no-such")["id"] == "v8_cross"  # an unknown id is the V8, never an error


def test_the_preview_curve_uses_the_specs_idle_and_redline() -> None:
    curve = engine_sound.preview_curve(spec(idleRpm=950, redlineRpm=9000))
    assert curve[0] == (0.0, 950.0)
    assert max(r for _t, r in curve) == 9000.0
    assert curve[-1][0] == pytest.approx(4.0)


# --- the synth ---------------------------------------------------------------------------------------------------


def test_every_built_in_engine_renders_and_peaks_at_0_9() -> None:
    for sid in engine_sound.sounds():
        x = engine_sound.render(preview(sid), 1.0, 7)
        assert x.dtype == np.float32 and len(x) == SR
        assert np.isfinite(x).all(), sid
        assert float(np.max(np.abs(x))) == pytest.approx(0.9, abs=1e-6), sid
        assert x[0] == 0.0 and x[-1] == 0.0  # faded in and out


def test_the_synth_is_deterministic_and_the_seed_changes_the_noise() -> None:
    a = engine_sound.render(preview("diesel"), 1.0, 7)
    b = engine_sound.render(preview("diesel"), 1.0, 7)
    c = engine_sound.render(preview("diesel"), 1.0, 8)
    assert np.array_equal(a, b)
    assert not np.array_equal(a, c)


def test_the_noise_is_the_counter_hash() -> None:
    def one(i: int, seed: int) -> float:
        m = 0xFFFFFFFF
        h = (i * 2654435761 + seed * 40503 + 0x9E3779B9) & m
        h ^= h >> 16
        h = (h * 0x85EBCA6B) & m
        h ^= h >> 13
        h = (h * 0xC2B2AE35) & m
        h ^= h >> 16
        return h / 2**31 - 1

    got = engine_sound.noise(5, 7, start=4_000_000)
    assert got.tolist() == [one(4_000_000 + k, 7) for k in range(5)]
    assert float(engine_sound.noise(10_000, 3).min()) >= -1 and float(engine_sound.noise(10_000, 3).max()) < 1


def test_the_rpm_curve_is_smoothstepped_between_points_and_held_outside() -> None:
    curve = [(0.5, 1000.0), (1.5, 3000.0), (2.0, 2000.0)]
    t = np.array([0.0, 0.5, 0.75, 1.0, 1.5, 1.75, 2.0, 9.0])
    got = engine_sound.rpm_at(curve, t)
    u = 0.25
    assert got.tolist() == pytest.approx([1000, 1000, 1000 + 2000 * u * u * (3 - 2 * u), 2000, 3000, 2500, 2000, 2000])
    assert engine_sound.rpm_at([(0.0, -50.0)], np.array([0.0, 1.0])).tolist() == [0.0, 0.0]  # never below 0


def test_the_crank_angle_is_a_running_float64_total() -> None:
    inc = np.random.default_rng(1).random(10_000) * 3
    got = engine_sound._shifted_cumsum(inc)
    total = 0.0
    want = []
    for v in inc.tolist():
        want.append(total)
        total += v
    assert got.tolist() == want


def test_a_spec_without_rpm_holds_idle() -> None:
    a = engine_sound.render(spec("i4"), 0.5, 1)
    b = engine_sound.render(spec("i4", rpm=[[0, 900]]), 0.5, 1)
    assert np.array_equal(a, b)


def test_an_electric_car_is_silent_when_stopped() -> None:
    x = engine_sound.render(spec("electric", idleRpm=0, rpm=[[0, 0]]), 1.0, 7)
    assert float(np.max(np.abs(x))) == 0.0
    y = engine_sound.render(spec("electric", idleRpm=0, rpm=[[0, 0], [0.5, 0], [1.0, 6000]]), 1.0, 7)
    assert float(np.max(np.abs(y[: SR // 2]))) < 1e-3 * float(np.max(np.abs(y)))  # quiet until it moves


def test_a_higher_pitch_and_more_revs_sound_higher() -> None:
    def centroid(x: np.ndarray) -> float:
        mag = np.abs(np.fft.rfft(x))
        f = np.fft.rfftfreq(len(x), 1 / SR)
        return float((mag * f).sum() / mag.sum())

    low = engine_sound.render(spec("v8_cross", rpm=[[0, 2000]]), 1.0, 7)
    high = engine_sound.render(spec("v8_cross", rpm=[[0, 2000]], pitch=1.6), 1.0, 7)
    revved = engine_sound.render(spec("v8_cross", rpm=[[0, 7000]]), 1.0, 7)
    assert centroid(high) > centroid(low)
    assert centroid(revved) > centroid(low)


def test_ninety_seconds_render_in_a_few_seconds() -> None:
    s = spec("w16", rpm=[[0, 900], [30, 9000], [60, 4000], [90, 900]])
    start = time.perf_counter()
    x = engine_sound.render(s, 90.0, 7)
    took = time.perf_counter() - start
    assert len(x) == 90 * SR
    assert took < 5.0, took


def test_the_golden_fixture_matches_the_web_apps_synth() -> None:
    """``engine-golden.json`` is written by the web app's synth (engine/engineSynth.ts); the two must agree."""
    golden = json.loads(GOLDEN.read_text())
    cases = golden.get("sounds", golden.get("cases", golden)) if isinstance(golden, dict) else golden
    if isinstance(cases, list):
        cases = {str(c.get("sound") or c.get("id")): c for c in cases}
    at = tuple(golden.get("indices") or GOLDEN_AT) if isinstance(golden, dict) else GOLDEN_AT
    assert set(GOLDEN_SOUNDS) <= set(cases)
    for sid in GOLDEN_SOUNDS:
        want = cases[sid]
        x = engine_sound.render(preview(sid), 4.0, int(golden.get("seed", 7)) if isinstance(golden, dict) else 7)
        got = [float(x[i]) for i in at]
        assert got == pytest.approx(list(want["samples"]), abs=2e-4), sid
        assert rms(x) == pytest.approx(float(want["rms"]), abs=2e-4), sid


# --- the owner's own sound ---------------------------------------------------------------------------------------


def test_an_own_sound_is_played_faster_with_the_revs_and_loops() -> None:
    src = np.sin(2 * np.pi * 100 * np.arange(SR // 10) / SR)  # 0.1 s of 100 Hz, looped
    at_rec = engine_sound.render(spec(ownSoundId="X", rpm=[[0, 1000]]), 1.0, 7, own=(src, 1000.0))
    double = engine_sound.render(spec(ownSoundId="X", rpm=[[0, 2000]]), 1.0, 7, own=(src, 1000.0))

    def peak_hz(x: np.ndarray) -> float:
        mag = np.abs(np.fft.rfft(x[SR // 10 : -SR // 10]))
        return float(np.fft.rfftfreq(len(x) - SR // 5, 1 / SR)[int(np.argmax(mag))])

    assert peak_hz(at_rec) == pytest.approx(100, abs=3)
    assert peak_hz(double) == pytest.approx(200, abs=4)
    assert float(np.max(np.abs(at_rec))) == pytest.approx(0.9, abs=1e-6)


def test_an_own_sound_reads_between_samples() -> None:
    src = np.array([0.0, 1.0, 0.0, -1.0])
    s = spec(ownSoundId="X", idleRpm=0, redlineRpm=1000, rpm=[[0, 500]])  # step 0.5 at recorded 1000
    x = engine_sound.render(s, 0.1, 7, own=(src, 1000.0)).astype(np.float64)
    # positions 0, .5, 1, 1.5, 2, ... -> 0, .5, 1, .5, 0, -.5, -1, -.5, 0 (wrapping), before the fades and peak
    body = x[2000:2008] / float(np.max(np.abs(x)))
    assert body.tolist() == pytest.approx([0, 0.5, 1, 0.5, 0, -0.5, -1, -0.5], abs=1e-6)


def test_a_missing_own_sound_plays_the_built_in_engine() -> None:
    s = spec("flat6", ownSoundId="GONE", rpm=[[0, 3000]])
    assert np.array_equal(engine_sound.render(s, 0.5, 3), engine_sound.render(spec("flat6", rpm=[[0, 3000]]), 0.5, 3))
    assert np.array_equal(engine_sound.render(s, 0.5, 3, own=(np.zeros(0), 1000.0)), engine_sound.render(s, 0.5, 3))


# --- the mix -----------------------------------------------------------------------------------------------------

OLD = [
    {"kind": "sfx", "id": "engine", "at": 0.2, "dur": 2.0, "volume": 0.6},
    {"kind": "sfx", "id": "pop", "at": 1.0, "volume": 0.8},
    {"kind": "noise", "id": "gasp", "at": 1.5, "pitch": 1.1, "volume": 0.9},
]


def test_old_events_mix_exactly_as_before() -> None:
    plain = audio.mix(OLD, 3.0, mood="calm", music_volume=0.4, seed=5)
    empty = audio.mix(OLD, 3.0, mood="calm", music_volume=0.4, seed=5, engines={})
    some = audio.mix(OLD, 3.0, mood="calm", music_volume=0.4, seed=5, engines={"X": (np.ones(10), 1000.0)})
    assert plain.tobytes() == empty.tobytes() == some.tobytes()


def test_an_engine_event_with_the_vehicles_engine_plays_that_engine() -> None:
    eng = {**spec("v12", rpm=[[0, 900], [1.0, 8000], [2.0, 3000]])}
    events = [{**OLD[0], "engine": eng}, *OLD[1:]]
    plain = audio.mix(OLD, 3.0, mood=None, music_volume=0, seed=5)
    mine = audio.mix(events, 3.0, mood=None, music_volume=0, seed=5)
    assert mine.shape == plain.shape
    assert not np.array_equal(mine, plain)
    again = audio.mix(events, 3.0, mood=None, music_volume=0, seed=5)
    assert np.array_equal(mine, again)
    # the owner's pick wins over a made effect
    made = audio.mix(events, 3.0, mood=None, music_volume=0, seed=5, effects={"engine": np.ones(SR)})
    assert np.array_equal(made, mine)


def test_the_mix_uses_the_owners_own_sound_by_id() -> None:
    eng = {**spec("v8_cross", rpm=[[0, 2000]]), "ownSoundId": "01JOWN"}
    events = [{"kind": "sfx", "id": "engine", "at": 0.0, "dur": 1.0, "volume": 0.8, "engine": eng}]
    src = np.sin(2 * np.pi * 300 * np.arange(SR) / SR)
    built_in = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1)
    own = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1, engines={"01JOWN": (src, 1000.0)})
    other = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1, engines={"NOTIT": (src, 1000.0)})
    assert not np.array_equal(built_in, own)
    assert np.array_equal(built_in, other)


def test_a_broken_engine_pick_plays_the_old_hum_instead_of_failing() -> None:
    events = [{"kind": "sfx", "id": "engine", "at": 0.0, "dur": 1.0, "engine": {"sound": "v8_cross", "pitch": "x"}}]
    out = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1)
    assert float(np.max(np.abs(out))) > 0.1


# --- the synth maker: the owner's own sounds of this workspace -----------------------------------------------------

FENCE = JobFence(USER, WS, "job-1", "sess-1")
PREFIX = keys.ws_prefix(USER, WS)


def own_item(sid: str, **kw: Any) -> dict[str, Any]:
    item = {"pk": PK, "sk": keys.engine_sound_sk(sid), "type": "ws_engine_sound", "userId": USER, "workspaceId": WS,
            "soundId": sid, "status": "ready", "recordedRpm": 2500, "key": f"{PREFIX}engine-sounds/{sid}.wav"}  # fmt: skip
    item.update(kw)
    return item


def test_only_ready_own_sounds_of_this_workspace_are_loaded() -> None:
    store = FakeStore()
    store.table.seed(own_item("A"))
    store.table.seed(own_item("B", status="uploading"))
    store.table.seed(own_item("C", key="ws/other-user/stories/engine-sounds/C.wav"))
    store.table.seed(own_item("D", workspaceId="someone-else"))
    store.table.seed(own_item("E"))  # its file is gone
    for sid in "ABCD":
        store.objects[f"{PREFIX}engine-sounds/{sid}.wav"] = (b"bytes-" + sid.encode(), "audio/wav")
    store.objects["ws/other-user/stories/engine-sounds/C.wav"] = (b"foreign", "audio/wav")
    data = StoryData(store)  # type: ignore[arg-type]
    got = asyncio.run(data.engine_sounds(FENCE, ["A", "B", "C", "D", "E", "F", "A", "../x"]))
    assert got == {"A": (b"bytes-A", 2500.0)}
    assert "ws/other-user/stories/engine-sounds/C.wav" not in store.reads


class FakeEngine:
    def __init__(self, events: list[dict[str, Any]]) -> None:
        self.events = events

    async def audio(self, path: Path) -> list[dict[str, Any]]:
        return self.events


def test_own_engine_ids_are_collected_once() -> None:
    events = [
        {"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "A"}},
        {"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "A"}},
        {"kind": "sfx", "id": "engine", "engine": {"sound": "v8_cross"}},
        {"kind": "sfx", "id": "pop", "engine": {"ownSoundId": "Z"}},
        {"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "B"}},
    ]
    assert own_engine_ids(events) == ["A", "B"]


def test_the_synth_maker_decodes_the_loaded_sounds_and_skips_broken_ones(tmp_path: Path, monkeypatch: Any) -> None:
    asked: list[list[str]] = []

    async def load(ids: list[str]) -> dict[str, tuple[bytes, float]]:
        asked.append(list(ids))
        return {"A": (b"good", 1200.0), "B": (b"bad", 900.0)}

    async def fake_decode(data: bytes, work: Path, name: str) -> np.ndarray:
        if data == b"bad":
            raise RuntimeError("ffmpeg could not read it")
        return np.ones(100, dtype=np.float32)

    monkeypatch.setattr("lamostories_agent.providers.decode", fake_decode)
    events = [{"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "A"}},
              {"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "B"}}]  # fmt: skip
    ctx = ProviderContext(engine=FakeEngine(events), workdir=tmp_path, extra={"engine_sounds": load})  # type: ignore[arg-type]
    got = asyncio.run(BuiltinSynth(ctx).own_engines(events, tmp_path))
    assert asked == [["A", "B"]]
    assert list(got) == ["A"] and got["A"][1] == 1200.0
    # no loader (an older job) or no own sounds: nothing asked, nothing fails
    assert (
        asyncio.run(
            BuiltinSynth(ProviderContext(engine=FakeEngine([]), workdir=tmp_path)).own_engines(events, tmp_path)
        )
        == {}
    )  # type: ignore[arg-type]
