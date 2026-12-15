"""The 5 dots under Home's and Library's views number: the owner's last 5 posts (docs/CONTRACTS.md §85).

The owner (2026-12-14), asked whether the dots should be his last 5 posts or go: "Last 5 posts".
A post, for him, is one clip, however many apps it went to: posts are grouped by ``clipId`` and their ``metrics.views``
summed. Only real posts count: ``status`` "posted", or "mac" with numbers; never a Private test run's post (§46.8); a
post with neither ``postedAt`` nor a reading time is passed over. A clip's time is its first post's. A dot is bright
("good") when its clip's views are at or above the median of the clips posted in the last 30 days (the 5 included).
Newest first; fewer than 5 posted clips give fewer dots, none give none. ``web/src/lib/lastFive.ts`` is the same rule.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from statistics import median
from typing import Any

from . import posts
from .clock import parse

DOTS = 5
POOL = timedelta(days=30)


def _views(value: Any) -> int | None:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def _at(post: Mapping[str, Any]) -> datetime | None:
    m = post.get("metrics") or {}
    for stamp in (post.get("postedAt"), m.get("metricsUpdatedAt"), m.get("checkedAt")):
        if isinstance(stamp, str) and stamp:
            try:
                return parse(stamp)
            except ValueError:
                continue
    return None


def counts(post: Mapping[str, Any]) -> bool:
    """A real post: posted (or the Mac's with numbers), never a Private test run's."""
    if posts.is_private_test(post):
        return False
    status = post.get("status")
    if status == "posted":
        return True
    return status == "mac" and _views((post.get("metrics") or {}).get("views")) is not None


def last_five(all_posts: Iterable[Mapping[str, Any]], now: datetime) -> list[dict[str, Any]]:
    """``RecentViews.lastFive``: ``[{clipId, views, good}]``, newest first, at most 5."""
    clips: dict[str, tuple[datetime, int]] = {}
    for p in all_posts:
        clip_id = p.get("clipId")
        if not isinstance(clip_id, str) or not clip_id or not counts(p):
            continue
        at = _at(p)
        if at is None:
            continue
        views = _views((p.get("metrics") or {}).get("views")) or 0
        first, total = clips.get(clip_id, (at, 0))
        clips[clip_id] = (min(first, at), total + views)
    ordered = sorted(clips.items(), key=lambda kv: (kv[1][0], kv[0]), reverse=True)
    shown = ordered[:DOTS]
    if not shown:
        return []
    since = now - POOL
    pool = {cid: v for cid, (at, v) in ordered if at >= since}
    pool.update({cid: v for cid, (_, v) in shown})
    mid = median(pool.values())
    return [{"clipId": cid, "views": v, "good": v > 0 and v >= mid} for cid, (_, v) in shown]
