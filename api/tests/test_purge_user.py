"""Deleting a person removes everything they had and nothing of anyone else (docs/CONTRACTS.md §109)."""

from __future__ import annotations

import json

import pytest

from clipfactory_api import db, tenant, users
from clipfactory_api.app import App
from conftest import OTHER, USER, seed_clip, seed_job
from fakes import FakeS3, FakeSecretsManager, FakeTable
from people_support import people

GONE = "22222222-3333-4444-5555-666666666666"
PREFIX = "cf-prod/platforms/"


@pytest.fixture
def world(app: App, s3_client: FakeS3, secrets_client: FakeSecretsManager) -> App:
    app.people, _cognito, _lam = people(USER)
    app.store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    app.store.put(tenant.new_profile(GONE, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=5))
    app.store.update(db.user_pk(GONE), tenant.PROFILE_SK, {"status": "deleting"})
    job = seed_job(app.store, GONE, status="ready")
    clip = seed_clip(app.store, s3_client, GONE, job_id=job["jobId"])
    s3_client.objects[f"jobs/{job['jobId']}/source.mp4"] = b"src"
    s3_client.objects[f"uploads/{GONE}/a/video.mp4"] = b"up"
    s3_client.objects[f"skills/{GONE}/s/x.md"] = b"sk"
    s3_client.objects[f"private/{GONE}/cookies.txt"] = b"ck"
    s3_client.objects[f"logos/{GONE}/l.png"] = b"lg"
    s3_client.objects[f"uploads/{USER}/keep.mp4"] = b"owner"
    s3_client.objects[f"uploads/{OTHER}/keep.mp4"] = b"other"
    seed_job(app.store, OTHER, status="ready")  # someone else's data must stay
    app.store.put(
        {"pk": db.user_pk(GONE), "sk": "LOGO#l1", "type": "logo", "userId": GONE, "key": f"logos/{GONE}/l.png"}
    )
    app.store.put(
        {
            "pk": db.user_pk(GONE),
            "sk": "ACCOUNT#youtube",
            "type": "account",
            "userId": GONE,
            "platform": "youtube",
            "accountId": "UC-g",
        }
    )
    app.store.put({"pk": "ACCTOWNER", "sk": "youtube#UC-g", "type": "acctowner", "userId": GONE})
    for registry in ("AUTOPOSTOWNERS", "MONEYOWNERS", "CROWNERS", "TOKENOWNERS"):
        app.store.put({"pk": registry, "sk": db.user_pk(GONE), "userId": GONE})
        app.store.put({"pk": registry, "sk": db.user_pk(OTHER), "userId": OTHER})
    app.store.put({"pk": "FOLLOWED", "sk": f"twitch#99#{GONE}", "userId": GONE})
    app.store.put({"pk": "FOLLOWED", "sk": f"twitch#99#{OTHER}", "userId": OTHER})
    secrets_client.values[f"{PREFIX}youtube/token"] = json.dumps({"accessToken": "OWNER"})
    secrets_client.values[f"{PREFIX}users/{GONE}/youtube/token"] = json.dumps({"accessToken": "GONE"})
    secrets_client.values[f"{PREFIX}users/{GONE}/facebook/pending"] = json.dumps({"x": 1})
    assert clip
    return app


def test_everything_of_theirs_goes_and_nothing_else(
    world: App, table: FakeTable, s3_client: FakeS3, secrets_client: FakeSecretsManager
) -> None:
    assert users.purge_user(world, GONE) is True
    assert [i for i in table.all() if str(i["pk"]) == db.user_pk(GONE)] == []
    assert not [k for k in s3_client.objects if GONE in k]
    assert not [k for k in s3_client.objects if k.startswith("jobs/") and "source.mp4" in k]
    assert set(s3_client.objects) >= {f"uploads/{USER}/keep.mp4", f"uploads/{OTHER}/keep.mp4"}
    assert not [n for n in secrets_client.values if GONE in n]
    assert f"{PREFIX}youtube/token" in secrets_client.values  # the owner's secret is never touched
    assert world.store.get("ACCTOWNER", "youtube#UC-g") is None
    for registry in ("AUTOPOSTOWNERS", "MONEYOWNERS", "CROWNERS", "TOKENOWNERS"):
        assert world.store.get(registry, db.user_pk(GONE)) is None
        assert world.store.get(registry, db.user_pk(OTHER)) is not None
    assert world.store.get("FOLLOWED", f"twitch#99#{GONE}") is None
    assert world.store.get("FOLLOWED", f"twitch#99#{OTHER}") is not None
    assert world.store.query_all(db.user_pk(OTHER), "JOB#")  # another person's jobs are still there


def test_the_vectors_of_their_clips_are_deleted(world: App, s3v) -> None:  # type: ignore[no-untyped-def]
    clip_ids = [str(i["clipId"]) for i in world.store.query_all(db.user_pk(GONE), "CLIP#")]
    users.purge_user(world, GONE)
    deleted = [k for op, kw in s3v.calls if op == "delete_vectors" for k in kw["keys"]]
    assert deleted == clip_ids


def test_it_can_be_run_again(world: App, table: FakeTable) -> None:
    assert users.purge_user(world, GONE) is True
    assert users.purge_user(world, GONE) is True


def test_the_owner_and_bad_ids_are_refused(world: App, table: FakeTable) -> None:
    before = len(table.items)
    assert users.purge_user(world, USER) is True
    assert users.purge_user(world, "../x") is True
    assert len(table.items) == before


def test_out_of_time_says_not_done_and_the_next_round_finishes(world: App, table: FakeTable) -> None:
    assert users.purge_user(world, GONE, budget=-1.0) is False
    assert world.store.get(db.user_pk(GONE), tenant.PROFILE_SK) is not None  # the profile goes last
    assert users.purge_user(world, GONE) is True
    assert world.store.get(db.user_pk(GONE), tenant.PROFILE_SK) is None


def test_the_direct_invoke_runs_it_and_asks_for_another_round_when_unfinished(
    world: App, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert world.people is not None
    lam = world.people.lambda_client
    monkeypatch.setattr(users, "purge_user", lambda _app, _uid: False)
    assert users.purge_from_event(world, {"action": "purge_user", "userId": GONE, "round": 1}) == {"purged": False}
    assert json.loads(lam.calls[0]["Payload"])["round"] == 2
    monkeypatch.setattr(users, "purge_user", lambda _app, _uid: True)
    assert users.purge_from_event(world, {"action": "purge_user", "userId": GONE}) == {"purged": True}
    assert users.purge_from_event(world, {"action": "purge_user", "userId": "nope"}) == {
        "purged": False,
        "reason": "bad_user",
    }
    assert len(lam.calls) == 1


def test_api_gateway_events_never_reach_the_purge(world: App, monkeypatch: pytest.MonkeyPatch) -> None:
    from clipfactory_api import http

    monkeypatch.setattr(http, "_app", world)
    called: list[object] = []
    monkeypatch.setattr(users, "purge_from_event", lambda *_a: called.append(1) or {})
    event = {
        "action": "purge_user",
        "userId": GONE,
        "requestContext": {"http": {"method": "GET"}},
        "rawPath": "/v1/health",
    }
    out = http.handler(event)
    assert out["statusCode"] == 200  # it is just the health route
    assert called == []
