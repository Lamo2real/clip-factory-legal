"""GET /v1/stats?days=28: the Stats page (reach, views per day, efficiency, what the system learns, the journey and
a forecast per platform). Owner only: it shows AI cost.

Read only. Every read that does not depend on another runs side by side (§72), like ``/v1/followers``; then the
recent posts' last reading of each day (``statdays.py``, §129). The maths is in ``kpis.py`` and ``forecast.py``.
"""

from __future__ import annotations

from datetime import timedelta
from functools import partial
from typing import Any

from .. import db, kpis, money, people_numbers, settings, statdays, tiktok_mac
from ..app import App
from ..autopost import pick
from ..clock import iso
from ..errors import bad_request
from ..http import Request, Response, ok
from ..numbers import TOTALWEEK_PREFIX
from ..oauth import setup as platform_setup
from ..recent_views import slices
from ..stats import config as stats_config
from ..together import together

POST_FIELDS = (
    "postId",
    "clipId",
    "type",
    "status",
    "platform",
    "postedAt",
    "metrics",
    "postOptions.test",
    "lastSnapshotAt",
)
JOB_FIELDS = ("jobId", "createdAt", "aiCost.totalDollars", "source.durationSec")
CLIP_FIELDS = (
    "clipId",
    "jobId",
    "type",
    "status",
    "momentType",
    "durationSec",
    "creatorKey",
    "creatorName",
    "createdAt",
    "hook",
)
# Posts are read for 30 days and their snapshots kept 90 (config/platforms.json): older posts have none left.
SNAPSHOT_REACH = timedelta(days=125)
DAYS_WORD = "Pick 7, 28 or 90 days."


def _days(req: Request) -> int:
    raw = req.query.get("days", "28")
    try:
        days = int(raw)
    except ValueError:
        raise bad_request(DAYS_WORD, "days") from None
    if days not in kpis.DAYS_ALLOWED:
        raise bad_request(DAYS_WORD, "days")
    return days


def _posts(store: db.Store, pk: str, now: Any) -> list[dict[str, Any]]:
    parts = together(
        *[partial(store.query_between_all, pk, lo, hi, fields=POST_FIELDS) for lo, hi in slices(now)],
    )
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for p in (p for part in parts for p in part):
        key = str(p.get("postId") or "")
        if key and key not in seen:
            seen.add(key)
            out.append(p)
    return out


def _acctstat(store: db.Store, pk: str, platform: str, lo: str, hi: str) -> list[dict[str, Any]]:
    return store.query_between_all(pk, money.acctstat_sk(platform, lo), money.acctstat_sk(platform, hi))


def get_stats(app: App, req: Request) -> Response:
    days = _days(req)
    store = app.store
    user_id = req.user_id
    pk = db.user_pk(user_id)
    now = app.clock()
    lo = (now - timedelta(days=kpis.HISTORY_DAYS + 1)).date().isoformat()
    hi = now.date().isoformat()
    current, posts, clips, jobs, weeks, setups, *accts = together(
        lambda: settings.load(store, user_id),
        lambda: _posts(store, pk, now),
        lambda: store.query_all(pk, "CLIP#", fields=CLIP_FIELDS),
        lambda: store.query_all(pk, "JOB#", fields=JOB_FIELDS),
        lambda: store.query_all(pk, TOTALWEEK_PREFIX),
        lambda: platform_setup.all_setups(store, user_id, now),
        *[partial(_acctstat, store, pk, p, lo, hi) for p in kpis.PLATFORMS],
    )
    recent = iso(now - SNAPSHOT_REACH)
    wanted = [p for p in posts if kpis.is_posted(p) and str(p.get("postedAt")) >= recent]
    snapshots = statdays.snapshots(store, pk, wanted, now, ttl_days=stats_config.load().snapshot_ttl_days)
    places = pick.places_now(setups)
    if tiktok_mac.is_on(current) and places:
        places = [*places, "tiktok"]
    return ok(
        kpis.build(
            now=now,
            days=days,
            settings=current,
            posts=posts,
            snapshots=snapshots,
            weeks=weeks,
            acctstats=dict(zip(kpis.PLATFORMS, accts, strict=True)),
            jobs=[j for j in jobs if j.get("jobId")],
            clips=[c for c in clips if c.get("type", "clip") == "clip"],
            places=places,
        )
    )


def get_people(app: App, req: Request) -> Response:
    return ok(people_numbers.read(app))
