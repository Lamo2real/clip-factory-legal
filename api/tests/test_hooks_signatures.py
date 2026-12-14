"""Webhook signatures and what a signed event changes (docs/CONTRACTS.md §83)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

import pytest

from clipfactory_api import db, hooks, hooks_process
from clipfactory_api.oauth.secrets import Secrets
from conftest import NOW, USER, Clock
from fakes import FakeSecretsManager, FakeSSM, FakeTable

APP_URL = "https://d111111abcdef8.cloudfront.net"
PREFIX = "cf-prod/platforms/"
META_SECRET = "0123456789abcdef0123456789abcdef"
TIKTOK_SECRET = "tiktok-client-secret-0123456789"
X_SECRET = "x-consumer-secret-0123456789"
PAGE = "1122334455"
FB_USER = "998877"
OPEN_ID = "open-id-1"
X_USER = "444555"


def _sig(secret: str, message: bytes) -> bytes:
    return hmac.new(secret.encode(), message, hashlib.sha256).digest()


def _app(client: str, secret: str, **extra: Any) -> str:
    return json.dumps({"clientId": client, "clientSecret": secret, "userId": USER, **extra})


@pytest.fixture
def sm() -> FakeSecretsManager:
    return FakeSecretsManager(
        {
            f"{PREFIX}facebook/app": _app("123456789012", META_SECRET),
            f"{PREFIX}instagram/app": _app("123456789012", META_SECRET),
            f"{PREFIX}facebook/token": json.dumps({"pageId": PAGE, "userId": FB_USER}),
            f"{PREFIX}instagram/token": json.dumps({"igUserId": "1789", "userId": FB_USER}),
            f"{PREFIX}tiktok/app": _app("tiktokkey123", TIKTOK_SECRET),
            f"{PREFIX}x/app": _app("x-client-id-0123456789abcdef", "x-oauth2-secret", consumerSecret=X_SECRET),
        }
    )


@pytest.fixture
def deps(store: db.Store, sm: FakeSecretsManager) -> hooks.HooksDeps:
    return hooks.HooksDeps(
        store=store,
        app_url=APP_URL,
        verify_token=hooks.ssm_token_reader(FakeSSM("verify-me-123"), "/cf-prod/hooks/verify-token"),
        clock=Clock(),
        secrets=Secrets(sm, PREFIX),
    )


def _account(store: db.Store, platform: str, account_id: str, status: str = "connected") -> None:
    store.put(
        {
            "pk": db.user_pk(USER),
            "sk": f"ACCOUNT#{platform}",
            "type": "account",
            "userId": USER,
            "platform": platform,
            "status": status,
            "accountId": account_id,
        }
    )


def _post(store: db.Store, post_id: str, platform: str, platform_post_id: str, **extra: Any) -> None:
    store.put(
        {
            "pk": db.user_pk(USER),
            "sk": db.post_sk(post_id),
            "type": "post",
            "postId": post_id,
            "platform": platform,
            "status": "posted",
            "platformPostId": platform_post_id,
            **extra,
        }
    )


def _get(store: db.Store, sk: str) -> dict[str, Any]:
    return store.get(db.user_pk(USER), sk) or {}


def _post_event(platform: str, body: str, headers: dict[str, str]) -> dict[str, Any]:
    return {
        "httpMethod": "POST",
        "resource": "/hooks/{platform}",
        "pathParameters": {"platform": platform},
        "headers": {"Content-Type": "application/json", **headers},
        "body": body,
        "isBase64Encoded": False,
        "requestContext": {"requestId": "rest-1"},
    }


def _hook(table: FakeTable, platform: str) -> dict[str, Any]:
    (item,) = [v for k, v in table.items.items() if k[0] == f"HOOK#{platform}"]
    return item


# --- the signature check -----------------------------------------------------------------------------------------


def _meta_headers(body: bytes, secret: str = META_SECRET) -> dict[str, str]:
    return {"x-hub-signature-256": "sha256=" + _sig(secret, body).hex()}


def _tiktok_headers(body: bytes, stamp: int, secret: str = TIKTOK_SECRET) -> dict[str, str]:
    return {"tiktok-signature": f"t={stamp},s=" + _sig(secret, f"{stamp}.".encode() + body).hex()}


def _x_headers(body: bytes, secret: str = X_SECRET) -> dict[str, str]:
    return {"x-twitter-webhooks-signature": "sha256=" + base64.b64encode(_sig(secret, body)).decode()}


def _signed_request(payload: dict[str, Any], secret: str = META_SECRET) -> str:
    part = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    sig = base64.urlsafe_b64encode(_sig(secret, part.encode())).decode().rstrip("=")
    return f"signed_request={sig}.{part}"


@pytest.mark.parametrize("platform", ["instagram", "facebook"])
def test_meta_signature(platform: str) -> None:
    body = b'{"object":"page"}'
    good = _meta_headers(body)
    assert hooks.verify_signature(platform, good, body, META_SECRET) == "valid"
    assert hooks.verify_signature(platform, {k: v.upper() for k, v in good.items()}, body, META_SECRET) == "valid"
    assert hooks.verify_signature(platform, _meta_headers(body, "other"), body, META_SECRET) == "invalid"
    assert hooks.verify_signature(platform, good, body + b" ", META_SECRET) == "invalid"
    assert hooks.verify_signature(platform, {}, body, META_SECRET) == "invalid"  # missing
    assert hooks.verify_signature(platform, good, body, None) == "unverified"  # no secret saved


def test_meta_signed_request() -> None:
    body = _signed_request({"algorithm": "HMAC-SHA256", "user_id": FB_USER}).encode()
    assert hooks.verify_signature("facebook", {}, body, META_SECRET) == "valid"
    assert hooks.verify_signature("facebook", {}, body, "wrong-secret") == "invalid"
    assert hooks.verify_signature("facebook", {}, b"signed_request=nodot", META_SECRET) == "invalid"
    assert hooks.verify_signature("facebook", {}, b"signed_request=%%%.abc", META_SECRET) == "invalid"


def test_tiktok_signature() -> None:
    body = b'{"event":"x"}'
    now = NOW.timestamp()
    stamp = int(now)
    assert hooks.verify_signature("tiktok", _tiktok_headers(body, stamp), body, TIKTOK_SECRET, now) == "valid"
    legacy = {"x-tiktok-signature": _tiktok_headers(body, stamp)["tiktok-signature"]}
    assert hooks.verify_signature("tiktok", legacy, body, TIKTOK_SECRET, now) == "valid"
    bad = _tiktok_headers(body, stamp, "other")
    assert hooks.verify_signature("tiktok", bad, body, TIKTOK_SECRET, now) == "invalid"
    assert hooks.verify_signature("tiktok", {}, body, TIKTOK_SECRET, now) == "invalid"
    assert hooks.verify_signature("tiktok", {"tiktok-signature": "t=abc,s=1"}, body, TIKTOK_SECRET, now) == "invalid"
    old = _tiktok_headers(body, stamp - 301)  # a replay of an old delivery
    assert hooks.verify_signature("tiktok", old, body, TIKTOK_SECRET, now) == "invalid"
    assert hooks.verify_signature("tiktok", _tiktok_headers(body, stamp), body, None, now) == "unverified"


def test_x_signature() -> None:
    body = b'{"for_user_id":"1"}'
    assert hooks.verify_signature("x", _x_headers(body), body, X_SECRET) == "valid"
    assert hooks.verify_signature("x", _x_headers(body, "other"), body, X_SECRET) == "invalid"
    assert hooks.verify_signature("x", {}, body, X_SECRET) == "invalid"
    assert hooks.verify_signature("x", _x_headers(body), body, None) == "unverified"


def test_youtube_is_always_unverified() -> None:
    assert hooks.verify_signature("youtube", {"x-hub-signature": "sha1=0"}, b"<feed/>", "anything") == "unverified"


def test_signing_secret_per_platform(deps: hooks.HooksDeps, sm: FakeSecretsManager) -> None:
    assert hooks.signing_secret(deps.secrets, "facebook") == META_SECRET
    assert hooks.signing_secret(deps.secrets, "tiktok") == TIKTOK_SECRET
    assert hooks.signing_secret(deps.secrets, "x") == X_SECRET  # the consumer secret, never the OAuth 2 secret
    assert hooks.signing_secret(deps.secrets, "youtube") is None
    assert hooks.signing_secret(None, "facebook") is None
    del sm.values[f"{PREFIX}x/app"]
    assert hooks.signing_secret(Secrets(sm, PREFIX), "x") is None


def test_unreadable_secret_stays_unverified(deps: hooks.HooksDeps, table: FakeTable) -> None:
    class Broken:
        def name(self, platform: str, kind: str) -> str:
            return f"{PREFIX}{platform}/{kind}"

        def read(self, name: str) -> Any:
            raise RuntimeError("throttled")

    deps.secrets = Broken()
    out = hooks.handle(_post_event("facebook", "{}", {}), deps)
    assert out["statusCode"] == 200
    assert _hook(table, "facebook")["signature"] == "unverified"


# --- POST /hooks/{platform} ----------------------------------------------------------------------------------------


def test_good_signature_is_stored_valid(deps: hooks.HooksDeps, table: FakeTable) -> None:
    body = json.dumps({"object": "instagram", "entry": [{"id": "1789"}]})
    out = hooks.handle(_post_event("instagram", body, _meta_headers(body.encode())), deps)
    assert out["statusCode"] == 200
    item = _hook(table, "instagram")
    assert item["signature"] == "valid"
    assert item["handled"] == ["no_match"]


@pytest.mark.parametrize("platform", ["instagram", "facebook", "tiktok", "x"])
def test_bad_or_missing_signature_is_401_and_not_stored(deps: hooks.HooksDeps, table: FakeTable, platform: str) -> None:
    for headers in ({}, {"x-hub-signature-256": "sha256=00", "tiktok-signature": "t=1,s=00"}):
        out = hooks.handle(_post_event(platform, "{}", headers), deps)
        assert out["statusCode"] == 401
        assert json.loads(out["body"])["error"]["code"] == "unauthorized"
    assert table.items == {}


def test_no_secret_saved_is_stored_unverified_and_not_acted_on(
    deps: hooks.HooksDeps, table: FakeTable, store: db.Store, sm: FakeSecretsManager
) -> None:
    sm.values.pop(f"{PREFIX}tiktok/app")
    _account(store, "tiktok", OPEN_ID)
    body = json.dumps({"event": "authorization.removed", "user_openid": OPEN_ID, "content": "{}"})
    out = hooks.handle(_post_event("tiktok", body, {}), deps)
    assert out["statusCode"] == 200
    item = _hook(table, "tiktok")
    assert item["signature"] == "unverified"
    assert "handled" not in item
    assert _get(store, "ACCOUNT#tiktok")["status"] == "connected"


def test_without_secrets_every_event_is_unverified(store: db.Store, table: FakeTable) -> None:
    deps = hooks.HooksDeps(store=store, app_url=APP_URL, verify_token=lambda: "", clock=Clock())
    out = hooks.handle(_post_event("facebook", "{}", {}), deps)
    assert out["statusCode"] == 200
    assert _hook(table, "facebook")["signature"] == "unverified"


# --- X's CRC check -------------------------------------------------------------------------------------------------


def _crc(token: str | None) -> dict[str, Any]:
    return {
        "httpMethod": "GET",
        "resource": "/hooks/{platform}",
        "pathParameters": {"platform": "x"},
        "queryStringParameters": {"crc_token": token} if token is not None else None,
        "requestContext": {},
    }


def test_x_crc_reply(deps: hooks.HooksDeps) -> None:
    out = hooks.handle(_crc("challenge-123"), deps)
    assert out["statusCode"] == 200
    expected = "sha256=" + base64.b64encode(_sig(X_SECRET, b"challenge-123")).decode()
    assert json.loads(out["body"]) == {"response_token": expected}
    assert out["headers"]["content-type"] == "application/json"


def test_x_crc_without_token_or_secret(deps: hooks.HooksDeps, sm: FakeSecretsManager) -> None:
    assert hooks.handle(_crc(None), deps)["statusCode"] == 400
    assert hooks.handle(_crc("x" * 600), deps)["statusCode"] == 400
    sm.values.pop(f"{PREFIX}x/app")
    deps.secrets = Secrets(sm, PREFIX)
    assert hooks.handle(_crc("abc"), deps)["statusCode"] == 501


# --- what a signed event changes -----------------------------------------------------------------------------------


def test_facebook_feed_remove_marks_the_post_removed(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "facebook", PAGE)
    _post(store, "P1", "facebook", f"{PAGE}_555", statsId="555")
    _post(store, "P2", "facebook", "666")
    _post(store, "P3", "instagram", "555")  # another platform: never touched
    change = {"field": "feed", "value": {"item": "video", "verb": "remove", "video_id": "555"}}
    body = json.dumps({"object": "page", "entry": [{"id": PAGE, "changes": [change]}]})
    out = hooks.handle(_post_event("facebook", body, _meta_headers(body.encode())), deps)
    assert out["statusCode"] == 200
    assert _get(store, "POST#P1")["removedAt"] == "2026-11-15T12:00:00.000Z"
    assert _get(store, "POST#P1")["status"] == "posted"
    assert "removedAt" not in _get(store, "POST#P2")
    assert "removedAt" not in _get(store, "POST#P3")
    # a retry of the same delivery changes nothing more
    out = hooks.handle(_post_event("facebook", body, _meta_headers(body.encode())), deps)
    assert out["statusCode"] == 200


def test_facebook_remove_for_another_page_changes_nothing(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "facebook", PAGE)
    _post(store, "P1", "facebook", "555")
    change = {"field": "feed", "value": {"verb": "remove", "post_id": "999_555"}}
    body = json.dumps({"object": "page", "entry": [{"id": "999", "changes": [change]}]})
    hooks.handle(_post_event("facebook", body, _meta_headers(body.encode())), deps)
    assert "removedAt" not in _get(store, "POST#P1")


def test_meta_deauthorize_needs_reconnect_on_both_meta_places(
    deps: hooks.HooksDeps, store: db.Store, table: FakeTable
) -> None:
    _account(store, "facebook", PAGE)
    _account(store, "instagram", "1789")
    body = _signed_request({"algorithm": "HMAC-SHA256", "user_id": FB_USER})
    out = hooks.handle(_post_event("facebook", body, {"Content-Type": "application/x-www-form-urlencoded"}), deps)
    assert out["statusCode"] == 200
    for place in ("facebook", "instagram"):
        account = _get(store, f"ACCOUNT#{place}")
        assert (account["status"], account["reason"]) == ("needs_reconnect", "token_dead")
        assert account["appRemovedAt"] == "2026-11-15T12:00:00.000Z"
        assert account["accountId"]  # every other field is kept
    assert sorted(_hook(table, "facebook")["handled"]) == ["account_revoked:facebook", "account_revoked:instagram"]


def test_meta_deauthorize_by_another_user_changes_nothing(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "facebook", PAGE)
    body = _signed_request({"algorithm": "HMAC-SHA256", "user_id": "someone-else"})
    hooks.handle(_post_event("facebook", body, {}), deps)
    assert _get(store, "ACCOUNT#facebook")["status"] == "connected"


def test_tiktok_authorization_removed(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "tiktok", OPEN_ID)
    body = json.dumps({"event": "authorization.removed", "user_openid": OPEN_ID, "content": '{"reason":1}'})
    out = hooks.handle(_post_event("tiktok", body, _tiktok_headers(body.encode(), int(NOW.timestamp()))), deps)
    assert out["statusCode"] == 200
    assert _get(store, "ACCOUNT#tiktok")["status"] == "needs_reconnect"


def test_tiktok_no_longer_public_marks_the_post(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "tiktok", OPEN_ID)
    _post(store, "T1", "tiktok", "v_pub_1")
    content = json.dumps({"publish_id": "v_pub_1", "post_id": "7300"})
    body = json.dumps(
        {"event": "post.publish.no_longer_publicaly_available", "user_openid": OPEN_ID, "content": content}
    )
    hooks.handle(_post_event("tiktok", body, _tiktok_headers(body.encode(), int(NOW.timestamp()))), deps)
    assert _get(store, "POST#T1")["removedAt"]
    assert _get(store, "ACCOUNT#tiktok")["status"] == "connected"


def test_tiktok_event_for_another_user_changes_nothing(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "tiktok", OPEN_ID)
    body = json.dumps({"event": "authorization.removed", "user_openid": "someone-else", "content": "{}"})
    hooks.handle(_post_event("tiktok", body, _tiktok_headers(body.encode(), int(NOW.timestamp()))), deps)
    assert _get(store, "ACCOUNT#tiktok")["status"] == "connected"


def test_x_tweet_delete_and_revoke(deps: hooks.HooksDeps, store: db.Store) -> None:
    _account(store, "x", X_USER)
    _post(store, "X1", "x", "17001")
    _post(store, "X2", "x", "17002")
    body = json.dumps({"for_user_id": X_USER, "tweet_delete_events": [{"status": {"id": "17001", "user_id": X_USER}}]})
    hooks.handle(_post_event("x", body, _x_headers(body.encode())), deps)
    assert _get(store, "POST#X1")["removedAt"]
    assert "removedAt" not in _get(store, "POST#X2")
    revoke = json.dumps({"user_event": {"revoke": {"source": {"user_id": X_USER}, "target": {"app_id": "1"}}}})
    hooks.handle(_post_event("x", revoke, _x_headers(revoke.encode())), deps)
    assert _get(store, "ACCOUNT#x")["status"] == "needs_reconnect"


def test_revoke_leaves_a_not_connected_account_alone(store: db.Store) -> None:
    _account(store, "x", X_USER, status="not_connected")
    assert hooks_process.revoke(store, USER, "x", NOW) is False
    assert _get(store, "ACCOUNT#x")["status"] == "not_connected"
    assert hooks_process.revoke(store, USER, "tiktok", NOW) is False  # no Account at all: nothing is created
    assert store.get(db.user_pk(USER), "ACCOUNT#tiktok") is None


def test_no_owner_in_the_keys_changes_nothing(deps: hooks.HooksDeps, store: db.Store, sm: FakeSecretsManager) -> None:
    sm.values[f"{PREFIX}tiktok/app"] = json.dumps({"clientId": "k", "clientSecret": TIKTOK_SECRET})
    deps.secrets = Secrets(sm, PREFIX)
    _account(store, "tiktok", OPEN_ID)
    body = json.dumps({"event": "authorization.removed", "user_openid": OPEN_ID})
    hooks.handle(_post_event("tiktok", body, _tiktok_headers(body.encode(), int(NOW.timestamp()))), deps)
    assert _get(store, "ACCOUNT#tiktok")["status"] == "connected"


def test_process_never_raises(store: db.Store) -> None:
    class Boom:
        def name(self, platform: str, kind: str) -> str:
            raise RuntimeError("boom")

    assert hooks_process.process("x", {}, b"{}", store=store, secrets=Boom(), now=NOW) == ["error"]


def test_removed_at_is_public_on_the_post() -> None:
    from clipfactory_api import posts

    assert "removedAt" in posts.POST_FIELDS
