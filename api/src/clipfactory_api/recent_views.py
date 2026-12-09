"""Views in the last 48 hours: Home's views card (docs/CONTRACTS.md §70).

The owner (2026-12-09), of the card that said "views after 48 hours": "make sure that it is in the last 48 hours".
For each post: its latest views minus the views it had at the start of the window. The start is the newest STAT#
snapshot at or before ``now - hours`` (§16.3, kept 90 days). A post posted inside the window started at 0. A post whose
numbers were not read inside the window gained nothing that the app saw, so it adds 0 (posts past ``pollWindowDays``
are no longer read, so they add 0). A post posted before the window with no snapshot before it (first read late,
or views that came only with Instagram's slow insights) starts at its first snapshot inside the window that carries
views: never a view that may have come before the window. A post the owner marked "It's on TikTok" is never taken as
starting at 0 (its ``postedAt`` is the tap).

Only posts read inside the window cost a Query (newest first, ``Limit``), side by side, so ~400 posts stay fast.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Any

from . import db
from .clock import iso, parse

Item = dict[str, Any]
HOURS = 48
WORKERS = 8
# Snapshots read per post to find one that carries views (a refresh that did not read views leaves them out): a few
# first, then, only when none of those does, up to a window's worth with a filter (snapshots at most every 15 min).
LOOK = 5
LOOK_FAR = 200


def _views(value: Any) -> int | None:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) else None


def _read_at(post: Mapping[str, Any]) -> datetime | None:
    m = post.get("metrics") or {}
    stamp = m.get("metricsUpdatedAt") or m.get("checkedAt")
    try:
        return parse(stamp) if isinstance(stamp, str) else None
    except ValueError:
        return None


def _posted_at(post: Mapping[str, Any]) -> datetime | None:
    stamp = post.get("postedAt")
    try:
        return parse(stamp) if isinstance(stamp, str) else None
    except ValueError:
        return None


def _first_views(items: Iterable[Mapping[str, Any]]) -> int | None:
    for item in items:
        v = _views(item.get("views"))
        if v is not None:
            return v
    return None


def start_views(store: db.Store, pk: str, post_id: str, since: str) -> int | None:
    """The views a post had at ``since``: its newest snapshot at or before then that carries views, else its first such
    snapshot after (inside the window). None: none of those carries views."""
    prefix = db.stat_prefix(post_id)
    before = store.query_between(pk, prefix, f"{prefix}{since}", newest_first=True, limit=LOOK)
    found = _first_views(before)
    if found is None and len(before) == LOOK:
        found = _first_views(
            store.query_between(pk, prefix, f"{prefix}{since}", newest_first=True, limit=LOOK_FAR, having="views")
        )
    if found is not None:
        return found
    # "~" sorts after every ISO character, so this is the window side of the post's snapshots, oldest first.
    return _first_views(store.query_between(pk, f"{prefix}{since}", f"{prefix}~", limit=LOOK_FAR, having="views"))


def _starts_at_zero(post: Mapping[str, Any], since: datetime) -> bool:
    """Posted inside the window by Clip Factory or the Mac. A post the owner put up himself ("It's on TikTok", ``by``
    "you" without ``via`` "mac") has ``postedAt`` = when he tapped, not when it went up, so its start is read."""
    if post.get("by") == "you" and post.get("via") != "mac":
        return False
    posted = _posted_at(post)
    return posted is not None and posted > since


def gained(post: Mapping[str, Any], start: int | None) -> int:
    """One post's views inside the window, never below 0 (a platform can lower a count)."""
    latest = _views((post.get("metrics") or {}).get("views"))
    if latest is None:
        return 0
    return max(0, latest - (start if start is not None else latest))


def recent_views(store: db.Store, user_id: str, all_posts: list[Item], now: datetime, hours: int = HOURS) -> Item:
    """``RecentViews``: ``{hours, since, views, posts}``; ``posts`` counts the posts that gained views."""
    since_dt = now - timedelta(hours=hours)
    since = iso(since_dt)
    pk = db.user_pk(user_id)
    fresh: list[Item] = []  # posted inside the window: started at 0
    to_read: list[Item] = []  # posted before, read inside: needs its start
    for p in all_posts:
        if _views((p.get("metrics") or {}).get("views")) is None:
            continue
        read = _read_at(p)
        if read is None or read <= since_dt:
            continue
        (fresh if _starts_at_zero(p, since_dt) else to_read).append(p)
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        starts = list(pool.map(lambda p: start_views(store, pk, str(p["postId"]), since), to_read))
    gains = [gained(p, 0) for p in fresh] + [gained(p, s) for p, s in zip(to_read, starts, strict=True)]
    return {"hours": hours, "since": since, "views": sum(gains), "posts": sum(1 for g in gains if g > 0)}
