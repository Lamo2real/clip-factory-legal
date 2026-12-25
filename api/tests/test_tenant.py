"""Many people, one owner (docs/CONTRACTS.md §109): who is calling, the job limit, per-person secrets, accounts."""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

import pytest

from clipfactory_api import db, tenant
from clipfactory_api.app import App
from clipfactory_api.errors import ApiError
from clipfactory_api.oauth import OAuthEnv, callback, setup
from clipfactory_api.oauth.providers import Linked
from clipfactory_api.oauth.secrets import Secrets
from clipfactory_api.oauth.tokens import SecretsTokenProvider
from clipfactory_api.platforms import NotConnectedError
from conftest import NOW, OTHER, USER, Call, Clock, make_event, seed_job
from fakes import FakeSecretsManager, FakeTable
from test_oauth_state_formats import GOOD

PREFIX = "cf-prod/platforms/"
MEMBER = "22222222-3333-4444-5555-666666666666"


@pytest.fixture
def people(store: db.Store) -> db.Store:
    """A real owner pointer and a real member profile in the table (no warm memory)."""
    store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    store.put(tenant.new_profile(MEMBER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=2))
    return store


def test_the_owner_is_the_pointer_and_is_not_limited(people: db.Store) -> None:
    who = tenant.resolve(people, USER, NOW)
    assert (who.role, who.job_limit, who.is_owner) == ("owner", None, True)
    assert who.can("money")
    assert who.can("stories")


def test_a_member_gets_the_profile(people: db.Store) -> None:
    who = tenant.resolve(people, MEMBER, NOW)
    assert (who.role, who.job_limit, who.is_owner) == ("member", 2, False)
    assert not who.can("stories")
    assert not who.can("money")


def test_no_pointer_yet_is_503(store: db.Store) -> None:
    with pytest.raises(ApiError) as e:
        tenant.resolve(store, USER, NOW)
    assert (e.value.status, e.value.code) == (503, "setup_pending")


def test_a_person_the_owner_never_added_is_403(people: db.Store) -> None:
    with pytest.raises(ApiError) as e:
        tenant.resolve(people, "33333333-4444-5555-6666-777777777777", NOW)
    assert (e.value.status, e.value.code) == (403, "no_access")


@pytest.mark.parametrize("status", ["paused", "deleting"])
def test_a_paused_or_deleting_person_is_403(people: db.Store, status: str) -> None:
    people.update(db.user_pk(MEMBER), tenant.PROFILE_SK, {"status": status})
    tenant.forget(people, MEMBER)
    with pytest.raises(ApiError) as e:
        tenant.resolve(people, MEMBER, NOW)
    assert (e.value.status, e.value.code) == (403, "paused")


def test_last_seen_is_written_at_most_once_an_hour(people: db.Store, table: FakeTable) -> None:
    def writes() -> int:
        return sum(1 for name, _ in table.calls if name == "update_item")

    tenant.resolve(people, MEMBER, NOW)
    assert writes() == 1
    tenant.resolve(people, MEMBER, NOW + timedelta(minutes=30))
    assert writes() == 1
    tenant.resolve(people, MEMBER, NOW + timedelta(hours=2))
    assert writes() == 2


def test_the_member_limit_counts_then_stops(people: db.Store) -> None:
    who = tenant.resolve(people, MEMBER, NOW)
    tenant.charge_job(people, who, NOW)
    tenant.charge_job(people, who, NOW)
    with pytest.raises(ApiError) as e:
        tenant.charge_job(people, who, NOW)
    assert (e.value.status, e.value.code) == (429, "job_limit")
    assert e.value.extra == {"used": 2, "limit": 2, "resetsAt": "2026-12-01"}
    assert "all 2 jobs for this month" in e.value.message
    assert tenant.jobs_used(people, MEMBER, NOW) == 2


def test_the_limit_starts_over_each_month_and_a_refund_gives_one_back(people: db.Store) -> None:
    who = tenant.resolve(people, MEMBER, NOW)
    tenant.charge_job(people, who, NOW)
    tenant.charge_job(people, who, NOW)
    tenant.charge_job(people, who, NOW + timedelta(days=31))
    assert tenant.jobs_used(people, MEMBER, NOW + timedelta(days=31)) == 1
    tenant.refund_job(people, who, NOW)
    assert tenant.jobs_used(people, MEMBER, NOW) == 1
    tenant.refund_job(people, who, NOW + timedelta(days=62))  # nothing to give back: no negative number
    assert tenant.jobs_used(people, MEMBER, NOW + timedelta(days=62)) == 0


def test_the_owner_is_counted_but_never_blocked(people: db.Store) -> None:
    who = tenant.resolve(people, USER, NOW)
    for _ in range(30):
        tenant.charge_job(people, who, NOW)
    assert tenant.jobs_used(people, USER, NOW) == 30


def test_a_member_over_the_limit_cannot_start_a_job(call: Call, app: App, people: db.Store) -> None:
    app.store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    app.store.put(tenant.new_profile(MEMBER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=0))
    status, body = call("POST", "/v1/jobs", {"source": {"type": "link", "url": "https://youtu.be/abc"}}, sub=MEMBER)
    assert (status, body["error"]["code"]) == (429, "job_limit")


def test_a_member_over_the_limit_cannot_try_a_job_again(call: Call, app: App, people: db.Store) -> None:
    app.store.put({"pk": tenant.OWNER_PK, "sk": tenant.OWNER_SK, "type": "tenant", "userId": USER})
    app.store.put(tenant.new_profile(MEMBER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=0))
    job = seed_job(app.store, MEMBER, status="failed", error="Boom", flowRun=1)
    status, body = call("POST", f"/v1/jobs/{job['jobId']}/retry", sub=MEMBER)
    assert (status, body["error"]["code"]) == (429, "job_limit")
    assert app.store.get(job["pk"], job["sk"])["status"] == "failed"


def test_a_member_try_again_counts_one_job(call: Call, app: App, people: db.Store) -> None:
    job = seed_job(app.store, MEMBER, status="failed", error="Boom", flowRun=1)
    status, _ = call("POST", f"/v1/jobs/{job['jobId']}/retry", sub=MEMBER)
    assert status == 200
    assert tenant.jobs_used(app.store, MEMBER, NOW) == 1


def test_a_queued_follow_up_waits_when_the_member_is_over_the_limit(people: db.Store) -> None:
    from clipfactory_api import viral

    who = tenant.member_of(people, MEMBER)
    assert who is not None
    assert who.job_limit == 2
    assert tenant.member_of(people, USER) is None  # the owner is never limited
    assert viral._charge_member(people, who, NOW)
    assert viral._charge_member(people, who, NOW)
    assert not viral._charge_member(people, who, NOW)


def test_a_members_model_answers_have_their_own_allowance(store: db.Store) -> None:
    from clipfactory_api.help import guard

    assert guard.reserve_member_answer(store, MEMBER, NOW, cap=1)
    assert not guard.reserve_member_answer(store, MEMBER, NOW, cap=1)
    assert guard.reserve_member_answer(store, USER, NOW, cap=1)  # another person's allowance is their own
    assert store.get("HELP", guard.cap_sk(NOW)) is None  # the shared cap is untouched


def test_a_paused_person_is_not_kept_in_memory(people: db.Store) -> None:
    people.update(db.user_pk(MEMBER), tenant.PROFILE_SK, {"status": "paused"})
    tenant.forget(people, MEMBER)
    assert tenant.get_profile(people, MEMBER)["status"] == "paused"  # type: ignore[index]
    people.update(db.user_pk(MEMBER), tenant.PROFILE_SK, {"status": "active"})
    assert tenant.get_profile(people, MEMBER)["status"] == "active"  # type: ignore[index]


def test_me_says_who_and_how_much(call: Call, app: App, people: db.Store) -> None:
    app.store.tenant_cache.clear()
    status, body = call("GET", "/v1/me", sub=MEMBER)
    assert status == 200
    assert body["role"] == "member"
    assert body["features"] == {
        "stories": False,
        "money": False,
        "contentRewards": False,
        "follows": False,
        "developerKeys": False,
    }
    assert body["usage"] == {"jobsThisMonth": 0, "jobLimit": 2, "resetsAt": "2026-12-01"}


# --- secrets ---------------------------------------------------------------------------------------------------------


def test_secret_names_say_whose(secrets_client: FakeSecretsManager) -> None:
    secrets = Secrets(secrets_client)
    assert secrets.name("tiktok", "token", "") == f"{PREFIX}tiktok/token"
    assert secrets.name("tiktok", "pending", "") == f"{PREFIX}tiktok/pending"
    assert secrets.name("tiktok", "token", MEMBER) == f"{PREFIX}users/{MEMBER}/tiktok/token"
    assert secrets.name("x", "app") == f"{PREFIX}x/app"  # the owner's developer app, the shared one
    assert secrets.name("x", "app", "") == f"{PREFIX}x/app"
    assert secrets.name("x", "app", MEMBER) == f"{PREFIX}users/{MEMBER}/x/app"  # a member's own (§124)
    with pytest.raises(ValueError, match=r"scope|kind|never|bad"):
        secrets.name("tiktok", "token")  # forgotten: fails loudly
    with pytest.raises(ValueError, match=r"scope|kind|never|bad"):
        secrets.name("tiktok", "app", "../other")
    with pytest.raises(ValueError, match=r"scope|kind|never|bad"):
        secrets.name("tiktok", "token", "../other")


def test_secret_scope(people: db.Store) -> None:
    assert tenant.secret_scope(people, USER) == ""
    assert tenant.secret_scope(people, MEMBER) == MEMBER


def linked(account_id: str) -> Linked:
    return Linked(
        status="connected",
        token={"accessToken": "AT", "refreshToken": "RT", "expiresAt": "2099-01-01T00:00:00.000Z"},
        account={"accountId": account_id, "handle": "@them", "scopes": []},
    )


def test_a_member_connects_to_their_own_token_secret(
    people: db.Store, oauth_env: OAuthEnv, secrets_client: FakeSecretsManager
) -> None:
    callback.save(people, oauth_env, MEMBER, "youtube", linked("UC-member"))
    assert f"{PREFIX}users/{MEMBER}/youtube/token" in secrets_client.values
    assert f"{PREFIX}youtube/token" not in secrets_client.values  # the owner's name is never touched
    assert setup.account_item(people, MEMBER, "youtube")["status"] == "connected"  # type: ignore[index]
    assert tenant.account_holder(people, "youtube", "UC-member") == MEMBER


def test_the_owner_keeps_the_original_names(
    people: db.Store, oauth_env: OAuthEnv, secrets_client: FakeSecretsManager
) -> None:
    callback.save(people, oauth_env, USER, "youtube", linked("UC-owner"))
    assert f"{PREFIX}youtube/token" in secrets_client.values
    assert not [n for n in secrets_client.values if "/users/" in n]


def test_one_account_belongs_to_one_person(people: db.Store, oauth_env: OAuthEnv) -> None:
    callback.save(people, oauth_env, MEMBER, "youtube", linked("UC-shared"))
    with pytest.raises(callback.AccountTaken):
        callback.save(people, oauth_env, USER, "youtube", linked("UC-shared"))


def test_a_member_cannot_take_the_owners_old_account(people: db.Store, oauth_env: OAuthEnv, clock: Clock) -> None:
    setup.put_account(people, USER, "youtube", "connected", now=NOW, fields={"accountId": "UC-owner"})  # from before
    with pytest.raises(callback.AccountTaken):
        callback.save(people, oauth_env, MEMBER, "youtube", linked("UC-owner"))


def test_a_reconnect_to_another_account_frees_the_old_one(people: db.Store, oauth_env: OAuthEnv) -> None:
    callback.save(people, oauth_env, MEMBER, "youtube", linked("UC-1"))
    callback.save(people, oauth_env, MEMBER, "youtube", linked("UC-2"))
    assert tenant.account_holder(people, "youtube", "UC-1") is None
    callback.save(people, oauth_env, USER, "youtube", linked("UC-1"))  # free again


def test_the_token_provider_reads_each_persons_own_secret(
    people: db.Store, oauth_env: OAuthEnv, secrets_client: FakeSecretsManager
) -> None:
    secrets_client.values[f"{PREFIX}youtube/app"] = json.dumps({**GOOD["youtube"], "userId": USER})
    secrets_client.values[f"{PREFIX}youtube/token"] = json.dumps({"accessToken": "OWNER-AT"})
    secrets_client.values[f"{PREFIX}users/{MEMBER}/youtube/token"] = json.dumps({"accessToken": "MEMBER-AT"})
    mine = setup.put_account(people, MEMBER, "youtube", "connected", now=NOW, fields={"accountId": "UC-m"})
    theirs = setup.put_account(people, USER, "youtube", "connected", now=NOW, fields={"accountId": "UC-o"})
    provider = SecretsTokenProvider(people, oauth_env)
    assert provider("youtube", mine) == "MEMBER-AT"
    assert provider("youtube", theirs) == "OWNER-AT"


def test_before_every_upload_the_account_must_still_be_theirs(
    people: db.Store, oauth_env: OAuthEnv, secrets_client: FakeSecretsManager
) -> None:
    secrets_client.values[f"{PREFIX}youtube/app"] = json.dumps({**GOOD["youtube"], "userId": USER})
    secrets_client.values[f"{PREFIX}users/{MEMBER}/youtube/token"] = json.dumps({"accessToken": "AT"})
    account = setup.put_account(people, MEMBER, "youtube", "connected", now=NOW, fields={"accountId": "UC-x"})
    people.put({"pk": "ACCTOWNER", "sk": "youtube#UC-x", "type": "acctowner", "userId": OTHER})
    with pytest.raises(NotConnectedError):
        SecretsTokenProvider(people, oauth_env)("youtube", account)


def test_a_member_sees_the_owners_app_keys_as_saved(call: Call, app: App, secrets_client: FakeSecretsManager) -> None:
    secrets_client.values[f"{PREFIX}youtube/app"] = json.dumps({**GOOD["youtube"], "userId": USER})
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])  # one tap is offered once it works (§124)
    status, body = call("GET", "/v1/setup/youtube", sub=OTHER)
    assert status == 200
    assert body["setup"]["keys"] == {"saved": True}
    status, body = call("GET", "/v1/setup/tiktok", sub=OTHER)
    assert body["setup"]["keys"] == {"saved": False}


def test_a_member_cannot_reach_the_developer_keys(call: Call, app: App) -> None:
    for method, path, body in (
        ("PUT", "/v1/follows/keys/twitch", {}),
        ("GET", "/v1/getpaid", None),
        ("POST", "/v1/getpaid/bank/key", {}),
        ("GET", "/v1/money", None),
        ("GET", "/v1/contentrewards", None),
        ("PUT", "/v1/help/search-key", {}),
    ):
        status, got = call(method, path, body, sub=OTHER)
        assert (status, got["error"]["code"]) == (403, "owner_only"), path


def test_the_stories_app_is_the_owners_alone(app: App) -> None:
    from clipfactory_api.http import dispatch
    from clipfactory_api.workspaces.routes import ROUTES as STORIES

    def run(sub: str) -> Any:
        out = dispatch(make_event("GET", "/v1/workspaces", sub=sub), app, STORIES, feature="stories")
        return out["statusCode"], json.loads(out["body"])

    status, body = run(OTHER)
    assert (status, body["error"]["code"]) == (403, "owner_only")
