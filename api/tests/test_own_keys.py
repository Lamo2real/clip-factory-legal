"""A person sets up posting with their own developer app (docs/CONTRACTS.md §124, ADR-189): whose keys are used,
whose budget, and whose account, file and secret each step may touch."""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest

import test_oauth_callback as answers
from clipfactory_api import db, reviews, tenant, tiktok_account, users
from clipfactory_api.app import App
from clipfactory_api.ask.state import Reader
from clipfactory_api.oauth import OAuthEnv, callback, providers, setup
from clipfactory_api.oauth.providers import Linked
from clipfactory_api.oauth.tokens import ReconnectNeededError, SecretsTokenProvider
from clipfactory_api.stats import budget
from conftest import NOW, OTHER, USER, Call
from fakes import FakeHttp, FakeS3, FakeSecretsManager
from test_oauth_state_formats import GOOD
from test_tenant import MEMBER, people  # noqa: F401  (the fixture)

PREFIX = "cf-prod/platforms/"
MINE = {
    "youtube": {
        "clientId": "999999999999-zyxwvutsrqponmlkjihgfedcba543210.apps.googleusercontent.com",
        "clientSecret": "GOCSPX-MEMBERS_OWN_SECRET_0000000",
    },
    "tiktok": {"clientId": "memberclientkey0001", "clientSecret": "member_client_secret_00000001"},
    "facebook": {"clientId": "5555555555555555", "clientSecret": "d" * 32, "configId": "7777777777777777"},
}
FILE = "tiktokMemberFile01.txt"
SIGNATURE = "tiktok-developers-site-verification=MemberFile01"


def secret(secrets_client: FakeSecretsManager, platform: str, who: str = "") -> Any:
    return secrets_client.json(f"{PREFIX}users/{who}/{platform}/app" if who else f"{PREFIX}{platform}/app")


def owner_keys(call: Call, platform: str) -> None:
    assert call("PUT", f"/v1/setup/{platform}/keys", GOOD[platform])[0] == 200


def own_keys(call: Call, platform: str, sub: str = OTHER) -> None:
    status, body = call("PATCH", f"/v1/setup/{platform}", {"keysMode": "own"}, sub=sub)
    assert status == 200, body
    status, body = call("PUT", f"/v1/setup/{platform}/keys", MINE[platform], sub=sub)
    assert status == 200, body


def press_connect(call: Call, platform: str, sub: str = OTHER) -> dict[str, str]:
    status, body = call("POST", f"/v1/accounts/{platform}/connect", sub=sub)
    assert status == 200, body
    return {k: v[0] for k, v in parse_qs(urlsplit(body["authorizeUrl"]).query).items()}


def come_back(app: App, oauth_env: OAuthEnv, platform: str, signed: str) -> str:
    return callback.handle_callback(platform, {"code": "C0DE", "state": signed}, app.store, oauth_env)


def connect_own(call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp, platform: str, sub: str = OTHER) -> str:
    own_keys(call, platform, sub)
    signed = press_connect(call, platform, sub)["state"]
    http.answers.extend(answers.SUCCESS[platform])
    return come_back(app, oauth_env, platform, signed)


def account(app: App, who: str, platform: str) -> dict[str, Any]:
    return setup.account_item(app.store, who, platform) or {}


# --- whose keys ------------------------------------------------------------------------------------------------------


def test_a_members_keys_are_theirs_alone(call: Call, app: App, secrets_client: FakeSecretsManager) -> None:
    owner_keys(call, "youtube")
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])
    owners = secret(secrets_client, "youtube")
    app.store.put(tenant.new_profile(MEMBER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=2))
    own_keys(call, "youtube")
    assert secret(secrets_client, "youtube") == owners
    assert secret(secrets_client, "youtube", OTHER)["clientId"] == MINE["youtube"]["clientId"]
    assert press_connect(call, "youtube")["client_id"] == MINE["youtube"]["clientId"]
    assert press_connect(call, "youtube", USER)["client_id"] == GOOD["youtube"]["clientId"]
    assert press_connect(call, "youtube", MEMBER)["client_id"] == GOOD["youtube"]["clientId"]  # one tap
    _, body = call("GET", "/v1/setup/youtube", sub=OTHER)
    assert body["setup"]["keysMode"] == "own"
    assert body["setup"]["keys"]["hints"]["clientId"].startswith("999999")
    _, body = call("GET", "/v1/setup/youtube", sub=MEMBER)
    assert (body["setup"]["keysMode"], body["setup"]["keys"]) == ("shared", {"saved": True})


def test_one_tap_never_writes_the_owners_secret(call: Call, app: App, secrets_client: FakeSecretsManager) -> None:
    owner_keys(call, "youtube")
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])
    before = secret(secrets_client, "youtube")
    for method, payload in (("PUT", MINE["youtube"]), ("DELETE", None)):
        status, body = call(method, "/v1/setup/youtube/keys", payload, sub=OTHER)
        assert (status, body["error"]["code"]) == (409, "shared_mode")
    assert secret(secrets_client, "youtube") == before
    assert secret(secrets_client, "youtube", OTHER) is None


def test_the_owners_answer_has_no_new_fields_and_no_mode_to_pick(call: Call) -> None:
    owner_keys(call, "youtube")
    _, body = call("GET", "/v1/setup")
    for entry in body["platforms"]:
        assert "keysMode" not in entry
        assert "sharedAvailable" not in entry
    assert call("PATCH", "/v1/setup/youtube", {"keysMode": "own"})[0] == 400


def test_one_tap_needs_the_review_where_there_is_one(call: Call, app: App) -> None:
    owner_keys(call, "tiktok")
    owner_keys(call, "x")

    def modes() -> dict[str, tuple[str, bool]]:
        _, body = call("GET", "/v1/setup", sub=OTHER)
        return {p["platform"]: (p["keysMode"], p["sharedAvailable"]) for p in body["platforms"]}

    assert modes()["tiktok"] == ("own", False)
    assert modes()["x"] == ("shared", True)
    assert modes()["facebook"] == ("own", False)
    assert call("PATCH", "/v1/setup/tiktok", {"keysMode": "shared"}, sub=OTHER)[0] == 409
    reviews.write(app.store, "tiktok", "approved", NOW)
    assert modes()["tiktok"] == ("shared", True)


def test_an_account_on_the_shared_app_stays_one_tap_and_stays_connected(
    call: Call, app: App, secrets_client: FakeSecretsManager
) -> None:
    owner_keys(call, "tiktok")  # not approved: no new one tap
    setup.put_account(app.store, OTHER, "tiktok", "connected", now=NOW, fields={"accountId": "o"})
    token_name = f"{PREFIX}users/{OTHER}/tiktok/token"
    secrets_client.values[token_name] = json.dumps({"accessToken": "AT", "expiresAt": "2099-01-01T00:00:00.000Z"})
    _, body = call("GET", "/v1/setup/tiktok", sub=OTHER)
    assert body["setup"]["keysMode"] == "shared"
    own_keys(call, "tiktok")  # saving own keys leaves the shared connection alone
    assert account(app, OTHER, "tiktok")["status"] == "connected"
    assert call("DELETE", "/v1/setup/tiktok/keys", sub=OTHER)[0] == 204
    assert account(app, OTHER, "tiktok")["status"] == "connected"
    assert token_name in secrets_client.values
    assert secret(secrets_client, "tiktok", OTHER) is None
    assert secret(secrets_client, "tiktok") is not None


def test_switching_the_way_never_changes_what_a_connection_can_do(
    call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp
) -> None:
    owner_keys(call, "youtube")
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])
    signed = press_connect(call, "youtube")["state"]
    http.answers.extend(answers.SUCCESS["youtube"])
    assert come_back(app, oauth_env, "youtube", signed) == "connected"
    own_keys(call, "youtube")  # their own app has nothing published yet
    _, body = call("GET", "/v1/setup/youtube", sub=OTHER)
    assert (body["setup"]["keysMode"], body["setup"]["ready"]) == ("own", True)
    assert body["setup"]["gates"] == [{"key": "published_app", "state": "ok"}]


def test_an_own_app_connection_keeps_its_own_gates(call: Call, app: App) -> None:
    owner_keys(call, "youtube")
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])
    fields = {"accountId": "UC1", "appChoice": "own"}
    setup.put_account(app.store, OTHER, "youtube", "connected", now=NOW, fields=fields)
    assert call("PATCH", "/v1/setup/youtube", {"keysMode": "shared"}, sub=OTHER)[0] == 200
    _, body = call("GET", "/v1/setup/youtube", sub=OTHER)
    assert (body["setup"]["keysMode"], body["setup"]["ready"]) == ("shared", False)


# --- the app that issued the token ----------------------------------------------------------------------------------


def test_a_token_keeps_the_app_that_issued_it(
    call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp, secrets_client: FakeSecretsManager
) -> None:
    owner_keys(call, "youtube")
    assert connect_own(call, app, oauth_env, http, "youtube") == "connected"
    stored = secrets_client.json(f"{PREFIX}users/{OTHER}/youtube/token")
    assert (stored["appChoice"], stored["appClientId"]) == ("own", MINE["youtube"]["clientId"])
    assert account(app, OTHER, "youtube")["appChoice"] == "own"
    http.calls.clear()
    stored["expiresAt"] = "2000-01-01T00:00:00.000Z"
    secrets_client.values[f"{PREFIX}users/{OTHER}/youtube/token"] = json.dumps(stored)
    http.answers.append((200, {"access_token": "NEW", "expires_in": 3600}))
    creds = SecretsTokenProvider(app.store, oauth_env).credentials("youtube", account(app, OTHER, "youtube"))
    assert creds.app.client_id == MINE["youtube"]["clientId"]
    assert parse_qs(http.calls[0].body.decode())["client_secret"] == [MINE["youtube"]["clientSecret"]]


def test_missing_own_keys_never_fall_back_to_the_owners(
    call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp, secrets_client: FakeSecretsManager
) -> None:
    owner_keys(call, "youtube")
    assert connect_own(call, app, oauth_env, http, "youtube") == "connected"
    del secrets_client.values[f"{PREFIX}users/{OTHER}/youtube/app"]
    http.calls.clear()
    tokens = SecretsTokenProvider(app.store, oauth_env)
    assert tokens.keep_alive("youtube", account(app, OTHER, "youtube")) == "not_connected"
    with pytest.raises(ReconnectNeededError):
        tokens.credentials("youtube", account(app, OTHER, "youtube"))
    assert http.calls == []
    assert account(app, OTHER, "youtube")["status"] == "needs_reconnect"


def test_keys_changed_between_connect_and_callback_are_refused(
    call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp
) -> None:
    own_keys(call, "youtube")
    signed = press_connect(call, "youtube")["state"]
    newer = {**MINE["youtube"], "clientId": GOOD["youtube"]["clientId"]}
    assert call("PUT", "/v1/setup/youtube/keys", newer, sub=OTHER)[0] == 200
    assert come_back(app, oauth_env, "youtube", signed) == "keys_wrong"
    assert http.calls == []


def test_a_meta_pick_keeps_the_stamp() -> None:
    pending = {
        "choices": [{"id": "p1", "name": "Page"}],
        "tokens": {"p1": "PAGE"},
        "userId": "u",
        "appChoice": "own",
        "appClientId": "5555555555555555",
    }
    linked = providers.chosen("facebook", pending, "p1", [])
    assert (linked.token["appChoice"], linked.token["appClientId"]) == ("own", "5555555555555555")


# --- budgets ----------------------------------------------------------------------------------------------------------


def test_each_app_spends_its_own_budget(store: db.Store) -> None:
    mine = budget.scope_of({"appChoice": "own", "userId": OTHER})
    assert mine == OTHER
    assert budget.scope_of({"userId": OTHER}) == ""
    while budget.charge_post(store, NOW, scope=mine):
        pass
    assert budget.charge_post(store, NOW)  # the shared app's money is untouched
    assert budget.get_budget(store, "x", mine)["monthUsd"] > budget.get_budget(store, "x")["monthUsd"]
    budget._set_block(store, "tiktok", NOW + timedelta(minutes=5), "rate_limited", NOW)
    assert isinstance(budget.reserve(store, "tiktok", 1, NOW, scope=mine), budget.Reserved)


# --- one account, one person ------------------------------------------------------------------------------------------


def tiktok_linked(open_id: str, handle: str) -> Linked:
    return Linked(
        "connected",
        token={"accessToken": "AT", "openId": open_id, "username": handle},
        account={"accountId": open_id, "handle": f"@{handle}" if handle else "Name"},
    )


def test_the_same_tiktok_under_another_app_is_still_taken(people: db.Store, oauth_env: OAuthEnv) -> None:  # noqa: F811
    third = "33333333-4444-5555-6666-777777777777"
    callback.save(people, oauth_env, MEMBER, "tiktok", tiktok_linked("open-a", "Kid.Clips"))
    with pytest.raises(callback.AccountTaken):
        callback.save(people, oauth_env, third, "tiktok", tiktok_linked("open-b", "kid.clips"))
    assert tenant.account_holder(people, "tiktok", "open-b") is None


def test_nobody_connects_the_owners_tiktok(people: db.Store, oauth_env: OAuthEnv) -> None:  # noqa: F811
    setup.put_account(people, USER, "tiktok", "connected", now=NOW, fields={"handle": "@main", "accountId": "o1"})
    tiktok_account.register(people, USER, "side.lane", NOW)
    for handle in ("main", "side.lane"):
        with pytest.raises(callback.AccountTaken):
            callback.save(people, oauth_env, MEMBER, "tiktok", tiktok_linked(f"other-{handle}", handle))


def test_a_mac_tiktok_keeps_its_handle_when_the_same_one_connects_by_api(
    people: db.Store,  # noqa: F811
    oauth_env: OAuthEnv,
) -> None:
    tiktok_account.register(people, MEMBER, "kid.clips", NOW)
    callback.save(people, oauth_env, MEMBER, "tiktok", tiktok_linked("open-a", "kid.clips"))
    assert tenant.account_holder(people, "tiktok", "kid.clips") == MEMBER
    assert tenant.account_holder(people, "tiktok", "open-a") == MEMBER


def test_a_refused_reconnect_keeps_the_claim_already_held(
    people: db.Store,  # noqa: F811
    oauth_env: OAuthEnv,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    callback.save(people, oauth_env, MEMBER, "tiktok", tiktok_linked("open-a", "kid.clips"))
    claim = tenant.claim_account
    monkeypatch.setattr(tenant, "claim_account", lambda s, u, p, a: a != "new.name" and claim(s, u, p, a))
    with pytest.raises(callback.AccountTaken):
        callback.save(people, oauth_env, MEMBER, "tiktok", tiktok_linked("open-a", "new.name"))
    assert tenant.account_holder(people, "tiktok", "open-a") == MEMBER


def test_an_own_app_tiktok_with_no_handle_is_refused(
    call: Call, app: App, oauth_env: OAuthEnv, http: FakeHttp, secrets_client: FakeSecretsManager
) -> None:
    own_keys(call, "tiktok")
    signed = press_connect(call, "tiktok")["state"]
    nameless = {"data": {}, "error": {"code": "ok"}}
    http.answers.extend([(200, answers.TIKTOK_TOKEN), (200, answers.TIKTOK_USER), (200, nameless)])
    assert come_back(app, oauth_env, "tiktok", signed) == "no_accounts"
    assert f"{PREFIX}users/{OTHER}/tiktok/token" not in secrets_client.values


# --- the TikTok verification file -------------------------------------------------------------------------------------


def put_file(call: Call, name: str, content: str, sub: str = OTHER) -> int:
    body = {"filename": name, "content": content}
    return call("POST", "/v1/setup/tiktok/verification-file", body, sub=sub)[0]


def test_a_members_file_never_touches_anyone_elses(call: Call, app: App, web_s3: FakeS3) -> None:
    owners = "tiktokOwnerFile001.txt"
    assert put_file(call, owners, "tiktok-developers-site-verification=OwnerFile001", USER) == 200
    original = web_s3.objects[owners]
    assert put_file(call, owners, SIGNATURE) == 409
    assert call("DELETE", f"/v1/setup/tiktok/verification-file/{owners}", sub=OTHER)[0] == 404
    assert web_s3.objects[owners] == original
    assert put_file(call, FILE, SIGNATURE) == 200
    app.store.put(tenant.new_profile(MEMBER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=2))
    assert put_file(call, FILE, SIGNATURE, MEMBER) == 409
    assert call("DELETE", f"/v1/setup/tiktok/verification-file/{FILE}", sub=MEMBER)[0] == 404
    assert web_s3.objects[FILE] == SIGNATURE.encode()
    assert call("DELETE", f"/v1/setup/tiktok/verification-file/{FILE}", sub=OTHER)[0] == 204
    assert FILE not in web_s3.objects


def test_a_members_file_is_only_tiktoks_line_and_three_at_most(call: Call, web_s3: FakeS3) -> None:
    assert put_file(call, FILE, "anything else") == 400
    assert put_file(call, FILE, SIGNATURE + "\n<b>") == 400
    for i in range(3):
        assert put_file(call, f"tiktokNumber000{i}.txt", SIGNATURE) == 200
    assert put_file(call, FILE, SIGNATURE) == 409
    assert FILE not in web_s3.objects


# --- deleting a person, Ask, Get paid ---------------------------------------------------------------------------------


def test_deleting_a_person_removes_their_app_and_files(
    call: Call, app: App, web_s3: FakeS3, secrets_client: FakeSecretsManager
) -> None:
    owner_keys(call, "youtube")
    assert put_file(call, "tiktokOwnerFile001.txt", "tiktok-developers-site-verification=OwnerFile001", USER) == 200
    own_keys(call, "youtube")
    assert put_file(call, FILE, SIGNATURE) == 200
    budget._set_block(app.store, "x", NOW, "rate_limited", NOW, scope=OTHER)
    profile = tenant.new_profile(OTHER, created_by=USER, now="2026-11-01T00:00:00.000Z", job_limit=1)
    app.store.put({**profile, "status": "deleting"})
    assert users.purge_user(app, OTHER) is True
    assert not [n for n in secrets_client.values if OTHER in n]
    assert secret(secrets_client, "youtube") is not None
    assert FILE not in web_s3.objects
    assert "tiktokOwnerFile001.txt" in web_s3.objects
    assert app.store.get(db.rate_pk("x", OTHER), db.RATE_SK) is None
    assert tenant.account_holder(app.store, "ttfile", FILE) is None


def test_ask_gives_the_steps_in_own_mode_only(call: Call, app: App) -> None:
    owner_keys(call, "youtube")
    setup.record(app.store, USER, "youtube", NOW, add_steps=["key-publish"])
    steps = {p: [{"id": "key-create", "n": 1, "title": "Make the app"}] for p in ("youtube", "tiktok")}
    rows = {r["platform"]: r for r in Reader(app.store, OTHER, NOW, steps).setup()}
    assert (rows["youtube"]["keysMode"], rows["youtube"]["next"]) == ("shared", None)
    assert (rows["tiktok"]["keysMode"], rows["tiktok"]["next"]["id"]) == ("own", "key-create")


def test_only_the_owner_allows_payment_reading(call: Call) -> None:
    owner_keys(call, "youtube")
    status, body = call("POST", "/v1/accounts/youtube/connect", {"grant": "payments"}, sub=OTHER)
    assert (status, body["error"]["code"]) == (403, "owner_only")


def test_a_refused_facebook_login_leaves_the_old_page_alone(
    people: db.Store,  # noqa: F811
    oauth_env: OAuthEnv,
) -> None:
    def page(page_id: str, fb_user: str) -> Linked:
        token = {"accessToken": "AT", "userId": fb_user}
        return Linked("connected", token=token, account={"accountId": page_id, "handle": "Page"})

    callback.save(people, oauth_env, MEMBER, "facebook", page("page-1", "fb-1"))
    assert tenant.claim_account(people, "33333333-4444-5555-6666-777777777777", "meta", "fb-2")
    with pytest.raises(callback.AccountTaken):
        callback.save(people, oauth_env, MEMBER, "facebook", page("page-2", "fb-2"))
    assert tenant.account_holder(people, "facebook", "page-1") == MEMBER
    assert tenant.account_holder(people, "facebook", "page-2") is None


def test_a_member_never_gets_the_owners_scope(
    call: Call, secrets_client: FakeSecretsManager, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner_keys(call, "youtube")
    before = secret(secrets_client, "youtube")
    monkeypatch.setattr(tenant, "secret_scope", lambda store, user_id: "")  # as if the owner pointer were gone
    assert call("PUT", "/v1/setup/youtube/keys", MINE["youtube"], sub=OTHER)[0] == 503
    assert call("DELETE", "/v1/setup/youtube/keys", sub=OTHER)[0] == 503
    assert secret(secrets_client, "youtube") == before
