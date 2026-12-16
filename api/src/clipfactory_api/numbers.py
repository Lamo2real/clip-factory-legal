"""Numbers over time: the best hour to post on each app and a weekly total kept for good (docs/CONTRACTS.md §91).

Written once a day by ``cf-prod-learn``'s daily run (``weekly.handle``, before the day-7 learning) and read by
``GET /v1/numbers``. Two new item types under the owner; nothing existing changes:

* ``BESTTIME`` (one item, rewritten each day): per app, the UTC hour whose posts got the most views by day 7. The
  views are each post's frozen day-7 number, picked from its STAT# snapshots (``day7.py``). An app needs
  ``MIN_MEASURED`` measured posts of the last ``BEST_DAYS`` days, and the hour at least ``MIN_AT_HOUR`` of them;
  otherwise it says how many more posts it needs. Only advice: auto-posting never reads this item.
* ``TOTALWEEK#{week}`` (one per ISO week, UTC Monday to Monday, no ``ttl``): the posts posted that week, their latest
  views and their day-7 views, per app and together. STAT# snapshots expire after 90 days; these stay. A week is
  rewritten each day until ``FINAL_AFTER`` past its end (the posts' numbers stop moving after the 30-day poll
  window), then marked ``final`` and never written again.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
from statistics import median
from typing import Any

from . import db
from . import posts as post_rules
from .clock import iso, parse
from .day7 import day7_views
from .log import log

Item = dict[str, Any]
PLATFORMS = ("youtube", "tiktok", "instagram", "facebook", "x")
BESTTIME_SK = "BESTTIME"
TOTALWEEK_PREFIX = "TOTALWEEK#"
BEST_DAYS = 90
MIN_MEASURED = 6
MIN_AT_HOUR = 2
FINAL_AFTER = timedelta(days=31)
MAX_WEEKS_SHOWN = 26
POST_FIELDS = ("type", "status", "platform", "postedAt", "metrics", "day7", "day7State", "postOptions.test")


def totalweek_sk(week: str) -> str:
    return f"{TOTALWEEK_PREFIX}{week}"


def week_id(moment: datetime) -> str:
    year, week, _ = moment.astimezone(UTC).isocalendar()
    return f"{year}-W{week:02d}"


def week_start(moment: datetime) -> datetime:
    day = moment.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return day - timedelta(days=day.weekday())


def _views(post: Mapping[str, Any]) -> int | None:
    metrics = post.get("metrics")
    views = metrics.get("views") if isinstance(metrics, Mapping) else None
    return int(views) if isinstance(views, int | float) and not isinstance(views, bool) else None


def _posted(posts: Iterable[Mapping[str, Any]]) -> list[tuple[Mapping[str, Any], datetime]]:
    out = []
    for p in posts:
        if post_rules.is_private_test(p):
            continue  # a Private test run's post (§46.8): never public, so never in the weekly totals
        at = parse(p.get("postedAt"))
        if p.get("type", "post") == "post" and p.get("status") == "posted" and p.get("platform") in PLATFORMS and at:
            out.append((p, at))
    return out


# --- best hour -------------------------------------------------------------------------------------------------


def _lift(best: float, typical: float) -> float | None:
    """How many times the usual views the best hour gets (one decimal); None below 1.1, which is no real lead."""
    if typical <= 0:
        return None
    x = round(best / typical, 1)
    return x if x >= 1.1 else None


def best_times(posts: Iterable[Mapping[str, Any]], now: datetime) -> dict[str, Item]:
    """Per app: ``{"hourUtc", "views", "typical", "posts", "measured", "lift"}`` or ``{"measured", "needed"}``."""
    since = now - timedelta(days=BEST_DAYS)
    by_platform: dict[str, dict[int, list[int]]] = {p: defaultdict(list) for p in PLATFORMS}
    for post, at in _posted(posts):
        views = day7_views(post)
        if views is None or at < since:
            continue
        by_platform[str(post["platform"])][at.astimezone(UTC).hour].append(views)
    out: dict[str, Item] = {}
    for platform, hours in by_platform.items():
        every = [v for vs in hours.values() for v in vs]
        if len(every) < MIN_MEASURED:
            out[platform] = {"measured": len(every), "needed": MIN_MEASURED - len(every)}
            continue
        ranked = sorted(
            ((median(vs), len(vs), hour) for hour, vs in hours.items() if len(vs) >= MIN_AT_HOUR),
            key=lambda r: (-r[0], -r[1], r[2]),
        )
        if not ranked:
            # Enough posts, but never two at the same hour: one more at a repeated hour gives an answer.
            out[platform] = {"measured": len(every), "needed": 1}
            continue
        top, count, hour = ranked[0]
        typical = median(every)
        out[platform] = {
            "hourUtc": hour,
            "views": int(top),
            "typical": int(typical),
            "posts": count,
            "measured": len(every),
            "lift": _lift(top, typical),
        }
    return out


# --- weekly totals ---------------------------------------------------------------------------------------------


def _blank() -> Item:
    return {"posts": 0, "views": 0, "day7Views": 0, "measured": 0}


def week_totals(posts: Iterable[Mapping[str, Any]]) -> dict[str, Item]:
    """``{week: {"from", "to", "posts", "views", "day7Views", "measured", "platforms": {app: {...}}}}``."""
    weeks: dict[str, Item] = {}
    for post, at in _posted(posts):
        week = week_id(at)
        start = week_start(at)
        entry = weeks.setdefault(
            week,
            {"from": iso(start), "to": iso(start + timedelta(days=7)), **_blank(), "platforms": {}},
        )
        rows = [entry, entry["platforms"].setdefault(str(post["platform"]), _blank())]
        views, d7 = _views(post), day7_views(post)
        for row in rows:
            row["posts"] += 1
            row["views"] += views or 0
            if d7 is not None:
                row["day7Views"] += d7
                row["measured"] += 1
    return weeks


# --- the daily write -------------------------------------------------------------------------------------------


def write_owner(store: db.Store, user_id: str, now: datetime) -> dict[str, int]:
    """Rewrites BESTTIME and every week that is not final yet. Idempotent: the same day twice writes the same."""
    pk = db.user_pk(user_id)
    posts = store.query_all(pk, "POST#", fields=POST_FIELDS)
    stamp = iso(now)
    store.put(
        {
            "pk": pk,
            "sk": BESTTIME_SK,
            "type": "besttime",
            "userId": user_id,
            "platforms": best_times(posts, now),
            "updatedAt": stamp,
        }
    )
    done = {
        str(i.get("week"))
        for i in store.query_all(pk, TOTALWEEK_PREFIX, fields=("week", "final"))
        if i.get("final") is True
    }
    written = 0
    for week, totals in week_totals(posts).items():
        if week in done:
            continue
        end = parse(totals["to"])
        store.put(
            {
                "pk": pk,
                "sk": totalweek_sk(week),
                "type": "weektotal",
                "userId": user_id,
                "week": week,
                **totals,
                "final": end is not None and now >= end + FINAL_AFTER,
                "updatedAt": stamp,
            }
        )
        written += 1
    return {"weeks": written}


def run(store: db.Store, owners: Iterable[str], now: datetime) -> dict[str, int]:
    """Every owner; one owner's failure is logged and never stops the others or the day-7 learning."""
    report = {"owners": 0, "weeks": 0, "failed": 0}
    for user_id in owners:
        try:
            report["weeks"] += write_owner(store, user_id, now)["weeks"]
            report["owners"] += 1
        except Exception as e:
            report["failed"] += 1
            log("error", "numbers.owner_failed", error=type(e).__name__, detail=str(e)[:300])
    log("info", "numbers.daily", **report)
    return report


# --- the read --------------------------------------------------------------------------------------------------


def public_numbers(store: db.Store, user_id: str) -> Item:
    """``GET /v1/numbers``: the best hours (empty before the first daily run) and the newest weeks, newest first."""
    pk = db.user_pk(user_id)
    best = store.get(pk, BESTTIME_SK) or {}
    weeks = store.query_all(pk, TOTALWEEK_PREFIX, newest_first=True, cap=MAX_WEEKS_SHOWN)
    keep = ("week", "from", "to", "posts", "views", "day7Views", "measured", "platforms", "final")
    found = best.get("platforms")
    platforms: dict[str, Any] = found if isinstance(found, dict) else {}
    return {
        "bestTimes": [{"platform": p, **platforms[p]} for p in PLATFORMS if isinstance(platforms.get(p), dict)],
        "bestTimesAt": best.get("updatedAt"),
        "weeks": [{k: w.get(k) for k in keep} for w in weeks],
    }
