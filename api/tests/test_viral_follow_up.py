"""Make more like a hit: recording hits and making one follow-up (docs/CONTRACTS.md §77, ADR-142). Offline: fakes."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from clipfactory_api import daily, db, jobs, settings, viral, weekly, winners
from clipfactory_api.clock import iso
from clipfactory_api.flow_client import FlowClient
from clipfactory_api.ids import ulid
from clipfactory_api.learning_rules import FOLLOW_UP_TRIES, VIRAL_FLOOR
from clipfactory_api.stats.handler import handle as stats_handle
from clipfactory_api.stats.refresh import StatsDeps
from conftest import CLIP_FLOW_ARN, JOB_FLOW_ARN, USER, seed_clip, seed_job
from fakes import FakeHttp, FakeLambda, FakeTable

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
PK = db.user_pk(USER)
CREATOR = "youtube:id:UCaaaaaaaaaaaaaaaaaaaaaa"
LINK = {"type": "link", "platform": "youtube", "url": "https://youtube.com/watch?v=abc", "title": "Big stream"}


@pytest.fixture(autouse=True)
def _switch_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VIRAL_FOLLOW_UP", "on")


@pytest.fixture
def lam() -> FakeLambda:
    return FakeLambda()


@pytest.fixture
def flows(lam: FakeLambda) -> FlowClient:
    return FlowClient(lam, JOB_FLOW_ARN, CLIP_FLOW_ARN)


def world(
    store: db.Store,
    *,
    platform: str = "tiktok",
    views: int = VIRAL_FLOOR * 2,
    creator: str | None = CREATOR,
    source: dict[str, Any] | None = None,
    made: datetime = NOW - timedelta(days=3),
    posted: timedelta = timedelta(days=2),
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    """A finished job with two clips; the first is posted on ``platform`` with a frozen early number."""
    job = seed_job(
        store,
        status="ready",
        source=dict(source or LINK),
        createdAt=iso(made),
        notes="The funny parts",
        sourceLanguage="en",
    )
    clip = seed_clip(store, job_id=job["jobId"], status="posted", rank=1, take="Ha", pickedFor="Big laugh")
    seed_clip(store, job_id=job["jobId"], status="review", rank=2, sourceStart=300.0, sourceEnd=330.0)
    if creator:
        store.update(clip["pk"], clip["sk"], {"creatorKey": creator, "creatorName": "Streamer"})
    post = early_post(store, clip, platform=platform, views=views, posted=posted)
    return job, store.get(PK, clip["sk"]) or clip, post


def early_post(
    store: db.Store, clip: dict[str, Any], *, platform: str, views: int, posted: timedelta = timedelta(days=2)
) -> dict[str, Any]:
    post_id = ulid()
    item = {
        "pk": PK,
        "sk": db.post_sk(post_id),
        "type": "post",
        "userId": USER,
        "postId": post_id,
        "clipId": clip["clipId"],
        "platform": platform,
        "status": "posted",
        "privacy": "public",
        "postedAt": iso(NOW - posted),
        "metrics": {"views": views},
        "earlyState": "frozen",
        "early": views,
        "earlyHours": 24,
        "earlyAt": iso(NOW - timedelta(hours=1)),
        "earlyCheckedAt": iso(NOW - timedelta(hours=1)),
        "earlySource": {"viewsReadAt": iso(NOW - timedelta(hours=1))},
    }
    store.put(item)
    return item


def hit_of(store: db.Store, clip: dict[str, Any]) -> dict[str, Any] | None:
    return store.get(PK, viral.viral_sk(clip["clipId"]))


def follow_jobs(store: db.Store) -> list[dict[str, Any]]:
    return [j for j in store.query_all(PK, "JOB#") if j.get("followUpOf")]


def run(store: db.Store, flows: FlowClient | None, now: datetime = NOW) -> str:
    return viral.run_action(store, flows, USER, now)


def finish(
    store: db.Store, job: dict[str, Any], *, with_clip: bool = True, **clip_fields: Any
) -> dict[str, Any] | None:
    store.update(PK, job["sk"], {"status": "ready"})
    if not with_clip:
        return None
    return seed_clip(store, job_id=job["jobId"], status="review", **clip_fields)


# --- recording -------------------------------------------------------------------------------------------------------


def test_a_hit_on_any_platform_records_one_item(store: db.Store, flows: FlowClient) -> None:
    job, clip, post = world(store, platform="instagram")
    run(store, None)
    item = hit_of(store, clip)
    assert item is not None
    assert {k: item[k] for k in ("type", "clipId", "jobId", "postId", "platform", "check", "scope", "views")} == {
        "type": "viral",
        "clipId": clip["clipId"],
        "jobId": job["jobId"],
        "postId": post["postId"],
        "platform": "instagram",
        "check": "early",
        "scope": "floor",
        "views": VIRAL_FLOOR * 2,
    }
    assert "multiple" not in item
    assert "median" not in item
    assert (item["state"], item["mode"], item["tries"], item["alsoOn"]) == ("queued", "same_video", 0, [])
    assert item["refId"]
    assert item["hours"] == 24
    assert "ttl" not in item
    bp = item["blueprint"]
    assert bp["v"] == 1
    assert bp["sourceStart"] == 100.0
    assert bp["sourceEnd"] == 131.5
    assert bp["take"] is True
    assert (bp["momentType"], bp["hook"], bp["pickedFor"], bp["title"]) == (
        "rage",
        "He lost it",
        "Big laugh",
        "Big stream",
    )
    assert bp["creatorKey"] == CREATOR
    assert item["creatorKey"] == CREATOR


def test_a_second_platform_only_adds_to_also_on(store: db.Store) -> None:
    _, clip, _ = world(store, platform="tiktok")
    run(store, None)
    yt = early_post(store, clip, platform="youtube", views=VIRAL_FLOOR * 3)
    run(store, None)
    early_post(store, clip, platform="youtube", views=VIRAL_FLOOR * 4)  # the same platform again: no second row
    run(store, None)
    item = hit_of(store, clip)
    assert item is not None
    assert item["platform"] == "tiktok"
    assert item["views"] == VIRAL_FLOOR * 2
    assert item["alsoOn"] == [
        {"platform": "youtube", "postId": yt["postId"], "check": "early", "views": VIRAL_FLOOR * 3}
    ]
    assert len(viral.all_items(store, USER)) == 1


def test_a_double_trigger_makes_one_job(store: db.Store, flows: FlowClient, lam: FakeLambda) -> None:
    world(store)
    run(store, flows)  # the stats kick
    run(store, flows)  # its retry
    deps = daily.DailyDeps(store=store, bedrock=None, model_id="m", media=None, clock=lambda: NOW, flows=flows)  # type: ignore[arg-type]
    daily.run_owner(deps, USER, daily.Report(), 0.0)  # the daily run the same day
    assert len(follow_jobs(store)) == 1
    assert len([n for n in lam.started if n.startswith("job-")]) == 1


def test_the_learn_lambda_routes_the_viral_action(store: db.Store, flows: FlowClient) -> None:
    world(store)
    deps = weekly.WeeklyDeps(
        store=store, bedrock=None, model_id="m", vectors=None, media=None, clock=lambda: NOW, flows=flows
    )  # type: ignore[arg-type]
    assert weekly.handle({"action": "viral", "userId": USER}, deps) == {"action": "viral", "outcome": "done"}
    assert weekly.handle({"action": "viral"}, deps) == {"action": "viral", "outcome": "bad_event"}
    assert len(follow_jobs(store)) == 1


def measured(store: db.Store, post: dict[str, Any], clip: dict[str, Any], views: int) -> winners.Measured:
    return winners.Measured(
        post_id=post["postId"],
        clip_id=clip["clipId"],
        source_id="s",
        platform=post["platform"],
        creator_key=CREATOR,
        creator_name="Streamer",
        views=views,
        posted_at=NOW - timedelta(days=8),
        clip=clip,
        post=post,
    )


def test_the_day7_backstop_needs_1000_views(store: db.Store) -> None:
    _, clip, post = world(store)
    win = winners.Verdict("creator", True, 25, 300.0)
    m = measured(store, post, clip, 999)
    assert viral.day7_hits(store, USER, [m], {post["postId"]: win}, NOW) == []
    m = measured(store, post, clip, 1_000)
    (hit,) = viral.day7_hits(store, USER, [m], {post["postId"]: win}, NOW)
    assert (hit.check, hit.hours, hit.views, hit.median, hit.scope) == ("day7", 168, 1_000, 300.0, "creator")
    assert viral.day7_hits(store, USER, [m], {post["postId"]: winners.Verdict("creator", False, 25, 300.0)}, NOW) == []
    viral.record_hits(store, USER, [hit], settings.load(store, USER), NOW)
    item = hit_of(store, clip)
    assert item is not None
    assert item["multiple"] == 3.3
    assert item["median"] == 300.0


# --- which video --------------------------------------------------------------------------------------------------


def test_pick_source() -> None:
    upload = {"type": "upload", "platform": "upload", "key": "uploads/u/x.mp4"}
    assert viral.pick_source({"source": LINK, "createdAt": iso(NOW - timedelta(days=60))}, NOW) == "same_video"
    assert viral.pick_source({"source": upload, "createdAt": iso(NOW - timedelta(days=12))}, NOW) == "same_video"
    assert viral.pick_source({"source": upload, "createdAt": iso(NOW - timedelta(days=13))}, NOW) == "no_source"
    assert viral.pick_source(None, NOW) == "no_source"


def test_an_old_upload_waits_with_no_video(store: db.Store, flows: FlowClient) -> None:
    upload = {"type": "upload", "platform": "upload", "key": f"uploads/{USER}/x.mp4", "filename": "x.mp4"}
    _, clip, _ = world(store, source=upload, made=NOW - timedelta(days=20))
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert item["state"] == "no_source"
    assert follow_jobs(store) == []


# --- the caps ---------------------------------------------------------------------------------------------------------


def test_one_at_once_then_three_a_day(store: db.Store, flows: FlowClient) -> None:
    clips = [world(store, creator=f"youtube:id:UC{i}")[1] for i in range(4)]
    run(store, flows)
    assert len(follow_jobs(store)) == 1  # one making at once
    for _ in range(4):
        for job in follow_jobs(store):
            if job["status"] != "ready":
                finish(store, job)
        run(store, flows)
    states = sorted(str((hit_of(store, c) or {}).get("state")) for c in clips)
    assert states == ["queued", "ready", "ready", "ready"]
    waiting = next(hit_of(store, c) for c in clips if (hit_of(store, c) or {}).get("state") == "queued")
    assert waiting is not None
    assert waiting["reason"] == "cap_day"
    # The next UTC day it starts.
    run(store, flows, NOW + timedelta(days=1))
    assert len(follow_jobs(store)) == 4


def test_one_per_creator_a_day(store: db.Store, flows: FlowClient) -> None:
    first = world(store)[1]
    second = world(store)[1]  # the same creator
    run(store, flows)
    for job in follow_jobs(store):
        finish(store, job)
    run(store, flows)
    run(store, flows)
    by_state = {str((hit_of(store, c) or {}).get("state")): hit_of(store, c) for c in (first, second)}
    assert set(by_state) == {"ready", "queued"}
    assert (by_state["queued"] or {})["reason"] == "cap_creator"
    run(store, flows, NOW + timedelta(days=1))
    assert len(follow_jobs(store)) == 2


def test_busy_with_two_active_jobs(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    seed_job(store, status="running")
    seed_job(store, status="queued")
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"]) == ("queued", "busy")
    assert follow_jobs(store) == []


def test_queued_for_7_days_or_a_post_older_than_14_days_expires(store: db.Store, flows: FlowClient) -> None:
    seed_job(store, status="running")
    seed_job(store, status="running")  # busy: both stay queued for now
    _, old_found, _ = world(store)
    run(store, flows)
    assert (hit_of(store, old_found) or {})["state"] == "queued"
    store.update(PK, viral.viral_sk(old_found["clipId"]), {"foundAt": iso(NOW - timedelta(days=8))})
    run(store, flows)
    assert (hit_of(store, old_found) or {})["state"] == "expired"
    _, old_post, _ = world(store, creator="youtube:id:UCz", posted=timedelta(days=15))  # found late
    run(store, flows)
    assert (hit_of(store, old_post) or {})["state"] == "expired"


# --- the switches ----------------------------------------------------------------------------------------------------


def test_the_switch_off_records_off_and_back_on_starts_nothing(store: db.Store, flows: FlowClient) -> None:
    settings.save(store, USER, {"viralFollowUp": {"on": False}}, iso(NOW))
    _, clip, _ = world(store)
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"]) == ("off", "switch_off")
    settings.save(store, USER, {"viralFollowUp": {"on": True}}, iso(NOW))
    run(store, flows)
    assert follow_jobs(store) == []


def test_turned_off_after_it_was_found(store: db.Store, flows: FlowClient) -> None:
    seed_job(store, status="running")
    seed_job(store, status="running")
    _, clip, _ = world(store)
    run(store, flows)
    settings.save(store, USER, {"viralFollowUp": {"on": False}}, iso(NOW))
    run(store, flows)
    assert (hit_of(store, clip) or {})["state"] == "off"


def test_the_kill_switch_off_records_but_starts_nothing(
    store: db.Store, flows: FlowClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("VIRAL_FOLLOW_UP", "off")
    _, clip, _ = world(store)
    assert run(store, flows) == "off"
    assert (hit_of(store, clip) or {})["state"] == "queued"
    assert follow_jobs(store) == []


# --- tries -------------------------------------------------------------------------------------------------------------


def test_a_start_failure_queues_then_stops(store: db.Store, flows: FlowClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _, clip, _ = world(store)

    def broken(*_a: Any, **_k: Any) -> dict[str, Any]:
        raise RuntimeError("boom")

    monkeypatch.setattr(jobs, "new_job_item", broken)
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["tries"], item["reason"]) == ("queued", 1, "start_failed")
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["tries"]) == ("stopped", FOLLOW_UP_TRIES)
    assert follow_jobs(store) == []


def test_a_dead_job_gets_one_retry(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    run(store, flows)
    (first,) = follow_jobs(store)
    assert first["followUp"]["makeRef"] is True
    store.update(PK, first["sk"], {"status": "failed"})
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["tries"]) == ("making", 2)
    second = next(j for j in follow_jobs(store) if j["jobId"] != first["jobId"])
    assert second["followUp"]["makeRef"] is False  # the reference is made on the first try only
    store.update(PK, second["sk"], {"status": "failed"})
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"]) == ("stopped", "job_failed")
    run(store, flows)
    assert len(follow_jobs(store)) == 2


def test_a_follow_up_whose_flow_never_started_is_failed_then_retried(store: db.Store, flows: FlowClient) -> None:
    """Still queued with no flow long after it started: the job is marked failed first (it can never run later), then
    the hit is retried, and a second such job stops it, so it never blocks later follow-ups for good."""
    _, clip, _ = world(store)
    run(store, flows)
    (first,) = follow_jobs(store)
    store.update(PK, first["sk"], {"status": "queued"}, remove=["flowExecutionArn"])
    run(store, flows, NOW + timedelta(minutes=5))  # a few minutes: it may still be starting
    assert (hit_of(store, clip) or {})["tries"] == 1
    assert (store.get(PK, first["sk"]) or {})["status"] == "queued"
    later = NOW + viral.FLOW_NEVER_STARTED_AFTER + timedelta(minutes=1)
    run(store, flows, later)
    old = store.get(PK, first["sk"]) or {}
    assert (old["status"], old["error"]) == ("failed", jobs.START_FAILED)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["tries"]) == ("making", 2)
    second = next(j for j in follow_jobs(store) if j["jobId"] != first["jobId"])
    store.update(PK, second["sk"], {"status": "queued"}, remove=["flowExecutionArn"])
    run(store, flows, later + viral.FLOW_NEVER_STARTED_AFTER + timedelta(minutes=1))
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"]) == ("stopped", "job_failed")
    assert (store.get(PK, second["sk"]) or {})["status"] == "failed"


def test_a_queued_follow_up_whose_flow_started_is_left_alone(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    run(store, flows)
    (job,) = follow_jobs(store)
    store.update(PK, job["sk"], {"status": "queued", "flowExecutionArn": "arn:aws:states:x:y:execution:z"})
    run(store, flows, NOW + viral.FLOW_NEVER_STARTED_AFTER + timedelta(hours=1))
    assert (store.get(PK, job["sk"]) or {})["status"] == "queued"
    assert ((hit_of(store, clip) or {})["state"], len(follow_jobs(store))) == ("making", 1)


def test_run_action_says_off_with_no_flow_client(store: db.Store) -> None:
    _, clip, _ = world(store)
    assert run(store, None) == "off"
    assert (hit_of(store, clip) or {})["state"] == "queued"  # still judged and recorded


@pytest.mark.parametrize("privacy", ["unlisted", "private"])
def test_an_unlisted_or_private_youtube_upload_is_never_a_hit(privacy: str) -> None:
    post = {"platform": "youtube", "status": "posted", "privacy": "public", "postedAt": iso(NOW - timedelta(days=1))}
    assert viral.eligible(post, NOW)
    assert not viral.eligible({**post, "postOptions": {"privacy": privacy}}, NOW)
    assert viral.eligible({**post, "postOptions": {"privacy": "public"}}, NOW)
    # A campaign post always went up public (§38.14), whatever its row said.
    assert viral.eligible({**post, "postOptions": {"privacy": privacy, "campaign": {"id": "c"}}}, NOW)
    # Only YouTube's own choice: another platform's option of that name changes nothing here.
    assert viral.eligible({**post, "platform": "facebook", "postOptions": {"privacy": privacy}}, NOW)


@pytest.mark.parametrize("stop", ["canceled", "deleting"])
def test_the_owner_stopping_the_follow_up_is_his_no(store: db.Store, flows: FlowClient, stop: str) -> None:
    """He canceled or deleted the follow-up job himself: no second one by itself, like a declined clip."""
    _, clip, _ = world(store)
    run(store, flows)
    (job,) = follow_jobs(store)
    fields = {"status": "canceled"} if stop == "canceled" else {"deletingAt": "2026-12-14T12:00:00.000Z"}
    store.update(PK, job["sk"], fields)
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"], item["tries"]) == ("stopped", "declined", 1)
    run(store, flows, NOW + timedelta(days=1))
    assert len(follow_jobs(store)) == 1


def test_a_follow_up_replaced_in_the_mac_wait_is_tried_again(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    run(store, flows)
    (job,) = follow_jobs(store)
    store.update(PK, job["sk"], {"status": "canceled", "replacedBy": "01NEWERJOB"})
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["tries"]) == ("making", 2)


def test_none_found_and_declined_stop_for_good(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    run(store, flows)
    (job,) = follow_jobs(store)
    made = finish(store, job)
    assert made is not None
    run(store, flows)
    assert (hit_of(store, clip) or {})["state"] == "ready"
    assert (hit_of(store, clip) or {})["followUpClipId"] == made["clipId"]
    store.update(PK, made["sk"], {"status": "declined"})
    run(store, flows)
    item = hit_of(store, clip)
    assert item is not None
    assert (item["state"], item["reason"]) == ("stopped", "declined")
    run(store, flows, NOW + timedelta(days=1))
    assert len(follow_jobs(store)) == 1  # never made again by itself
    _, other, _ = world(store, creator="youtube:id:UCq")
    run(store, flows, NOW + timedelta(days=1))
    job2 = next(j for j in follow_jobs(store) if j["followUpOf"]["clipId"] == other["clipId"])
    finish(store, job2, with_clip=False)
    run(store, flows, NOW + timedelta(days=1))
    assert ((hit_of(store, other) or {})["state"], (hit_of(store, other) or {})["reason"]) == ("stopped", "none_found")


def test_a_posted_follow_up(store: db.Store, flows: FlowClient) -> None:
    _, clip, _ = world(store)
    run(store, flows)
    made = finish(store, follow_jobs(store)[0])
    assert made is not None
    run(store, flows)
    store.update(PK, made["sk"], {"status": "posted"})
    run(store, flows)
    assert (hit_of(store, clip) or {})["state"] == "posted"


# --- the job ---------------------------------------------------------------------------------------------------------


def test_the_follow_up_job(store: db.Store, flows: FlowClient, lam: FakeLambda) -> None:
    job, clip, post = world(store)
    run(store, flows)
    (made,) = follow_jobs(store)
    assert made["followUpOf"] == {
        "clipId": clip["clipId"],
        "jobId": job["jobId"],
        "postId": post["postId"],
        "platform": "tiktok",
    }
    follow = made["followUp"]
    assert {k: follow[k] for k in ("clipId", "jobId", "postId", "platform", "check", "hours", "views")} == {
        **made["followUpOf"],
        "check": "early",
        "hours": 24,
        "views": VIRAL_FLOOR * 2,
    }
    assert follow["refId"] == (hit_of(store, clip) or {})["refId"]
    assert follow["makeRef"] is True
    assert sorted(map(tuple, follow["avoid"])) == [(100.0, 131.5), (300.0, 330.0)]
    assert follow["blueprint"]["sourceStart"] == 100.0
    assert (made["clipTarget"], made["notes"], made["sourceLanguage"]) == (
        {"min": 1, "max": 1},
        "The funny parts",
        "en",
    )
    assert made["source"] == LINK
    assert made["status"] == "queued"
    assert made["macFetch"]
    for gone in ("campaign", "campaignId", "remake", "remakeOf", "splitScreen", "attachments"):
        assert gone not in made
    public = jobs.public_job(made)
    assert "followUp" not in public
    assert public["followUpOf"] == made["followUpOf"]
    assert f"job-{made['jobId']}-1" in lam.started


def test_avoid_has_the_other_hits_follow_ups(store: db.Store, flows: FlowClient) -> None:
    job, clip, _ = world(store)
    other = seed_clip(store, job_id=job["jobId"], status="posted", rank=3, sourceStart=500.0, sourceEnd=520.0)
    run(store, flows)
    made = finish(store, follow_jobs(store)[0], sourceStart=700.0, sourceEnd=730.0)
    assert made is not None
    run(store, flows)
    early_post(store, other, platform="youtube", views=VIRAL_FLOOR * 2)
    run(store, flows, NOW + timedelta(days=1))
    follow = next(j for j in follow_jobs(store) if j["followUpOf"]["clipId"] == other["clipId"])["followUp"]
    assert [700.0, 730.0] in follow["avoid"]
    assert [100.0, 131.5] in follow["avoid"]
    assert clip


def test_nothing_is_ever_posted(store: db.Store, flows: FlowClient, lam: FakeLambda, table: FakeTable) -> None:
    before = settings.load(store, USER)["autoPost"]
    world(store)
    run(store, flows)
    made = finish(store, follow_jobs(store)[0])
    run(store, flows)
    assert made is not None
    assert (store.get(PK, made["sk"]) or {})["status"] == "review"
    assert not [i for i in table.all() if str(i.get("sk", "")).startswith("AUTORUN#")]
    assert all(c["FunctionName"] == JOB_FLOW_ARN for c in lam.calls)  # only the job flow, never the clip flow
    assert settings.load(store, USER)["autoPost"] == before


def test_forget_youtube_removes_the_youtube_numbers(store: db.Store, flows: FlowClient) -> None:
    _, clip, yt_post = world(store, platform="youtube")
    run(store, None)
    _, tclip, _ = world(store, platform="tiktok", creator="youtube:id:UCt")
    run(store, None)
    early_post(store, tclip, platform="youtube", views=VIRAL_FLOOR * 3)
    run(store, None)
    deps = StatsDeps(store=store, http=FakeHttp())
    assert stats_handle({"action": "forget", "userId": USER, "platform": "youtube"}, deps)["action"] == "forget"
    item = hit_of(store, clip)
    assert item is not None
    assert not {"views", "median", "multiple"} & set(item)
    assert item["state"] == "queued"  # the hit itself (and anything made from it) stays
    other = hit_of(store, tclip)
    assert other is not None
    assert other["alsoOn"] == []
    assert other["views"] == VIRAL_FLOOR * 2
    post = store.get(PK, yt_post["sk"]) or {}
    assert not {"early", "earlyState", "earlyVerdict", "earlySource", "earlyAt", "earlyHours", "earlyCheckedAt"} & set(
        post
    )
