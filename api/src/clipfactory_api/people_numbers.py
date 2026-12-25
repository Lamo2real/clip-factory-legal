"""GET /v1/stats/people: "Your users" (docs/CONTRACTS.md §126, ADR-190). Owner only, and counts only: no name, email
or id ever leaves this module.

Who counts: every person with a ``PROFILE`` (the owner has none and is also left out by id; a person being deleted is
gone already). **Active** on a day means they started a video, approved a clip or posted by hand. Opening the app is
only "opened" (``PROFILE.activity``, kept from 25 Dec 2026 on). Automatic posts and automatic follow-up videos are
not the person's doing (a follow-up they start with "Make one" is). Deleted videos are not seen any more, so a month also counts as active when its ``USAGE`` counted a
video. Deleted people remain only as anonymous monthly counts (``TENANT/METRICS#{yyyy-mm}``).

The answer is kept in ``TENANT/METRICS#LATEST`` for 15 minutes. People are read side by side (at most 8 at once); a
person who cannot be read is counted in ``unread`` and the page still shows.
"""

from __future__ import annotations

import json
import time
from calendar import monthrange
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from functools import partial
from typing import Any

from . import db, tenant
from .app import App
from .clock import iso, parse
from .errors import ApiError
from .job_delete import ai_dollars
from .log import log
from .together import together

MONTH_PREFIX = "METRICS#"
CACHE_SK = "METRICS#LATEST"
CACHE_FOR = timedelta(minutes=15)
CACHE_VERSION = 1
TRACKED_SINCE = date(2026, 12, 25)  # when "opened the app" days began to be kept
WINDOW = 28
MONTHS = 12
COHORTS = 6
ACTIVATION_DAYS = 7
ACTIVATION_JOINED_WITHIN = 90
READ_BUDGET_S = 20.0  # inside the Lambda's 29 s: people not reached by then are reported as unread

JOB_FIELDS = ("createdAt", "status", "aiCost.totalDollars", "followUpOf.clipId", "followUp.byHand")
CLIP_FIELDS = ("clipId", "status", "decidedAt")
POST_FIELDS = ("clipId", "status", "createdAt", "postedAt", "autoRun", "postOptions.test", "metrics.views")
ACCOUNT_FIELDS = ("status",)
USAGE_FIELDS = ("sk", "jobs", "deletedAiUsd")


def shift(month: str, by: int) -> str:
    """``2026-12`` moved ``by`` months."""
    year, number = divmod(int(month[:4]) * 12 + int(month[5:7]) - 1 + by, 12)
    return f"{year:04d}-{number + 1:02d}"


def _day(value: Any) -> date | None:
    moment = parse(value) if isinstance(value, str) else None
    return moment.date() if moment else None


def _number(value: Any) -> float:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0.0


@dataclass
class Person:
    joined: date
    left_list: bool = False
    opened: set[date] = field(default_factory=set)
    acted: set[date] = field(default_factory=set)
    active_months: set[str] = field(default_factory=set)
    connected: bool = False
    videos: int = 0
    failed: int = 0
    clips: int = 0
    posts: int = 0
    views: int = 0
    first_post: date | None = None
    ai: list[tuple[date, float]] = field(default_factory=list)  # a surviving video's day and dollars
    ai_deleted: dict[str, float] = field(default_factory=dict)  # deleted videos' dollars by month


def opened_days(activity: Any) -> set[date]:
    out: set[date] = set()
    for month, bits in (activity or {}).items():
        year, number = int(month[:4]), int(month[5:7])
        out |= {date(year, number, d) for d in range(1, monthrange(year, number)[1] + 1) if int(bits) >> (d - 1) & 1}
    return out


def person_from(
    profile: Mapping[str, Any],
    *,
    jobs: Sequence[Mapping[str, Any]],
    clips: Sequence[Mapping[str, Any]],
    posts: Sequence[Mapping[str, Any]],
    accounts: Sequence[Mapping[str, Any]],
    usage: Sequence[Mapping[str, Any]],
    today: date,
) -> Person:
    out = Person(joined=_day(profile.get("createdAt")) or today)
    out.left_list = profile.get("listState") == tenant.LIST_UNSUBSCRIBED
    out.opened = opened_days(profile.get("activity"))
    out.connected = bool(accounts)
    follow_ups: dict[str, int] = {}
    for job in jobs:
        day = _day(job.get("createdAt"))
        out.videos += 1
        out.failed += job.get("status") == "failed"
        if day is None:
            continue
        if dollars := ai_dollars(dict(job)):
            out.ai.append((day, dollars))
        if job.get("followUpOf") and not (job.get("followUp") or {}).get("byHand"):
            follow_ups[day.strftime("%Y-%m")] = follow_ups.get(day.strftime("%Y-%m"), 0) + 1
        else:
            out.acted.add(day)
    automatic = {str(p.get("clipId")) for p in posts if p.get("autoRun")}
    out.clips = len(clips)
    for clip in clips:
        day = _day(clip.get("decidedAt"))
        if day and clip.get("status") != "declined" and str(clip.get("clipId")) not in automatic:
            out.acted.add(day)
    for post in posts:
        if (post.get("postOptions") or {}).get("test") == "private":
            continue
        if not post.get("autoRun") and (day := _day(post.get("createdAt"))):
            out.acted.add(day)
        if post.get("status") == "posted" and (day := _day(post.get("postedAt"))):
            out.posts += 1
            out.views += int(_number((post.get("metrics") or {}).get("views")))
            out.first_post = min(day, out.first_post or day)
    out.active_months = {d.strftime("%Y-%m") for d in out.acted}
    for row in usage:
        month = str(row.get("sk", "")).removeprefix("USAGE#")
        if _number(row.get("jobs")) > follow_ups.get(month, 0):
            out.active_months.add(month)
        if _number(row.get("deletedAiUsd")):
            out.ai_deleted[month] = _number(row.get("deletedAiUsd"))
    return out


def _share_of_month(month: str, start: date, today: date) -> float:
    """How much of a month's days so far fall in ``start``..``today`` (a monthly total is spread evenly over them)."""
    year, number = int(month[:4]), int(month[5:7])
    first = date(year, number, 1)
    last = min(date(year, number, monthrange(year, number)[1]), today)
    if last < first:
        return 0.0
    inside = (last - max(first, start)).days + 1
    return max(inside, 0) / ((last - first).days + 1)


def build(people: Sequence[Person], deleted: Mapping[str, Mapping[str, Any]], now: datetime) -> dict[str, Any]:
    """The whole answer from the people and the anonymous monthly counts. Pure."""
    today = now.date()
    start = today - timedelta(days=WINDOW - 1)
    before = start - timedelta(days=WINDOW)
    month = today.strftime("%Y-%m")

    def used(p: Person, lo: date, hi: date) -> bool:
        return any(lo <= d <= hi for d in p.acted)

    now_active = [p for p in people if used(p, start, today)]
    was_active = [p for p in people if used(p, before, start - timedelta(days=1))]
    earlier = any(p.joined < start for p in people)  # with nobody there then, there is nothing to compare with

    def used_earlier(p: Person) -> bool:  # before the previous window: without this a first use would be a return
        return any(d < before for d in p.acted) or any(m < before.strftime("%Y-%m") for m in p.active_months)

    came_back = [p for p in now_active if used_earlier(p) and not used(p, before, start - timedelta(days=1))]

    joined = [p.joined.strftime("%Y-%m") for p in people]
    months = [
        {"month": m, "count": joined.count(m) + int(_number((deleted.get(m) or {}).get("joinedDeleted")))}
        for m in (shift(month, i - MONTHS + 1) for i in range(MONTHS))
    ]

    had_time = [p for p in people if ACTIVATION_DAYS <= (today - p.joined).days <= ACTIVATION_JOINED_WITHIN]
    quick = [p for p in had_time if p.first_post and (p.first_post - p.joined).days < ACTIVATION_DAYS]

    dollars = sum(v for p in people for d, v in p.ai if start <= d <= today)
    for m in (shift(month, -1), month):
        gone = _number((deleted.get(m) or {}).get("aiUsd")) + sum(p.ai_deleted.get(m, 0) for p in people)
        dollars += gone * _share_of_month(m, start, today)

    cohorts = []
    for back in range(COHORTS - 1, -1, -1):
        first = shift(month, -back)
        group = [p for p in people if p.joined.strftime("%Y-%m") == first]
        if not group:
            continue
        cells = [sum(1 for p in group if shift(first, i) in p.active_months) for i in range(back + 1)]
        cohorts.append({"month": first, "size": len(group), "cells": cells})

    path = {
        "signedUp": len(people),
        "connected": sum(1 for p in people if p.connected or p.posts),
        "made": sum(1 for p in people if p.clips),
        "posted": sum(1 for p in people if p.posts),
    }
    return {
        "generatedAt": iso(now),
        "trackedSince": TRACKED_SINCE.isoformat(),
        "accounts": len(people),
        "active": {"now": len(now_active), "before": len(was_active) if earlier else None},
        "opened": sum(1 for p in people if any(start <= d <= today for d in p.opened)),
        "newThisMonth": months[-1]["count"],
        "newLastMonth": months[-2]["count"],
        "activated": {"done": len(quick), "of": len(had_time)},
        "aiCost": {
            "dollars": round(dollars, 2),
            "perActive": round(dollars / len(now_active), 2) if now_active else None,
        },
        "months": months,
        "path": [{"key": key, "count": count} for key, count in path.items()],
        "cohorts": cohorts,
        "results": {
            "videos": sum(p.videos for p in people),
            "clips": sum(p.clips for p in people),
            "posts": sum(p.posts for p in people),
            "views": sum(p.views for p in people),
            "failed": sum(p.failed for p in people),
        },
        "changes": {
            "stopped": sum(1 for p in was_active if not used(p, start, today)) if earlier else None,
            "cameBack": len(came_back) if earlier else None,
            "leftList": sum(1 for p in people if p.left_list),
            "deleted": int(sum(_number(row.get("deleted")) for m, row in deleted.items() if m > shift(month, -MONTHS))),
        },
    }


def _profiles(app: App) -> list[db.Item]:
    """Every member's profile: the pool's accounts, then their PROFILE items. Never the owner's."""
    deps = app.people
    if deps is None:
        raise ApiError(503, "unavailable", "Adding people is not switched on yet.")
    ids: list[str] = []
    token: str | None = None
    while True:
        kwargs: dict[str, Any] = {"UserPoolId": deps.pool_id, "Limit": 60}
        if token:
            kwargs["PaginationToken"] = token
        out = deps.cognito.list_users(**kwargs)
        for user in out.get("Users", []):
            ids += [str(a["Value"]) for a in user.get("Attributes", []) if a.get("Name") == "sub"]
        token = out.get("PaginationToken")
        if not token:
            break
    owner = tenant.owner_id(app.store)
    keys = [(db.user_pk(sub), tenant.PROFILE_SK) for sub in ids if sub != owner]
    found = app.store.batch_get(keys) if keys else []
    return [p for p in found if p.get("userId") != owner and p.get("status") != tenant.STATUS_DELETING]


def _read_person(store: db.Store, profile: db.Item, today: date, deadline: float) -> Person | None:
    if time.monotonic() > deadline:
        return None
    try:
        pk = str(profile["pk"])
        return person_from(
            profile,
            jobs=store.query_all(pk, "JOB#", fields=JOB_FIELDS),
            clips=store.query_all(pk, "CLIP#", fields=CLIP_FIELDS),
            posts=store.query_all(pk, "POST#", fields=POST_FIELDS),
            accounts=store.query_all(pk, "ACCOUNT#", fields=ACCOUNT_FIELDS),
            usage=store.query_all(pk, "USAGE#", fields=USAGE_FIELDS),
            today=today,
        )
    except Exception as e:  # one person's broken data never breaks the page
        log("warning", "people_numbers.person_failed", error=type(e).__name__)
        return None


def _cached(store: db.Store, now: datetime) -> dict[str, Any] | None:
    item = store.get(tenant.OWNER_PK, CACHE_SK)
    if not item or item.get("v") != CACHE_VERSION:
        return None
    at = parse(item.get("computedAt"))
    if at is None or not timedelta(0) <= now - at < CACHE_FOR:
        return None
    return dict(json.loads(str(item["body"])))


def read(app: App) -> dict[str, Any]:
    now = app.clock()
    store = app.store
    kept = _cached(store, now)
    if kept is not None:
        return kept
    profiles = _profiles(app)
    deadline = time.monotonic() + READ_BUDGET_S
    found = together(*[partial(_read_person, store, p, now.date(), deadline) for p in profiles])
    people = [p for p in found if p is not None]
    deleted = {
        str(row["sk"]).removeprefix(MONTH_PREFIX): row
        for row in store.query_all(tenant.OWNER_PK, MONTH_PREFIX)
        if row.get("sk") != CACHE_SK
    }
    answer = {**build(people, deleted, now), "unread": len(found) - len(people)}
    if not answer["unread"]:  # a partial answer is shown once, never kept
        # (as text: the table drops empty values inside maps, and "no earlier data" is an empty value)
        item = {"pk": tenant.OWNER_PK, "sk": CACHE_SK, "type": "metrics", "v": CACHE_VERSION}
        try:
            store.put({**item, "computedAt": iso(now), "body": json.dumps(answer, separators=(",", ":"))})
        except Exception as e:
            log("warning", "people_numbers.cache_failed", error=type(e).__name__)
    return answer
