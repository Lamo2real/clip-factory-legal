"""The band sampler (owner request 2026-11-29, §45.55): the owner's checked recording played at any rpm, the same as
the web app's ``engine/engineBands.ts`` (the golden fixture the TS test writes), in a video's mix, and loaded from the
workspace only when its check is ready."""

from __future__ import annotations

import asyncio
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from lamostories_agent import audio, engine_bands, engine_check, keys
from lamostories_agent.data import JobFence, StoryData
from lamostories_agent.providers import BuiltinSynth, ProviderContext
from ls_fakes import ENGINE_DIR, PK, USER, WS, FakeStore

SR = 48_000
GOLDEN = ENGINE_DIR / "fixtures" / "engine-bands-golden.json"


def tones(seconds: float, parts: list[list[float]]) -> np.ndarray:
    """The fixture's band: the sum of ``amplitude * sin(2 pi hz t)``, as float32 (the TS bands are Float32Array)."""
    t = np.arange(round(seconds * SR)) / SR
    return sum((a * np.sin(2 * math.pi * hz * t) for hz, a in parts), np.zeros(len(t))).astype(np.float32)


def test_the_golden_fixture_matches_the_web_app() -> None:
    if not GOLDEN.exists():
        pytest.skip("engine-bands-golden.json is written by the web test (storiesEngineBands.test.ts)")
    g = json.loads(GOLDEN.read_text(encoding="utf-8"))
    bands = [(float(b["rpm"]), tones(float(b["seconds"]), b["tones"])) for b in g["bands"]]
    out = engine_bands.render_bands(bands, g["spec"], g["curve"], float(g["seconds"]))
    assert len(out) == round(float(g["seconds"]) * SR)
    for at, want in zip(g["at"], g["samples"], strict=True):
        assert abs(float(out[at]) - want) < 2e-4, (at, float(out[at]), want)
    assert abs(float(np.sqrt(np.mean(out.astype(np.float64) ** 2))) - g["rms"]) < 2e-4


SPEC = {"idleRpm": 900, "redlineRpm": 6000, "pitch": 1}


def test_one_band_at_its_own_rpm_plays_itself() -> None:
    src = tones(0.5, [[100, 1]])
    out = engine_bands.render_bands([(2000.0, src)], {**SPEC, "idleRpm": 2000}, [[0, 2000]], 0.5)
    assert out.dtype == np.float32 and len(out) == SR // 2
    mid = slice(2000, 20000)
    a = out[mid].astype(np.float64)
    b = src[mid].astype(np.float64)
    assert abs(np.corrcoef(a, b)[0, 1]) > 0.999  # the same samples, only faded and peak 0.9


def test_the_nearest_bands_crossfade_by_rpm() -> None:
    lo, hi, top = tones(0.25, [[48, 1]]), tones(0.25, [[400, 1]]), tones(0.25, [[800, 1]])
    bands = [(4000.0, hi), (1000.0, lo), (8000.0, top)]  # any order

    def play(which: list[tuple[float, np.ndarray]], rpm: float) -> np.ndarray:
        return engine_bands.render_bands(which, SPEC, [[0, rpm]], 1.0).astype(np.float64)

    assert np.allclose(play(bands, 800), play([(1000.0, lo)], 800))  # below the lowest band: it alone
    assert np.allclose(play(bands, 9000), play([(8000.0, top)], 9000))  # above the highest: it alone
    assert np.allclose(play(bands, 4000), play([(4000.0, hi)], 4000), atol=1e-6)  # on a band: it alone
    # the log middle of 1000 and 4000: both at cos(pi/4) = sin(pi/4), the far band silent
    both = play(bands, 2000)
    each = [
        engine_bands.render_bands([b], SPEC, [[0, 2000]], 1.0).astype(np.float64) for b in ((1000.0, lo), (4000.0, hi))
    ]
    unscaled = each[0] / np.max(np.abs(each[0])) + each[1] / np.max(np.abs(each[1]))
    assert np.corrcoef(both, unscaled)[0, 1] > 0.999


def test_a_band_is_never_read_faster_than_2x_or_slower_than_half() -> None:
    src = tones(0.25, [[100, 1]])
    for rpm, speed in ((8000, 2.0), (100, 0.5)):
        out = engine_bands.render_bands([(1000.0, src)], {**SPEC, "idleRpm": rpm}, [[0, rpm]], 1.0)
        spec = np.abs(np.fft.rfft(out.astype(np.float64)[4800:43200]))
        f = np.fft.rfftfreq(43200 - 4800, 1 / SR)
        assert abs(f[np.argmax(spec)] - 100 * speed) < 3


def test_a_stopped_electric_motor_is_silent_and_no_bands_are_silence() -> None:
    src = tones(0.25, [[100, 1]])
    out = engine_bands.render_bands([(1000.0, src)], {**SPEC, "idleRpm": 0}, [[0, 0], [0.5, 0], [0.6, 2000]], 1.0)
    assert not np.any(out[: SR // 2])
    assert np.max(np.abs(out)) == pytest.approx(0.9, abs=1e-6)
    assert not np.any(engine_bands.render_bands([], SPEC, None, 0.5))


def test_the_mix_plays_checked_bands_for_an_own_sound() -> None:
    lo, hi = tones(0.5, [[60, 1]]), tones(0.5, [[300, 1]])
    eng = {"ownSoundId": "S1", "sound": "v8_cross", "idleRpm": 900, "redlineRpm": 6000, "pitch": 1,
           "rpm": [[0, 900], [1, 6000]]}  # fmt: skip
    events = [{"kind": "sfx", "id": "engine", "at": 0.0, "dur": 1.0, "volume": 1.0, "engine": eng}]
    banded = audio.mix(
        events, 1.0, mood=None, music_volume=0, seed=1, engines={"S1": {"bands": [(1000, lo), (5000, hi)]}}
    )
    built_in = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1)
    empty = audio.mix(events, 1.0, mood=None, music_volume=0, seed=1, engines={"S1": {"bands": []}})
    assert float(np.max(np.abs(banded))) > 0.1
    assert not np.allclose(banded, built_in)
    assert np.allclose(empty, built_in)  # no loops: the built-in engine plays


# --- loaded from the workspace ------------------------------------------------------------------------------------

FENCE = JobFence(USER, WS, "job-1", "sess-1")
DIR = keys.engine_sound_dir(USER, WS, "A")


def own_item(sid: str, **kw: Any) -> dict[str, Any]:
    item = {"pk": PK, "sk": keys.engine_sound_sk(sid), "type": "ws_engine_sound", "userId": USER, "workspaceId": WS,
            "soundId": sid, "status": "ready", "recordedRpm": 2500,
            "key": f"{keys.ws_prefix(USER, WS)}engine-sounds/{sid}.wav"}  # fmt: skip
    item.update(kw)
    return item


def test_only_a_ready_check_loads_its_bands() -> None:
    store = FakeStore()
    bands = [{"rpm": 4000, "key": f"{DIR}band-1.wav", "seconds": 1.9}, {"rpm": 900, "key": f"{DIR}band-0.wav"}]
    store.table.seed(own_item("A", check={"status": "ready", "bands": bands, "rpmMin": 900, "rpmMax": 4000}))
    store.table.seed(own_item("B", check={"status": "checking", "taskId": "T"}))
    store.table.seed(own_item("C", check={"status": "problem", "problem": "too_windy"}))
    foreign = [{"rpm": 900, "key": "ws/other/stories/engine-sounds/D/band-0.wav"}]
    store.table.seed(own_item("D", check={"status": "ready", "bands": foreign}))
    store.table.seed(own_item("E"))  # from before the check: its one file
    for name in ("band-0", "band-1"):
        store.objects[f"{DIR}{name}.wav"] = (name.encode(), "audio/wav")
    store.objects[f"{keys.ws_prefix(USER, WS)}engine-sounds/E.wav"] = (b"old", "audio/wav")
    store.objects["ws/other/stories/engine-sounds/D/band-0.wav"] = (b"foreign", "audio/wav")
    got = asyncio.run(StoryData(store).engine_sounds(FENCE, ["A", "B", "C", "D", "E"]))  # type: ignore[arg-type]
    assert got == {"A": {"bands": [(900.0, b"band-0"), (4000.0, b"band-1")]}, "E": (b"old", 2500.0)}
    assert "ws/other/stories/engine-sounds/D/band-0.wav" not in store.reads


class FakeEngine:
    def __init__(self, events: list[dict[str, Any]]) -> None:
        self.events = events

    async def audio(self, path: Path) -> list[dict[str, Any]]:
        return self.events


def test_the_synth_maker_reads_the_band_files(tmp_path: Path) -> None:
    lo = engine_check.wav_bytes(tones(0.3, [[60, 0.8]]))
    hi = engine_check.wav_bytes(tones(0.3, [[300, 0.8]]))

    async def load(ids: list[str]) -> dict[str, Any]:
        return {"A": {"bands": [(900.0, lo), (4000.0, hi)]}, "B": {"bands": [(900.0, b"")]}}

    events = [{"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "A"}},
              {"kind": "sfx", "id": "engine", "engine": {"ownSoundId": "B"}}]  # fmt: skip
    ctx = ProviderContext(engine=FakeEngine(events), workdir=tmp_path, extra={"engine_sounds": load})  # type: ignore[arg-type]
    got = asyncio.run(BuiltinSynth(ctx).own_engines(events, tmp_path))
    assert list(got) == ["A"]
    assert [r for r, _ in got["A"]["bands"]] == [900.0, 4000.0]
    assert len(got["A"]["bands"][0][1]) == round(0.3 * SR)
