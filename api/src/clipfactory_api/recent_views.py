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
Every read brings back only the attributes the sum needs (§72). A post whose latest views are 0 gains nothing
whatever its start, so it costs no Query either. The snapshots' keys hold their exact read time, so they cannot be
fetched by key (BatchGetItem), and one Query over the owner's ``STAT#`` range would read every post's 90 days.

So the stats Lambda keeps the running list on the post itself (``viewsSeen``, written by ``seen_after`` in the same
UpdateItem as the snapshot): ``[at, views, n]`` for each snapshot that carries views, ``n`` counting them, with
``viewsSeenCount`` (counted up atomically) the last ``n``. The start is read from it, with no Query, when it can be
proved to be exactly the snapshot rule's answer (``start_from_seen``); otherwise the Query path above runs, unchanged.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from functools import partial
from typing import Any

from . import db
from .clock import iso, parse
from .together import together

Item = dict[str, Any]
HOURS = 48
# What the sum reads of a post (``post_items``) and of a snapshot.
POST_FIELDS = ("postId", "metrics", "postedAt", "by", "via", "viewsSeen", "viewsSeenCount")
SNAP_FIELDS = ("views",)
# ``viewsSeen``: the readings newer than ``SEEN_KEEP`` before the write, plus always the newest one older than that, and
# at most ``SEEN_CAP`` of them (snapshots are at least 15 minutes apart, so 48 hours is under 200). 48 hours is exactly
# what the card needs: the reading at or before any later window start is still there, so the post item stays small.
SEEN_KEEP = timedelta(hours=HOURS)
SEEN_CAP = 200
# A start taken from ``viewsSeen`` is at most this long before the window's start. Snapshots are at least 15 minutes
# apart (§16.3; the first and the final one may be closer), so at most 195 lie between: the Query path's filtered look
# back (``LOOK_FAR``, 200 items) always reaches it, and it is far inside the snapshots' 90 days.
SEEN_REACH = timedelta(hours=48)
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
    before = store.query_between(pk, prefix, f"{prefix}{since}", newest_first=True, limit=LOOK, fields=SNAP_FIELDS)
    found = _first_views(before)
    if found is None and len(before) == LOOK:
        found = _first_views(
            store.query_between(
                pk, prefix, f"{prefix}{since}", newest_first=True, limit=LOOK_FAR, having="views", fields=SNAP_FIELDS
            )
        )
    if found is not None:
        return found
    # "~" sorts after every ISO character, so this is the window side of the post's snapshots, oldest first.
    return _first_views(
        store.query_between(pk, f"{prefix}{since}", f"{prefix}~", limit=LOOK_FAR, having="views", fields=SNAP_FIELDS)
    )


def seen_after(post: Mapping[str, Any], at: str, views: Any, now: datetime) -> tuple[list[list[Any]], int] | None:
    """The stats Lambda's ``viewsSeen`` once a snapshot taken at ``at`` with ``views`` is written, and the ``n`` it
    carries (``viewsSeenCount`` + 1, counted up in the same UpdateItem); None when the reading carries no views (then
    nothing changes). Older readings past ``SEEN_KEEP`` go, except the newest of them; then at most ``SEEN_CAP``."""
    if _views(views) is None:
        return None
    count = post.get("viewsSeenCount")
    n = (count if isinstance(count, int) and not isinstance(count, bool) else 0) + 1
    old = [list(e) for e in post.get("viewsSeen") or [] if _entry(e) is not None and str(e[0]) != at]
    seen = [*old, [at, views, n]]
    cutoff = iso(now - SEEN_KEEP)
    older = [e for e in seen if str(e[0]) <= cutoff]
    kept = [*older[-1:], *(e for e in seen if str(e[0]) > cutoff)]
    return kept[-SEEN_CAP:], n


def _entry(entry: Any) -> tuple[str, int, int] | None:
    if not isinstance(entry, list | tuple) or len(entry) != 3 or not isinstance(entry[0], str):
        return None
    views, n = _views(entry[1]), entry[2]
    if views is None or not isinstance(n, int) or isinstance(n, bool):
        return None
    return entry[0], views, n


def start_from_seen(post: Mapping[str, Any], since_dt: datetime) -> int | None:
    """The start from the post's own ``viewsSeen``, or None when it cannot be proved to equal the snapshot rule's.

    Proved: walking back from the newest reading, the ``n`` are ``viewsSeenCount``, one less, one less… (none was
    lost: two refreshes at once both count up, but only one list is kept, which leaves a gap). In that unbroken run,
    the newest reading at or before ``since`` is the start, when it is within ``SEEN_REACH`` before ``since``."""
    count = post.get("viewsSeenCount")
    raw = post.get("viewsSeen")
    if not isinstance(count, int) or isinstance(count, bool) or not isinstance(raw, list):
        return None
    since, reach = iso(since_dt), iso(since_dt - SEEN_REACH)
    expect = count
    for entry in reversed(raw):
        found = _entry(entry)
        if found is None or found[2] != expect:
            return None
        at, views, _ = found
        if at <= since:
            return views if at >= reach else None
        expect -= 1
    return None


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


def post_items(store: db.Store, user_id: str) -> list[Item]:
    """The owner's posts with only what ``recent_views`` reads."""
    return store.query_all(db.user_pk(user_id), "POST#", newest_first=True, fields=POST_FIELDS)


def recent_views(store: db.Store, user_id: str, all_posts: list[Item], now: datetime, hours: int = HOURS) -> Item:
    """``RecentViews``: ``{hours, since, views, posts}``; ``posts`` counts the posts that gained views."""
    since_dt = now - timedelta(hours=hours)
    since = iso(since_dt)
    pk = db.user_pk(user_id)
    fresh: list[Item] = []  # posted inside the window: started at 0
    to_read: list[Item] = []  # posted before, read inside: needs its start
    for p in all_posts:
        latest = _views((p.get("metrics") or {}).get("views"))
        if latest is None or latest == 0:  # gains nothing (views are never below 0), so needs no start
            continue
        read = _read_at(p)
        if read is None or read <= since_dt:
            continue
        (fresh if _starts_at_zero(p, since_dt) else to_read).append(p)
    # From the post's own ``viewsSeen`` when it proves the start; the rest side by side on the shared pool (at most 8
    # at a time), with no pool to start per request.
    known = [start_from_seen(p, since_dt) for p in to_read]
    unknown = [p for p, k in zip(to_read, known, strict=True) if k is None]
    looked = iter(together(*[partial(start_views, store, pk, str(p["postId"]), since) for p in unknown]))
    starts = [k if k is not None else next(looked) for k in known]
    gains = [gained(p, 0) for p in fresh] + [gained(p, s) for p, s in zip(to_read, starts, strict=True)]
    return {"hours": hours, "since": since, "views": sum(gains), "posts": sum(1 for g in gains if g > 0)}
