"""Library › This week: a week's kept clips sorted by views and the owner's "Best this week" picks (§16.2, §16.3).

A week is an ISO week id (``2026-W46``). The web sends the owner's local Monday 00:00 and next Monday 00:00 as UTC
instants (``from``/``to``), so a week follows the owner's time zone (167 or 169 hours around a DST change). A clip
belongs to the week holding its anchor: its earliest ``postedAt``, else ``decidedAt`` (kept, not posted yet).
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from . import clips, db, ranges, s3
from .clock import parse
from .performance import anchor_at, latest_by_platform
from .stats import STATS_ORDER
from .together import together

Item = dict[str, Any]
WEEK_ID = re.compile(r"^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$")
WEEK_STATUSES = frozenset({"confirmed", "publishing", "posted", "failed"})
MIN_HOURS, MAX_HOURS = 167, 169
MONDAY_SLACK = timedelta(hours=14)
MAX_PICKS = 10
LEARN_STATES = ("none", "learning", "done", "skipped", "failed")
SUMMARY_FIELDS = ("week", "from", "to", "clipIds", "savedAt", "learnState", "learningId")
BAD_WEEK = "That week does not look right. Go back to This week."
TOTAL_FIELDS = ("views", "likes", "comments", "shares")


def iso_monday(week: str) -> datetime | None:
    """00:00 UTC of the ISO Monday of ``week``, or None when the id is not a real ISO week (e.g. W53 of a year
    that has only 52)."""
    m = WEEK_ID.match(week or "")
    if not m:
        return None
    try:
        return datetime.fromisocalendar(int(m.group(1)), int(m.group(2)), 1).replace(tzinfo=UTC)
    except ValueError:
        return None


def week_bounds_ok(week: str, from_: str | None, to: str | None) -> tuple[datetime, datetime] | None:
    """The parsed (from, to) when they fit ``week``: 167–169 hours apart and ``from`` within 14 h of the ISO
    Monday 00:00 UTC (every time zone's local Monday midnight is). None otherwise."""
    monday = iso_monday(week)
    start, end = parse(from_), parse(to)
    if monday is None or start is None or end is None:
        return None
    hours = (end - start).total_seconds() / 3600
    if not MIN_HOURS <= hours <= MAX_HOURS or abs(start - monday) > MONDAY_SLACK:
        return None
    return start, end


def public_week(item: Mapping[str, Any]) -> Item:
    """``WeekSummary`` (also the ``week`` live event). Internal fields (``revision``, ``unpickedClipIds``) stay."""
    out: Item = {k: item[k] for k in SUMMARY_FIELDS if k in item and item[k] is not None}
    out["clipIds"] = [str(c) for c in item.get("clipIds") or []]
    if out.get("learnState") not in LEARN_STATES:
        out["learnState"] = "none"
    return out


def get_week(store: db.Store, user_id: str, week: str) -> Item | None:
    return store.get(db.user_pk(user_id), db.week_sk(week))


def _views_of(post: Item) -> int | None:
    metrics = post.get("metrics")
    views = metrics.get("views") if isinstance(metrics, dict) else None
    return int(views) if isinstance(views, int | float) and not isinstance(views, bool) else None


# The view count each app's money rate is based on (docs/CONTRACTS.md §21.3): YouTube engaged views (no replays),
# Facebook first plays (no replays), X impressions. Other apps, or a post without the better number yet, use views.
PAID_VIEW_FIELD = {"youtube": "engagedViews", "facebook": "initialPlays", "x": "impressions"}


def _paid_views_of(platform: str, post: Item) -> int | None:
    metrics = post.get("metrics")
    extra = metrics.get("extra") if isinstance(metrics, dict) else None
    field = PAID_VIEW_FIELD.get(platform)
    if field and isinstance(extra, dict):
        better = extra.get(field)
        if isinstance(better, int | float) and not isinstance(better, bool) and better >= 0:
            return int(better)
    return _views_of(post)


# What This week reads of a post (§96): the numbers it adds up and the fields that place and group it. ``extra`` only for
# the three values that stand in for views (``PAID_VIEW_FIELD``).
POST_FIELDS = (
    "type",
    "postId",
    "clipId",
    "platform",
    "status",
    "postedAt",
    "privacy",
    *(f"metrics.{k}" for k in TOTAL_FIELDS),
    *(f"metrics.extra.{k}" for k in ("engagedViews", "initialPlays", "impressions")),
)


def entry_calls(
    store: db.Store, user_id: str, *, post_fields: Sequence[str] | None = None, now: datetime | None = None
) -> tuple[list[Callable[[], list[Item]]], list[Callable[[], list[Item]]]]:
    """The reads of ``week_entries`` as calls to run side by side: the clips' slices (only the kept statuses come
    back) and the posts' slices (§96). Join with ``entries_from``."""
    pk = db.user_pk(user_id)
    clip_calls = ranges.calls(store, pk, "CLIP#", now=now, where_in=("status", WEEK_STATUSES))
    post_calls = ranges.calls(store, pk, "POST#", now=now, fields=post_fields)
    return clip_calls, post_calls


def entries_from(
    clip_parts: list[list[Item]], post_parts: list[list[Item]], start: datetime, end: datetime
) -> list[tuple[Item, list[Item], str]]:
    clip_items = [c for c in ranges.joined(clip_parts) if c.get("type") == "clip"]
    by_clip = clips.posts_by_clip([p for p in ranges.joined(post_parts) if p.get("type") == "post"])
    out = []
    for clip in clip_items:
        if clip.get("status") not in WEEK_STATUSES:
            continue
        clip_posts = by_clip.get(str(clip["clipId"]), [])
        anchor = anchor_at(clip, clip_posts)
        moment = parse(anchor)
        if moment is not None and start <= moment < end:
            out.append((clip, clip_posts, anchor))
    return out


def week_entries(
    store: db.Store, user_id: str, start: datetime, end: datetime, *, post_fields: Sequence[str] | None = None
) -> list[tuple[Item, list[Item], str]]:
    """(Clip item, its posts, anchorAt) for every kept clip anchored in [start, end). Single owner: reading all of
    the owner's clips and posts is small, and the filter runs here. The slices of both are read at once (§96);
    ``post_fields``: only these attributes of each post."""
    clip_calls, post_calls = entry_calls(store, user_id, post_fields=post_fields)
    found = together(*clip_calls, *post_calls)
    return entries_from(found[: len(clip_calls)], found[len(clip_calls) :], start, end)


def week_clip(clip: Item, clip_posts: list[Item], anchor: str, week: str, media: s3.Media | None) -> Item:
    by_platform = latest_by_platform(clip_posts)
    measured = [p for p in clip_posts if p.get("status") == "posted" and isinstance(p.get("metrics"), dict)]
    totals = {
        k: sum(
            int(v) if isinstance(v := p["metrics"].get(k), int | float) and not isinstance(v, bool) else 0
            for p in measured
        )
        for k in TOTAL_FIELDS
    }
    views: Item = {}
    paid_views: Item = {}
    for platform in STATS_ORDER:
        post = by_platform.get(platform)
        # A private post (TikTok before app approval) never gets numbers: leave it out rather than promise some.
        if post is not None and post.get("status") == "posted" and post.get("privacy") != "private":
            views[platform] = _views_of(post)
            paid_views[platform] = _paid_views_of(platform, post)
    return {
        "clip": clips.public_clip(clip, media, posts=clip_posts, video=False),
        "anchorAt": anchor,
        "posted": any(p.get("status") == "posted" for p in clip_posts),
        "totals": totals,
        "views": views,
        "paidViews": paid_views,
        "best": clip.get("best") is True and clip.get("bestWeek") == week,
    }


def week_rows(entries: list[tuple[Item, list[Item], str]], week: str, media: s3.Media | None) -> list[Item]:
    """The week's ``WeekClip[]``, sorted by total views (high first), then newest anchor first."""
    rows = [week_clip(c, p, a, week, media) for c, p, a in entries]
    rows.sort(key=lambda r: str(r["anchorAt"]), reverse=True)
    rows.sort(key=lambda r: int(r["totals"]["views"]), reverse=True)
    return rows


def week_clips(
    store: db.Store, user_id: str, from_: datetime, to: datetime, *, week: str = "", media: s3.Media | None = None
) -> list[Item]:
    """The week's ``WeekClip[]``, sorted by total views (high first), then newest anchor first."""
    return week_rows(week_entries(store, user_id, from_, to, post_fields=POST_FIELDS), week, media)


def summary_for(item: Item | None, week: str, from_: str, to: str) -> Item:
    if item is None:
        return {"week": week, "from": from_, "to": to, "clipIds": [], "learnState": "none"}
    return public_week(item)


def week_view(
    store: db.Store,
    user_id: str,
    week: str,
    *,
    start: datetime,
    end: datetime,
    from_: str,
    to: str,
    media: s3.Media | None = None,
    item: Item | None = None,
) -> Item:
    from .learn import public_learning
    from .money.view import week_revenue_from, week_revenue_reads

    # Everything the view reads that does not depend on another read, at once (§96): the week's own item (unless the
    # caller has it), the clip and post slices, and each platform's reported days.
    clip_calls, post_calls = entry_calls(store, user_id, post_fields=POST_FIELDS)
    monday = iso_monday(week)
    reads = week_revenue_reads(store, user_id) if monday is not None else []
    own = [] if item is not None else [lambda: get_week(store, user_id, week)]
    found = together(*own, *clip_calls, *post_calls, *(call for _, call in reads))
    if own:
        item = found.pop(0)
    clip_parts, found = found[: len(clip_calls)], found[len(clip_calls) :]
    post_parts, found = found[: len(post_calls)], found[len(post_calls) :]
    view = summary_for(item, week, from_, to)
    view["clips"] = week_rows(entries_from(clip_parts, post_parts, start, end), week, media)
    # A stored pick whose clip has since moved to another week (its first post landed after Sunday) is not shown
    # as picked here; the next save of this week drops it (routes/weeks.py).
    listed = {str(row["clip"]["clipId"]) for row in view["clips"]}
    view["clipIds"] = [c for c in view["clipIds"] if c in listed]
    # §25.5: each platform's reported money for the week (its own currency, its estimate tag), only when reported.
    revenue = week_revenue_from(dict(zip((p for p, _ in reads), found, strict=True)), monday.date()) if monday else {}
    if revenue:
        view["revenueByPlatform"] = revenue
    learning_id = (item or {}).get("learningId")
    if learning_id:
        learning = store.get(db.user_pk(user_id), db.learning_sk(str(learning_id)))
        if learning is not None:
            view["learning"] = public_learning(learning)
    return view


def posted_post_ids(clip_posts: list[Item]) -> list[str]:
    return [str(p["postId"]) for p in clip_posts if p.get("status") == "posted"]
