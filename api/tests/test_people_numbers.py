"""GET /v1/stats/people, "Your users" (docs/CONTRACTS.md §126): counts only, never the owner, and the day marks and
anonymous counts that feed it."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from clipfactory_api import db, job_delete, people_numbers, tenant, users
from clipfactory_api.app import App
from conftest import OTHER, USER, Call, Clock, seed_job
from fakes import FakeTable, client_error
from people_support import people

GONE = "22222222-3333-4444-5555-666666666666"
NEW = "33333333-3333-4444-5555-666666666666"


def add_person(app: App, sub: str, created: str) -> None:
    assert app.people is not None
    cognito = app.people.cognito
    cognito.users[sub] = cognito._make(sub, f"{sub[:4]}@example.test", "Someone", "CONFIRMED")
    app.store.put(tenant.new_profile(sub, created_by=USER, now=created, job_limit=5))


@pytest.fixture
def world(app: App) -> App:
    app.people, _cognito, _lam = people(USER)
    app.store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    app.store.tenant_cache.clear()
    add_person(app, OTHER, "2026-10-01T00:00:00.000Z")
    add_person(app, NEW, "2026-11-03T00:00:00.000Z")
    return app


def post(app: App, user: str, n: int, **fields: object) -> None:
    item = {
        "pk": db.user_pk(user),
        "sk": f"POST#p{n}",
        "type": "post",
        "userId": user,
        "clipId": f"c{n}",
        "platform": "youtube",
        "status": "posted",
        "createdAt": "2026-11-05T10:00:00.000Z",
        "postedAt": "2026-11-05T10:05:00.000Z",
        "metrics": {"views": 100},
        **fields,
    }
    app.store.put(item)


def test_counts_only_and_never_the_owner(world: App, call: Call) -> None:
    seed_job(world.store, USER, status="failed", aiCost={"totalDollars": 99})  # the owner's never counts
    seed_job(world.store, NEW, status="failed", aiCost={"totalDollars": 1.5}, createdAt="2026-11-04T10:00:00.000Z")
    post(world, NEW, 1)
    world.store.put({"pk": db.user_pk(NEW), "sk": "ACCOUNT#youtube", "type": "account", "status": "connected"})
    # someone who only had videos in October: not seen since, and in the October group
    world.store.put({"pk": db.user_pk(OTHER), "sk": "USAGE#2026-10", "type": "usage", "jobs": 2})
    status, body = call("GET", "/v1/stats/people")
    assert status == 200
    assert body["accounts"] == 2
    assert body["unread"] == 0
    assert body["active"] == {"now": 1, "before": 0}
    assert body["newThisMonth"] == 1
    assert body["newLastMonth"] == 1
    assert body["activated"] == {"done": 1, "of": 2}
    assert body["aiCost"] == {"dollars": 1.5, "perActive": 1.5}
    assert [p["count"] for p in body["path"]] == [2, 1, 0, 1]
    assert body["cohorts"] == [
        {"month": "2026-10", "size": 1, "cells": [1, 0]},
        {"month": "2026-11", "size": 1, "cells": [1]},
    ]
    assert body["results"] == {"videos": 1, "clips": 0, "posts": 1, "views": 100, "failed": 1}
    text = json.dumps(body)
    assert "@" not in text
    assert OTHER not in text
    assert NEW not in text
    assert "Someone" not in text


def test_members_cannot_see_it(world: App, call: Call) -> None:
    status, body = call("GET", "/v1/stats/people", sub=OTHER)
    assert status == 403
    assert body["error"]["code"] == "owner_only"


def test_nobody_yet_and_no_earlier_data(app: App, call: Call) -> None:
    app.people, _cognito, _lam = people(USER)
    status, body = call("GET", "/v1/stats/people")
    assert status == 200
    assert body["accounts"] == 0
    assert body["active"] == {"now": 0, "before": None}
    assert body["changes"]["stopped"] is None
    assert body["aiCost"]["perActive"] is None
    assert call("GET", "/v1/stats/people")[1] == body  # the kept copy still says "no earlier data"


def test_automatic_posts_and_follow_up_videos_are_not_activity(world: App, call: Call) -> None:
    post(world, NEW, 1, autoRun="run-1", createdAt="2026-11-14T10:00:00.000Z")
    seed_job(world.store, NEW, followUpOf={"clipId": "c9"}, createdAt="2026-11-14T11:00:00.000Z")
    _, body = call("GET", "/v1/stats/people")
    assert body["active"]["now"] == 0


def test_the_answer_is_kept_for_fifteen_minutes(world: App, call: Call, clock: Clock) -> None:
    _, first = call("GET", "/v1/stats/people")
    add_person(world, GONE, "2026-11-10T00:00:00.000Z")
    clock.now += timedelta(minutes=14)
    assert call("GET", "/v1/stats/people")[1] == first
    clock.now += timedelta(minutes=2)
    assert call("GET", "/v1/stats/people")[1]["accounts"] == 3


def test_one_broken_person_never_breaks_the_page(world: App, call: Call) -> None:
    profile = world.store.get(db.user_pk(NEW), "PROFILE")
    assert profile is not None
    world.store.put({**profile, "activity": {"nonsense": 1}})
    status, body = call("GET", "/v1/stats/people")
    assert status == 200
    assert body["unread"] == 1
    assert body["accounts"] == 1
    assert world.store.get("TENANT", "METRICS#LATEST") is None


def test_the_day_is_marked_with_last_seen_and_when_the_date_changes(store: db.Store, table: FakeTable) -> None:
    store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    store.put(tenant.new_profile(OTHER, created_by=USER, now="2026-12-01T00:00:00.000Z", job_limit=5))
    at = datetime(2026, 12, 25, 23, 50, tzinfo=UTC)
    for moment in (at, at + timedelta(minutes=5), at + timedelta(minutes=15)):
        tenant.resolve(store, OTHER, moment)
    profile = store.get(db.user_pk(OTHER), "PROFILE")
    assert profile is not None
    assert profile["activity"] == {"2026-12": (1 << 24) | (1 << 25)}
    assert [n for n, _ in table.calls].count("update_item") == 2
    assert people_numbers.opened_days(profile["activity"]) == {at.date(), at.date() + timedelta(days=1)}


def test_a_deleted_video_keeps_its_ai_dollars_once(world: App) -> None:
    job = seed_job(world.store, NEW, status="ready", aiCost={"totalDollars": 2.25})
    job_delete.delete_job(world, NEW, job["jobId"], review_clips=False)
    job_delete.delete_job(world, NEW, job["jobId"], review_clips=False)
    usage = world.store.get(db.user_pk(NEW), "USAGE#2026-11")
    assert usage is not None
    assert usage["deletedAiUsd"] == 2.25
    assert world.store.get(db.user_pk(NEW), db.job_sk(job["jobId"])) is None


def cancel(monkeypatch: pytest.MonkeyPatch, table: FakeTable, times: int) -> None:
    """The next ``times`` transactions are cancelled, as DynamoDB does on a TransactionConflict."""
    client = table.meta.client
    real = client.transact_write_items
    left = [times]

    def flaky(**kwargs: Any) -> Any:
        if left[0]:
            left[0] -= 1
            raise client_error("TransactionCanceledException")
        return real(**kwargs)

    monkeypatch.setattr(client, "transact_write_items", flaky)


def test_a_cancelled_job_delete_is_tried_again(world: App, table: FakeTable, monkeypatch: pytest.MonkeyPatch) -> None:
    job = seed_job(world.store, NEW, status="ready", aiCost={"totalDollars": 2})
    cancel(monkeypatch, table, 1)
    job_delete.delete_job(world, NEW, job["jobId"], review_clips=False)
    assert world.store.get(db.user_pk(NEW), db.job_sk(job["jobId"])) is None
    usage = world.store.get(db.user_pk(NEW), "USAGE#2026-11")
    assert usage is not None
    assert usage["deletedAiUsd"] == 2


def test_a_job_that_stays_is_never_reported_deleted(
    world: App, table: FakeTable, monkeypatch: pytest.MonkeyPatch
) -> None:
    job = seed_job(world.store, NEW, status="ready", aiCost={"totalDollars": 2})
    cancel(monkeypatch, table, db.COUNTED_TRIES)
    with pytest.raises(db.ConditionFailed):
        job_delete.delete_job(world, NEW, job["jobId"], review_clips=False)
    assert world.store.get(db.user_pk(NEW), db.job_sk(job["jobId"])) is not None


def test_a_cancelled_purge_runs_again_and_keeps_the_ai_cost(
    world: App, table: FakeTable, monkeypatch: pytest.MonkeyPatch
) -> None:
    seed_job(world.store, NEW, status="ready", aiCost={"totalDollars": 3})
    assert world.people is not None
    del world.people.cognito.users[NEW]
    cancel(monkeypatch, table, db.COUNTED_TRIES)
    assert users.purge_user(world, NEW) is False
    assert world.store.get(db.user_pk(NEW), "PROFILE") is not None
    assert world.store.get("TENANT", "METRICS#2026-11") is None
    assert users.purge_user(world, NEW) is True  # the job item is gone by now: its dollars were kept on the profile
    row = world.store.get("TENANT", "METRICS#2026-11")
    assert row is not None
    assert (row["deleted"], row["aiUsd"]) == (1, 3)


def test_old_days_are_dropped_by_date_not_by_count(store: db.Store) -> None:
    store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    profile = tenant.new_profile(OTHER, created_by=USER, now="2023-01-01T00:00:00.000Z", job_limit=5)
    store.put({**profile, "activity": {"2023-02": 1, "2024-12": 1, "2025-01": 1}})
    tenant.resolve(store, OTHER, datetime(2026, 12, 25, tzinfo=UTC))
    kept = store.get(db.user_pk(OTHER), "PROFILE")
    assert kept is not None
    assert sorted(kept["activity"]) == ["2025-01", "2026-12"]


def test_a_first_use_is_not_started_again(world: App, call: Call) -> None:
    for sub in (NEW, OTHER):  # both joined long ago
        profile = world.store.get(db.user_pk(sub), "PROFILE")
        assert profile is not None
        world.store.put({**profile, "createdAt": "2026-01-05T00:00:00.000Z"})
    seed_job(world.store, NEW, createdAt="2026-11-14T10:00:00.000Z")  # their first use ever
    seed_job(world.store, OTHER, createdAt="2026-11-14T10:00:00.000Z")
    world.store.put({"pk": db.user_pk(OTHER), "sk": "USAGE#2026-08", "type": "usage", "jobs": 1})
    assert call("GET", "/v1/stats/people")[1]["changes"]["cameBack"] == 1


def test_a_follow_up_started_by_hand_is_activity(world: App, call: Call) -> None:
    seed_job(
        world.store,
        NEW,
        followUpOf={"clipId": "c9"},
        followUp={"byHand": True},
        createdAt="2026-11-14T11:00:00.000Z",
    )
    assert call("GET", "/v1/stats/people")[1]["active"]["now"] == 1


def test_a_deleted_person_stays_only_as_anonymous_counts(world: App, table: FakeTable, call: Call) -> None:
    seed_job(world.store, NEW, status="ready", aiCost={"totalDollars": 3})
    assert world.people is not None
    del world.people.cognito.users[NEW]
    assert users.purge_user(world, NEW) is True
    assert users.purge_user(world, NEW) is True  # again: nothing is counted twice
    row = world.store.get("TENANT", "METRICS#2026-11")
    assert row is not None
    assert (row["deleted"], row["joinedDeleted"], row["aiUsd"]) == (1, 1, 3)
    assert NEW not in json.dumps([i for i in table.all() if str(i["sk"]).startswith("METRICS#")], default=str)
    _, body = call("GET", "/v1/stats/people")
    assert body["changes"]["deleted"] == 1
    assert body["newThisMonth"] == 1
    assert body["accounts"] == 1
    assert body["aiCost"]["dollars"] == 3
