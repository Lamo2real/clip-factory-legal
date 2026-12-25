"""Make more like a hit (docs/CONTRACTS.md §77, ADR-142): when a clip goes viral on any platform, study it and make 1
more like it for Review.

The owner's words: "every time you upload and something goes viral, then that doesn't matter which platform it is, as
long as it goes viral, then I need you to study that viral video and then try to upload a similar video again, or
similar edited video again, and just following that structure."

* **Went viral.** A post's early number (``early.py``) is judged once against its own platform's baseline with stricter
  rules (``EARLY_RATIO``, ``EARLY_Z``, ``EARLY_MIN_VIEWS``); with no baseline yet, ``VIRAL_FLOOR`` views is a hit
  (scope ``floor``). The day-7 winner (§16.12) with at least ``VIRAL_DAY7_MIN_VIEWS`` is the backstop. Platforms are
  never mixed or added up; a hit on any one of them counts.
* **One per clip, ever.** A hit writes ``VIRAL#{clipId}`` once (``put(if_absent)``); a hit of the same clip on another
  platform only adds a row to ``alsoOn``.
* **Study.** The VIRAL# item carries a blueprint built from the stored Clip, Job and Post facts; the follow-up job also
  asks the agent to analyse the posted clip as a §57 reference video (``refId``, ``makeRef``).
* **Make 1 more.** ``advance`` starts one follow-up job from the same source video (a link always, an upload while its
  kept file lives), within the caps (``FOLLOW_UPS_PER_DAY``, ``FOLLOW_UPS_PER_CREATOR_DAY``, ``FOLLOW_UPS_AT_ONCE``,
  ``AUTO_BUSY_JOBS``) and only while the kill switch ``VIRAL_FOLLOW_UP`` is ``on``. The clip lands in Review: nothing
  here posts, writes an auto-posting run or touches ``autoPost``.

Only ``USER#{u}`` POST#, CLIP#, JOB# and VIRAL# items are read: Clip Factory's own, never a workspace's.
"""

from __future__ import annotations

import contextlib
import copy
import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from . import clips, daily, db, early, jobs, s3, settings, tenant, traits, winners
from .clock import iso, parse
from .errors import ApiError
from .flow_client import FlowClient
from .ids import ulid
from .learning_rules import (
    AUTO_BUSY_JOBS,
    BASELINE_DAYS,
    EARLY_JUDGE_WITHIN,
    EARLY_MIN_VIEWS,
    EARLY_RATIO,
    EARLY_Z,
    FOLLOW_UP_TRIES,
    FOLLOW_UPS_AT_ONCE,
    FOLLOW_UPS_PER_CREATOR_DAY,
    FOLLOW_UPS_PER_DAY,
    HIT_MAX_AGE,
    QUEUED_FOR,
    VIRAL_DAY7_MIN_VIEWS,
    VIRAL_FLOOR,
    VIRAL_SOURCE_KEPT,
)
from .log import log

Item = dict[str, Any]
PREFIX = "VIRAL#"
DAY_PREFIX = "VIRALDAY#"
STATES = ("queued", "making", "ready", "posted", "no_source", "off", "stopped", "expired")
STARTABLE = ("queued", "off", "stopped", "expired")  # the states start_follow_up moves to "making"
OWNER_MAKES = ("off", "stopped", "expired")  # the states the owner's own "Make one" tap starts from
JOB_GONE_AFTER = timedelta(minutes=2)  # a follow-up job still missing this long after startedAt failed to start
# A follow-up job still queued with no flow this long after startedAt never started (its flow start was lost): it is
# marked failed so it can never run later, then retried or stopped like any failed start.
FLOW_NEVER_STARTED_AFTER = timedelta(minutes=10)
BUSY_LOOK = 50  # the newest jobs read for the busy rule
AVOID_MAX = 50
TEXT_MAX = 200
KILL_SWITCH = "VIRAL_FOLLOW_UP"
LABELS = {"youtube": "YouTube", "tiktok": "TikTok", "instagram": "Instagram", "facebook": "Facebook", "x": "X"}
PUBLIC_STATES = {
    "making": "making",
    "ready": "ready",
    "posted": "posted",
    "queued": "waiting",
    "no_source": "no_video",
    "off": "off",
}


class NotFound(Exception):
    """The hit's VIRAL# item or its original clip is gone."""


class NoSource(Exception):
    """The original job (and so its source video) is gone."""


class AlreadyStarted(RuntimeError):
    """Another tap (or the learn run) moved the hit on a moment ago: the conditional write lost its race."""


@dataclass
class Hit:
    post: Item
    clip: Item
    job: Item | None
    check: str  # "early" | "day7"
    scope: str  # "creator" | "all" | "floor"
    hours: int  # 24 | 72 | 168
    views: int
    median: float | None


def viral_sk(clip_id: str) -> str:
    return f"{PREFIX}{clip_id}"


def kill_switch_on() -> bool:
    """``VIRAL_FOLLOW_UP == "on"`` on cf-prod-learn (Terraform). Off: hits are judged and recorded, none starts."""
    return os.environ.get(KILL_SWITCH, "") == "on"


def switch_on(user_settings: Mapping[str, Any] | None) -> bool:
    """Settings › Make more like a hit (``viralFollowUp.on``); on unless the owner turned it off."""
    value = (user_settings or {}).get("viralFollowUp")
    return not (isinstance(value, Mapping) and value.get("on") is False)


def eligible(post: Mapping[str, Any], now: datetime) -> bool:
    """A post that can be a hit: really posted, public to everyone, not a Private test run (§46.8), posted within the
    last ``BASELINE_DAYS``. A post stored without ``privacy`` (older posts, "It's on TikTok") counts as public. A
    YouTube upload whose own choice (``postOptions.privacy``, §36.3) was unlisted or private is never a hit (a campaign
    post always went up public, §38.14)."""
    from . import posts

    if posts.is_private_test(post) or post.get("status") != "posted":
        return False
    if post.get("privacy", "public") != "public":
        return False
    options = post.get("postOptions")
    if (
        post.get("platform") == "youtube"
        and isinstance(options, Mapping)
        and not isinstance(options.get("campaign"), Mapping)
        and options.get("privacy") in ("unlisted", "private")
    ):
        return False
    posted_at = parse(post.get("postedAt"))
    return posted_at is not None and posted_at >= now - timedelta(days=BASELINE_DAYS)


def _jobs_for(store: db.Store, user_id: str, clip_items: Sequence[Mapping[str, Any]]) -> dict[str, Item]:
    pk = db.user_pk(user_id)
    ids = sorted({str(c["jobId"]) for c in clip_items if c.get("jobId")})
    return {str(j.get("jobId")): j for j in store.batch_get((pk, db.job_sk(i)) for i in ids) if j.get("jobId")}


# --- judging ---------------------------------------------------------------------------------------------------------


def _to_judge(post: Mapping[str, Any], now: datetime) -> bool:
    """A frozen early number not judged yet, frozen inline (never a backfill) within ``EARLY_JUDGE_WITHIN``."""
    if early.early_views(post) is None or post.get("earlyVerdict") is not None:
        return False
    source = post.get("earlySource")
    if isinstance(source, Mapping) and source.get("backfill"):
        return False
    checked = parse(post.get("earlyCheckedAt"))
    return checked is not None and now - checked <= EARLY_JUDGE_WITHIN


def judge_early(store: db.Store, user_id: str, posts: Sequence[Item], now: datetime) -> list[Hit]:
    """Judges every early number not judged yet (once, within ``EARLY_JUDGE_WITHIN`` of freezing; a backfilled number
    never) and stores ``earlyVerdict``; returns the hits among them that are ``eligible``."""
    if not any(_to_judge(p, now) for p in posts):
        return []  # nothing new: no clip or job reads
    measured = winners.recent(daily.measured_posts(store, user_id, posts, now, views_of=early.early_views), now)
    verdicts = winners.judge(measured, ratio=EARLY_RATIO, z=EARLY_Z, min_views=EARLY_MIN_VIEWS)
    found: list[tuple[winners.Measured, str, float | None]] = []
    for m in measured:
        post = m.post
        if not _to_judge(post, now):
            continue
        v = verdicts.get(m.post_id) or winners.Verdict(None, False, 0, None)
        scope, winner, median = v.scope, v.winner, v.median
        if scope is None:
            scope, winner, median = "floor", m.views >= VIRAL_FLOOR, None
        stored: Item = {"scope": scope, "winner": winner, "baseline": v.baseline, "judgedAt": iso(now)}
        if median is not None:
            stored["median"] = round(median, 2)
        try:
            store.update(
                str(post["pk"]),
                str(post["sk"]),
                {"earlyVerdict": stored},
                expect_in={"earlyState": ["frozen"]},
                expect_absent=["earlyVerdict"],
            )
        except db.ConditionFailed:
            continue  # judged meanwhile (the stats kick and the daily run at once), or forgotten
        log("info", "viral.judged", postId=m.post_id, platform=m.platform, scope=scope, winner=winner)
        if winner and eligible(post, now):
            found.append((m, scope, median))
    if not found:
        return []
    job_by_id = _jobs_for(store, user_id, [m.clip for m, _, _ in found])
    out: list[Hit] = []
    for m, scope, median in found:
        hours = int(m.post.get("earlyHours") or 24)
        job = job_by_id.get(str(m.clip.get("jobId") or ""))
        out.append(Hit(dict(m.post), dict(m.clip), job, "early", scope, hours, m.views, median))
    return out


def day7_hits(
    store: db.Store, user_id: str, measured: Sequence[winners.Measured], new: Mapping[str, Any], now: datetime
) -> list[Hit]:
    """The backstop: the day-7 winners judged in this run (``new``) with at least ``VIRAL_DAY7_MIN_VIEWS``."""
    found = []
    for m in measured:
        v = new.get(m.post_id)
        if v is None or not v.winner or m.views < VIRAL_DAY7_MIN_VIEWS or not eligible(m.post, now):
            continue
        found.append((m, v))
    if not found:
        return []
    job_by_id = _jobs_for(store, user_id, [m.clip for m, _ in found])
    return [
        Hit(
            dict(m.post),
            dict(m.clip),
            job_by_id.get(str(m.clip.get("jobId") or "")),
            "day7",
            str(v.scope or "creator"),
            168,
            m.views,
            v.median,
        )
        for m, v in found
    ]


# --- recording ---------------------------------------------------------------------------------------------------------


def _text(value: Any) -> str | None:
    text = " ".join(str(value or "").split())
    return text[:TEXT_MAX] if text else None


def _number(value: Any) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return 0.0
    return float(value)


def blueprint(m: winners.Measured, job: Mapping[str, Any] | None = None) -> Item:
    """What the follow-up follows: the hit clip's own facts (``traits.facts``), why it was picked, its span in the
    source video, its creator and the source's title. Texts are cut to 200 characters."""
    clip = m.clip
    out: Item = {"v": 1, **traits.facts(m)}
    if "hook" in out:
        out["hook"] = _text(out["hook"])
    for key, value in (("summary", clip.get("summary")), ("pickedFor", clip.get("pickedFor"))):
        text = _text(value)
        if text:
            out[key] = text
    out["take"] = bool(clip.get("take"))
    out["sourceStart"] = _number(clip.get("sourceStart"))
    out["sourceEnd"] = _number(clip.get("sourceEnd"))
    if m.creator_key:
        out["creatorKey"] = m.creator_key
    if m.creator_name:
        out["creatorName"] = _text(m.creator_name)
    source = (job or {}).get("source")
    title = _text(source.get("title")) if isinstance(source, Mapping) else None
    if title:
        out["title"] = title
    return {k: v for k, v in out.items() if v is not None}


def _measured(hit: Hit) -> winners.Measured:
    key, name = daily._creator(hit.clip, hit.job)
    return winners.Measured(
        post_id=str(hit.post.get("postId") or ""),
        clip_id=str(hit.clip.get("clipId") or ""),
        source_id="",
        platform=str(hit.post.get("platform") or ""),
        creator_key=key,
        creator_name=name,
        views=hit.views,
        posted_at=parse(hit.post.get("postedAt")) or datetime.min,
        clip=hit.clip,
        post=hit.post,
    )


def pick_source(job: Mapping[str, Any] | None, now: datetime) -> str:
    """``same_video`` when the hit's own source video can be used again (a link always: the agent reuses the kept file
    or downloads the link again; an upload while its kept copy lives), else ``no_source``."""
    if not job:
        return "no_source"
    source = job.get("source")
    kind = source.get("type") if isinstance(source, Mapping) else None
    if kind == "link":
        return "same_video"
    made = parse(job.get("createdAt"))
    if kind == "upload" and made is not None and now - made < VIRAL_SOURCE_KEPT:
        return "same_video"
    return "no_source"


def _multiple(views: int, median: float | None) -> float | None:
    if median is None or median <= 0:
        return None
    return round(views / median, 1)


def new_item(user_id: str, hit: Hit, user_settings: Mapping[str, Any] | None, now: datetime) -> Item:
    m = _measured(hit)
    clip = hit.clip
    stamp = iso(now)
    item: Item = {
        "pk": db.user_pk(user_id),
        "sk": viral_sk(m.clip_id),
        "type": "viral",
        "userId": user_id,
        "clipId": m.clip_id,
        "jobId": str(clip.get("jobId") or ""),
        "postId": m.post_id,
        "platform": m.platform,
        "check": hit.check,
        "scope": hit.scope,
        "hours": hit.hours,
        "views": int(hit.views),
        "foundAt": stamp,
        "updatedAt": stamp,
        "blueprint": blueprint(m, hit.job),
        "alsoOn": [],
        "refId": ulid(),
        "tries": 0,
    }
    if hit.median is not None:
        item["median"] = round(hit.median, 2)
    multiple = _multiple(hit.views, hit.median) if hit.scope != "floor" else None
    if multiple is not None:
        item["multiple"] = multiple
    for key in ("hook", "momentType", "coverKey"):
        text = _text(clip.get(key))
        if text:
            item[key] = text
    if m.creator_key:
        item["creatorKey"] = m.creator_key
    if m.creator_name:
        item["creatorName"] = _text(m.creator_name)
    if not switch_on(user_settings):
        item.update(state="off", reason="switch_off")
    elif pick_source(hit.job, now) == "same_video":
        item.update(state="queued", mode="same_video")
    else:
        item["state"] = "no_source"
    return item


def _also_on(store: db.Store, user_id: str, hit: Hit, now: datetime) -> bool:
    """Adds this platform to an existing hit's ``alsoOn`` (one row per platform; never its own platform)."""
    pk, sk = db.user_pk(user_id), viral_sk(str(hit.clip.get("clipId")))
    platform = str(hit.post.get("platform") or "")
    for _ in range(3):
        current = store.get(pk, sk)
        if current is None:
            return False
        rows = [r for r in current.get("alsoOn") or [] if isinstance(r, Mapping)]
        if current.get("platform") == platform or any(r.get("platform") == platform for r in rows):
            return False
        row: Item = {
            "platform": platform,
            "postId": str(hit.post.get("postId") or ""),
            "check": hit.check,
            "views": int(hit.views),
        }
        try:
            store.update(
                pk,
                sk,
                {"alsoOn": [*rows, row], "updatedAt": iso(now)},
                expect_in={"updatedAt": [current.get("updatedAt")]},
            )
        except db.ConditionFailed:
            continue  # changed meanwhile: read it again
        return True
    return False


def record_hits(
    store: db.Store, user_id: str, hits: Sequence[Hit], settings_item: Mapping[str, Any] | None, now: datetime
) -> list[Item]:
    """Writes a VIRAL# item for each new hit clip (once, ever) and adds other platforms to ``alsoOn``. Returns the
    items written new."""
    out: list[Item] = []
    for hit in hits:
        if not hit.clip.get("clipId"):
            continue
        item = new_item(user_id, hit, settings_item, now)
        try:
            store.put(item, if_absent=True)
        except db.ConditionFailed:
            _also_on(store, user_id, hit, now)
            continue
        log("info", "viral.hit", clipId=item["clipId"], platform=item["platform"], check=hit.check, state=item["state"])
        out.append(item)
    return out


# --- moving hits on --------------------------------------------------------------------------------------------------


def _move(store: db.Store, item: Item, old: str, fields: Item, now: datetime, *, remove: Sequence[str] = ()) -> bool:
    sets = {**fields, "updatedAt": iso(now)}
    try:
        updated = store.update(str(item["pk"]), str(item["sk"]), sets, remove=list(remove), expect_in={"state": [old]})
    except db.ConditionFailed:
        return False
    item.clear()
    item.update(updated)
    return True


def _note(store: db.Store, item: Item, reason: str, now: datetime) -> None:
    """A queued hit that could not start this run says why (it starts on a later run)."""
    if item.get("reason") == reason:
        return
    _move(store, item, str(item.get("state")), {"reason": reason}, now)


def _retry_or_stop(store: db.Store, item: Item, now: datetime, reason: str) -> None:
    if int(item.get("tries") or 0) < FOLLOW_UP_TRIES:
        _move(store, item, "making", {"state": "queued"}, now, remove=["reason"])
    else:
        _move(store, item, "making", {"state": "stopped", "reason": reason}, now)


def _first_clip(store: db.Store, user_id: str, job_id: str) -> Item | None:
    found = clips.clips_for_job(store, user_id, job_id)
    found.sort(key=lambda c: (c.get("rank", 0), str(c.get("clipId") or "")))
    return found[0] if found else None


def _never_started(store: db.Store, item: Mapping[str, Any], job: Mapping[str, Any], now: datetime) -> bool:
    """A follow-up job still ``queued`` with no ``flowExecutionArn`` more than ``FLOW_NEVER_STARTED_AFTER`` after
    ``startedAt``: its flow never started. Marks the job failed first (only while it is still that queued, flowless
    run), so it can never run later beside its retry. True when it did."""
    if job.get("status") != "queued" or job.get("flowExecutionArn"):
        return False
    started = parse(item.get("startedAt"))
    if started is None or now - started <= FLOW_NEVER_STARTED_AFTER:
        return False
    expect: dict[str, list[Any]] = {"status": ["queued"]}
    if job.get("sessionId"):
        expect["sessionId"] = [job["sessionId"]]
    try:
        store.update(
            str(job["pk"]),
            str(job["sk"]),
            {"status": "failed", "error": jobs.START_FAILED, "updatedAt": iso(now)},
            expect_in=expect,
            expect_absent=["flowExecutionArn"],
        )
    except db.ConditionFailed:
        return False  # it started (or changed) meanwhile: the next run reads it again
    log("warning", "viral.flow_never_started", clipId=item.get("clipId"), jobId=job.get("jobId"))
    return True


def _check_making(store: db.Store, user_id: str, item: Item, now: datetime) -> None:
    job_id = str(item.get("followUpJobId") or "")
    job = store.get(db.user_pk(user_id), db.job_sk(job_id)) if job_id else None
    if job is None:
        started = parse(item.get("startedAt"))
        if started is None or now - started > JOB_GONE_AFTER:
            _retry_or_stop(store, item, now, "job_failed")
        return
    if _never_started(store, item, job, now):
        _retry_or_stop(store, item, now, "job_failed")
        return
    status = job.get("status")
    if job.get("deletingAt") or (status == "canceled" and not job.get("replacedBy")):
        # The owner stopped or deleted it himself: his own no, like a declined clip. Never made again by itself.
        _move(store, item, "making", {"state": "stopped", "reason": "declined"}, now)
    elif status in ("failed", "canceled"):  # failed, or canceled only because a newer job took its Mac wait
        _retry_or_stop(store, item, now, "job_failed")
    elif status == "ready":
        clip = _first_clip(store, user_id, job_id)
        if clip is not None:
            _move(store, item, "making", {"state": "ready", "followUpClipId": str(clip["clipId"])}, now)
        else:
            _move(store, item, "making", {"state": "stopped", "reason": "none_found"}, now)


def _check_ready(store: db.Store, user_id: str, item: Item, now: datetime) -> None:
    clip_id = str(item.get("followUpClipId") or "")
    clip = store.get(db.user_pk(user_id), db.clip_sk(clip_id)) if clip_id else None
    if clip is None:
        _move(store, item, "ready", {"state": "stopped", "reason": "declined"}, now)  # he deleted it: never redone
    elif clip.get("status") == "posted":
        _move(store, item, "ready", {"state": "posted"}, now)
    elif clip.get("status") == "declined":
        _move(store, item, "ready", {"state": "stopped", "reason": "declined"}, now)


def _expired(store: db.Store, user_id: str, item: Item, now: datetime) -> bool:
    found = parse(item.get("foundAt"))
    post = store.get(db.user_pk(user_id), db.post_sk(str(item.get("postId") or "")))
    posted = parse((post or {}).get("postedAt"))
    if (found is not None and now - found > QUEUED_FOR) or (posted is not None and now - posted > HIT_MAX_AGE):
        _move(store, item, "queued", {"state": "expired"}, now)
        return True
    return False


def _day(now: datetime) -> str:
    return now.strftime("%Y-%m-%d")


def _claim(store: db.Store, user_id: str, sk: str, most: int, now: datetime) -> bool:
    """Counts one start on a VIRALDAY# meter (the conditional ADD of ``follow.tick._spend_units``); False when full."""
    try:
        store.update_expr(
            db.user_pk(user_id),
            sk,
            "SET #t = :type, #ttl = :ttl ADD #n :one",
            condition="attribute_not_exists(#n) OR #n < :max",
            names={"#t": "type", "#ttl": "ttl", "#n": "n"},
            values={
                ":type": "meter",
                ":ttl": int((now + timedelta(days=3)).timestamp()),
                ":one": 1,
                ":max": most,
            },
        )
    except db.ConditionFailed:
        return False
    return True


def _unclaim(store: db.Store, user_id: str, sk: str) -> None:
    try:
        store.update_expr(
            db.user_pk(user_id),
            sk,
            "ADD #n :minus",
            condition="attribute_exists(#n) AND #n > :zero",
            names={"#n": "n"},
            values={":minus": -1, ":zero": 0},
        )
    except Exception as e:  # a lost refund only means one start fewer today
        log("warning", "viral.unclaim_failed", error=type(e).__name__)


def _busy(store: db.Store, user_id: str) -> bool:
    newest = store.query_all(db.user_pk(user_id), "JOB#", newest_first=True, cap=BUSY_LOOK)
    return sum(1 for j in newest if j.get("type") == "job" and j.get("status") in jobs.ACTIVE) >= AUTO_BUSY_JOBS


def all_items(store: db.Store, user_id: str) -> list[Item]:
    return [i for i in store.query_all(db.user_pk(user_id), PREFIX) if i.get("type") == "viral"]


def advance(store: db.Store, flows: FlowClient, user_id: str, now: datetime) -> int:
    """Moves every hit on (making → ready/stopped/queued, ready → posted/stopped, queued → expired) and starts the
    oldest queued follow-ups within the caps. Returns how many follow-ups it started."""
    items = all_items(store, user_id)
    for item in items:
        try:
            if item.get("state") == "making":
                _check_making(store, user_id, item, now)
            elif item.get("state") == "ready":
                _check_ready(store, user_id, item, now)
            elif item.get("state") == "queued":
                _expired(store, user_id, item, now)
        except Exception as e:  # one hit never stops the others
            log("error", "viral.advance_failed", clipId=item.get("clipId"), error=type(e).__name__)
    queued = sorted((i for i in items if i.get("state") == "queued"), key=lambda i: str(i.get("foundAt") or ""))
    if not queued:
        return 0
    if not switch_on(settings.load(store, user_id)):
        for item in queued:  # turned off after it was found: it waits for his own "Make one", never by itself
            _move(store, item, "queued", {"state": "off", "reason": "switch_off"}, now)
        return 0
    if not kill_switch_on():
        return 0
    making = sum(1 for i in items if i.get("state") == "making")
    started = 0
    day_sk = f"{DAY_PREFIX}{_day(now)}"
    for item in queued:
        if making >= FOLLOW_UPS_AT_ONCE:
            break
        if _busy(store, user_id):
            _note(store, item, "busy", now)
            break
        # A retry (its job failed) is the same follow-up: it was counted when it first started.
        retry = int(item.get("tries") or 0) > 0 and item.get("reason") != "start_failed"
        claimed: list[str] = []
        if not retry:
            if not _claim(store, user_id, day_sk, FOLLOW_UPS_PER_DAY, now):
                _note(store, item, "cap_day", now)
                break
            claimed.append(day_sk)
            creator = str(item.get("creatorKey") or "")
            creator_sk = f"{day_sk}#{creator}" if creator else ""
            if creator_sk and not _claim(store, user_id, creator_sk, FOLLOW_UPS_PER_CREATOR_DAY, now):
                _unclaim(store, user_id, day_sk)
                _note(store, item, "cap_creator", now)
                continue
            if creator_sk:
                claimed.append(creator_sk)
        result = _start_counted(store, flows, user_id, item, now, retry=retry, claimed=claimed)
        if result == "limit":
            break
        if result == "failed":
            continue
        making += 1
        started += 1
    return started


def _start_counted(
    store: db.Store,
    flows: FlowClient,
    user_id: str,
    item: Item,
    now: datetime,
    *,
    retry: bool,
    claimed: list[str],
) -> str:
    """Starts one queued follow-up. §109: it spends the owner's money, so a member's counts against their monthly
    limit (a retry of the same follow-up was counted when it first started). Returns ``started``, ``limit`` (over the
    limit: it waits, with a note saying why) or ``failed``. Whatever was claimed is given back when it did not start."""
    member = None if retry else tenant.member_of(store, user_id)
    if member is not None and not _charge_member(store, member, now):
        for sk in claimed:
            _unclaim(store, user_id, sk)
        _note(store, item, "job_limit", now)
        return "limit"
    try:
        start_follow_up(store, flows, user_id, item, now)
    except Exception as e:
        log("error", "viral.start_failed", clipId=item.get("clipId"), error=type(e).__name__)
        for sk in claimed:  # it did not start: it does not count
            _unclaim(store, user_id, sk)
        if member is not None:
            tenant.refund_job(store, member, now)
        return "failed"
    return "started"


def _charge_member(store: db.Store, member: tenant.Tenant, now: datetime) -> bool:
    """Counts one job for a member; False when they are paused or over their monthly limit."""
    if member.status != tenant.STATUS_ACTIVE:
        return False
    try:
        tenant.charge_job(store, member, now)
    except ApiError:
        return False
    return True


def _avoid(store: db.Store, user_id: str, item: Mapping[str, Any]) -> list[list[float]]:
    """The parts of the source video the follow-up must not reuse: every clip of the original job, and the clips the
    other hits of that job already made."""
    job_id = str(item.get("jobId") or "")
    spans: list[list[float]] = []
    seen: set[tuple[float, float]] = set()

    def add(clip: Mapping[str, Any]) -> None:
        start, end = clip.get("sourceStart"), clip.get("sourceEnd")
        if not all(isinstance(v, int | float) and not isinstance(v, bool) for v in (start, end)):
            return
        pair = (round(float(start), 3), round(float(end), 3))  # type: ignore[arg-type]
        if pair[1] > pair[0] and pair not in seen:
            seen.add(pair)
            spans.append([pair[0], pair[1]])

    for clip in clips.clips_for_job(store, user_id, job_id) if job_id else []:
        add(clip)
    others = [
        str(i["followUpClipId"])
        for i in all_items(store, user_id)
        if i.get("jobId") == job_id and i.get("clipId") != item.get("clipId") and i.get("followUpClipId")
    ]
    pk = db.user_pk(user_id)
    for clip in store.batch_get((pk, db.clip_sk(c)) for c in others):
        add(clip)
    return spans[:AVOID_MAX]


def start_follow_up(
    store: db.Store, flows: FlowClient, user_id: str, item: Item, now: datetime, *, by_owner: bool = False
) -> str:
    """Starts one follow-up job for a hit and returns its id. Raises ``NotFound`` when the hit clip is gone and
    ``NoSource`` when its job is. ``by_owner``: the owner's own "Make one" tap (no caps; it is like Make clips)."""
    pk = db.user_pk(user_id)
    clip = store.get(pk, db.clip_sk(str(item.get("clipId") or "")))
    if clip is None:
        raise NotFound("the hit clip is gone")
    original = store.get(pk, db.job_sk(str(item.get("jobId") or "")))
    if original is None or not isinstance(original.get("source"), Mapping):
        raise NoSource("the hit's job is gone")
    old_state = str(item.get("state") or "")
    if old_state not in STARTABLE:
        raise ValueError(f"a hit in state {old_state} cannot start")
    tries_before = int(item.get("tries") or 0)
    avoid = _avoid(store, user_id, item)
    job_id = ulid()
    stamp = iso(now)
    try:
        reserved = store.update(
            pk,
            str(item["sk"]),
            {
                "state": "making",
                "followUpJobId": job_id,
                "startedAt": stamp,
                "tries": tries_before + 1,
                "updatedAt": stamp,
            },
            remove=["reason", "followUpClipId"],
            expect_in={"state": [old_state], "tries": [tries_before]},
        )
    except db.ConditionFailed as e:
        raise AlreadyStarted("the hit changed meanwhile") from e
    item.clear()
    item.update(reserved)
    try:
        follow_of = {
            "clipId": str(reserved["clipId"]),
            "jobId": str(reserved["jobId"]),
            "postId": str(reserved.get("postId") or ""),
            "platform": str(reserved.get("platform") or ""),
        }
        follow: Item = {
            **follow_of,
            "check": reserved.get("check"),
            "hours": int(reserved.get("hours") or 0),
            "refId": str(reserved.get("refId") or ""),
            "makeRef": tries_before == 0,
            "blueprint": dict(reserved.get("blueprint") or {}),
            "avoid": avoid,
        }
        for key in ("views", "multiple"):
            if reserved.get(key) is not None:
                follow[key] = reserved[key]
        if by_owner:
            follow["byHand"] = True  # §126: a tap counts as using the app, an automatic follow-up does not
        extra: Item = {"followUpOf": follow_of, "followUp": follow}
        if original.get("sourceLanguage"):
            extra["sourceLanguage"] = original["sourceLanguage"]
        job = jobs.new_job_item(
            user_id,
            job_id=job_id,
            source=copy.deepcopy(dict(original["source"])),
            target={"min": 1, "max": 1},
            notes=str(original["notes"]) if original.get("notes") else None,
            mac_up=False,
            extra=extra,
            now=stamp,
        )
        store.put(job, if_absent=True)
    except Exception:
        back = (
            {"state": "stopped", "reason": "start_failed"}
            if tries_before + 1 >= FOLLOW_UP_TRIES
            else {"state": "queued", "reason": "start_failed"}
        )
        with contextlib.suppress(db.ConditionFailed):
            store.update(
                pk,
                str(item["sk"]),
                {**back, "updatedAt": stamp},
                expect_in={"state": ["making"], "followUpJobId": [job_id]},
            )
        raise
    log("info", "viral.follow_up", clipId=follow_of["clipId"], jobId=job_id, byOwner=by_owner)
    jobs.start(store, flows, job, stamp)  # a failed flow start marks the job failed; advance retries it once
    return job_id


def run_action(store: db.Store, flows: FlowClient | None, user_id: str, now: datetime) -> str:
    """``{"action": "viral", "userId"}`` from cf-prod-stats: judge the owner's new early numbers, record the hits and
    move them on. Returns ``done``, or ``off`` when nothing could start: no job flow client, or the kill switch off
    (hits are still judged and recorded either way)."""
    pk = db.user_pk(user_id)
    found = [p for p in store.query_all(pk, "POST#") if p.get("type") == "post"]
    hits = judge_early(store, user_id, found, now)
    record_hits(store, user_id, hits, settings.load(store, user_id), now)
    if flows is None:
        return "off"
    advance(store, flows, user_id, now)
    return "done" if kill_switch_on() else "off"


# --- the public shape (GET /v1/viral) ----------------------------------------------------------------------------------


def public_state(item: Mapping[str, Any], job: Mapping[str, Any] | None, follow_clip: Mapping[str, Any] | None) -> str:
    """The state Home shows, read live (the learn run moves the item on later): a making job that is ready with its
    clip shows ``ready``, a making job that failed or was canceled shows ``waiting``, and a ready follow-up whose clip
    is posted shows ``posted``."""
    state = str(item.get("state") or "")
    if state == "making" and job is not None:
        if job.get("status") in ("failed", "canceled"):
            return "waiting"
        if job.get("status") == "ready" and follow_clip is not None:
            state = "ready"
    if state == "ready" and follow_clip is not None and follow_clip.get("status") == "posted":
        return "posted"
    return PUBLIC_STATES.get(state, "waiting")


def follow_up_mode(follow_clip: Mapping[str, Any] | None) -> str | None:
    """The follow-up clip's ``followUpOf.mode`` (``new_moment`` or ``same_moment``), once its clip exists."""
    of = (follow_clip or {}).get("followUpOf")
    mode = of.get("mode") if isinstance(of, Mapping) else None
    return mode if mode in ("new_moment", "same_moment") else None


def public_hit(
    item: Mapping[str, Any], job: Mapping[str, Any] | None, follow_clip: Mapping[str, Any] | None, media: s3.Media
) -> Item:
    """``ViralHit``: ``{clipId, platform, views?, multiple?, check, hours, foundAt, state, hook?, coverUrl?,
    followUp?: {jobId, clipId?, mode?}}``. ``mode`` ("new_moment" | "same_moment") is there once the clip exists: a
    ``same_moment`` re-edit never goes up by auto-posting (§77 S5)."""
    out: Item = {
        "clipId": str(item.get("clipId") or ""),
        "platform": str(item.get("platform") or ""),
        "check": str(item.get("check") or "early"),
        "hours": int(item.get("hours") or 0),
        "foundAt": str(item.get("foundAt") or ""),
        "state": public_state(item, job, follow_clip),
    }
    views = item.get("views")
    if isinstance(views, int | float) and not isinstance(views, bool):
        out["views"] = int(views)
    multiple = item.get("multiple")
    if isinstance(multiple, int | float) and not isinstance(multiple, bool):
        out["multiple"] = float(multiple)
    if item.get("hook"):
        out["hook"] = str(item["hook"])
    cover = item.get("coverKey")
    if isinstance(cover, str) and cover.startswith(f"jobs/{item.get('jobId')}/"):
        out["coverUrl"] = media.presign_get(cover)
    if item.get("followUpJobId"):
        follow: Item = {"jobId": str(item["followUpJobId"])}
        clip_id = item.get("followUpClipId") or (follow_clip or {}).get("clipId")
        if clip_id:
            follow["clipId"] = str(clip_id)
        mode = follow_up_mode(follow_clip)
        if mode:
            follow["mode"] = mode
        out["followUp"] = follow
    return out


def label(platform: str) -> str:
    return LABELS.get(platform, platform)
