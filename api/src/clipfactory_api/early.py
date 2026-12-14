"""The early number of a post: its views 1 to 3 days after posting, frozen once (docs/CONTRACTS.md §77, ADR-142).

One definition, used inline by the stats poller and by the daily run's backfill: **the views of the first real views
reading taken at an age in [E, 1.25 E] after postedAt**, where E is ``EARLY_AT[platform]`` (24 h for YouTube, TikTok
and X; 72 h for Instagram and Facebook, whose views lag). A reading is real when the views themselves were read
(``metrics.viewsUpdatedAt`` inline; ``viewsReadAt`` on a STAT# snapshot, ``day7.readings``).

Stored on the Post (internal; none of these is in ``posts.POST_FIELDS``):

* ``early``, ``earlyAt``, ``earlyHours``, ``earlySource`` (``{viewsReadAt, statKey?, backfill?}``), ``earlyCheckedAt``
* ``earlyState``: ``"frozen"``; ``"missing"`` when no reading fell in the window (for good); ``"skipped"`` for a post
  the owner put on TikTok himself (``by == "you"``, not through his Mac): its postedAt is his tap, not the platform's.
* ``earlyVerdict``: written by ``viral.judge_early``.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any

from . import day7, db
from .clock import iso, parse
from .learning_rules import BASELINE_DAYS, EARLY_AT, EARLY_BACKFILL_MAX, EARLY_LATE_FACTOR
from .log import log

Item = dict[str, Any]
FIELDS = ("early", "earlyAt", "earlyHours", "earlyState", "earlySource", "earlyCheckedAt", "earlyVerdict")


def window(platform: str) -> tuple[timedelta, timedelta] | None:
    """(E, 1.25 E) for a platform, or None when it has no early check."""
    e = EARLY_AT.get(platform)
    return None if e is None else (e, e * EARLY_LATE_FACTOR)


def _hours(platform: str) -> int:
    return int(EARLY_AT[platform].total_seconds() // 3600)


def _by_you(post: Mapping[str, Any]) -> bool:
    """Posted by the owner himself (§42), not by his Mac (§47): the postedAt is his tap."""
    return post.get("by") == "you" and post.get("via") != "mac"


def _write(store: db.Store, post: Mapping[str, Any], fields: Item, *, number: bool) -> bool:
    try:
        store.update(
            str(post["pk"]),
            str(post["sk"]),
            fields,
            expect_absent=["earlyState"],
            expect_present=["metrics"] if number else (),
        )
    except db.ConditionFailed:
        return False
    return True


def freeze_inline(store: db.Store, post: Mapping[str, Any], metrics: Mapping[str, Any], now: datetime) -> str | None:
    """Called by ``stats.refresh.write_result`` after its own update: freezes the early number when this read is the
    first views read in the window. Returns the state written (``frozen``, ``missing``, ``skipped``) or None. One
    extra write per post, once in its life; a post not ``posted`` (or already answered) is never touched."""
    if post.get("earlyState") or post.get("status") != "posted":
        return None
    platform = str(post.get("platform") or "")
    span = window(platform)
    posted_at = parse(post.get("postedAt"))
    if span is None or posted_at is None:
        return None
    lo, hi = span
    age = now - posted_at
    if age < lo:
        return None
    stamp = iso(now)
    fields: Item = {"earlyHours": _hours(platform), "earlyCheckedAt": stamp}
    number = False
    views = metrics.get("views")
    if _by_you(post):
        fields["earlyState"] = "skipped"
    elif (
        metrics.get("viewsUpdatedAt") == stamp
        and isinstance(views, int | float)
        and not isinstance(views, bool)
        and age <= hi
    ):
        fields.update(
            {"earlyState": "frozen", "early": int(views), "earlyAt": stamp, "earlySource": {"viewsReadAt": stamp}}
        )
        number = True
    elif age > hi:
        fields["earlyState"] = "missing"
    else:
        return None  # inside the window, but this refresh did not read views: wait for the next one
    if not _write(store, post, fields, number=number):
        return None
    log("info", "viral.early", postId=post.get("postId"), state=fields["earlyState"], how="inline")
    return str(fields["earlyState"])


def backfill_due(post: Mapping[str, Any], now: datetime) -> bool:
    """A posted post past its early window with no early answer yet, posted within the last ``BASELINE_DAYS``."""
    if post.get("type") != "post" or post.get("status") != "posted" or post.get("earlyState"):
        return False
    span = window(str(post.get("platform") or ""))
    posted_at = parse(post.get("postedAt"))
    if span is None or posted_at is None or posted_at < now - timedelta(days=BASELINE_DAYS):
        return False
    return now - posted_at > span[1]


def backfill(store: db.Store, posts: Sequence[Mapping[str, Any]], now: datetime, *, budget: Callable[[], float]) -> int:
    """Rebuilds the early number from STAT# for posts whose window closed without an inline freeze (the stats kick was
    lost, or posts made before §77). At most ``EARLY_BACKFILL_MAX`` per call, while ``budget()`` is above 0. A
    backfilled number carries ``earlySource.backfill`` and is never judged (it would not be a fresh hit). Returns how
    many posts were written."""
    done = 0
    for post in posts:
        if done >= EARLY_BACKFILL_MAX or budget() <= 0:
            break
        if not backfill_due(post, now):
            continue
        platform = str(post["platform"])
        posted_at = parse(post.get("postedAt"))
        span = window(platform)
        if posted_at is None or span is None:
            continue
        fields: Item = {"earlyHours": _hours(platform), "earlyCheckedAt": iso(now)}
        number = False
        if _by_you(post):
            fields["earlyState"] = "skipped"
        else:
            snaps = store.query_all(str(post["pk"]), db.stat_prefix(str(post["postId"])))
            lo, hi = posted_at + span[0], posted_at + span[1]
            reading = next((r for r in day7.readings(snaps) if lo <= r.read_at <= hi), None)
            if reading is None:
                fields["earlyState"] = "missing"
            else:
                fields.update(
                    {
                        "earlyState": "frozen",
                        "early": reading.views,
                        "earlyAt": iso(reading.read_at),
                        "earlySource": {
                            "statKey": reading.stat_key,
                            "viewsReadAt": iso(reading.read_at),
                            "backfill": True,
                        },
                    }
                )
                number = True
        if _write(store, post, fields, number=number):
            done += 1
    if done:
        log("info", "viral.early_backfill", posts=done)
    return done


def early_views(post: Mapping[str, Any]) -> int | None:
    """The frozen early views of a post, or None."""
    if post.get("earlyState") != "frozen":
        return None
    value = post.get("early")
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return int(value)
