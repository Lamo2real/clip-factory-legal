"""GET /v1/viral and POST /v1/viral/{clipId}/make (docs/CONTRACTS.md §77 S6). Offline: fakes only."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from clipfactory_api import db, settings, viral
from clipfactory_api.clock import iso
from clipfactory_api.ids import ulid
from conftest import NOW, USER, Call, seed_clip, seed_job
from fakes import FakeLambda

PK = db.user_pk(USER)
LINK = {"type": "link", "platform": "youtube", "url": "https://youtube.com/watch?v=abc"}


def hit(
    store: db.Store, *, state: str = "queued", found: timedelta = timedelta(hours=1), **fields: Any
) -> dict[str, Any]:
    job = seed_job(store, status="ready", source=dict(LINK), createdAt=iso(NOW - timedelta(days=2)))
    clip = seed_clip(store, job_id=job["jobId"], status="posted")
    item: dict[str, Any] = {
        "pk": PK,
        "sk": viral.viral_sk(clip["clipId"]),
        "type": "viral",
        "userId": USER,
        "clipId": clip["clipId"],
        "jobId": job["jobId"],
        "postId": ulid(),
        "platform": "tiktok",
        "check": "early",
        "scope": "creator",
        "hours": 24,
        "views": 1_240_000,
        "median": 200_000.0,
        "multiple": 6.2,
        "foundAt": iso(NOW - found),
        "updatedAt": iso(NOW - found),
        "hook": "He lost it",
        "coverKey": clip["coverKey"] if "coverKey" in clip else f"jobs/{job['jobId']}/clips/{clip['clipId']}/cover.jpg",
        "blueprint": {"v": 1, "sourceStart": 100.0, "sourceEnd": 131.5},
        "alsoOn": [],
        "refId": ulid(),
        "tries": 0,
        "state": state,
        **fields,
    }
    store.put(item)
    return item


def test_the_list_shape_and_its_states(call: Call, store: db.Store) -> None:
    queued = hit(store, found=timedelta(hours=3))
    gone = hit(store, state="no_source", found=timedelta(hours=2))
    off = hit(store, state="off", found=timedelta(hours=1))
    status, body = call("GET", "/v1/viral")
    assert status == 200
    assert body["on"] is True
    assert [(h["clipId"], h["state"]) for h in body["hits"]] == [
        (off["clipId"], "off"),
        (gone["clipId"], "no_video"),
        (queued["clipId"], "waiting"),
    ]
    first = body["hits"][2]
    assert set(first) == {
        "clipId",
        "platform",
        "views",
        "multiple",
        "check",
        "hours",
        "foundAt",
        "state",
        "hook",
        "coverUrl",
    }
    assert (first["platform"], first["views"], first["multiple"], first["check"], first["hours"]) == (
        "tiktok",
        1_240_000,
        6.2,
        "early",
        24,
    )
    assert first["coverUrl"].startswith("https://")


def test_at_most_3_of_the_last_14_days_without_stopped_or_expired(call: Call, store: db.Store) -> None:
    for h in range(1, 5):
        hit(store, found=timedelta(hours=h))
    hit(store, state="stopped", found=timedelta(minutes=5))
    hit(store, state="expired", found=timedelta(minutes=6))
    hit(store, found=timedelta(days=15))
    hits = call("GET", "/v1/viral")[1]["hits"]
    assert len(hits) == 3
    assert [h["foundAt"] for h in hits] == [iso(NOW - timedelta(hours=h)) for h in (1, 2, 3)]


def test_making_reads_ready_live_and_ready_and_posted(call: Call, store: db.Store) -> None:
    job = seed_job(store, status="ready", followUpOf={"clipId": "x"})
    made = seed_clip(store, job_id=job["jobId"])
    hit(store, state="making", followUpJobId=job["jobId"], found=timedelta(hours=3))
    running = seed_job(store, status="running")
    hit(store, state="making", followUpJobId=running["jobId"], found=timedelta(hours=2))
    posted = seed_clip(store, status="posted")
    hit(store, state="posted", followUpJobId=ulid(), followUpClipId=posted["clipId"], found=timedelta(hours=1))
    hits = call("GET", "/v1/viral")[1]["hits"]
    assert [(h["state"], h.get("followUp")) for h in hits] == [
        ("posted", {"jobId": hits[0]["followUp"]["jobId"], "clipId": posted["clipId"]}),
        ("making", {"jobId": running["jobId"]}),
        ("ready", {"jobId": job["jobId"], "clipId": made["clipId"]}),
    ]
    assert (store.get(PK, viral.viral_sk(hits[2]["clipId"])) or {})["state"] == "making"  # read only


def test_the_list_matches_reality_before_the_learn_run(call: Call, store: db.Store) -> None:
    """Read live: a ready hit whose follow-up clip is posted shows posted; a making hit whose job failed or was
    canceled shows waiting (never "Making…"). Nothing is written."""
    up = seed_clip(store, status="posted")
    ready = hit(store, state="ready", followUpJobId=ulid(), followUpClipId=up["clipId"], found=timedelta(hours=3))
    failed = seed_job(store, status="failed", followUpOf={"clipId": "x"})
    hit(store, state="making", followUpJobId=failed["jobId"], found=timedelta(hours=2))
    canceled = seed_job(store, status="canceled", followUpOf={"clipId": "x"})
    hit(store, state="making", followUpJobId=canceled["jobId"], found=timedelta(hours=1))
    hits = call("GET", "/v1/viral")[1]["hits"]
    assert [h["state"] for h in hits] == ["waiting", "waiting", "posted"]
    assert (store.get(PK, ready["sk"]) or {})["state"] == "ready"  # read only


def test_the_follow_up_mode_is_carried(call: Call, store: db.Store) -> None:
    job = seed_job(store, status="ready", followUpOf={"clipId": "x"})
    of = {"clipId": "x", "jobId": "y", "postId": "z", "platform": "tiktok"}
    again = seed_clip(store, job_id=job["jobId"], followUpOf={**of, "mode": "same_moment"})
    hit(store, state="making", followUpJobId=job["jobId"], found=timedelta(hours=2))
    new = seed_clip(store, followUpOf={**of, "mode": "new_moment"})
    hit(store, state="ready", followUpJobId=ulid(), followUpClipId=new["clipId"], found=timedelta(hours=1))
    running = seed_job(store, status="running")
    hit(store, state="making", followUpJobId=running["jobId"], found=timedelta(hours=3))
    hits = call("GET", "/v1/viral")[1]["hits"]
    assert [h["followUp"].get("mode") for h in hits] == ["new_moment", "same_moment", None]
    assert hits[1]["followUp"]["clipId"] == again["clipId"]


def test_on_follows_the_switch(call: Call, store: db.Store) -> None:
    settings.save(store, USER, {"viralFollowUp": {"on": False}}, iso(NOW))
    assert call("GET", "/v1/viral")[1] == {"on": False, "hits": []}


@pytest.mark.parametrize("state", ["off", "stopped", "expired"])
def test_make_one_starts_a_follow_up(call: Call, store: db.Store, lambda_client: FakeLambda, state: str) -> None:
    more: dict[str, Any] = {"tries": 2, "reason": "declined"} if state == "stopped" else {}
    item = hit(store, state=state, **more)
    status, body = call("POST", f"/v1/viral/{item['clipId']}/make")
    assert status == 202
    job = store.get(PK, db.job_sk(body["jobId"]))
    assert job is not None
    assert job["followUpOf"]["clipId"] == item["clipId"]
    assert job["followUp"]["byHand"] is True  # §126: counts as using the app
    assert f"job-{body['jobId']}-1" in lambda_client.started
    after = store.get(PK, item["sk"]) or {}
    assert (after["state"], after["followUpJobId"], "reason" in after) == ("making", body["jobId"], False)
    status, body = call("POST", f"/v1/viral/{item['clipId']}/make")
    assert (status, body["error"]["message"]) == (409, "It's already making one.")


@pytest.mark.parametrize("state", ["queued", "making", "ready", "posted"])
def test_make_one_while_one_is_on_its_way(call: Call, store: db.Store, state: str) -> None:
    item = hit(store, state=state)
    status, body = call("POST", f"/v1/viral/{item['clipId']}/make")
    assert (status, body["error"]["message"]) == (409, "It's already making one.")


def test_make_one_with_no_video(call: Call, store: db.Store) -> None:
    item = hit(store, state="no_source")
    status, body = call("POST", f"/v1/viral/{item['clipId']}/make")
    assert (status, body["error"]["message"]) == (409, "No video left to use. Make clips.")
    old = hit(store, state="off")
    store.update(
        PK,
        db.job_sk(old["jobId"]),
        {
            "source": {"type": "upload", "platform": "upload", "key": "uploads/x.mp4"},
            "createdAt": iso(NOW - timedelta(days=20)),
        },
    )
    status, body = call("POST", f"/v1/viral/{old['clipId']}/make")
    assert (status, body["error"]["message"]) == (409, "No video left to use. Make clips.")


def test_make_one_when_the_clip_is_gone(call: Call, store: db.Store) -> None:
    status, body = call("POST", f"/v1/viral/{ulid()}/make")
    assert (status, body["error"]["message"]) == (404, "That clip is gone.")
    item = hit(store, state="off")
    store.delete(PK, db.clip_sk(item["clipId"]))
    status, body = call("POST", f"/v1/viral/{item['clipId']}/make")
    assert (status, body["error"]["message"]) == (404, "That clip is gone.")
    assert call("POST", "/v1/viral/not-an-id!/make")[0] == 404
