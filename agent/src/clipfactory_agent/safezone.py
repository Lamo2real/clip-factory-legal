"""The 9:16 safe layout every clip is rendered with (docs/CONTRACTS.md §113, ADR-180).

The rule, from a creator's own teaching: the speaker's eyes sit about a third of the way down the frame with clear
headroom above the head; the words go in the middle, just under the face and above the chest, centred, and never in the
parts of the picture the apps cover with their own buttons and text (the top tabs, the bottom name and caption, the
right-hand like, comment and share buttons). All the numbers live in ``config/platforms.json`` (``safeZones``); this
module reads them (``CF_CONFIG_DIR`` in the container, the repo's ``config`` folder otherwise, the built-in copy of the
same numbers when neither is there) and does only arithmetic, so the renderer, the overlay step and the tests share one
answer. ``verify`` is the check the renderer runs on the numbers it is about to encode with.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class Margins:
    """What one app covers, as fractions of the frame: top, bottom, right; ``left`` is only a margin."""

    top: float
    bottom: float
    right: float
    left: float


@dataclass(frozen=True)
class Rule:
    eyes_line: float
    eyes_tolerance: float
    headroom_min: float
    max_zoom: float
    caption_center: float
    caption_gap: float
    platforms: dict[str, Margins] = field(default_factory=dict)


# The same numbers as config/platforms.json "safeZones"; a test keeps the two equal.
BUILTIN = Rule(
    eyes_line=0.34,
    eyes_tolerance=0.03,
    headroom_min=0.10,
    max_zoom=1.35,
    caption_center=0.55,
    caption_gap=0.02,
    platforms={
        "tiktok": Margins(0.10, 0.25, 0.15, 0.0556),
        "youtube": Margins(0.10, 0.30, 0.15, 0.0556),
        "instagram": Margins(0.10, 0.30, 0.15, 0.0556),
        "facebook": Margins(0.10, 0.25, 0.15, 0.0556),
        "x": Margins(0.10, 0.20, 0.10, 0.0556),
    },
)

# A caption's last line stands this far above the safe box's bottom edge at the lowest.
CAPTION_EDGE = 60
# Eyes to chin is about 55% of a head and head top to eyes about 45%; the head's top is the hair line the model reports.
_CHIN_PER_CROWN = 0.55 / 0.45


def _margins(raw: Any, fallback: Margins) -> Margins:
    if not isinstance(raw, dict):
        return fallback
    return Margins(
        float(raw.get("top", fallback.top)),
        float(raw.get("bottom", fallback.bottom)),
        float(raw.get("right", fallback.right)),
        float(raw.get("left", fallback.left)),
    )


def parse_rule(raw: Any) -> Rule:
    """A ``safeZones`` object as a Rule; anything missing or malformed falls back to the built-in number."""
    if not isinstance(raw, dict):
        return BUILTIN
    plat = raw.get("platforms")
    platforms = (
        {k: _margins(v, BUILTIN.platforms.get(k, Margins(0.10, 0.30, 0.15, 0.0556))) for k, v in plat.items()}
        if isinstance(plat, dict) and plat
        else dict(BUILTIN.platforms)
    )
    try:
        return Rule(
            eyes_line=float(raw.get("eyesLine", BUILTIN.eyes_line)),
            eyes_tolerance=float(raw.get("eyesTolerance", BUILTIN.eyes_tolerance)),
            headroom_min=float(raw.get("headroomMin", BUILTIN.headroom_min)),
            max_zoom=max(1.0, float(raw.get("maxZoom", BUILTIN.max_zoom))),
            caption_center=float(raw.get("captionCenter", BUILTIN.caption_center)),
            caption_gap=float(raw.get("captionGap", BUILTIN.caption_gap)),
            platforms=platforms,
        )
    except (TypeError, ValueError):
        return BUILTIN


def load_rule(path: Path | None = None) -> Rule:
    candidates = [path] if path else []
    if not path:
        if os.environ.get("CF_CONFIG_DIR"):
            candidates.append(Path(os.environ["CF_CONFIG_DIR"]) / "platforms.json")
        candidates.append(Path(__file__).resolve().parents[3] / "config" / "platforms.json")
    for p in candidates:
        try:
            return parse_rule(json.loads(p.read_text("utf-8")).get("safeZones"))
        except (OSError, ValueError, AttributeError):
            continue
    return BUILTIN


RULE = load_rule()


def strictest(rule: Rule = RULE, platforms: list[str] | None = None) -> Margins:
    """The largest margin on each side over the platforms (all of them by default): one clip goes to all of them."""
    chosen = [m for k, m in rule.platforms.items() if platforms is None or k in platforms] or list(
        rule.platforms.values()
    )
    return Margins(
        max(m.top for m in chosen),
        max(m.bottom for m in chosen),
        max(m.right for m in chosen),
        max(m.left for m in chosen),
    )


def safe_box(w: int, h: int, rule: Rule = RULE, platforms: list[str] | None = None) -> tuple[int, int, int, int]:
    """(left, top, right, bottom) in pixels: where no app covers the picture on any platform."""
    m = strictest(rule, platforms)
    return round(w * m.left), round(h * m.top), round(w * (1 - m.right)), round(h * (1 - m.bottom))


def eyes_target(h: int, rule: Rule = RULE) -> int:
    """The row the speaker's eyes should be on."""
    return round(h * rule.eyes_line)


@dataclass(frozen=True)
class EyeFit:
    """How to crop a picture so the eyes land on the line: zoom (1 = the cover size), the crop's top offset in the
    zoomed picture, and where the eyes end up inside the box."""

    zoom: float
    offset: int
    eyes_y: float


def fit_eyes(scaled_h: float, out_h: float, eye_frac: float, target_y: float, max_zoom: float = 1.0) -> EyeFit:
    """``scaled_h`` is the picture's height once scaled to cover the ``out_h``-tall box, ``eye_frac`` where the eyes are
    in it (0 to 1 from the top), ``target_y`` the row of the box they should be on. The crop slides down the picture
    until they are there; when the picture has no room to slide, it zooms in (never past ``max_zoom``) to make some.
    Eyes that are already higher than the line stay where they are (nothing can be moved down without an empty edge)."""
    e = min(max(eye_frac, 0.0), 1.0)
    z = 1.0
    if e * scaled_h - target_y > scaled_h - out_h and e < 1.0 and max_zoom > 1.0:
        z = min(max_zoom, max(1.0, (out_h - target_y) / (scaled_h * (1 - e))))
    room = z * scaled_h - out_h
    off = min(max(z * e * scaled_h - target_y, 0.0), max(room, 0.0))
    return EyeFit(round(z, 3), round(off), z * e * scaled_h - round(off))


def chin_y(eyes_y: float, head_y: float) -> float:
    """Where the chin is, from the eyes and the top of the head (both rows of the same picture)."""
    return eyes_y + max(0.0, eyes_y - head_y) * _CHIN_PER_CROWN


def caption_bottom(
    w: int, h: int, line_h: int, chin: float | None = None, rule: Rule = RULE, platforms: list[str] | None = None
) -> int:
    """The row the last caption line ends on: a one-line caption centred on ``captionCenter``, pushed down only as far as
    needed to clear the chin by ``captionGap``, and never lower than the safe box allows (the face is then covered
    by nothing: the captions would rather stay clear of the chest than of the apps' buttons, which win)."""
    floor = safe_box(w, h, rule, platforms)[3] - CAPTION_EDGE
    bottom = round(h * rule.caption_center + line_h / 2)
    if chin is not None:
        bottom = max(bottom, round(chin + h * rule.caption_gap + line_h))
    return min(bottom, floor)


@dataclass(frozen=True)
class Problem:
    code: str
    detail: str


def clamp_box(box: tuple[float, float, float, float], safe: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    """``box`` (left, top, right, bottom) pulled inside ``safe``; a box bigger than the safe area is cut to it."""
    x0, y0, x1, y1 = box
    sl, st, sr, sb = safe
    w, h = min(x1 - x0, sr - sl), min(y1 - y0, sb - st)
    x0 = min(max(x0, sl), sr - w)
    y0 = min(max(y0, st), sb - h)
    return round(x0), round(y0), round(x0 + w), round(y0 + h)


def verify(
    w: int,
    h: int,
    *,
    caption: tuple[float, float, float, float] | None = None,
    eyes_y: float | None = None,
    head_y: float | None = None,
    chin: float | None = None,
    rule: Rule = RULE,
    platforms: list[str] | None = None,
) -> list[Problem]:
    """What is wrong with a layout, as plain codes: ``caption_outside`` (a caption box leaves the safe area),
    ``caption_on_face`` (it starts above the chin), ``eyes_off`` (the eyes are further from the line than the
    tolerance), ``headroom`` (the head starts above the headroom the rule keeps free). Empty means the layout is right."""
    out: list[Problem] = []
    safe = safe_box(w, h, rule, platforms)
    if caption is not None:
        x0, t, x1, b = caption
        if x0 < safe[0] - 1 or t < safe[1] - 1 or x1 > safe[2] + 1 or b > safe[3] + 1:
            out.append(Problem("caption_outside", f"caption {tuple(round(v) for v in caption)} leaves safe {safe}"))
        if chin is not None and t < chin - 1:
            out.append(Problem("caption_on_face", f"caption starts at {round(t)}, the chin is at {round(chin)}"))
    if eyes_y is not None and abs(eyes_y / h - rule.eyes_line) > rule.eyes_tolerance + 1e-9:
        out.append(Problem("eyes_off", f"eyes at {eyes_y / h:.2f} of the height, the line is {rule.eyes_line:.2f}"))
    if head_y is not None and head_y / h < rule.headroom_min - 1e-9:
        out.append(Problem("headroom", f"head starts at {head_y / h:.2f}, headroom keeps {rule.headroom_min:.2f} free"))
    return out


def rule_text(rule: Rule = RULE) -> str:
    """The short rule every model call is given after the owner's skills, whatever the skills say (§113). Built from the
    config numbers, so the words and the renderer can never disagree."""
    m = strictest(rule)
    pct = lambda v: f"{round(v * 100)}%"  # noqa: E731
    return (
        '<safe_layout source="built-in" always="true">\n'
        "Every clip is a 9:16 video and the app lays it out by a fixed rule. Judge moments, covers, hooks and takes "
        "with it in mind, and never suggest anything that breaks it:\n"
        f"- The speaker's eyes sit about {pct(rule.eyes_line)} of the way down the frame, with clear headroom above the "
        "head. Prefer moments where the face is clear, upright and big enough to read; skip a moment whose only face "
        "is tiny, cut off by the edge or looking away.\n"
        f"- Words (hook, captions, take, stickers, logos) never go in the top {pct(m.top)}, the bottom {pct(m.bottom)} or "
        f"the right {pct(m.right)}: the apps cover those with their tabs, name, caption and buttons.\n"
        f"- Captions stand in the middle, about {pct(rule.caption_center)} of the way down, just under the face and "
        "above the chest, centred, one line at a time. Never over the face.\n"
        "- The app does this layout itself and checks it before it saves the clip. Do not describe positions in hooks "
        "or takes, and write each hook so it fits the short, centred space it gets.\n"
        "</safe_layout>"
    )
