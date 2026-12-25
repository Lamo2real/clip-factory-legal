"""The Stats page's numbers (``GET /v1/stats``): pure maths over items the route already read.

Nothing here reads the table, calls a platform or looks at the clock: ``build`` gets every item and ``now``.

Sources (all under the owner's ``USER#`` partition):

* ``POST#``: each post's latest ``metrics`` (the four common numbers, ``extra`` per platform, the ``retention`` curve).
* ``STAT#{postId}#{at}``: snapshots of a post's views and likes (kept 90 days). Views per day are the differences of
  the latest snapshot of each day. A post with no snapshot counts its latest views on the day it was posted.
* ``TOTALWEEK#{week}``: weekly totals kept for good, used only for a platform that has neither snapshots nor posts in
  the last 90 days (posts deleted since), spread evenly over the week.
* ``ACCTSTAT#{platform}#{day}``: the daily follower (YouTube: subscriber) count; YouTube's also carries the views per
  country of the last 28 days (``countries``, ``countriesViews``, ``countriesAsOf``); Instagram's and Facebook's the
  people, views or minutes per country (``audience``, §123).
* ``JOB#``: ``aiCost.totalDollars`` (US dollars, never converted), ``source.durationSec``, ``createdAt``.
* ``CLIP#``: ``status``, ``momentType``, ``durationSec``, ``creatorKey``/``creatorName``, ``createdAt``, ``hook``.

Watch numbers say where they came from (``coverage``): TikTok gives none, so it never feeds a hook or completion rate.
"""

from __future__ import annotations

import itertools
import math
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any

from . import forecast as fc
from . import ifmonetized
from .clock import parse

Item = dict[str, Any]

PLATFORMS: tuple[str, ...] = ("youtube", "tiktok", "instagram", "facebook", "x")
DAYS_ALLOWED = (7, 28, 90)
HISTORY_DAYS = 90
TOP_CLIPS = 8
HOOK_SECONDS = 3.0
FIRST_DAYS = 14  # the "learn" step compares with the first two weeks of posting
MILESTONES = (
    1_000,
    5_000,
    10_000,
    25_000,
    50_000,
    100_000,
    250_000,
    500_000,
    1_000_000,
    2_500_000,
    5_000_000,
    10_000_000,
    25_000_000,
    50_000_000,
    100_000_000,
)
MARKET_DAYS = 28
MARKET_ROWS = 10
SHARES_COUNTRIES = ("youtube", "instagram", "facebook")  # TikTok and X give an app no countries (§123)
VIEWERS_MAX_AGE = 35  # days: an older country reading is not shown as where the viewers are now
UNKNOWN_COUNTRY = "ZZ"  # YouTube's "we don't know where": counted in the total, never a row

LENGTHS: tuple[tuple[float | None, str, str], ...] = (
    (20, "under-20", "Under 20 s"),
    (30, "20-30", "20 to 30 s"),
    (45, "30-45", "30 to 45 s"),
    (None, "over-45", "Over 45 s"),
)
HOOK_LABELS = {
    "rage": "Rage",
    "chaos": "Chaos",
    "interaction": "Chat moment",
    "no_way": "No way",
    "first_reaction": "First reaction",
    "hot_take": "Hot take",
}
# key: (target, better)
TARGETS: dict[str, tuple[float, str]] = {
    "onboard": (24, "lower"),
    "ingest": (5, "higher"),
    "create": (60, "higher"),
    "publish": (6, "higher"),
    "perform": (35, "higher"),
    "learn": (20, "higher"),
    "grow": (50, "lower"),
}
APPROVED = frozenset({"confirmed", "publishing", "posted", "failed"})
FOLLOWER_KEY = {"youtube": "subscribers"}
# Followers gained per post, read from the post itself on these platforms; the rest from the daily account count.
PER_POST_FOLLOWERS = {"youtube": "subscribersGained", "facebook": "followsGained"}


# --- small helpers ------------------------------------------------------------------------------------------------


def _num(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _mapping(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _day(moment: datetime) -> date:
    return moment.date()


def _days(last: date, count: int) -> list[date]:
    return [last - timedelta(days=count - 1 - i) for i in range(count)]


def _round(value: float | None, places: int = 4) -> float | None:
    return None if value is None else round(value, places)


def is_posted(post: Mapping[str, Any]) -> bool:
    """A real, public post: posted, on a known platform, with a time, and never a Private test run's (§46.8)."""
    options = post.get("postOptions")
    if isinstance(options, Mapping) and options.get("test") == "private":
        return False
    return (
        post.get("type", "post") == "post"
        and post.get("status") == "posted"
        and post.get("platform") in PLATFORMS
        and parse(post.get("postedAt")) is not None
    )


def _metrics(post: Mapping[str, Any]) -> Mapping[str, Any]:
    return _mapping(post.get("metrics"))


def _extra(post: Mapping[str, Any]) -> Mapping[str, Any]:
    return _mapping(_metrics(post).get("extra"))


def views_of(post: Mapping[str, Any]) -> float:
    return _num(_metrics(post).get("views")) or 0.0


def _likes_of(post: Mapping[str, Any]) -> float:
    return _num(_metrics(post).get("likes")) or 0.0


# --- watch numbers per post ---------------------------------------------------------------------------------------


def _curve(post: Mapping[str, Any]) -> list[tuple[float, float]]:
    raw = _mapping(_metrics(post).get("retention")).get("points")
    out: list[tuple[float, float]] = []
    for p in raw if isinstance(raw, list) else []:
        if isinstance(p, list | tuple) and len(p) == 2:
            x, y = _num(p[0]), _num(p[1])
            if x is not None and y is not None:
                out.append((x, y))
    return sorted(out)


def _at(curve: Sequence[tuple[float, float]], x: float) -> float | None:
    """The curve's y at ``x`` (straight line between the points around it), or None outside the curve."""
    if len(curve) < 2 or x < curve[0][0] or x > curve[-1][0]:
        return None
    for (x0, y0), (x1, y1) in itertools.pairwise(curve):
        if x0 <= x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return None


def _share(value: float | None) -> float | None:
    """A percent as a fraction from 0 to 1 (YouTube's watch ratio passes 100 with rewatches: kept at 1)."""
    return None if value is None else min(max(value / 100, 0.0), 1.0)


def hook_rate(post: Mapping[str, Any], duration: float | None) -> float | None:
    """Share of viewers still watching at 3 s. YouTube and Facebook: the watch curve at 3 s; Instagram: 1 minus its
    skip rate. Never TikTok (it gives no watch data) and never X."""
    platform = post.get("platform")
    if platform in ("youtube", "facebook"):
        if not duration or duration <= 0:
            return None
        return _share(_at(_curve(post), min(HOOK_SECONDS / duration * 100, 100.0)))
    if platform == "instagram":
        skip = _num(_extra(post).get("skipRatePercent"))
        return None if skip is None else 1 - min(max(skip / 100, 0.0), 1.0)
    return None


def completion(post: Mapping[str, Any]) -> float | None:
    """Share of viewers who watched to the end. X: plays to 100 % over plays started; YouTube and Facebook: the end of
    the watch curve, else None (YouTube's average percent watched is a different number). Never TikTok."""
    platform = post.get("platform")
    extra = _extra(post)
    if platform == "x":
        start, end = _num(extra.get("playback0")), _num(extra.get("playback100"))
        return min(end / start, 1.0) if start and end is not None else None
    if platform in ("youtube", "facebook"):
        curve = _curve(post)
        return _share(curve[-1][1]) if len(curve) >= 2 else None
    return None


def _shares(post: Mapping[str, Any]) -> float | None:
    return _num(_metrics(post).get("shares"))


def _interactions(post: Mapping[str, Any]) -> float | None:
    """Likes + comments + shares + saves; Facebook gives comments and shares only added together."""
    m, extra = _metrics(post), _extra(post)
    parts = [_num(m.get("likes")), _num(m.get("comments")), _num(m.get("shares"))]
    if post.get("platform") == "facebook":
        parts.append(_num(extra.get("commentsAndShares")))
    parts.append(_num(extra.get("saved")) if post.get("platform") == "instagram" else None)
    parts.append(_num(extra.get("bookmarks")) if post.get("platform") == "x" else None)
    known = [p for p in parts if p is not None]
    return sum(known) if known else None


def _followers(post: Mapping[str, Any]) -> float | None:
    key = PER_POST_FOLLOWERS.get(str(post.get("platform")))
    return _num(_extra(post).get(key)) if key else None


class _Weighted:
    """A views-weighted rate and the platforms that fed it."""

    def __init__(self) -> None:
        self.top = 0.0
        self.views = 0.0
        self.platforms: set[str] = set()

    def add(self, post: Mapping[str, Any], value: float | None, *, as_count: bool = False) -> None:
        views = views_of(post)
        if value is None or views <= 0:
            return
        self.top += value if as_count else value * views
        self.views += views
        self.platforms.add(str(post.get("platform")))

    def value(self) -> float | None:
        return self.top / self.views if self.views > 0 else None

    def rate(self) -> Item | None:
        v = self.value()
        if v is None:
            return None
        return {
            "value": round(v, 4),
            "coverage": [p for p in PLATFORMS if p in self.platforms],
            "views": int(self.views),
        }


# --- views per day ------------------------------------------------------------------------------------------------


def _ending_values(snaps: Iterable[Mapping[str, Any]], key: str) -> dict[date, float]:
    """The latest snapshot value of each day."""
    out: dict[date, tuple[datetime, float]] = {}
    for s in snaps:
        at = parse(s.get("at"))
        value = _num(s.get(key))
        if at is None or value is None:
            continue
        d = _day(at)
        if d not in out or at >= out[d][0]:
            out[d] = (at, value)
    return {d: v for d, (_, v) in out.items()}


def post_daily(
    post: Mapping[str, Any], snaps: Sequence[Mapping[str, Any]], days: Sequence[date], key: str = "views"
) -> dict[date, float]:
    """What one post gained each day of ``days`` (oldest first): differences of its running total at each day's end.
    A post posted inside the range starts at 0; one posted before it starts at its first snapshot (views it had before
    the snapshots began are never put on a day). No snapshot at all: its latest number counts on the day it was posted."""
    posted = parse(post.get("postedAt"))
    first_day = days[0]
    latest = views_of(post) if key == "views" else _likes_of(post)
    ending = _ending_values(snaps, key)
    out = dict.fromkeys(days, 0.0)
    if not ending:
        if posted is not None and _day(posted) in out and latest > 0:
            out[_day(posted)] = latest
        return out
    posted_inside = posted is not None and _day(posted) >= first_day
    known = sorted(ending)
    before = [ending[d] for d in known if d < first_day]
    if before:
        running = before[-1]
    elif posted_inside:
        running = 0.0
    else:
        running = ending[known[0]]
    for d in days:
        if d in ending:
            value = max(ending[d], running)  # a recount that dips is not a loss of views
            out[d] = value - running
            running = value
    return out


def _weekly_fallback(weeks: Iterable[Mapping[str, Any]], platform: str, days: Sequence[date]) -> dict[date, float]:
    out = dict.fromkeys(days, 0.0)
    for w in weeks:
        start = parse(w.get("from"))
        views = _num(_mapping(_mapping(w.get("platforms")).get(platform)).get("views"))
        if start is None or not views:
            continue
        span = [_day(start) + timedelta(days=i) for i in range(7)]
        for d in span:
            if d in out:
                out[d] += views / 7
    return out


def platform_daily(
    posts: Sequence[Mapping[str, Any]],
    snapshots: Mapping[str, Sequence[Mapping[str, Any]]],
    weeks: Sequence[Mapping[str, Any]],
    days: Sequence[date],
    key: str = "views",
) -> dict[str, dict[date, float]]:
    """Per platform, what all its posts gained each day of ``days``."""
    out: dict[str, dict[date, float]] = {p: dict.fromkeys(days, 0.0) for p in PLATFORMS}
    seen: set[str] = set()
    for post in posts:
        platform = str(post.get("platform"))
        gained = post_daily(post, snapshots.get(str(post.get("postId")), ()), days, key)
        for d, v in gained.items():
            out[platform][d] += v
        if any(gained.values()) or snapshots.get(str(post.get("postId"))):
            seen.add(platform)
    if key == "views":
        for platform in PLATFORMS:
            if platform not in seen:
                out[platform] = _weekly_fallback(weeks, platform, days)
    return out


# --- learn groups -------------------------------------------------------------------------------------------------


def _length_bucket(duration: float | None) -> tuple[str, str] | None:
    if duration is None:
        return None
    for bound, key, label in LENGTHS:
        if bound is None or duration < bound:
            return key, label
    return None


def _group(key: str, label: str, clip_ids: Sequence[str], by_clip: Mapping[str, list[Item]], overall: float) -> Item:
    posts = [p for c in clip_ids for p in by_clip.get(c, [])]
    views = sum(views_of(p) for p in posts)
    vpc = views / len(clip_ids) if clip_ids else 0.0
    done, engaged, shared = _Weighted(), _Weighted(), _Weighted()
    for p in posts:
        done.add(p, completion(p))
        engaged.add(p, _interactions(p), as_count=True)
        shared.add(p, _shares(p), as_count=True)
    return {
        "key": key,
        "label": label,
        "clips": len(clip_ids),
        "views": int(views),
        "viewsPerClip": round(vpc, 1),
        "lift": round(vpc / overall - 1, 4) if overall > 0 else None,
        "completion": _round(done.value()),
        # How many of the clips fed the finish rate: not every platform reports watch data.
        "completionClips": sum(
            any(completion(p) is not None and views_of(p) > 0 for p in by_clip.get(c, [])) for c in clip_ids
        ),
        "engagementRate": _round(engaged.value()),
        "shareRate": _round(shared.value()),
    }


def _groups(
    keyed: Mapping[str, tuple[str, list[str]]], by_clip: Mapping[str, list[Item]], overall: float, order: Sequence[str]
) -> list[Item]:
    out = [_group(k, label, ids, by_clip, overall) for k, (label, ids) in keyed.items()]
    if order:
        rank = {k: i for i, k in enumerate(order)}
        return sorted(out, key=lambda g: rank.get(g["key"], len(rank)))
    return sorted(out, key=lambda g: (-g["views"], g["key"]))


def learn(
    clips: Mapping[str, Mapping[str, Any]], by_clip: Mapping[str, list[Item]], audiences: Mapping[str, Any]
) -> Item:
    """By hook type, by length, by creator and by the owner's audience for each creator, over the clips posted in the
    window, and the top clips by views."""
    clip_ids = sorted(by_clip)
    total = sum(views_of(p) for c in clip_ids for p in by_clip[c])
    overall = total / len(clip_ids) if clip_ids else 0.0
    hooks: dict[str, tuple[str, list[str]]] = {}
    lengths: dict[str, tuple[str, list[str]]] = {}
    creators: dict[str, tuple[str, list[str]]] = {}
    for cid in clip_ids:
        clip = clips.get(cid, {})
        moment = clip.get("momentType")
        hk = str(moment) if isinstance(moment, str) and moment else "other"
        hooks.setdefault(hk, (HOOK_LABELS.get(hk, hk.replace("_", " ").capitalize()), []))[1].append(cid)
        bucket = _length_bucket(_num(clip.get("durationSec")))
        if bucket:
            lengths.setdefault(bucket[0], (bucket[1], []))[1].append(cid)
        creator = clip.get("creatorKey")
        if isinstance(creator, str) and creator:
            name = clip.get("creatorName")
            creators.setdefault(creator, (str(name) if isinstance(name, str) and name else creator, []))[1].append(cid)
    # One group per audience, whatever its capitals; a creator without one is counted, not guessed.
    by_audience: dict[str, tuple[str, list[str]]] = {}
    without = 0
    for creator, (_, ids) in sorted(creators.items()):
        label = audiences.get(creator)
        if isinstance(label, str) and label:
            by_audience.setdefault(label.casefold(), (label, []))[1].extend(ids)
        else:
            without += 1
    audience_groups = [_group(label, label, ids, by_clip, overall) for label, ids in by_audience.values()]
    audience_groups.sort(key=lambda g: (-g["viewsPerClip"], g["key"]))
    return {
        "byAudience": audience_groups,
        "creatorsWithoutAudience": without,
        "byHook": _groups(hooks, by_clip, overall, ()),
        "byLength": _groups(lengths, by_clip, overall, [k for _, k, _ in LENGTHS]),
        "byCreator": _groups(creators, by_clip, overall, ()),
        "topClips": top_clips(clips, by_clip, audiences),
    }


def top_clips(
    clips: Mapping[str, Mapping[str, Any]], by_clip: Mapping[str, list[Item]], audiences: Mapping[str, Any]
) -> list[Item]:
    rows: list[Item] = []
    for cid, posts in by_clip.items():
        clip = clips.get(cid, {})
        ranked = sorted(posts, key=lambda p: (views_of(p), str(p.get("platform"))), reverse=True)
        best = ranked[0]
        duration = _num(clip.get("durationSec"))
        shares = [s for s in (_shares(p) for p in posts) if s is not None]
        followers = [f for f in (_followers(p) for p in posts) if f is not None]
        name = clip.get("creatorName")
        moment = clip.get("momentType")
        # Not every platform reports watch numbers (TikTok never does): the most viewed post that has each one.
        hooked = next((v for p in ranked if (v := hook_rate(p, duration)) is not None), None)
        done = next((v for p in ranked if (v := completion(p)) is not None), None)
        audience = audiences.get(str(clip.get("creatorKey") or ""))
        rows.append(
            {
                "clipId": cid,
                "hook": str(clip.get("hook") or ""),
                "creator": str(name) if isinstance(name, str) and name else None,
                "audience": audience if isinstance(audience, str) and audience else None,
                "platform": best.get("platform"),
                "momentType": moment if isinstance(moment, str) and moment else None,
                "durationSec": duration,
                "views": int(sum(views_of(p) for p in posts)),
                "hookRate": _round(hooked),
                "completion": _round(done),
                "shares": int(sum(shares)) if shares else None,
                "followers": int(sum(followers)) if followers else None,
            }
        )
    rows.sort(key=lambda r: (-r["views"], r["clipId"]))
    return rows[:TOP_CLIPS]


# --- follower history ---------------------------------------------------------------------------------------------


def follower_series(platform: str, items: Iterable[Mapping[str, Any]]) -> list[tuple[date, float]]:
    """``(day, count)`` from the daily account snapshots, oldest first, gaps filled with the day before's count."""
    key = FOLLOWER_KEY.get(platform, "followers")
    found: dict[date, float] = {}
    for item in items:
        value = _num(item.get(key))
        raw = item.get("day")
        if value is None or not isinstance(raw, str):
            continue
        try:
            found[date.fromisoformat(raw)] = value
        except ValueError:
            continue
    if not found:
        return []
    first, last = min(found), max(found)
    out: list[tuple[date, float]] = []
    running = found[first]
    for i in range((last - first).days + 1):
        d = first + timedelta(days=i)
        running = found.get(d, running)
        out.append((d, running))
    return out


def _gained_in(series: Sequence[tuple[date, float]], start: date, end: date) -> float | None:
    inside = [v for d, v in series if start <= d <= end]
    before = [v for d, v in series if d < start]
    if not inside:
        return None
    base = before[-1] if before else inside[0]
    return inside[-1] - base


# --- reach --------------------------------------------------------------------------------------------------------


def milestone(daily: Sequence[Mapping[str, Any]], first_post: date | None) -> Item | None:
    """The largest round number the window's running total reached, and in how many days (day 1 is the window's first
    day, or the day of the first real post when that is later)."""
    if not daily:
        return None
    total = daily[-1]["cumulative"]
    reached = max((m for m in MILESTONES if m <= total), default=None)
    if reached is None:
        return None
    start = date.fromisoformat(daily[0]["day"])
    # Views counted before the first post we still have (weekly totals of deleted posts) keep the window's start.
    first_views = next(date.fromisoformat(d["day"]) for d in daily if d["total"] > 0)
    if first_post is not None:
        start = max(start, min(first_post, first_views))
    day = next(date.fromisoformat(d["day"]) for d in daily if d["cumulative"] >= reached)
    return {"views": reached, "days": (day - start).days + 1}


# --- markets ------------------------------------------------------------------------------------------------------


def markets(items: Iterable[Mapping[str, Any]], bench: Mapping[str, Any]) -> Item | None:
    """YouTube's views per country from the newest daily snapshot that has them, or None."""
    have = [i for i in items if isinstance(i.get("countries"), list) and _num(i.get("countriesViews"))]
    if not have:
        return None
    newest = max(have, key=lambda i: str(i.get("day")))
    total = _num(newest.get("countriesViews")) or 0.0
    prices = _mapping(bench.get("paidByCountry"))
    general = _num(bench.get("paidPer1000Usd"))
    rows: list[Item] = []
    for raw in newest["countries"]:
        row = _mapping(raw)
        country, views = row.get("country"), _num(row.get("views"))
        if not isinstance(country, str) or country == UNKNOWN_COUNTRY or not views or views <= 0:
            continue
        watched = _num(row.get("avgViewPercent"))
        parts = [n for k in ("likes", "comments", "shares") if (n := _num(row.get(k))) is not None]
        own = _num(prices.get(country))
        rows.append(
            {
                "country": country,
                "views": int(views),
                "share": _round(views / total),
                "avgWatched": None if watched is None else _round(watched / 100),
                "engagementRate": _round(sum(parts) / views) if parts else None,
                "paidPer1000Usd": general if own is None else own,
            }
        )
    if not rows:
        return None
    rows.sort(key=lambda r: (-r["views"], r["country"]))
    return {
        "platform": "youtube",
        "days": MARKET_DAYS,
        "asOf": newest.get("countriesAsOf") or newest.get("day"),
        "rows": rows[:MARKET_ROWS],
    }


# --- where the viewers are (§123) -----------------------------------------------------------------------------------


def _countries_of(platform: str, items: Iterable[Mapping[str, Any]], oldest: str) -> Item | None:
    """``{basis, asOf, shares}`` from the platform's newest snapshot with countries, not older than ``oldest``."""
    for item in sorted(items, key=lambda i: str(i.get("day")), reverse=True):
        if str(item.get("day")) < oldest:
            return None
        if platform == "youtube":
            raw, total = item.get("countries"), _num(item.get("countriesViews"))
            basis, as_of, key = "views", item.get("countriesAsOf"), "views"
        else:
            kept = _mapping(item.get("audience"))
            raw, total = kept.get("rows"), _num(kept.get("total"))
            basis, as_of, key = str(kept.get("basis")), kept.get("asOf"), "count"
        if not isinstance(raw, list) or not total or total <= 0:
            continue
        shares: dict[str, float] = {}
        for r in map(_mapping, raw):
            code, count = r.get("country"), _num(r.get(key))
            if isinstance(code, str) and code != UNKNOWN_COUNTRY and count and count > 0:
                shares[code] = count / total
        if shares:
            return {"basis": basis, "asOf": as_of or item.get("day"), "shares": shares}
    return None


def _ranked(shares: Mapping[str, float]) -> list[Item]:
    top = sorted(shares.items(), key=lambda kv: (-kv[1], kv[0]))[:MARKET_ROWS]
    return [{"country": c, "share": _round(s)} for c, s in top]


def viewers(
    acctstats: Mapping[str, Sequence[Mapping[str, Any]]],
    views_daily: Mapping[str, Mapping[date, float]],
    posted_to: Iterable[str],
    today: date,
) -> Item:
    """Each platform's countries, and all together: every platform's shares weighed by the views his clips gained there
    in the last 28 days. A platform that shares nothing is named, never guessed."""
    oldest = (today - timedelta(days=VIEWERS_MAX_AGE)).isoformat()
    since = today - timedelta(days=MARKET_DAYS - 1)
    gained = {p: sum(v for d, v in views_daily.get(p, {}).items() if d >= since) for p in PLATFORMS}
    known = {p: f for p in SHARES_COUNTRIES if (f := _countries_of(p, acctstats.get(p, ()), oldest)) is not None}
    used = set(posted_to) | set(known)
    platforms: list[Item] = []
    for p in PLATFORMS:
        if p not in used:
            continue
        found = known.get(p)
        platforms.append(
            {
                "platform": p,
                "state": "ok" if found else "waiting" if p in SHARES_COUNTRIES else "not_shared",
                "basis": found["basis"] if found else None,
                "asOf": found["asOf"] if found else None,
                "rows": _ranked(found["shares"]) if found else [],
            }
        )
    # One platform alone needs no weight; several without a single view in the period cannot be weighed.
    weights = {p: gained[p] for p in known if gained[p] > 0} or (dict.fromkeys(known, 1.0) if len(known) == 1 else {})
    total: Item | None = None
    if weights:
        whole = sum(weights.values())
        shares: dict[str, float] = defaultdict(float)
        for p, w in weights.items():
            for code, share in known[p]["shares"].items():
                shares[code] += share * w / whole
        everything = sum(gained.values())
        total = {
            "rows": _ranked(shares),
            "coverage": [p for p in PLATFORMS if p in weights],
            "viewsCovered": _round(sum(gained[p] for p in weights) / everything) if everything > 0 else None,
        }
    return {"days": MARKET_DAYS, "total": total, "platforms": platforms}


# --- journey ------------------------------------------------------------------------------------------------------


def _step(key: str, value: float | None) -> Item:
    target, better = TARGETS[key]
    shown = None if value is None else round(value, 1)
    if value is None:
        state = "no_data"
    elif (better == "lower" and value <= target) or (better == "higher" and value >= target):
        state = "on_track"
    else:
        state = "watch"
        # Rounding must never put a missed target's number on the good side of it.
        if shown is not None and better == "higher" and shown >= target:
            shown = math.floor(value * 10) / 10
        elif shown is not None and better == "lower" and shown <= target:
            shown = math.ceil(value * 10) / 10
    return {
        "key": key,
        "value": shown,
        "target": target,
        "better": better,
        "state": state,
    }


# --- "If you were monetized" (§122) -------------------------------------------------------------------------------


def _if_monetized(
    real: Sequence[Mapping[str, Any]],
    snapshots: Mapping[str, Sequence[Mapping[str, Any]]],
    clip_by_id: Mapping[str, Mapping[str, Any]],
    *,
    daily: Sequence[Mapping[str, Any]],
    history: Sequence[date],
    window: Sequence[date],
) -> Item:
    """The page's own views per platform (the sum of ``daily.byPlatform``) and, where a program has a minimum clip
    length, only what posts of long enough clips gained: a deleted post's weekly total or an unknown length is never
    counted. ``allTime`` is the lifetime views of every post still stored, each at least what it gained in the window (a
    recount that dips is not a loss); it is left out when the window uses a deleted post's weekly total."""
    views: dict[str, int] = defaultdict(int)
    for row in daily:
        for platform, gained in row["byPlatform"].items():
            views[platform] += gained
    long_gains: dict[str, dict[date, float]] = defaultdict(lambda: dict.fromkeys(window, 0.0))
    lifetime: dict[str, float] = defaultdict(float)
    from_posts: set[str] = set()  # platforms whose window views come from stored posts, not weekly totals
    for post in real:
        platform = str(post.get("platform"))
        # Over the same days as the chart, then cut to the window, so a post's gains are the chart's.
        by_day = post_daily(post, snapshots.get(str(post.get("postId")), ()), history)
        gains = {d: by_day[d] for d in window}
        if any(gains.values()):
            from_posts.add(platform)
        duration = _num(clip_by_id.get(str(post.get("clipId")), {}).get("durationSec"))
        if not ifmonetized.counts(platform, duration):
            continue
        lifetime[platform] += max(views_of(post), sum(gains.values()))
        if ifmonetized.PROGRAMS[platform].min_clip_seconds is None:
            continue
        for d, v in gains.items():
            long_gains[platform][d] += v
    paid: dict[str, int] = {}
    for platform, seen in views.items():
        if ifmonetized.PROGRAMS[platform].min_clip_seconds is None:
            paid[platform] = seen
        else:  # rounded per day, like the page's views
            paid[platform] = min(seen, sum(round(v) for v in long_gains[platform].values()))
    # A total that leaves out deleted posts must never read as covering them.
    partial = any(seen > 0 and p not in from_posts for p, seen in views.items())
    return ifmonetized.build(views=views, paid=paid, lifetime_paid=lifetime if real and not partial else None)


# --- the whole answer ---------------------------------------------------------------------------------------------


def build(
    *,
    now: datetime,
    days: int,
    settings: Mapping[str, Any],
    posts: Sequence[Mapping[str, Any]],
    snapshots: Mapping[str, Sequence[Mapping[str, Any]]],
    weeks: Sequence[Mapping[str, Any]],
    acctstats: Mapping[str, Sequence[Mapping[str, Any]]],
    jobs: Sequence[Mapping[str, Any]],
    clips: Sequence[Mapping[str, Any]],
    places: Sequence[str],
) -> Item:
    """``StatsView``, the shape in docs/CONTRACTS.md (Stats page)."""
    today = _day(now)
    history = _days(today, HISTORY_DAYS)
    window = history[-days:]
    start = window[0]
    real = [p for p in posts if is_posted(p)]
    clip_by_id = {str(c.get("clipId")): c for c in clips if c.get("clipId")}

    def posted_day(p: Mapping[str, Any]) -> date:
        return _day(parse(p.get("postedAt")))  # type: ignore[arg-type]

    in_window = [p for p in real if posted_day(p) >= start]
    by_clip: dict[str, list[Item]] = defaultdict(list)
    for p in in_window:
        by_clip[str(p.get("clipId") or p.get("postId"))].append(dict(p))
    platforms = [p for p in PLATFORMS if any(x.get("platform") == p for x in in_window)]

    views_daily = platform_daily(real, snapshots, weeks, history, "views")
    likes_daily = platform_daily(real, snapshots, weeks, history, "likes")

    daily, total_views = _daily_rows(platforms, views_daily, window)
    # reach
    first_post = min((posted_day(p) for p in real), default=None)
    previous_views: int | None = None
    if 2 * days <= HISTORY_DAYS:  # a longer window has no whole period before it to compare with
        before = history[-2 * days : -days]
        if first_post is not None and first_post <= before[0]:  # half a period would make the growth look bigger
            previous_views = _daily_rows((), views_daily, before)[1]
    engaged, shared, hooked, done, clicks = _Weighted(), _Weighted(), _Weighted(), _Weighted(), _Weighted()
    per_post_followers: list[float] = []
    for p in in_window:
        duration = _num(clip_by_id.get(str(p.get("clipId")), {}).get("durationSec"))
        engaged.add(p, _interactions(p), as_count=True)
        shared.add(p, _shares(p), as_count=True)
        hooked.add(p, hook_rate(p, duration))
        done.add(p, completion(p))
        if p.get("platform") == "x":
            clicks.add(p, _num(_extra(p).get("linkClicks")), as_count=True)
        f = _followers(p)
        if f is not None:
            per_post_followers.append(f)
    series = {p: follower_series(p, acctstats.get(p, ())) for p in PLATFORMS}
    account_gains = [
        g
        for p in PLATFORMS
        if p not in PER_POST_FOLLOWERS
        for g in [_gained_in(series[p], start, today)]
        if g is not None
    ]
    gained = per_post_followers + account_gains
    lifetime_window = sum(views_of(p) for p in in_window)
    reach = {
        "totalViews": total_views,
        "previousViews": previous_views,
        "milestone": milestone(daily, first_post),
        "clipsPosted": len(by_clip),
        "viewsPerClip": round(lifetime_window / len(by_clip), 1) if by_clip else None,
        "engagementRate": engaged.rate(),
        "shareRate": shared.rate(),
        "followersGained": int(sum(gained)) if gained else None,
        "linkClickRate": clicks.rate(),
        "hookRate": hooked.rate(),
        "completionRate": done.rate(),
    }

    window_jobs = [j for j in jobs if (at := parse(j.get("createdAt"))) is not None and _day(at) >= start]
    bench = _mapping(settings.get("statsBenchmarks"))
    paid = _num(bench.get("paidPer1000Usd"))
    made = [c for c in clips if (at := parse(c.get("createdAt"))) is not None and _day(at) >= start]
    efficiency, cost_per_1000 = _efficiency(
        jobs=jobs, window_jobs=window_jobs, clip_by_id=clip_by_id, by_clip=by_clip, real=real, made=made, bench=bench
    )

    journey = _journey(
        now=now,
        start=start,
        days=days,
        jobs=jobs,
        window_jobs=window_jobs,
        clips=clips,
        made=made,
        real=real,
        by_clip=by_clip,
        completion_rate=done.value(),
        cost_per_1000=cost_per_1000,
        paid=paid,
    )

    forecasts = _forecasts(real, history, views_daily, likes_daily, series)
    cadence = _cadence(settings, places)

    return {
        "generatedAt": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "days": days,
        "platforms": platforms,
        "cadence": cadence,
        "reach": reach,
        "daily": daily,
        "efficiency": efficiency,
        "learn": learn(clip_by_id, by_clip, _mapping(settings.get("statsAudiences"))),
        "journey": journey,
        "forecast": forecasts,
        "markets": markets(acctstats.get("youtube", ()), bench),
        "viewers": viewers(acctstats, views_daily, {str(p["platform"]) for p in real}, today),
        "ifMonetized": _if_monetized(real, snapshots, clip_by_id, daily=daily, history=history, window=window),
    }


def _efficiency(
    *,
    jobs: Sequence[Mapping[str, Any]],
    window_jobs: Sequence[Mapping[str, Any]],
    clip_by_id: Mapping[str, Mapping[str, Any]],
    by_clip: Mapping[str, list[Item]],
    real: Sequence[Mapping[str, Any]],
    made: Sequence[Mapping[str, Any]],
    bench: Mapping[str, Any],
) -> tuple[Item, float | None]:
    """``(efficiency, cost per 1,000 views)``. The cost is all the AI cost of the videos started in the window or behind
    a clip posted in it, spend with nothing posted yet included, so it is never flattered; the views are those of the
    posted clips whose job's cost is known. Views older clips gained in the window are never set against it."""
    job_of = {cid: str(clip_by_id.get(cid, {}).get("jobId") or "") for cid in by_clip}
    used = {str(j.get("jobId")): j for j in window_jobs}
    used.update({str(j.get("jobId")): j for j in jobs if str(j.get("jobId")) in set(job_of.values())})
    costs = {k: c for k, j in used.items() if (c := _num(_mapping(j.get("aiCost")).get("totalDollars"))) is not None}
    seconds = {k: s for k, j in used.items() if (s := _num(_mapping(j.get("source")).get("durationSec"))) is not None}

    def views_from(known: Mapping[str, float]) -> int:
        return int(sum(views_of(p) for cid, ps in by_clip.items() if job_of[cid] in known for p in ps))

    ai = sum(costs.values()) if costs else None
    hours = sum(seconds.values()) / 3600 if seconds else None
    cost_views, hour_views = views_from(costs), views_from(seconds)
    paid = _num(bench.get("paidPer1000Usd"))
    minutes = int(_num(bench.get("editMinutesPerClip")) or 20)
    posted_clips = {str(p.get("clipId")) for p in real if p.get("clipId")}
    published = [c for c in made if c.get("status") == "posted" or str(c.get("clipId")) in posted_clips]
    cost_per_1000 = ai / cost_views * 1000 if ai is not None and cost_views > 0 else None
    efficiency = {
        "aiDollars": _round(ai, 2),
        "costViews": cost_views,
        "costPer1000Usd": _round(cost_per_1000),
        "paidPer1000Usd": paid,
        "paidEquivalentUsd": round(cost_views / 1000 * paid, 2) if paid is not None and cost_views > 0 else None,
        "sourceHours": _round(hours, 2),
        "viewsPerSourceHour": round(hour_views / hours, 1) if hours and hour_views > 0 else None,
        "clipsMade": len(made),
        "clipsPublished": len(published),
        "publishedShare": _round(len(published) / len(made)) if made else None,
        "minutesPerClip": minutes,
        "editingMinutesSaved": len(published) * minutes,
    }
    return efficiency, cost_per_1000


def _daily_rows(
    platforms: Sequence[str], views_daily: Mapping[str, Mapping[date, float]], window: Sequence[date]
) -> tuple[list[Item], int]:
    # daily
    shown = [p for p in PLATFORMS if p in platforms or any(views_daily[p][d] for d in window)]
    daily: list[Item] = []
    running = 0
    for d in window:
        by_p = {p: round(views_daily[p][d]) for p in shown}
        total = sum(by_p.values())
        running += total
        daily.append({"day": d.isoformat(), "byPlatform": by_p, "total": total, "cumulative": running})
    return daily, running


def _forecasts(
    real: Sequence[Mapping[str, Any]],
    history: list[date],
    views_daily: Mapping[str, Mapping[date, float]],
    likes_daily: Mapping[str, Mapping[date, float]],
    series: Mapping[str, list[tuple[date, float]]],
) -> list[Item]:
    today = history[-1]
    # forecast
    forecasts: list[Item] = []
    for p in PLATFORMS:
        posts_p = [x for x in real if x.get("platform") == p]
        if posts_p:
            first = max(min(_day(t) for x in posts_p if (t := parse(x.get("postedAt"))) is not None), history[0])
            span = [d for d in history if d >= first]
            for metric, per_day, lifetime in (
                ("views", views_daily[p], sum(views_of(x) for x in posts_p)),
                ("likes", likes_daily[p], sum(_likes_of(x) for x in posts_p)),
            ):
                forecasts.append(_forecast(p, metric, _cumulative(per_day, span, lifetime), today))
        followers = [(d, v) for d, v in series[p] if d >= history[0]]
        if followers:
            values = [v for _, v in followers]
            forecasts.append(
                {"platform": p, "metric": "followers", **fc.forecast(values, followers[-1][0], cumulative=False)}
            )
    order = {"views": 0, "followers": 1, "likes": 2}
    forecasts.sort(key=lambda f: (PLATFORMS.index(f["platform"]), order[f["metric"]]))

    return forecasts


def _cadence(settings: Mapping[str, Any], places: Sequence[str]) -> Item:
    auto = _mapping(settings.get("autoPost"))
    every = int(_num(auto.get("everyHours")) or 5)
    per_run = int(_num(auto.get("perRun")) or 1)
    per_day = per_run * 24 / every
    return {
        "on": auto.get("on") is True,
        "practice": auto.get("practice") is True,
        "everyHours": every,
        "perRun": per_run,
        "perDay": int(per_day) if per_day.is_integer() else round(per_day, 2),
        "places": [p for p in PLATFORMS if p in places],
    }


def _cumulative(per_day: Mapping[date, float], span: Sequence[date], lifetime: float) -> list[float]:
    """The running total at the end of each day of ``span``, ending at today's lifetime total (never below 0)."""
    after = 0.0
    out: list[float] = []
    for d in reversed(span):
        out.append(max(lifetime - after, 0.0))
        after += per_day.get(d, 0.0)
    return list(reversed(out))


def _forecast(platform: str, metric: str, values: list[float], today: date) -> Item:
    return {"platform": platform, "metric": metric, **fc.forecast(values, today, cumulative=True)}


def _journey(
    *,
    now: datetime,
    start: date,
    days: int,
    jobs: Sequence[Mapping[str, Any]],
    window_jobs: Sequence[Mapping[str, Any]],
    clips: Sequence[Mapping[str, Any]],
    made: Sequence[Mapping[str, Any]],
    real: Sequence[Mapping[str, Any]],
    by_clip: Mapping[str, list[Item]],
    completion_rate: float | None,
    cost_per_1000: float | None,
    paid: float | None,
) -> list[Item]:
    # onboard: hours from a job's start to its first clip, the middle value over the window's jobs.
    first_clip: dict[str, datetime] = {}
    for c in clips:
        at = parse(c.get("createdAt"))
        jid = str(c.get("jobId") or "")
        if at is not None and jid and (jid not in first_clip or at < first_clip[jid]):
            first_clip[jid] = at
    waits = [
        (first_clip[jid] - created).total_seconds() / 3600
        for j in window_jobs
        if (jid := str(j.get("jobId") or "")) in first_clip and (created := parse(j.get("createdAt"))) is not None
    ]
    onboard = median(waits) if waits else None

    # ingest: source hours of the jobs started in the last 30 days.
    month = now - timedelta(days=30)
    seconds = [
        s
        for j in jobs
        if (at := parse(j.get("createdAt"))) is not None and at >= month
        if (s := _num(_mapping(j.get("source")).get("durationSec"))) is not None
    ]
    ingest = sum(seconds) / 3600 if seconds else None

    # create: approval rate of the window's clips the owner decided on.
    approved = sum(1 for c in made if c.get("status") in APPROVED)
    declined = sum(1 for c in made if c.get("status") == "declined")
    create = approved / (approved + declined) * 100 if approved + declined else None

    # publish: clips published per week.
    publish = len(by_clip) / (days / 7) if real else None

    # learn: views per clip now against the first two weeks of posting.
    first_post = min((t for p in real if (t := parse(p.get("postedAt"))) is not None), default=None)
    lift: float | None = None
    if first_post is not None:
        cutoff = _day(first_post) + timedelta(days=FIRST_DAYS)
        if start >= cutoff and by_clip:
            early: dict[str, float] = defaultdict(float)
            for p in real:
                if _day(parse(p.get("postedAt"))) < cutoff:  # type: ignore[arg-type]
                    early[str(p.get("clipId") or p.get("postId"))] += views_of(p)
            base = sum(early.values()) / len(early) if early else 0.0
            now_vpc = sum(views_of(p) for ps in by_clip.values() for p in ps) / len(by_clip)
            if base > 0:
                lift = (now_vpc / base - 1) * 100

    grow = cost_per_1000 / paid * 100 if cost_per_1000 is not None and paid else None
    return [
        _step("onboard", onboard),
        _step("ingest", ingest),
        _step("create", create),
        _step("publish", publish),
        _step("perform", completion_rate * 100 if completion_rate is not None else None),
        _step("learn", lift),
        _step("grow", grow),
    ]
