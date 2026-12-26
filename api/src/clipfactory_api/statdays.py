"""The Stats page's small read (docs/CONTRACTS.md §129, ADR-192).

``STATDAY#{postId}`` holds, for each day, the last views and likes of that post's ``STAT#`` snapshots, so one Query
over ``STATDAY#`` answers what took a Query over every snapshot of every post. The stats poller adds each snapshot here
right after writing it; ``backfill`` fills posts from before from their ``STAT#`` items.

Item: ``days`` maps ``YYYY-MM-DD`` to ``"time views likes [viewsTime likesTime]"``; ``to`` is the newest reading held;
``from`` is where the summary starts to be whole ("" = from the post's first snapshot); ``rev`` guards two writers.
Whatever it does not cover is read from ``STAT#``, gently: a few posts at once, a set number of items a second.
"""

from __future__ import annotations

import contextlib
import threading
import time
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime, timedelta
from functools import partial
from typing import Any

from . import db
from .clock import iso, parse
from .errors import busy
from .log import log
from .together import together

Item = dict[str, Any]
PREFIX = "STATDAY#"
FIELDS = ("at", "views", "likes")
# About 1,300 read units a second (a snapshot is near 330 bytes), under half of one partition's 3,000.
ITEMS_PER_SECOND = 30_000
PAGE_ITEMS = 500
AT_ONCE = 4  # posts read from STAT# side by side
READ_SECONDS = 20.0  # the API gives up at 29 s: past this the page is asked to try again
TRIES = 8
POLL_DAYS = 35  # a post is read for 30 days, so snapshots reach this much further back than their 90


def sk(post_id: str) -> str:
    return f"{PREFIX}{post_id}"


class _Pace:
    """Holds the ``STAT#`` reads of this container to ``ITEMS_PER_SECOND``, with one second of head start."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ready = 0.0

    def took(self, items: int) -> None:
        with self._lock:
            now = time.monotonic()
            self._ready = max(self._ready, now - 1.0) + items / ITEMS_PER_SECOND
            wait = self._ready - now
        if wait > 0:
            time.sleep(wait)


_pace = _Pace()

# --- the day entries --------------------------------------------------------------------------------------------------

# One day while being merged: the newest time of any reading, then (time, value) of the views and of the likes.
Day = tuple[str, tuple[str, str], tuple[str, str]]


def _number(value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return "-"
    return str(int(value)) if value == int(value) else str(float(value))


def _value(text: str) -> int | float:
    return float(text) if "." in text else int(text)


def _decode(text: str) -> Day:
    parts = text.split(" ")
    at, views, likes = parts[:3]
    views_at, likes_at = parts[3:5] if len(parts) == 5 else (at, at)
    return at, (views_at, views), (likes_at, likes)


def _encode(day: Day) -> str:
    at, (views_at, views), (likes_at, likes) = day
    views_at, likes_at = at if views == "-" else views_at, at if likes == "-" else likes_at
    base = f"{at} {views} {likes}"
    return base if views_at == likes_at == at else f"{base} {views_at} {likes_at}"


def _later(a: tuple[str, str], b: tuple[str, str]) -> tuple[str, str]:
    """The newer of two ``(time, value)``; a reading that says nothing never replaces one that does."""
    if a[1] == "-" or b[1] == "-":
        return a if b[1] == "-" else b
    return b if b[0] >= a[0] else a


def _merge(days: dict[str, str], readings: Iterable[Mapping[str, Any]]) -> str:
    """Adds ``readings`` (``at``, ``views``, ``likes``) to ``days``; returns the newest time among them."""
    newest = ""
    for reading in readings:
        moment = parse(reading.get("at"))
        if moment is None:
            continue
        stamp = iso(moment)
        newest = max(newest, stamp)
        day, at = stamp[:10], stamp[11:-1]
        new: Day = (at, (at, _number(reading.get("views"))), (at, _number(reading.get("likes"))))
        if day in days:
            old = _decode(days[day])
            new = (max(old[0], at), _later(old[1], new[1]), _later(old[2], new[2]))
        days[day] = _encode(new)
    return newest


def readings_of(item: Mapping[str, Any], cutoff: str) -> list[Item]:
    """The summary as snapshots for ``kpis``, oldest first, without any older than ``cutoff`` (their ``STAT#`` items
    have expired)."""
    out: list[Item] = []
    for day, text in sorted((item.get("days") or {}).items()):
        at, views, likes = _decode(str(text))
        found: dict[str, Item] = {}
        for key, (moment, value) in (("views", views), ("likes", likes)):
            if value != "-":
                stamp = f"{day}T{moment}Z"
                found.setdefault(stamp, {"at": stamp})[key] = _value(value)
        if not found:
            found[f"{day}T{at}Z"] = {"at": f"{day}T{at}Z"}  # a snapshot with no numbers still counts as one
        out += [found[stamp] for stamp in sorted(found) if stamp >= cutoff]
    return out


# --- writing ----------------------------------------------------------------------------------------------------------


def _save(
    store: db.Store,
    pk: str,
    post_id: str,
    readings: Sequence[Mapping[str, Any]],
    *,
    previous: str | None,
    whole: bool,
    now: datetime,
    ttl_days: int,
) -> bool:
    """Merges ``readings`` into the post's summary (read, then write only if nobody else wrote meanwhile). True when
    the summary now holds everything from the first snapshot on."""
    cutoff = iso(now - timedelta(days=ttl_days))
    for attempt in range(TRIES):
        old = store.get(pk, sk(post_id))
        days = {d: str(v) for d, v in ((old or {}).get("days") or {}).items() if d >= cutoff[:10]}
        newest = _merge(days, readings)
        if not newest:
            return False
        to = max(newest, str((old or {}).get("to") or ""))
        if whole:
            start = ""
        elif old is None:
            start = "" if previous is None else newest
        elif previous is not None and previous > str(old.get("to") or ""):
            start = newest  # a snapshot was written that never reached the summary
        else:
            start = str(old.get("from") or "")
        last = parse(to) or now
        item: Item = {
            "pk": pk,
            "sk": sk(post_id),
            "type": "statday",
            "postId": post_id,
            "days": days,
            "from": start,
            "to": to,
            "rev": int((old or {}).get("rev") or 0) + 1,
            "ttl": int((last + timedelta(days=ttl_days)).timestamp()),
        }
        try:
            if old is None:
                store.put(item, if_absent=True)
            else:
                store.put_when(item, "#r = :r", names={"#r": "rev"}, values={":r": old.get("rev")})
            return start <= cutoff
        except db.ConditionFailed:
            if attempt == TRIES - 1:
                raise
    return False


def add(
    store: db.Store,
    pk: str,
    post_id: str,
    reading: Mapping[str, Any],
    *,
    previous: str | None,
    now: datetime,
    ttl_days: int,
) -> bool:
    """One new snapshot. ``previous``: the post's ``lastSnapshotAt`` before it (None: this is its first)."""
    return _save(store, pk, post_id, [reading], previous=previous, whole=False, now=now, ttl_days=ttl_days)


def _snapshots_between(
    store: db.Store, pk: str, lo: str, hi: str, deadline: float | None, *, read: list[int] | None = None
) -> list[Item]:
    """``read``: gets each page's item count."""

    def page(items: int) -> None:
        if read is not None:
            read.append(items)
        _pace.took(items)
        if deadline is not None and time.monotonic() > deadline:
            raise busy()

    if deadline is not None and time.monotonic() > deadline:
        raise busy()
    return store.query_between_all(pk, lo, hi, fields=FIELDS, page_limit=PAGE_ITEMS, on_page=page)


def needs_backfill(post: Mapping[str, Any], summary: Mapping[str, Any] | None, now: datetime, ttl_days: int) -> bool:
    """True when the post still has snapshots that its summary does not hold."""
    last = str(post.get("lastSnapshotAt") or "")
    cutoff = iso(now - timedelta(days=ttl_days))
    if not last:
        # Never read, as far as the post says: looked at once, so the Stats page stops asking for it.
        recent = iso(now - timedelta(days=ttl_days + POLL_DAYS))
        return summary is None and post.get("status") == "posted" and str(post.get("postedAt") or "") >= recent
    if last < cutoff:
        return False
    return summary is None or str(summary.get("from") or "") > cutoff or last > str(summary.get("to") or "")


def backfill(store: db.Store, post: Mapping[str, Any], now: datetime, ttl_days: int) -> bool:
    """Rebuilds one post's summary from its ``STAT#`` items. False when there are none; a post that never had a
    snapshot then gets an empty summary, so it is not asked for again."""
    pk, post_id = str(post["pk"]), str(post["postId"])
    prefix = db.stat_prefix(post_id)
    found = _snapshots_between(store, pk, prefix + iso(now - timedelta(days=ttl_days)), prefix + "~", None)
    if not found:
        if not post.get("lastSnapshotAt"):
            empty: Item = {"pk": pk, "sk": sk(post_id), "type": "statday", "postId": post_id, "days": {}}
            empty |= {"from": "", "to": "", "rev": 1, "ttl": int((now + timedelta(days=ttl_days)).timestamp())}
            with contextlib.suppress(db.ConditionFailed):  # the poller got there first
                store.put(empty, if_absent=True)
        return False
    _save(store, pk, post_id, found, previous=None, whole=True, now=now, ttl_days=ttl_days)
    # A disconnect or a clip delete that ran meanwhile removes the mark first: what it took stays gone.
    current = store.get(pk, str(post["sk"]))
    if current is None or (post.get("lastSnapshotAt") and not current.get("lastSnapshotAt")):
        store.delete(pk, sk(post_id))
        return False
    return True


# --- reading ----------------------------------------------------------------------------------------------------------


def load(store: db.Store, pk: str) -> dict[str, Item]:
    return {str(i.get("postId")): i for i in store.query_all(pk, PREFIX)}


def snapshots(
    store: db.Store, pk: str, posts: Sequence[Mapping[str, Any]], now: datetime, *, ttl_days: int = 90
) -> dict[str, list[Item]]:
    """postId → its snapshots as far as ``kpis`` can tell them apart (the last of each day): from the summaries, and
    from ``STAT#`` only for what a summary does not hold."""
    cutoff = iso(now - timedelta(days=ttl_days))
    summaries = load(store, pk)
    out: dict[str, list[Item]] = {}
    missing: list[tuple[str, str, str]] = []  # (postId, lowest key, highest key)
    for post in posts:
        post_id = str(post["postId"])
        summary = summaries.get(post_id)
        out[post_id] = readings_of(summary, cutoff) if summary else []
        last = str(post.get("lastSnapshotAt") or "")
        if last and last < cutoff:
            continue  # every snapshot has expired
        prefix = db.stat_prefix(post_id)
        if summary is None:
            missing.append((post_id, prefix + cutoff, prefix + "~"))
            continue
        start, to = str(summary.get("from") or ""), str(summary.get("to") or "")
        if start > cutoff:
            missing.append((post_id, prefix + cutoff, prefix + start))
        if last > to:
            missing.append((post_id, prefix + to, prefix + "~"))
    if not missing:
        return out
    started = time.monotonic()
    deadline = started + READ_SECONDS
    read: list[int] = []

    def lane(ranges: Sequence[tuple[str, str, str]]) -> list[tuple[str, list[Item]]]:
        return [(pid, _snapshots_between(store, pk, lo, hi, deadline, read=read)) for pid, lo, hi in ranges]

    try:
        found = together(*[partial(lane, missing[n::AT_ONCE]) for n in range(min(AT_ONCE, len(missing)))])
    finally:  # also when it gives up as busy: how much the summaries still lack
        posts_read = len({pid for pid, _, _ in missing})
        ms = int((time.monotonic() - started) * 1000)
        log("info", "stats.statday_missing", posts=posts_read, items=sum(read), ms=ms)
    extra: dict[str, list[Item]] = {}
    for post_id, items in (row for rows in found for row in rows):
        extra.setdefault(post_id, []).extend(items)
    for post_id, items in extra.items():
        # Snapshots and summary may overlap: ``kpis`` takes the latest of each day, whichever list it came from.
        out[post_id] = sorted([*out[post_id], *items], key=lambda s: str(s.get("at")))
    return out
