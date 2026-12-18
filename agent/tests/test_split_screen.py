"""Split screen (docs/CONTRACTS.md §75): the clip on top, the owner's game video below, the captions on the seam."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

from clipfactory_agent.bedrock import Facecam, FrameLayout
from clipfactory_agent.pipeline import JobState
from clipfactory_agent.render import (
    CAP_BOTTOM,
    CAP_SPLIT,
    SPLIT_GAME_H,
    SPLIT_TOP,
    TAKE_BOTTOM,
    Gameplay,
    H,
    Phrase,
    TakeShown,
    TimedWord,
    W,
    build_ass,
    caption_style,
    filter_graph,
    game_input,
    game_start,
    logo_input,
    render_clip,
    split_parts,
)

from .conftest import make_moment
from .test_render import _ffmpeg_has


def test_the_split_matches_the_example() -> None:
    # The example's seam is at 668/1280 of the height: 52% clip, 48% game, no border.
    assert (SPLIT_TOP, SPLIT_GAME_H) == (1000, 920)
    assert SPLIT_TOP + SPLIT_GAME_H == H
    assert pytest.approx(668 / 1280, abs=0.005) == SPLIT_TOP / H
    assert CAP_SPLIT < SPLIT_TOP  # the captions stand on the seam, inside the clip half


def test_game_start_is_fixed_random_and_leaves_room() -> None:
    a = game_start("job1", 0, 600.0, 30.0)
    assert a == game_start("job1", 0, 600.0, 30.0)  # a re-cut shows the same stretch of game
    assert 0.0 <= a <= 600.0 - 30.0
    starts = {game_start("job1", i, 600.0, 30.0) for i in range(10)}
    assert len(starts) == 10  # each clip gets its own stretch
    assert game_start("job2", 0, 600.0, 30.0) != a
    assert game_start("job1", 0, 20.0, 30.0) == 0.0  # shorter than the clip: from the start, looped
    assert game_start("job1", 0, 30.2, 30.0) == 0.0


def test_split_parts_stack_the_clip_over_the_game() -> None:
    parts = split_parts(None, 1920, 1080, 3, 24.5)
    graph = ";".join(parts)
    assert parts[0].startswith("[vin]scale=1080:1000:force_original_aspect_ratio=increase,crop=1080:1000")
    assert f"pad={W}:{H}:0:0:black[top]" in parts[0]
    assert parts[1].startswith("[3:v]fps=30,scale=1080:920:force_original_aspect_ratio=increase,crop=1080:920")
    assert "trim=duration=24.500" in parts[1]
    assert parts[2] == f"[top][game]overlay=0:{SPLIT_TOP}:eof_action=repeat[lay]"
    assert "boxblur" not in graph  # a hard edge, no blurred fill
    assert "[3:a]" not in graph  # the game's sound is never used


def test_split_parts_use_the_facecam_and_the_punch_in() -> None:
    parts = split_parts(Facecam(0.7, 0.05, 0.25, 0.3), 1920, 1080, 2, 10.0, peak=4.0)
    assert parts[0].startswith("[vin]crop=480:324:1344:54,scale=2160:2000")
    assert "zoompan=" in parts[0] and "s=1080x1000" in parts[0]


def test_game_input_follows_the_other_inputs() -> None:
    assert game_input(False, True) == 1
    assert game_input(True, True) == 2  # after the tease's own input
    assert game_input(False, False) == 2  # after the silence
    assert game_input(True, False, voice=True) == 4  # after the take's voice
    assert game_input(False, True, voice=True) == logo_input(False, True, voice=True)


def test_captions_stand_on_the_seam_only_when_split() -> None:
    assert caption_style().endswith(f",{H - CAP_BOTTOM},1")  # exactly as before
    assert caption_style(split=True).endswith(f",{H - CAP_SPLIT},1")
    caps = [Phrase(0.0, 0.4, [TimedWord(0.0, 0.4, "no")])]
    plain = build_ass("hook", caps, 3.0)
    split = build_ass("hook", caps, 3.0, split=True)
    assert plain == build_ass("hook", caps, 3.0, split=False)
    assert f",{H - CAP_SPLIT},1" in split and f",{H - CAP_SPLIT},1" not in plain
    take = TakeShown("my take", 0.4, 2.4)
    # The take stands under the usual caption place, which on split screen is already in the game half.
    assert f",{H - TAKE_BOTTOM + 12},1" in build_ass("hook", caps, 3.0, take=take)
    assert f",{H - TAKE_BOTTOM + 12},1" in build_ass("hook", caps, 3.0, take=take, split=True)


def test_filter_graph_carries_the_split_layout(tmp_path: Path) -> None:
    ass = tmp_path / "c.ass"
    graph = filter_graph([(0.0, 5.0)], split_parts(None, 1280, 720, 1, 5.0), ass, True)
    assert "[1:v]fps=30" in graph and f"overlay=0:{SPLIT_TOP}" in graph and graph.endswith("[vout]")


def job(**more: object) -> JobState:
    return JobState("j1", "u1", Path("/tmp/x"), job={"jobId": "j1", **more})


def test_job_state_reads_split_screen() -> None:
    split = {"game": "subway_surfers", "key": "uploads/u1/01X/s.mp4", "filename": "s.mp4"}
    assert job(splitScreen=split).split_screen == split
    assert job().split_screen is None
    assert job(splitScreen={"game": "subway_surfers"}).split_screen is None
    assert job(splitScreen=split, campaignId="c1").split_screen is None  # a campaign keeps its own layout


def _colour_at(video: Path, y: int) -> tuple[int, int, int]:
    raw = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            "1",
            "-i",
            str(video),
            "-frames:v",
            "1",
            "-vf",
            f"format=rgb24,crop=1:1:540:{y}",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ],
        capture_output=True,
        check=True,
    ).stdout
    return raw[0], raw[1], raw[2]


@pytest.mark.skipif(not _ffmpeg_has("ass", "silencedetect"), reason="ffmpeg with libass is not installed")
async def test_render_split_screen_end_to_end(tmp_path: Path) -> None:
    src, game = tmp_path / "src.mp4", tmp_path / "game.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=blue:s=1280x720:r=30:d=20",
            "-f",
            "lavfi",
            "-i",
            "sine=f=440:d=20",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-shortest",
            str(src),
        ],
        check=True,
    )
    # A short, red, vertical game video with its own loud sound: it loops, and its sound never plays.
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=720x1280:r=60:d=3",
            "-f",
            "lavfi",
            "-i",
            "sine=f=2000:d=3",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-shortest",
            str(game),
        ],
        check=True,
    )

    async def fetch(start: float, end: float, dest: Path) -> Path:
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-to", str(end), "-i", str(src), str(dest)], check=True
        )
        return dest

    m = make_moment(start=3, end=11, payoff_at=10, peak_at=6, tease=None)
    r = await render_clip(
        m,
        words=[[4.0, 4.4, "no"], [4.4, 4.8, "way"]],
        workdir=tmp_path / "clip",
        fetch_section=fetch,
        detect_layout=None,
        known_layout=FrameLayout(None, "other"),
        gameplay=Gameplay(game, 3.0, "j1"),
        game_index=2,
    )
    assert r.split and r.duration > 3.0  # longer than the game: it looped
    top, bottom = _colour_at(r.video, 300), _colour_at(r.video, 1600)
    assert top[2] > 150 and top[0] < 80  # the clip (blue) on top
    assert bottom[0] > 150 and bottom[2] < 80  # the game (red) below
    late = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-ss",
            str(r.duration - 0.5),
            "-i",
            str(r.video),
            "-frames:v",
            "1",
            "-vf",
            "format=rgb24,crop=1:1:540:1600",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-",
        ],
        capture_output=True,
        check=True,
    ).stdout
    assert late[0] > 150  # still the game at the end
