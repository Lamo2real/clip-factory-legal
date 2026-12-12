"""§74: ``GET /v1/tiktok/mac`` and ``GET /v1/autopost`` read only what they use, picked out by DynamoDB. They must
answer exactly as when they read every clip and post whole: each answer here is compared with the one the same
data gives with every query's ``fields`` and ``where_in`` ignored (today's full reads), over many mixed owners."""

from __future__ import annotations

import random
from typing import Any

import pytest

from autopost_support import ready, turn_on
from clipfactory_api import db, posts, tiktok_mac
from clipfactory_api.autopost import RUN_PREFIX
from conftest import USER, Call, seed_clip, seed_job
from fakes import FakeTable

PK = db.user_pk(USER)
TIKTOK = {"privacyLevel": "PUBLIC_TO_EVERYONE", "disableComment": False, "disableDuet": False, "disableStitch": False}
LABELLED = {**TIKTOK, "brandContentToggle": True, "brandOrganicToggle": False}
PLATFORMS = ("tiktok", "youtube", "instagram", "facebook", "x")
CLIP_STATUSES = ("review", "review", "review", "confirmed", "publishing", "posted", "failed", "declined")
POST_STATUSES = ("posted", "failed", "queued", "pending_integration", posts.MAC_STATUS, "posting")
MAC_STATES = ("waiting", "working", "stopped", "done", None)


@pytest.fixture
def full_reads(monkeypatch: pytest.MonkeyPatch) -> dict[str, bool]:
    """A switch: while on, every query reads whole items and every item (as both routes did before §74)."""
    real = db.Store.query_page
    state = {"on": False}

    def page(self: db.Store, pk: str, sk_prefix: str, **kw: Any) -> db.Page:
        if state["on"]:
            kw["fields"] = None
            kw["where_in"] = None
        return real(self, pk, sk_prefix, **kw)

    monkeypatch.setattr(db.Store, "query_page", page)
    return state


def _id(rng: random.Random) -> str:
    """A ULID-shaped id from the test's own random numbers, so each seed gives the same owner on every run."""
    return "01M9" + "".join(rng.choice("0123456789ABCDEFGHJKMNPQRSTVWXYZ") for _ in range(22))


def _seed(store: db.Store, rng: random.Random) -> list[str]:
    """One owner with a mix of everything both routes look at; returns the clip ids."""
    ready(store, *rng.sample(PLATFORMS, rng.randint(0, 5)), audit=rng.choice(["ok", None]))
    ids: list[str] = []
    runs: list[str] = [_id(rng) for _ in range(rng.randint(1, 3))]
    for i in range(rng.randint(4, 30)):
        job = seed_job(
            store,
            jobId=_id(rng),
            status=rng.choice(["ready", "ready", "running"]),
            createdAt=f"2026-11-1{i % 6}T09:00:00.000Z",
        )
        run_id = rng.choice([None, *runs])
        extra: dict[str, Any] = {}
        if run_id:
            extra.update(autoRun=run_id, autoAt=f"2026-11-15T0{i % 10}:00:00.000Z")
            if rng.random() < 0.3:
                extra["autoTest"] = "private"
        status = rng.choice(CLIP_STATUSES)
        clip = seed_clip(
            store,
            clipId=_id(rng),
            job_id=job["jobId"],
            status=status,
            rank=rng.randint(1, 5),
            postsCreated=status != "review" and rng.random() < 0.7,
            postIds=[],
            **{k: v for k, v in extra.items() if v is not None},
        )
        if rng.random() < 0.2:
            store.update(clip["pk"], clip["sk"], {}, remove=["coverKey"])
        ids.append(clip["clipId"])
        if status == "review":
            continue
        for platform in ["tiktok", *rng.sample(PLATFORMS[1:], rng.randint(0, 3))] if rng.random() < 0.8 else []:
            post_status = rng.choice(POST_STATUSES)
            fields: dict[str, Any] = {"status": post_status, "error": rng.choice(["", "YouTube did not answer."])}
            if post_status == posts.MAC_STATUS or rng.random() < 0.1:
                fields.update(posts.new_mac_fields(rng.choice(["upload", "auto", "sent"]), "2026-11-15T11:00:00.000Z"))
                state = rng.choice(MAC_STATES)
                if state is None:
                    fields.pop("macState")
                else:
                    fields["macState"] = state
                if rng.random() < 0.3:
                    fields["macPressedAt"] = "2026-11-15T11:30:00.000Z"
                fields["postOptions"] = rng.choice([TIKTOK, LABELLED])
            if run_id and rng.random() < 0.7:
                fields["autoRun"] = run_id
                if rng.random() < 0.2:
                    fields["postOptions"] = {**(fields.get("postOptions") or TIKTOK), "test": "private"}
            if rng.random() < 0.2:
                fields.update(by="you", via=rng.choice(["mac", None]))
            if post_status == "posted":
                fields.update(privacy=rng.choice(["public", "private"]), url=f"https://example.com/{_id(rng)}")
            _post(store, clip, platform, _id(rng), {k: v for k, v in fields.items() if v is not None})
    for n, run_id in enumerate(runs):
        planned = [
            {"clipId": c, "hook": "He lost it", "places": ["youtube"], "outcome": "sent"} for c in rng.sample(ids, 3)
        ]
        store.put(
            {
                "pk": PK,
                "sk": f"{RUN_PREFIX}2026-11-15T1{n}:00:00.000Z#{run_id}",
                "type": "autorun",
                "runId": run_id,
                "at": f"2026-11-15T1{n}:00:00.000Z",
                "plannedAt": f"2026-11-15T1{n}:00:00.000Z",
                "kind": "scheduled",
                "mode": "live",
                "state": rng.choice(["planned", "done"]),
                "clips": planned,
            }
        )
    return ids


def _post(store: db.Store, clip: dict[str, Any], platform: str, post_id: str, fields: dict[str, Any]) -> None:
    store.put(
        {
            "pk": PK,
            "sk": db.post_sk(post_id),
            "gsi1pk": f"CLIP#{clip['clipId']}",
            "gsi1sk": f"POST#{platform}",
            "type": "post",
            "userId": USER,
            "postId": post_id,
            "clipId": clip["clipId"],
            "platform": platform,
            "createdAt": f"2026-11-15T11:{int(post_id[-2:], 36) % 60:02d}:00.000Z",
            "flowRun": 1,
            **fields,
        }
    )
    stored = store.get(clip["pk"], clip["sk"]) or clip
    store.update(clip["pk"], clip["sk"], {"postIds": [*(stored.get("postIds") or []), post_id]})


def _both(call: Call, full_reads: Any, path: str, **kw: Any) -> tuple[Any, Any]:
    full_reads["on"] = True
    before = call("GET", path, **kw)
    full_reads["on"] = False
    after = call("GET", path, **kw)
    return before, after


@pytest.mark.parametrize("seed", range(40))
@pytest.mark.parametrize("page", [None, 3])
def test_both_routes_answer_as_with_full_reads(
    seed: int, page: int | None, call: Call, store: db.Store, table: FakeTable, full_reads: Any
) -> None:
    table.page_size = page  # 3: every read comes in many small pages, as DynamoDB's 1 MB pages do for a big owner
    rng = random.Random(seed)
    _seed(store, rng)
    mac_on, auto_on = seed % 2 == 0, seed % 3 != 0
    turn_on(store, on=auto_on, every=rng.choice([1, 3, 5]), per_run=rng.choice([1, 2]), practice=seed % 4 == 1)
    if mac_on:
        assert call("PUT", "/v1/settings", {"tiktokMac": {"on": True}})[0] == 200
    before, after = _both(call, full_reads, "/v1/autopost")
    assert before[0] == 200
    assert after == before
    for query in ({}, {"version": "1.3.0"}, {"version": "1.0.0"}):
        before, after = _both(call, full_reads, "/v1/tiktok/mac", query=query)
        assert before[0] == 200
        assert after == before


def test_the_mac_queue_reads_only_the_posts_a_mac_has(call: Call, store: db.Store, table: FakeTable) -> None:
    rng = random.Random(99)
    _seed(store, rng)
    assert call("PUT", "/v1/settings", {"tiktokMac": {"on": True}})[0] == 200
    sent: list[int] = []
    real = table.query

    def query(**kw: Any) -> Any:
        out = real(**kw)
        if "POST#" in str(kw.get("ExpressionAttributeValues")):
            sent.append(len(out["Items"]))
        return out

    table.query = query  # type: ignore[method-assign]
    assert call("GET", "/v1/tiktok/mac")[0] == 200
    table.query = real  # type: ignore[method-assign]
    queued = [p for p in posts.all_posts(store, USER) if p.get("macState") in tiktok_mac.MAC_QUEUED]
    assert sum(sent) == len(queued)
    assert len(queued) < len(posts.all_posts(store, USER))


def test_the_status_reads_review_clips_whole_and_the_rest_trimmed(
    call: Call, store: db.Store, table: FakeTable
) -> None:
    rng = random.Random(7)
    _seed(store, rng)
    turn_on(store)
    asked: list[dict[str, Any]] = []
    real = table.query

    def query(**kw: Any) -> Any:
        asked.append(kw)
        return real(**kw)

    table.query = query  # type: ignore[method-assign]
    assert call("GET", "/v1/autopost")[0] == 200
    whole = [kw for kw in asked if any(p in str(kw.get("ExpressionAttributeValues")) for p in ("CLIP#", "POST#"))]
    assert whole, "the status reads clips and posts"
    for kw in whole:
        # Every clip or post query either picks out Review's clips or names its fields.
        assert "ProjectionExpression" in kw or "FilterExpression" in kw, kw
