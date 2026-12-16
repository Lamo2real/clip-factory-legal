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

The readings are kept as one text value, ``viewsSeenText`` (``at views n`` per reading, ``;`` between them, §76): a list
of lists came back from every full read of a post as up to 200 small typed values, which made each post read slower
the longer the list grew. The stats Lambda writes the text and removes the old list in the same UpdateItem, so a post
moves over at its next snapshot; a post that has only the old list (one no longer read) is still understood.

The posts themselves are read in age slices side by side (§80): DynamoDB reads every post whole, whatever comes back, so
one Query over ~440 posts walked several pages one after another. A post's id is a ULID that starts with the time it
was made, so the ``POST#`` range splits by age into slices that together hold exactly the same posts.
"""

from __future__ import annotations

import time
from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from functools import partial
from itertools import pairwise
from typing import Any

from . import db, ids
from .clock import iso, parse
from .log import log
from .together import together

Item = dict[str, Any]
HOURS = 48
# What the sum reads of a post (``post_items``) and of a snapshot.
# Of ``metrics`` only the three values the sum reads (§81): the rest of the map (the watch graph ``retention``, ``extra``)
# came back with every post and was most of the read.
POST_FIELDS = (
    "postId",
    "metrics.views",
    "metrics.metricsUpdatedAt",
    "metrics.checkedAt",
    "postedAt",
    "by",
    "via",
    "viewsSeenText",
    "viewsSeen",
    "viewsSeenCount",
    # For the 5 dots (§86, ``last_five``): small values only, never the whole ``postOptions`` map.
    "clipId",
    "status",
    "postOptions.test",
)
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
# Where the ``POST#`` range is cut for the side-by-side read (§80), in days before now: the newest posts (the ones
# read most often, so with the most readings) get the narrowest slices.
SLICE_DAYS = (1, 3, 7, 14, 30)
POST_LO = "POST#"
POST_HI = "POST#\U0010ffff"  # above every POST# key (the highest character there is)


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


def seen_after(post: Mapping[str, Any], at: str, views: Any, now: datetime) -> tuple[str, int] | None:
    """The stats Lambda's ``viewsSeenText`` once a snapshot taken at ``at`` with ``views`` is written, and the ``n`` it
    carries (``viewsSeenCount`` + 1, counted up in the same UpdateItem); None when the reading carries no views (then
    nothing changes). Older readings past ``SEEN_KEEP`` go, except the newest of them; then at most ``SEEN_CAP``. The
    readings are taken from the text, else from the old list (``viewsSeen``), which the same update removes."""
    v = _views(views)
    if v is None:
        return None
    count = post.get("viewsSeenCount")
    n = (count if isinstance(count, int) and not isinstance(count, bool) else 0) + 1
    old = [e for e in seen_entries(post) or [] if e is not None and e[0] != at]
    seen = [*old, (at, v, n)]
    cutoff = iso(now - SEEN_KEEP)
    older = [e for e in seen if e[0] <= cutoff]
    kept = [*older[-1:], *(e for e in seen if e[0] > cutoff)]
    return pack(kept[-SEEN_CAP:]), n


def pack(entries: Iterable[tuple[str, int, int]]) -> str:
    """``viewsSeenText``: ``at views n`` per reading, oldest first, ``;`` between them."""
    return ";".join(f"{at} {views} {n}" for at, views, n in entries)


def _unpack(piece: str) -> tuple[str, int, int] | None:
    parts = piece.split(" ")
    if len(parts) != 3 or not parts[0]:
        return None
    try:
        views, n = int(parts[1]), int(parts[2])
    except ValueError:
        return None
    return parts[0], views, n


def _entry(entry: Any) -> tuple[str, int, int] | None:
    """One reading of the old list (``[at, views, n]``)."""
    if not isinstance(entry, list | tuple) or len(entry) != 3 or not isinstance(entry[0], str):
        return None
    views, n = _views(entry[1]), entry[2]
    if views is None or not isinstance(n, int) or isinstance(n, bool):
        return None
    return entry[0], views, n


def seen_entries(post: Mapping[str, Any]) -> list[tuple[str, int, int] | None] | None:
    """The post's readings, oldest first, from ``viewsSeenText`` or else the old ``viewsSeen`` list; an entry that
    cannot be read is None (then nothing is proved past it). None: the post keeps no readings."""
    text = post.get("viewsSeenText")
    if isinstance(text, str):
        return [_unpack(piece) for piece in text.split(";")] if text else []
    raw = post.get("viewsSeen")
    return [_entry(e) for e in raw] if isinstance(raw, list) else None


def start_from_seen(post: Mapping[str, Any], since_dt: datetime) -> int | None:
    """The start from the post's own ``viewsSeen``, or None when it cannot be proved to equal the snapshot rule's.

    Proved: walking back from the newest reading, the ``n`` are ``viewsSeenCount``, one less, one less… (none was
    lost: two refreshes at once both count up, but only one list is kept, which leaves a gap). In that unbroken run,
    the newest reading at or before ``since`` is the start, when it is within ``SEEN_REACH`` before ``since``."""
    count = post.get("viewsSeenCount")
    entries = seen_entries(post)
    if not isinstance(count, int) or isinstance(count, bool) or entries is None:
        return None
    since, reach = iso(since_dt), iso(since_dt - SEEN_REACH)
    expect = count
    for found in reversed(entries):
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


def slices(now: datetime) -> list[tuple[str, str]]:
    """The ``POST#`` range cut by age, newest slice first: ``(lo, hi)`` pairs that meet end to end and together cover
    every ``POST#`` key. A cut is a ULID time prefix, shorter than any id, so no id sits on a cut."""
    now_ms = int(now.timestamp() * 1000)
    cuts = [POST_LO + ids.time_prefix(now_ms - days * 86_400_000) for days in sorted(SLICE_DAYS, reverse=True)]
    bounds = [POST_LO, *cuts, POST_HI]
    return list(reversed(list(pairwise(bounds))))


def post_items(store: db.Store, user_id: str, now: datetime) -> list[Item]:
    """The owner's posts, newest first, with only what ``recent_views`` reads: every slice side by side (§80)."""
    pk = db.user_pk(user_id)
    parts = together(
        *[partial(store.query_between_all, pk, lo, hi, newest_first=True, fields=POST_FIELDS) for lo, hi in slices(now)]
    )
    seen: set[str] = set()
    out: list[Item] = []
    for p in (p for part in parts for p in part):
        key = str(p.get("postId") or "")
        if key and key in seen:
            continue
        seen.add(key)
        out.append(p)
    return out


def recent_views(
    store: db.Store,
    user_id: str,
    all_posts: list[Item],
    now: datetime,
    hours: int = HOURS,
    *,
    posts_ms: int | None = None,
) -> Item:
    """``RecentViews``: ``{hours, since, views, posts}``; ``posts`` counts the posts that gained views. Logs one
    ``views.recent`` line with numbers only (§76): how many posts, how many needed a start, how many of those the
    readings proved, how many took a Query, and the time of the post read (``posts_ms``) and of the Queries."""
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
    began = time.perf_counter()
    looked = iter(together(*[partial(start_views, store, pk, str(p["postId"]), since) for p in unknown]))
    log(
        "info",
        "views.recent",
        posts=len(all_posts),
        fresh=len(fresh),
        read=len(to_read),
        proved=len(to_read) - len(unknown),
        looked=len(unknown),
        postsMs=posts_ms,
        lookMs=round((time.perf_counter() - began) * 1000),
    )
    starts = [k if k is not None else next(looked) for k in known]
    gains = [gained(p, 0) for p in fresh] + [gained(p, s) for p, s in zip(to_read, starts, strict=True)]
    return {"hours": hours, "since": since, "views": sum(gains), "posts": sum(1 for g in gains if g > 0)}
