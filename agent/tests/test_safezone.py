"""The safe layout (docs/CONTRACTS.md §113): the numbers, the eyes-line crop, the caption place, the check, and a real
render whose eyes and captions are measured in the picture."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from clipfactory_agent import render as R
from clipfactory_agent import safezone as Z
from clipfactory_agent.bedrock import Facecam, FrameLayout, face_rows, facecam_from_box

from .conftest import make_moment
from .test_render import _ffmpeg_has

CONFIG = Path(__file__).resolve().parents[2] / "config" / "platforms.json"


def test_the_built_in_numbers_are_the_config_numbers() -> None:
    raw = json.loads(CONFIG.read_text("utf-8"))["safeZones"]
    assert Z.parse_rule(raw) == Z.BUILTIN
    assert Z.load_rule(CONFIG) == Z.BUILTIN
    assert set(raw["platforms"]) == {"tiktok", "youtube", "instagram", "facebook", "x"}


def test_a_missing_or_broken_config_falls_back_to_the_built_in_numbers(tmp_path: Path) -> None:
    assert Z.load_rule(tmp_path / "nope.json") == Z.BUILTIN
    (tmp_path / "bad.json").write_text("{not json")
    assert Z.load_rule(tmp_path / "bad.json") == Z.BUILTIN
    assert Z.parse_rule({"eyesLine": "x"}) == Z.BUILTIN
    assert Z.parse_rule({"eyesLine": 0.4}).eyes_line == 0.4  # a changed number is read, the rest stays


def test_the_safe_box_is_the_strictest_margin_of_every_platform() -> None:
    assert Z.safe_box(1080, 1920) == (60, 192, 918, 1344) == R.SAFE
    assert Z.safe_box(1080, 1920, platforms=["tiktok"]) == (60, 192, 918, 1440)
    assert Z.safe_box(1080, 1920, platforms=["x"]) == (60, 192, 972, 1536)
    assert Z.safe_box(1080, 1920, platforms=["youtube", "x"])[3] == 1344  # the lower margin does not loosen the higher
    assert Z.safe_box(540, 960) == (30, 96, 459, 672)  # any frame size


@pytest.mark.parametrize(
    ("eye", "zoom", "offset", "eyes_y"),
    [
        (0.35, 1.0, 97, 253),  # a little low: the crop slides down to put them on the line
        (0.45, 1.0, 120, 330),  # too low for the room there is: slides as far as the picture goes
        (0.20, 1.0, 0, 200),  # higher than the line: nothing can bring them down, they stay
    ],
)
def test_eyes_are_put_on_the_line_by_sliding_the_crop(eye: float, zoom: float, offset: int, eyes_y: float) -> None:
    # a picture 1000 tall in a 880 box (120 px of room), the eyes' line at row 253
    fit = Z.fit_eyes(1000, 880, eye, 253)
    assert (fit.zoom, fit.offset) == (zoom, offset) and fit.eyes_y == pytest.approx(eyes_y, abs=1)


def test_a_picture_with_no_room_zooms_in_up_to_the_limit() -> None:
    fit = Z.fit_eyes(880, 880, 0.46, 253, max_zoom=1.35)
    assert fit.zoom == pytest.approx(1.32, abs=0.01) and fit.eyes_y == pytest.approx(253, abs=1)
    capped = Z.fit_eyes(880, 880, 0.7, 253, max_zoom=1.35)  # would need 2x: stops at the limit, eyes stay low
    assert capped.zoom == 1.35 and capped.eyes_y > 253
    assert Z.fit_eyes(880, 880, 0.46, 253).zoom == 1.0  # a box that may not zoom slides only


def test_the_chin_follows_from_the_eyes_and_the_head_top() -> None:
    assert Z.chin_y(650, 520) == pytest.approx(650 + 130 * 0.55 / 0.45)
    assert Z.chin_y(650, 700) == 650  # a head top below the eyes is nonsense: no chin below the eyes


def test_captions_stand_under_the_chin_inside_the_safe_box() -> None:
    assert Z.caption_bottom(1080, 1920, 100) == 1106 == R.CAP_BOTTOM  # 55% is the middle of a one-line caption
    assert Z.caption_bottom(1080, 1920, 100, chin=700) == 1106  # a normal chin changes nothing
    assert Z.caption_bottom(1080, 1920, 100, chin=1000) == 1138  # a low face pushes them down, clear of it
    assert Z.caption_bottom(1080, 1920, 100, chin=1500) == 1284  # but never past the safe box (1344 - 60)


def test_the_check_names_each_way_a_layout_can_be_wrong() -> None:
    ok = (60, 1006, 908, 1106)
    assert Z.verify(1080, 1920, caption=ok, eyes_y=653, head_y=500, chin=800) == []
    codes = lambda **kw: [p.code for p in Z.verify(1080, 1920, **kw)]  # noqa: E731
    assert codes(caption=(60, 1290, 908, 1390)) == ["caption_outside"]  # into the bottom 30%
    assert codes(caption=(60, 1006, 990, 1106)) == ["caption_outside"]  # under the like and share buttons
    assert codes(caption=(60, 100, 908, 200)) == ["caption_outside"]  # under the tabs
    assert codes(caption=ok, chin=1050) == ["caption_on_face"]
    assert codes(eyes_y=420) == ["eyes_off"] and codes(eyes_y=653 + 50) == []  # within 3% of the height
    assert codes(head_y=100) == ["headroom"]


def test_a_box_that_leaves_the_safe_area_is_pulled_back_inside() -> None:
    assert Z.clamp_box((60, 1290, 908, 1390), R.SAFE) == (60, 1244, 908, 1344)
    assert Z.clamp_box((0, 0, 1080, 100), R.SAFE) == (60, 192, 918, 292)  # wider than the area: cut to it
    assert Z.clamp_box((100, 300, 200, 400), R.SAFE) == (100, 300, 200, 400)  # inside: untouched


def test_the_rule_text_is_built_from_the_numbers() -> None:
    t = Z.rule_text()
    assert "34%" in t and "top 10%" in t and "bottom 30%" in t and "right 15%" in t and "55%" in t
    assert "never" in t.lower() and t.startswith("<safe_layout") and t.endswith("</safe_layout>")


def test_the_model_rows_become_fractions_and_nonsense_is_dropped() -> None:
    assert face_rows({"eyes_y": 300, "head_y": 150}, 1000) == (0.3, 0.15)
    assert face_rows({"eyes_y": 0, "head_y": 0}, 1000) == (None, None)  # no face
    assert face_rows({"eyes_y": 300, "head_y": 400}, 1000) == (None, None)  # head below the eyes
    assert face_rows({"eyes_y": "x"}, 1000) == (None, None)
    layout = facecam_from_box({"has_facecam": False, "eyes_y": 300, "head_y": 150, "scene": "camera_only"}, 1280, 1000)
    assert (layout.facecam, layout.eyes, layout.head) == (None, 0.3, 0.15)


# --- the crop the renderer builds --------------------------------------------------------------------------------


def test_no_face_means_the_layout_is_what_it_always_was() -> None:
    assert R.plan_face(FrameLayout(None, "camera_only"), 1280, 720, None) is None
    plain = R.layout_parts(None, 1280, 720)
    assert plain[2] == "[fgs]scale=-2:880,crop=min(iw\\,1080):880[fg]"
    assert R.layout_parts(Facecam(0.7, 0, 0.3, 0.3), 1280, 720)[2].endswith("crop=1080:560[cam]")


def test_a_talking_head_gets_its_eyes_on_the_line() -> None:
    layout = FrameLayout(None, "camera_only", 0.46, 0.30)
    face = R.plan_face(layout, 1280, 720, None, face_fill=True)
    assert face is not None and face.eyes_y == pytest.approx(R.EYES_Y, abs=2) and face.zoom > 1
    assert face.chin > face.eyes_y > face.head_y >= Z.safe_box(1080, 1920)[1]
    fg = R.layout_parts(None, 1280, 720, face=face)[2]
    assert f"scale=-2:{R.even(880 * face.zoom)}" in fg and f":(iw-ow)/2:{face.offset}" in fg
    # the punch-in zooms toward the eyes' own row, so the eyes stay on the line while it runs
    punched = R.layout_parts(None, 1280, 720, peak=3.0, face_fill=True, face=face)[2]
    assert f"y=(ih-ih/zoom)*{face.anchor_y}" in punched


def test_a_facecam_and_a_split_clip_slide_their_crop_to_the_line() -> None:
    fc = Facecam(0.7, 0.0, 0.3, 0.3)
    layout = FrameLayout(fc, "gameplay", 0.15, 0.04)  # the eyes at 50% of the box, the head top at 13%
    tall = Facecam(0.8, 0.0, 0.2, 0.4)  # taller than the clip's 1080 x 1000 box: the crop has room to slide
    low = FrameLayout(tall, "gameplay", 0.28, 0.2)  # the eyes at 70% of the box, the head top at 50%
    face = R.plan_face(layout, 1280, 720, fc)
    assert face is not None and abs(face.eyes_y - R.EYES_Y) <= 0.03 * R.H and face.zoom == 1.0
    assert ":(iw-ow)/2:" in R.layout_parts(fc, 1280, 720, face=face)[1 + 1]
    split = R.plan_face(low, 1280, 720, tall, split=True)
    assert split is not None and split.eyes_y == pytest.approx(R.EYES_Y, abs=2)
    assert split.chin < R.SPLIT_TOP  # the face stays in the clip's half


def test_the_audit_nudges_a_box_inside_and_reports_what_it_cannot_move() -> None:
    face = R.FacePlan(1.0, 0, 653, 520, 825, 0.5)
    bottom, rec = R.audit_layout(face, 1106, split=False)
    assert bottom == 1106 and rec["ok"] is True and rec["eyesY"] == 653
    bottom, rec = R.audit_layout(face, 1400, split=False)  # below the safe area: pulled up to its edge
    assert bottom == 1344 and rec["ok"] is True
    off = R.FacePlan(1.0, 0, 420, 300, 540, 0.3)
    _, rec = R.audit_layout(off, 1106, split=False)
    assert rec["ok"] is False and rec["problems"] == ["eyes_off"]


def test_the_take_stands_under_the_captions_and_the_overlay_stays_in_the_safe_area() -> None:
    from clipfactory_agent import overlay as ov

    assert R.CAPTION_BAND[3] == R.CAP_BOTTOM < R.TAKE_BOTTOM <= R.SAFE[3]
    assert R.take_bottom_of(None, False, 1158) == 1158 + 12 + R.TAKE_H  # a lower face pushes the take down with them
    px, cx, cy = ov.text_layout(ov.TextSpec("hi", 1.0, 1.0, "m"), 1080, 1920)
    assert cx <= R.SAFE[2] and cy <= R.SAFE[3] and px > 0
    px, cx, cy = ov.text_layout(ov.TextSpec("hi", 0.0, 0.0, "m"), 1080, 1920)
    assert cx >= R.SAFE[0] and cy >= R.SAFE[1]


# --- a real render: the eyes and the captions measured in the picture ---------------------------------------------

SKIN, DARK = "0xf0c8a0", "0x101010"


def make_source(
    path: Path, w: int, h: int, eyes: float, head: float, cx: float = 0.5, box: Facecam | None = None
) -> None:
    """A synthetic person on a flat background: a skin head from ``head`` to a chin, two dark eyes on ``eyes`` (rows as
    fractions of the height); inside ``box`` (a facecam) when given, with grey 'gameplay' around it."""
    bx, by, bw, bh = (box.x * w, box.y * h, box.w * w, box.h * h) if box else (0, 0, w, h)
    ey, hy = by + eyes * bh, by + head * bh
    head_h = (ey - hy) / 0.45
    head_w = head_h * 0.75
    hx = bx + cx * bw
    chain = (
        f"color=c=0x445566:s={w}x{h}:r=30:d=4,"
        + (f"drawbox=x={bx:.0f}:y={by:.0f}:w={bw:.0f}:h={bh:.0f}:color=0x223344:t=fill," if box else "")
        + f"drawbox=x={hx - head_w / 2:.0f}:y={hy:.0f}:w={head_w:.0f}:h={head_h:.0f}:color={SKIN}:t=fill,"
        f"drawbox=x={hx - head_w * 0.28:.0f}:y={ey - 6:.0f}:w={head_w * 0.16:.0f}:h=12:color={DARK}:t=fill,"
        f"drawbox=x={hx + head_w * 0.12:.0f}:y={ey - 6:.0f}:w={head_w * 0.16:.0f}:h=12:color={DARK}:t=fill,format=yuv420p"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            chain,
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            str(path),
        ],
        check=True,
    )


def grab(video: Path, at: float, out: Path) -> bytes:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i", str(video), "-frames:v", "1", str(out)], check=True
    )
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(out), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        capture_output=True,
        check=True,
    ).stdout


def rows_where(raw: bytes, test: object, x0: int, x1: int, y0: int, y1: int) -> list[int]:
    hit = []
    for y in range(y0, y1):
        base = y * R.W * 3
        if any(test(*raw[base + x * 3 : base + x * 3 + 3]) for x in range(x0, x1, 2)):  # type: ignore[operator]
            hit.append(y)
    return hit


async def render_sample(
    tmp_path: Path, name: str, src: Path, layout: FrameLayout, **kw: object
) -> tuple[R.RenderResult, bytes]:
    async def fetch(start: float, end: float, dest: Path) -> Path:
        shutil.copy(src, dest)
        return dest

    m = make_moment(start=0, end=3.5, payoff_at=3.0, peak_at=2.0, tease=None, hook="he thought he got away with it")
    r = await R.render_clip(
        m,
        words=[[0.2, 0.6, "no"], [0.6, 1.0, "way"], [1.0, 1.6, "man"]],
        workdir=tmp_path / name,
        fetch_section=fetch,
        detect_layout=None,
        known_layout=layout,
        **kw,  # type: ignore[arg-type]
    )
    return r, grab(r.video, 0.7, tmp_path / f"{name}.png")


def eye_row(raw: bytes) -> float:
    dark = rows_where(raw, lambda r, g, b: r < 40 and g < 40 and b < 40, 380, 700, 450, 900)
    assert dark, "no eyes found in the picture"
    return sum(dark) / len(dark)


def white_rows(raw: bytes) -> list[int]:
    return rows_where(raw, lambda r, g, b: r > 245 and g > 245 and b > 245, 100, 900, 960, 1500)


@pytest.mark.skipif(not _ffmpeg_has("ass", "drawbox", "zoompan"), reason="ffmpeg with libass is not installed")
async def test_a_real_talking_head_has_its_eyes_on_the_line_and_its_captions_under_the_chin(tmp_path: Path) -> None:
    src = tmp_path / "head.mp4"
    make_source(src, 1280, 720, eyes=0.46, head=0.30)  # a face sitting low in a landscape camera shot
    layout = FrameLayout(None, "camera_only", 0.46, 0.30)
    r, raw = await render_sample(tmp_path, "head", src, layout)
    assert r.extra["safeZone"]["ok"] is True
    assert abs(eye_row(raw) - R.EYES_Y) <= 0.03 * R.H  # eyes on the line, in the picture
    rows = white_rows(raw)
    assert rows, "no captions found"
    assert min(rows) > r.extra["safeZone"]["chinY"] and max(rows) <= R.CAP_BOTTOM + 12  # under the chin, above the zone
    assert max(rows) <= R.SAFE[3]
    # the same clip without the face rows is the old crop: the eyes are where the source put them
    _, plain = await render_sample(tmp_path, "plain", src, FrameLayout(None, "camera_only"))
    assert abs(eye_row(plain) - R.EYES_Y) > 0.03 * R.H


@pytest.mark.skipif(not _ffmpeg_has("ass", "drawbox", "zoompan"), reason="ffmpeg with libass is not installed")
async def test_a_real_facecam_clip_has_its_eyes_on_the_line(tmp_path: Path) -> None:
    box = Facecam(0.7, 0.0, 0.3, 0.3)
    src = tmp_path / "cam.mp4"
    make_source(src, 1280, 720, eyes=0.5, head=0.13, box=box)  # the webcam is the top-right corner of the gameplay
    layout = FrameLayout(box, "gameplay", 0.15, 0.039)
    r, raw = await render_sample(tmp_path, "cam", src, layout)
    assert r.layout == "facecam_top" and r.extra["safeZone"]["ok"] is True
    assert abs(eye_row(raw) - R.EYES_Y) <= 0.03 * R.H


def test_take_never_leaves_the_safe_area_when_a_low_face_lowers_the_captions() -> None:
    from clipfactory_agent import render

    assert render.take_bottom_of(None, False, None) == render.TAKE_BOTTOM
    assert render.take_bottom_of(None, False, render.CAP_BOTTOM) == render.TAKE_BOTTOM
    assert render.take_bottom_of(None, False, 1284) == render.SAFE[3]
    assert render.take_bottom_of(None, True, 1284) == render.TAKE_BOTTOM
