"""The check of the owner's own engine recordings (owner request 2026-11-29, §45.55): the rpm found over time, the
gates, the loops, and the ``engine_sound_check`` task (no AI) with audio and video uploads.

The recordings are made with the built-in synth (``engine_sound.render``), so the true rpm is known at every moment.
"""

from __future__ import annotations

import asyncio
import io
import subprocess
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from lamostories_agent import engine_check, engine_sound, keys
from lamostories_agent.tasks.work import FAILURE, KIND_AGENT, NOT_AI, handlers, run_task
from ls_fakes import tool
from test_tasks_support import PK, USER, WS, FakeModel, FakeS3, services, task_item

SR = engine_sound.SR
RNG = np.random.default_rng(11)


def sweep(like: str, idle: float, red: float, seconds: float = 15.0) -> tuple[np.ndarray, list[list[float]]]:
    """A rev sweep with three holds: idle, half the redline, the redline, then back to idle."""
    mid = red / 2
    curve = [[0, idle], [3, idle], [4.5, mid], [6.5, mid], [8, red], [10, red], [12, idle], [seconds, idle]]
    spec = {"sound": like, "idleRpm": idle, "redlineRpm": red, "pitch": 1, "rpm": curve}
    return engine_sound.render(spec, seconds, 7).astype(np.float64), curve


def idle_only(like: str, rpm: float, seconds: float = 10.0) -> np.ndarray:
    spec = {"sound": like, "idleRpm": rpm, "redlineRpm": rpm * 7, "pitch": 1, "rpm": [[0, rpm]]}
    return engine_sound.render(spec, seconds, 3).astype(np.float64)


def track_error(c: engine_check.Check, curve: list[list[float]]) -> tuple[float, float]:
    """The median relative error of the kept frames' rpm, and the share of frames an octave off."""
    assert c.track is not None and c.kept is not None
    t = np.arange(len(c.track)) * engine_check.HOP_S + engine_check.WIN_S / 2
    true = engine_sound.rpm_at(curve, t)
    ratio = c.track[c.kept] / true[c.kept]
    return float(np.median(np.abs(ratio - 1))), float(np.mean((ratio > 1.4) | (ratio < 0.7)))


def near(found: list[Any], true: list[float]) -> bool:
    return len(found) == len(true) and all(abs(float(f) / t - 1) < 0.05 for f, t in zip(found, true, strict=True))


def wind(n: int) -> np.ndarray:
    """Low rumbling noise (a random walk with its slow drift taken out), peak 1."""
    w = np.cumsum(RNG.standard_normal(n))
    w -= np.convolve(w, np.ones(4801) / 4801, mode="same")
    return w / np.max(np.abs(w))


def talk(n: int) -> np.ndarray:
    """Noise through three formants (500, 1500, 2500 Hz), in syllables of about 0.15 s: talk without a pitch."""
    z = RNG.standard_normal(n)
    spec, f = np.fft.rfft(z), np.fft.rfftfreq(n, 1 / SR)
    shape = sum(g / (1 + ((f - c) / (bw / 2)) ** 2) for c, bw, g in ((500, 120, 1), (1500, 150, 0.7), (2500, 200, 0.4)))
    y = np.fft.irfft(spec * shape, n=n)
    y *= np.clip(np.sin(2 * np.pi * 3.3 * np.arange(n) / SR), 0, None) ** 0.5
    return 0.5 * y / np.max(np.abs(y))


# --- the rpm found ------------------------------------------------------------------------------------------------


@pytest.mark.parametrize(("like", "idle", "red"), [("v8_cross", 800, 6500), ("flat6", 900, 9000)])
def test_a_rev_sweep_is_tracked_within_5_percent_and_cut_at_its_holds(like: str, idle: float, red: float) -> None:
    x, curve = sweep(like, idle, red)
    c = engine_check.analyse(x, like)
    assert c.problem is None
    err, octave = track_error(c, curve)
    assert err < 0.05 and octave == 0.0
    assert len(c.bands) == 3
    for band, true in zip(c.bands, (idle, red / 2, red), strict=True):
        assert abs(band.rpm / true - 1) < 0.05
    assert (c.rpm_min, c.rpm_max) == (c.bands[0].rpm, c.bands[-1].rpm)


@pytest.mark.parametrize(("like", "rpm"), [("v8_cross", 850), ("flat6", 950)])
def test_a_steady_idle_is_one_band_at_its_rpm(like: str, rpm: float) -> None:
    c = engine_check.analyse(idle_only(like, rpm), like)
    assert c.problem is None
    assert len(c.bands) == 1 and abs(c.bands[0].rpm / rpm - 1) < 0.05


@pytest.mark.parametrize(
    ("like", "idle", "red"),
    [("v8_cross", 800, 6500), ("flat6", 900, 9000), ("i4", 800, 7000), ("single", 1500, 7000),
     ("rotary", 1000, 9000), ("electric", 300, 12000)],
)  # fmt: skip
def test_no_octave_errors(like: str, idle: float, red: float) -> None:
    x, curve = sweep(like, idle, red)
    c = engine_check.analyse(x, like)
    assert c.problem is None
    err, octave = track_error(c, curve)
    assert octave == 0.0, (like, octave)
    assert err < 0.05
    assert all(min(abs(b.rpm / t - 1) for t in (idle, red / 2, red)) < 0.05 for b in c.bands)


def test_the_owners_hint_narrows_the_search() -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    c = engine_check.analyse(x, "v8_cross", (800, 6500))
    assert near([b.rpm for b in c.bands], [800, 3250, 6500])
    grid = engine_check.candidates((1000, 2000))
    assert grid[0] == 750 and grid[-1] <= 2500
    assert engine_check.hint_of({"hintFromRpm": 900, "hintToRpm": 8000}) == (900.0, 8000.0)
    assert engine_check.hint_of({"hintFromRpm": 9000, "hintToRpm": 800}) is None
    assert engine_check.hint_of({"hintFromRpm": 900}) is None


def test_pulses_per_crank_turn_come_from_the_engine_type() -> None:
    assert engine_check.pulses_per_rev("v8_cross") == 4
    assert engine_check.pulses_per_rev("rotary") == 2
    assert engine_check.pulses_per_rev("single") == 0.5
    assert engine_check.pulses_per_rev("flat6") == 3
    assert engine_check.pulses_per_rev("electric") == 6
    assert engine_check.pulses_per_rev("nope") == 4  # an unknown type is the V8


def test_light_noise_and_some_wind_still_pass() -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    assert engine_check.analyse(x + 0.05 * RNG.standard_normal(len(x)), "v8_cross").problem is None
    assert engine_check.analyse(0.2 * x + 0.9 * wind(len(x)), "v8_cross").problem is None


# --- the gates ----------------------------------------------------------------------------------------------------


def test_each_gate_fires_with_its_problem() -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    n = len(x)
    assert engine_check.analyse(x[: 6 * SR], "v8_cross").problem == "too_short"
    assert engine_check.analyse(x * 0.003, "v8_cross").problem == "too_quiet"
    assert engine_check.analyse(np.clip(x * 4, -1, 1), "v8_cross").problem == "clipped"
    flat = x.copy()
    flat[5000:5006] = float(np.max(np.abs(x)))  # a flat top of 6 samples
    assert engine_check.analyse(flat, "v8_cross").problem == "clipped"
    assert engine_check.analyse(0.8 * wind(n), "v8_cross").problem == "too_windy"
    assert engine_check.analyse(0.3 * RNG.standard_normal(n), "v8_cross").problem == "not_engine"
    assert engine_check.analyse(talk(n), "v8_cross").problem == "not_engine"
    assert set(engine_check.PROBLEMS) >= {"too_short", "too_quiet", "clipped", "too_windy", "not_engine"}


# --- the loops ----------------------------------------------------------------------------------------------------


def test_band_loops_are_seamless() -> None:
    for like, idle, red in (("v8_cross", 800, 6500), ("flat6", 900, 9000)):
        c = engine_check.analyse(sweep(like, idle, red)[0], like)
        for b in c.bands:
            s = b.samples.astype(np.float64)
            assert 0.3 <= b.seconds <= 2.0
            assert abs(float(np.max(np.abs(s))) - 0.9) < 1e-3
            steps = np.abs(np.diff(s))
            # the step across the loop point is never a click: no bigger than the sound's own steps
            assert abs(s[0] - s[-1]) <= 0.05 + float(np.percentile(steps, 99)), (like, b.rpm)
    # a clean tone loops with no jump at all
    t = np.arange(4 * SR) / SR
    tone = 0.6 * np.sin(2 * np.pi * 120 * t) + 0.3 * np.sin(2 * np.pi * 240 * t + 0.4)
    loop = engine_check.make_loop(tone[: 2 * SR], 1 / 30)
    assert loop is not None
    assert abs(float(loop[0]) - float(loop[-1])) < 0.05


def test_a_120_second_file_is_checked_in_under_10_seconds() -> None:
    x = np.tile(sweep("v8_cross", 800, 6500)[0], 8)
    start = time.perf_counter()
    c = engine_check.analyse(x, "v8_cross")
    took = time.perf_counter() - start
    assert c.problem is None and len(c.bands) == 3
    assert took < 10, took


def test_wav_round_trip() -> None:
    x = (0.9 * np.sin(np.arange(4800) / 7)).astype(np.float32)
    data = engine_check.wav_bytes(x)
    with wave.open(io.BytesIO(data)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (48000, 1, 2)
    assert np.max(np.abs(engine_check.read_wav(data) - x)) < 1e-4


# --- the task -----------------------------------------------------------------------------------------------------


class BucketS3(FakeS3):
    """The fake bucket with deletes and streamed uploads."""

    def __init__(self) -> None:
        super().__init__()
        self.deleted: list[str] = []

    def delete_objects(self, *, Bucket: str, Delete: dict[str, Any]) -> dict[str, Any]:
        for o in Delete["Objects"]:
            self.deleted.append(o["Key"])
            self.objects.pop(o["Key"], None)
        return {}

    def upload_file(self, filename: str, bucket: str, key: str, ExtraArgs: dict[str, Any] | None = None) -> None:
        self.writes.append(key)
        self.objects[key] = Path(filename).read_bytes()


SOUNDS = f"ws/{USER}/{WS}/engine-sounds/"


def world(tmp_path: Path, key: str, data: bytes | None, **input_: Any) -> tuple[Any, Any, BucketS3, FakeModel]:
    model = FakeModel()
    svc, db, _ = services(tmp_path, model)
    s3 = BucketS3()
    svc.s3 = s3
    if data is not None:
        s3.objects[key] = data
    inp = {"soundId": "S1", "key": key, "contentType": "audio/wav", "like": "v8_cross", **input_}
    db.seed(task_item("T1", "engine_sound_check", input=inp))
    return svc, db, s3, model


def run(svc: Any) -> str:
    return asyncio.run(run_task(svc, {"userId": USER, "workspaceId": WS, "taskId": "T1"}))


def test_the_kind_is_registered_and_not_ai() -> None:
    assert "engine_sound_check" in handlers()
    assert "engine_sound_check" in NOT_AI and "engine_sound_check" in KIND_AGENT
    assert FAILURE["engine_sound_check"].endswith("Tap Check again.")


needs_ffmpeg = pytest.mark.skipif(not (tool("ffmpeg") and tool("ffprobe")), reason="needs ffmpeg and ffprobe")


@needs_ffmpeg
def test_an_audio_upload_is_checked_without_any_model_even_with_the_ai_off(tmp_path: Path) -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    svc, db, s3, model = world(tmp_path, f"{SOUNDS}S1.wav", engine_check.wav_bytes(x))
    for agent in ("creative_director", "character", "storyboard", ""):
        db.seed({"pk": PK, "sk": f"AGENT#{agent}", "active": False, "name": "Off"})
    old = keys.engine_band_key(USER, WS, "S1", 5)
    s3.objects[old] = b"an old loop"
    assert run(svc) == "done"
    task = db.get(PK, "TASK#T1")
    assert task["status"] == "done" and task["model"] is None
    assert model.calls == []
    result = task["result"]
    assert near([b["rpm"] for b in result["bands"]], [800, 3250, 6500])
    assert result["rpmMin"] == result["bands"][0]["rpm"] and result["rpmMax"] == result["bands"][-1]["rpm"]
    assert result["single"] is False
    for k, b in enumerate(result["bands"]):
        assert b["key"] == f"{SOUNDS}S1/band-{k}.wav"
        assert len(engine_check.read_wav(s3.objects[b["key"]])) / SR == pytest.approx(float(b["seconds"]), abs=1e-3)
    assert old in s3.deleted and old not in s3.objects
    assert f"{SOUNDS}S1.wav" in s3.objects  # an audio upload is kept
    assert not list((tmp_path / "work").glob("engine-check-*"))


@needs_ffmpeg
def test_a_problem_ends_done_with_its_code(tmp_path: Path) -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    svc, db, s3, _ = world(tmp_path, f"{SOUNDS}S1.wav", engine_check.wav_bytes(np.clip(x * 4, -1, 1)))
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"] == {"problem": "clipped"}
    assert not [k for k in s3.writes if "band-" in k]


@needs_ffmpeg
def test_an_unreadable_or_missing_file(tmp_path: Path) -> None:
    svc, db, _, _ = world(tmp_path, f"{SOUNDS}S1.mp3", b"not a sound at all", contentType="audio/mpeg")
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"] == {"problem": "unreadable"}
    svc, db, _, _ = world(tmp_path / "b", f"{SOUNDS}S1.wav", None)
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"] == {"problem": "unreadable"}


def test_a_key_outside_the_workspace_fails_the_task(tmp_path: Path) -> None:
    svc, db, s3, _ = world(tmp_path, "ws/other/stories/engine-sounds/S1.wav", b"x")
    assert run(svc) == "failed"
    assert db.get(PK, "TASK#T1")["status"] == "failed"
    assert s3.reads == []
    svc, db, _, _ = world(tmp_path / "b", f"{SOUNDS}S1.wav", b"x", soundId="../S1")
    assert run(svc) == "failed"


def make_video(path: Path, *, audio: bool, seconds: int = 10) -> bytes:
    args = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=green:s=64x64:d={seconds}"]
    if audio:
        args += ["-f", "lavfi", "-i", f"sine=frequency=220:duration={seconds}:sample_rate=48000", "-c:a", "aac"]
    args += ["-c:v", "mpeg4", "-shortest", str(path)]  # ffmpeg's own encoders only
    subprocess.run(args, check=True, capture_output=True)
    return path.read_bytes()


@needs_ffmpeg
@pytest.mark.parametrize(("ext", "ctype"), [(".mp4", "video/mp4"), (".mov", "video/quicktime")])
def test_a_video_keeps_only_its_sound(tmp_path: Path, ext: str, ctype: str) -> None:
    key = f"{SOUNDS}S1{ext}"
    data = make_video(tmp_path / f"in{ext}", audio=True)
    svc, db, s3, model = world(tmp_path, key, data, contentType=ctype, like="v8_cross")
    assert run(svc) == "done"
    result = db.get(PK, "TASK#T1")["result"]
    audio_key = f"{SOUNDS}S1/sound.m4a"
    assert result["audioKey"] == audio_key and result["audioContentType"] == "audio/mp4"
    assert result["audioBytes"] == len(s3.objects[audio_key]) > 0
    assert key in s3.objects and key not in s3.deleted  # the API deletes the video once it has settled
    # a 220 Hz tone is one steady "engine" at 220 / 4 x 60 = 3300 rpm
    assert result["single"] is True and abs(result["bands"][0]["rpm"] / 3300 - 1) < 0.05
    assert model.calls == []
    probe = tmp_path / "out.m4a"
    probe.write_bytes(s3.objects[audio_key])
    streams = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,sample_rate", "-of", "csv=p=0",
         str(probe)], check=True, capture_output=True, text=True,
    ).stdout.split()  # fmt: skip
    assert sorted(streams[0].split(",")) == ["48000", "aac", "audio"] and len(streams) == 1


@needs_ffmpeg
def test_a_video_with_no_sound_is_no_audio_and_left_for_the_api(tmp_path: Path) -> None:
    key = f"{SOUNDS}S1.mp4"
    svc, db, s3, _ = world(tmp_path, key, make_video(tmp_path / "in.mp4", audio=False), contentType="video/mp4")
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"] == {"problem": "no_audio"}
    assert key in s3.objects and key not in s3.deleted
    assert not [k for k in s3.writes if k.endswith(".m4a")]


@needs_ffmpeg
def test_a_failed_extraction_keeps_the_video_for_check_again(tmp_path: Path, monkeypatch: Any) -> None:
    from lamostories_agent.tasks import sound_check

    key = f"{SOUNDS}S1.mp4"
    svc, db, s3, _ = world(tmp_path, key, make_video(tmp_path / "in.mp4", audio=True), contentType="video/mp4")
    real = sound_check._run

    def broken(*argv: str) -> Any:
        if argv[-1].endswith("sound.m4a"):
            raise sound_check.Unreadable("1")
        return real(*argv)

    monkeypatch.setattr(sound_check, "_run", broken)
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"] == {"problem": "unreadable"}
    assert key in s3.objects and s3.deleted == []


@needs_ffmpeg
def test_audio_webm_is_a_sound_not_a_video(tmp_path: Path) -> None:
    x, _ = sweep("v8_cross", 800, 6500)
    wav = tmp_path / "in.wav"
    wav.write_bytes(engine_check.wav_bytes(x))
    webm = tmp_path / "in.webm"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-c:a", "libopus", str(webm)],
                   check=True, capture_output=True)  # fmt: skip
    key = f"{SOUNDS}S1.webm"
    svc, db, s3, _ = world(tmp_path, key, webm.read_bytes(), contentType="audio/webm")
    assert run(svc) == "done"
    result = db.get(PK, "TASK#T1")["result"]
    assert "audioKey" not in result and "bands" in result
    assert key in s3.objects and not [k for k in s3.writes if k.endswith(".m4a")]


def test_video_ness_is_the_type_then_the_file_ending(tmp_path: Path, monkeypatch: Any) -> None:
    from lamostories_agent.tasks import sound_check

    seen: list[bool] = []
    monkeypatch.setattr(sound_check, "_check", lambda env, sid, key, video, work: seen.append(video) or {})
    for n, (ctype, ext) in enumerate((("audio/webm", ".webm"), ("video/webm", ".webm"), ("", ".webm"), ("", ".wav"))):
        svc, _, _, _ = world(tmp_path / str(n), f"{SOUNDS}S1{ext}", b"x", contentType=ctype)
        assert run(svc) == "done"
    assert seen == [False, True, True, False]
