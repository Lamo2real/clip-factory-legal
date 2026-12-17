"""/v1/viral: Make more like a hit (docs/CONTRACTS.md §77). Clip Factory only.

* ``GET /v1/viral`` → ``{"on", "hits": ViralHit[]}``: the hits found in the last ``VIRAL_LIST_DAYS`` days, newest first,
  at most ``VIRAL_LIST_MAX``, without the stopped and expired ones. Read only: a follow-up job that is ready with its
  clip shows ``ready`` before the learn run moves the item on.
* ``POST /v1/viral/{clipId}/make`` → 202 ``{"jobId"}``: the owner's own "Make one" tap (no caps, like Make clips) for a
  hit that is off, stopped or expired. Its refusals are word for word in the mock API too.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from .. import clips, db, settings, tenant, viral
from ..app import App
from ..clock import parse
from ..errors import conflict, not_found
from ..http import Request, Response, ok
from ..learning_rules import VIRAL_LIST_DAYS, VIRAL_LIST_MAX
from ..log import log

GONE = "That clip is gone."
ALREADY = "It's already making one."
NO_VIDEO = "No video left to use. Make clips."
HIDDEN = ("stopped", "expired")
_CLIP_ID = re.compile(r"^[0-9A-Za-z]{1,64}$")


def list_hits(app: App, req: Request) -> Response:
    now = app.clock()
    since = now - timedelta(days=VIRAL_LIST_DAYS)
    shown = []
    for i in viral.all_items(app.store, req.user_id):
        found_at = parse(i.get("foundAt"))
        if i.get("state") not in HIDDEN and found_at is not None and found_at >= since:
            shown.append(i)
    shown.sort(key=lambda i: (str(i.get("foundAt") or ""), str(i.get("clipId") or "")), reverse=True)
    pk = db.user_pk(req.user_id)
    hits: list[dict[str, Any]] = []
    for item in shown[:VIRAL_LIST_MAX]:
        job_id = str(item.get("followUpJobId") or "")
        job = app.store.get(pk, db.job_sk(job_id)) if job_id else None
        follow_clip = None
        if item.get("followUpClipId"):
            follow_clip = app.store.get(pk, db.clip_sk(str(item["followUpClipId"])))
        elif job is not None and job.get("status") == "ready":
            found = clips.clips_for_job(app.store, req.user_id, job_id)
            found.sort(key=lambda c: (c.get("rank", 0), str(c.get("clipId") or "")))
            follow_clip = found[0] if found else None
        hits.append(viral.public_hit(item, job, follow_clip, app.media))
    on = viral.switch_on(settings.load(app.store, req.user_id))
    return ok({"on": on, "hits": hits})


def make(app: App, req: Request) -> Response:
    clip_id = req.params["clipId"]
    pk = db.user_pk(req.user_id)
    item = app.store.get(pk, viral.viral_sk(clip_id)) if _CLIP_ID.match(clip_id) else None
    if item is None or item.get("type") != "viral" or app.store.get(pk, db.clip_sk(clip_id)) is None:
        raise not_found(GONE)
    state = item.get("state")
    if state == "no_source":
        raise conflict(NO_VIDEO)
    if state not in viral.OWNER_MAKES:
        raise conflict(ALREADY)
    now = app.clock()
    job = app.store.get(pk, db.job_sk(str(item.get("jobId") or "")))
    if viral.pick_source(job, now) == "no_source":
        raise conflict(NO_VIDEO)
    who = req.tenant
    if who is not None:
        tenant.charge_job(app.store, who, now)  # §107: a follow-up job costs the owner's money like any other
    try:
        job_id = viral.start_follow_up(app.store, app.flows, req.user_id, item, now, by_owner=True)
    except (viral.NotFound, viral.NoSource, viral.AlreadyStarted) as e:  # nothing was started: give the job back
        if who is not None:
            tenant.refund_job(app.store, who, now)
        if isinstance(e, viral.NotFound):
            raise not_found(GONE) from e
        if isinstance(e, viral.NoSource):
            raise conflict(NO_VIDEO) from e
        raise conflict(ALREADY) from e  # another tap (or the learn run) started it a moment ago
    except Exception:
        if who is not None:
            tenant.refund_job(app.store, who, now)
        raise
    log("info", "viral.made_by_owner", clipId=clip_id, jobId=job_id)
    return ok({"jobId": job_id}, 202)
