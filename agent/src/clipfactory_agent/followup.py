"""Make more like a hit (owner request 2026-12-14, docs/CONTRACTS.md §77, ADR-142): the one follow-up clip of a clip
that went viral.

The API starts the follow-up as a one-clip job on the same video with an internal ``followUp`` (``{clipId, jobId,
postId, platform, check, views?, multiple?, hours, refId, makeRef, blueprint, avoid}``: the hit, its numbers, the
blueprint the API built from its stored facts, and the parts of the video already used). The agent:

- studies the hit: the posted clip file becomes a §57 reference video with ``origin {kind: "viral"}`` (at most
  ``VIRAL_REFS_MAX`` of them, never one of the owner's own), and its style is pinned for this job's render;
- tells every model call about the hit (the ``<your_hit>`` section after the skills) and aims for its length;
- picks one new moment of at least ``FOLLOW_UP_MIN_SCORE`` that reuses no part already cut, preferring the hit's kind
  of moment; when none is good enough, it cuts the hit's own moment again as a new edit (``same_moment``).

The clip lands in Review like every clip (``followUpOf`` says which hit it follows). Nothing here posts anything. A job
without ``followUp`` never builds one of these."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from html import escape
from typing import Any

from . import moments as moments_mod
from .moments import MOMENT_TYPES, Moment
from .remake import _ID
from .util import UserFacingError, log

FOLLOW_UP_MIN_SCORE = 6.0  # a new moment below this is not "like the hit": the hit's own moment is re-edited instead
VIRAL_REFS_MAX = 3  # viral reference videos kept per owner (editstyle.MAX_VIRAL_REFS is the same number)
STUDY_WAIT_SECONDS = 300  # how long the job waits for the hit's style to be measured before it goes on without it
SECTION_MAX_CHARS = 1200  # the <your_hit> section, tags included
MAX_AVOID = 50
MAX_TEXT = 200

CANT_FOLLOW = "Clip Factory couldn't make this one. Make clips from a new video."
FOLLOW_UP_GONE = "This video is gone from Clip Factory. Add a new video to make more like it."

NEW_MOMENT = "new_moment"
SAME_MOMENT = "same_moment"
MODES = (NEW_MOMENT, SAME_MOMENT)
LABELS = {"youtube": "YouTube", "tiktok": "TikTok", "instagram": "Instagram", "facebook": "Facebook", "x": "X"}
MOMENT_TEXT = {
    "rage": "someone losing it",
    "chaos": "chaos breaking out",
    "interaction": "a moment with someone else",
    "no_way": "a 'no way' moment",
    "first_reaction": "a first reaction",
    "hot_take": "a hot take",
}


def _id(value: Any) -> str | None:
    return value if isinstance(value, str) and _ID.fullmatch(value) else None


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    v = float(value)
    return v if math.isfinite(v) else None


def _text(value: Any, limit: int = MAX_TEXT) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def short_count(n: int | float) -> str:
    """A view count the way the owner reads it: 940, 48.2K, 1.2M (".0" dropped)."""
    v = max(0, int(n))
    if v < 1000:
        return str(v)
    for div, suffix in ((1_000, "K"), (1_000_000, "M"), (1_000_000_000, "B")):
        r = round(v / div, 1)
        if r < 1000 or suffix == "B":
            return f"{r:.1f}".removesuffix(".0") + suffix
    return str(v)  # pragma: no cover


def picked_for_words(head: str, views: int | None, platform: str) -> str:
    """The pickedFor words: "Like your hit: 1.2M views on TikTok" (no numbers: "Like your hit on TikTok")."""
    label = LABELS.get(platform, platform)
    return f"{head}: {short_count(views)} views on {label}" if views is not None else f"{head} on {label}"


def _times(n: float) -> str:
    return f"{n:.1f}".removesuffix(".0")


def _mss(seconds: float) -> str:
    s = max(0, int(seconds))
    return f"{s // 60}:{s % 60:02d}"


def _avoid(raw: Any) -> tuple[tuple[float, float], ...]:
    out: list[tuple[float, float]] = []
    for span in raw if isinstance(raw, list | tuple) else ():
        if not isinstance(span, list | tuple) or len(span) != 2:
            continue
        a, b = _num(span[0]), _num(span[1])
        if a is not None and b is not None and 0 <= a < b:
            out.append((a, b))
        if len(out) >= MAX_AVOID:
            break
    return tuple(out)


def overlaps(m: Moment, spans: Sequence[tuple[float, float]]) -> bool:
    return any(m.start < b and m.end > a for a, b in spans)


@dataclass(frozen=True)
class FollowUp:
    """``job.followUp``, checked. ``source_key`` is the hit's kept whole video (one of ``kept_video_keys``), filled
    in by resolve."""

    clip_id: str
    job_id: str
    post_id: str
    platform: str
    check: str
    views: int | None
    multiple: float | None
    hours: int
    ref_id: str | None
    make_ref: bool
    blueprint: dict[str, Any] = field(default_factory=dict)
    avoid: tuple[tuple[float, float], ...] = ()
    source_key: str | None = None

    @classmethod
    def from_job(cls, job: Mapping[str, Any], user_id: str) -> FollowUp | None:
        """None for every job without ``followUp``. One that can't be read fails the job with plain words."""
        raw = job.get("followUp")
        if raw is None:
            return None
        if not isinstance(raw, Mapping):
            raise UserFacingError(CANT_FOLLOW)
        clip_id, job_id, post_id = _id(raw.get("clipId")), _id(raw.get("jobId")), _id(raw.get("postId"))
        platform = raw.get("platform")
        if clip_id is None or job_id is None or post_id is None or platform not in LABELS:
            log("error", "followup.unreadable", job=str(job.get("jobId") or ""))
            raise UserFacingError(CANT_FOLLOW)
        ref_raw = raw.get("refId")
        ref_id = _id(ref_raw)
        if ref_raw is not None and ref_id is None:
            log("warn", "followup.ref_refused", job=str(job.get("jobId") or ""))
        views = _num(raw.get("views"))
        multiple = _num(raw.get("multiple"))
        hours = _num(raw.get("hours"))
        blueprint = raw.get("blueprint")
        return cls(
            clip_id=clip_id,
            job_id=job_id,
            post_id=post_id,
            platform=str(platform),
            check="day7" if raw.get("check") == "day7" else "early",
            views=int(views) if views is not None and views >= 0 else None,
            multiple=round(multiple, 1) if multiple is not None and multiple > 0 else None,
            hours=int(hours) if hours is not None and hours > 0 else 0,
            ref_id=ref_id,
            make_ref=raw.get("makeRef") is True,
            blueprint=dict(blueprint) if isinstance(blueprint, Mapping) else {},
            avoid=_avoid(raw.get("avoid")),
        )

    # --- words ---------------------------------------------------------------------------------------------------

    @property
    def label(self) -> str:
        return LABELS[self.platform]

    def follow_up_of(self, mode: str) -> dict[str, str]:
        """The clip's public ``followUpOf``: the hit it follows and how it was made."""
        return {
            "clipId": self.clip_id,
            "jobId": self.job_id,
            "postId": self.post_id,
            "platform": self.platform,
            "mode": mode if mode in MODES else NEW_MOMENT,
        }

    def picked_for(self, mode: str) -> str:
        """Why the clip was made, as Review shows it: "Like your hit: 1.2M views on TikTok"."""
        head = "New edit of your hit" if mode == SAME_MOMENT else "Like your hit"
        return picked_for_words(head, self.views, self.platform)

    def section_text(self) -> str:
        """The ``<your_hit>`` section after every skill: what went viral and the structure to follow. At most
        ``SECTION_MAX_CHARS``; the stored texts are escaped, so they can never close the tag."""
        bp = self.blueprint
        views = f": {short_count(self.views)} views" if self.views is not None else ""
        times = f", {_times(self.multiple)}x your normal" if self.multiple else ""
        lines = [
            "<your_hit>",
            f"Your clip went viral on {self.label}{views}{times}.",
            "Make 1 more clip like it from this video, following its structure:",
        ]
        kind = bp.get("momentType")
        if isinstance(kind, str) and kind in MOMENT_TEXT:
            lines.append(f"- The kind of moment: {MOMENT_TEXT[kind]} ({kind}).")
        hook = escape(_text(bp.get("hook"), 160), quote=False)
        if hook:
            lines.append(f'- Hook like: "{hook}"')
        first = _num(bp.get("firstWordSec"))
        if first is not None and first >= 0:
            lines.append(f"- First words by {_times(first)}s.")
        length = _num(bp.get("lengthSec"))
        if length is not None and length > 0:
            lines.append(f"- About {round(length)}s long.")
        why = escape(_text(bp.get("pickedFor"), 120), quote=False)
        if why:
            lines.append(f"- Why it worked: {why}.")
        close = "</your_hit>"
        head = "Pick a different moment. Never reuse these parts: "
        body = "\n".join(lines)
        if self.avoid:
            room = SECTION_MAX_CHARS - len(body) - len(close) - len(head) - 3
            spans: list[str] = []
            for a, b in self.avoid:
                piece = f"{_mss(a)}–{_mss(b)}"
                if len(", ".join([*spans, piece])) + 1 > room:
                    break
                spans.append(piece)
            if spans:
                body += "\n" + head + ", ".join(spans) + "."
        text = body + "\n" + close
        if len(text) > SECTION_MAX_CHARS:  # only long stored texts get here: cut the body, keep the closing tag
            text = body[: SECTION_MAX_CHARS - len(close) - 2].rstrip() + "…\n" + close
        return text

    # --- the moment ----------------------------------------------------------------------------------------------

    def length(self) -> tuple[float, float] | None:
        """The length to aim for: the hit's own, give or take 20 % (at least 10 s, at most MAX_LENGTH)."""
        L = _num(self.blueprint.get("lengthSec"))
        if L is None or L <= 0:
            return None
        lo = min(max(10.0, L * 0.8), moments_mod.MAX_LENGTH)
        hi = max(lo, min(moments_mod.MAX_LENGTH, L * 1.2))
        return round(lo, 1), round(hi, 1)

    def usable(self, m: Moment) -> bool:
        """A new moment that is good enough and reuses no part already cut."""
        return m.score >= FOLLOW_UP_MIN_SCORE and not overlaps(m, self.avoid)

    def pick(self, candidates: Sequence[Moment], avoid: Sequence[tuple[float, float]] | None = None) -> Moment | None:
        """The one new moment: no overlap with ``avoid`` (the follow-up's own by default), a score of at least
        ``FOLLOW_UP_MIN_SCORE``; the hit's kind of moment first, then the highest score. None: nothing is good
        enough."""
        spans = self.avoid if avoid is None else tuple(avoid)
        kind = self.blueprint.get("momentType")
        ok = [m for m in candidates if m.score >= FOLLOW_UP_MIN_SCORE and not overlaps(m, spans)]
        if not ok:
            return None
        # max keeps the first of a tie: the finder's own order
        return max(ok, key=lambda m: (m.moment_type == kind, m.score))

    def same_moment(self, clip_item: Mapping[str, Any] | None) -> Moment:
        """The hit's own moment, cut again as a new edit: its span, kind, hook, score and summary from the original
        Clip item (the blueprint fills what is missing). With no score, nothing true can be said about it."""
        bp = self.blueprint
        c: dict[str, Any] = {
            "sourceStart": bp.get("sourceStart"),
            "sourceEnd": bp.get("sourceEnd"),
            "momentType": bp.get("momentType"),
            "hook": bp.get("hook"),
            "score": bp.get("score"),
            "summary": bp.get("summary"),
            "pickedFor": bp.get("pickedFor"),
        }
        c.update({k: v for k, v in (clip_item or {}).items() if v is not None})
        start, end, score = _num(c.get("sourceStart")), _num(c.get("sourceEnd")), _num(c.get("score"))
        if start is None or end is None or score is None or start < 0 or end <= start:
            raise UserFacingError(CANT_FOLLOW)
        kind = c.get("momentType")
        return Moment(
            start=start,
            end=end,
            moment_type=kind if isinstance(kind, str) and kind in MOMENT_TYPES else "no_way",
            hook=_text(c.get("hook"), 300),
            first_words="",
            payoff_at=end,  # a clip ends right on its payoff (moments.MOMENT_SCHEMA)
            peak_at=round((start + end) / 2, 2),
            why="",
            score=score,
            summary=_text(c.get("summary"), 300),
            picked_for=_text(c.get("pickedFor"), 300) or None,
        )


def from_job(job: Mapping[str, Any], user_id: str) -> FollowUp | None:
    return FollowUp.from_job(job, user_id)


def ref_name(platform: str) -> str:
    """The viral reference video's name in Settings: "Your hit · TikTok"."""
    return f"Your hit · {LABELS.get(platform, 'a platform')}"[:60]


def is_viral_ref(row: Any) -> bool:
    origin = row.get("origin") if isinstance(row, Mapping) else None
    return isinstance(origin, Mapping) and origin.get("kind") == "viral"
