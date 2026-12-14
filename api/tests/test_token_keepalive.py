"""The daily token keep-alive (docs/CONTRACTS.md §83): refreshed, skipped and failed tokens with a fake clock.
Offline: fake Secrets Manager, fake table, fake platform HTTP; no AWS, no real platform."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from clipfactory_api import autopost, daily, db, s3
from clipfactory_api.clock import iso
from clipfactory_api.oauth import OAuthEnv, setup
from clipfactory_api.oauth.secrets import Secrets
from clipfactory_api.oauth.tokens import KEEPALIVE_EVERY, SecretsTokenProvider
from conftest import APP_URL, HOOKS_URL, USER
from fakes import FakeHttp, FakeS3, FakeSecretsManager, FakeTable
from test_oauth_state_formats import GOOD

PREFIX = "cf-prod/platforms/"
START = datetime(2026, 12, 14, 5, 0, tzinfo=UTC)


class Clock:
    """A fake clock the test moves forward."""

    def __init__(self, at: datetime) -> None:
        self.at = at

    def __call__(self) -> datetime:
        return self.at


@pytest.fixture
def clock() -> Clock:
    return Clock(START)


@pytest.fixture
def sm() -> FakeSecretsManager:
    return FakeSecretsManager({})


@pytest.fixture
def web() -> FakeHttp:
    return FakeHttp()


@pytest.fixture
def provider(store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock) -> SecretsTokenProvider:
    env = OAuthEnv(
        secrets=Secrets(sm), app_url=APP_URL, hooks_url=HOOKS_URL, state_key=lambda: b"k", http=web, clock=clock
    )
    return SecretsTokenProvider(store, env, sleep=lambda _s: None)


def connect(
    store: db.Store,
    sm: FakeSecretsManager,
    platform: str,
    *,
    connected: datetime,
    token: dict[str, Any] | None = None,
    status: str = "connected",
) -> dict[str, Any]:
    sm.values[f"{PREFIX}{platform}/app"] = json.dumps(GOOD[platform])
    base = {"accessToken": "OLD", "expiresAt": iso(connected + timedelta(hours=1)), "refreshToken": "R1"}
    sm.values[f"{PREFIX}{platform}/token"] = json.dumps({**base, **(token or {})})
    return setup.put_account(store, USER, platform, status, now=connected, fields={"connectedAt": iso(connected)})


def answer(platform: str) -> tuple[int, dict[str, Any]]:
    body: dict[str, Any] = {"access_token": "NEW", "expires_in": 3600}
    if platform in ("tiktok", "x"):
        body["refresh_token"] = "R2"
    if platform == "tiktok":
        body["refresh_expires_in"] = 31_536_000
    return 200, body


def stored(sm: FakeSecretsManager, platform: str) -> dict[str, Any]:
    return dict(sm.json(f"{PREFIX}{platform}/token"))


def account(table: FakeTable, platform: str) -> dict[str, Any]:
    found = table.raw(db.user_pk(USER), f"ACCOUNT#{platform}")
    assert found is not None
    return found


# --- SecretsTokenProvider.keep_alive -----------------------------------------------------------------------------


@pytest.mark.parametrize("platform", ["youtube", "tiktok", "x"])
def test_a_token_unused_for_30_days_is_refreshed_and_dated(
    provider: SecretsTokenProvider,
    store: db.Store,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
    platform: str,
) -> None:
    acct = connect(store, sm, platform, connected=START)
    clock.at = START + KEEPALIVE_EVERY
    web.answers.append(answer(platform))
    assert provider.keep_alive(platform, acct) == "refreshed"
    assert len(web.calls) == 1
    token = stored(sm, platform)
    assert token["accessToken"] == "NEW"
    assert token["refreshedAt"] == iso(clock.at)
    assert token["refreshToken"] == ("R1" if platform == "youtube" else "R2")


@pytest.mark.parametrize("platform", ["youtube", "tiktok", "x"])
def test_a_token_used_recently_is_skipped_without_a_call(
    provider: SecretsTokenProvider,
    store: db.Store,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
    platform: str,
) -> None:
    acct = connect(store, sm, platform, connected=START - timedelta(days=200))
    sm.values[f"{PREFIX}{platform}/token"] = json.dumps(
        {**stored(sm, platform), "refreshedAt": iso(START - timedelta(days=29))}
    )
    assert provider.keep_alive(platform, acct) == "fresh"
    assert web.calls == []


def test_a_fresh_connection_waits_30_days_from_connected_at(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock
) -> None:
    acct = connect(store, sm, "youtube", connected=START)
    for day in range(1, 30):
        clock.at = START + timedelta(days=day)
        assert provider.keep_alive("youtube", acct) == "fresh"
    assert web.calls == []


def test_one_refresh_a_month_at_most(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock
) -> None:
    """A daily run for a year of no posting: ~12 refreshes, never one a day (X's calls stay far under its cap)."""
    acct = connect(store, sm, "x", connected=START)
    for day in range(1, 366):
        clock.at = START + timedelta(days=day)
        web.answers.append(answer("x"))
        provider.keep_alive("x", acct)
    assert 11 <= len(web.calls) <= 13


def test_a_tiktok_refresh_token_ending_soon_is_refreshed(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock
) -> None:
    ends = iso(START + timedelta(days=20))
    acct = connect(
        store,
        sm,
        "tiktok",
        connected=START - timedelta(days=5),
        token={"refreshExpiresAt": ends, "refreshedAt": iso(START)},
    )
    web.answers.append(answer("tiktok"))
    assert provider.keep_alive("tiktok", acct) == "refreshed"
    assert stored(sm, "tiktok")["refreshExpiresAt"] == iso(START + timedelta(seconds=31_536_000))


def test_a_refused_refresh_marks_the_account_and_keeps_the_secret(
    provider: SecretsTokenProvider,
    store: db.Store,
    table: FakeTable,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
) -> None:
    acct = connect(store, sm, "youtube", connected=START - timedelta(days=40))
    web.answers.append((400, {"error": "invalid_grant"}))
    assert provider.keep_alive("youtube", acct) == "dead"
    saved = account(table, "youtube")
    assert (saved["status"], saved["reason"]) == ("needs_reconnect", "token_dead")
    assert f"{PREFIX}youtube/token" in sm.values  # never deleted
    assert stored(sm, "youtube")["refreshToken"] == "R1"


def test_a_busy_platform_is_a_failure_for_today_only(
    provider: SecretsTokenProvider,
    store: db.Store,
    table: FakeTable,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
) -> None:
    acct = connect(store, sm, "tiktok", connected=START - timedelta(days=40))
    web.answers.append((503, {}))
    assert provider.keep_alive("tiktok", acct) == "failed"
    assert account(table, "tiktok")["status"] == "connected"
    assert "refreshLeaseUntil" not in account(table, "tiktok")
    assert stored(sm, "tiktok")["refreshToken"] == "R1"
    clock.at += timedelta(days=1)
    web.answers.append(answer("tiktok"))
    assert provider.keep_alive("tiktok", acct) == "refreshed"


def test_a_refresh_by_someone_else_under_the_lease_is_used(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock
) -> None:
    """A post refreshed the rotating token just before the keep-alive got the lease: no second refresh."""
    acct = connect(store, sm, "x", connected=START - timedelta(days=40))
    store.update(db.user_pk(USER), "ACCOUNT#x", {"refreshLeaseUntil": iso(START + timedelta(seconds=20))})

    def other_refresher_finishes(_s: float) -> None:
        sm.values[f"{PREFIX}x/token"] = json.dumps(
            {"accessToken": "THEIRS", "refreshToken": "R2", "refreshedAt": iso(START)}
        )

    provider.sleep = other_refresher_finishes
    assert provider.keep_alive("x", acct) == "refreshed"
    assert web.calls == []


@pytest.mark.parametrize("status", ["needs_reconnect", "choose_account", "not_connected"])
def test_an_account_not_connected_is_left_alone(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, status: str
) -> None:
    acct = connect(store, sm, "youtube", connected=START - timedelta(days=90), status=status)
    assert provider.keep_alive("youtube", acct) == "not_connected"
    assert web.calls == []


@pytest.mark.parametrize("platform", ["instagram", "facebook"])
def test_page_tokens_never_refresh(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, platform: str
) -> None:
    acct = connect(store, sm, platform, connected=START - timedelta(days=90))
    assert provider.keep_alive(platform, acct) == "not_connected"
    assert web.calls == []


# --- the daily run ----------------------------------------------------------------------------------------------


def daily_deps(store: db.Store, provider: SecretsTokenProvider | None, clock: Clock) -> daily.DailyDeps:
    return daily.DailyDeps(
        store=store,
        bedrock=None,
        model_id="m",
        media=s3.Media(FakeS3(), "cf-prod-media-123"),
        clock=clock,
        builtins=lambda: [],
        tokens=provider,
    )


def test_the_daily_run_keeps_an_idle_owner_alive_and_lists_them(
    provider: SecretsTokenProvider,
    store: db.Store,
    table: FakeTable,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
) -> None:
    """No post for months (the poll index is empty): the owner is found on the auto-post list and kept on TOKENOWNERS."""
    autopost.register_owner(store, USER, iso(START - timedelta(days=200)))
    for platform in ("youtube", "tiktok", "x"):
        connect(store, sm, platform, connected=START - timedelta(days=60))
        web.answers.append(answer(platform))
    out = daily.run(daily_deps(store, provider, clock))
    assert out["tokens"] == {"tiktok": "refreshed", "x": "refreshed", "youtube": "refreshed"}
    assert len(web.calls) == 3
    assert table.raw(db.TOKENOWNERS_PK, db.user_pk(USER)) is not None
    # The next day nothing is due: no call at all.
    clock.at += timedelta(days=1)
    out = daily.run(daily_deps(store, provider, clock))
    assert out["tokens"] == {"tiktok": "fresh", "x": "fresh", "youtube": "fresh"}
    assert len(web.calls) == 3


def test_the_daily_run_finds_the_owner_on_tokenowners_alone(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, web: FakeHttp, clock: Clock
) -> None:
    store.put({"pk": db.TOKENOWNERS_PK, "sk": db.user_pk(USER), "type": "tokenowner", "userId": USER})
    connect(store, sm, "youtube", connected=START - timedelta(days=31))
    web.answers.append(answer("youtube"))
    assert daily.run(daily_deps(store, provider, clock))["tokens"] == {"youtube": "refreshed"}


def test_one_failed_platform_never_stops_the_others(
    provider: SecretsTokenProvider,
    store: db.Store,
    table: FakeTable,
    sm: FakeSecretsManager,
    web: FakeHttp,
    clock: Clock,
) -> None:
    autopost.register_owner(store, USER, iso(START))
    connect(store, sm, "tiktok", connected=START - timedelta(days=60))
    connect(store, sm, "x", connected=START - timedelta(days=60))
    connect(store, sm, "youtube", connected=START - timedelta(days=60))
    web.answers.extend([(400, {"error": "invalid_grant"}), (503, {}), answer("youtube")])  # tiktok, x, youtube
    out = daily.run(daily_deps(store, provider, clock))
    assert out["tokens"] == {"tiktok": "dead", "x": "failed", "youtube": "refreshed"}
    assert account(table, "tiktok")["status"] == "needs_reconnect"
    assert account(table, "x")["status"] == "connected"
    assert all(f"{PREFIX}{p}/token" in sm.values for p in ("tiktok", "x", "youtube"))


def test_an_error_in_the_keep_alive_never_stops_the_lessons(
    provider: SecretsTokenProvider, store: db.Store, sm: FakeSecretsManager, clock: Clock
) -> None:
    autopost.register_owner(store, USER, iso(START))
    connect(store, sm, "youtube", connected=START - timedelta(days=60))

    def boom(*_a: Any, **_k: Any) -> Any:
        raise RuntimeError("secrets manager is down")

    provider.env.secrets.read = boom  # type: ignore[method-assign]
    out = daily.run(daily_deps(store, provider, clock))
    assert out["tokens"] == {"youtube": "failed"}
    assert out["action"] == "daily"


def test_without_secrets_nothing_is_refreshed(store: db.Store, sm: FakeSecretsManager, clock: Clock) -> None:
    autopost.register_owner(store, USER, iso(START))
    connect(store, sm, "youtube", connected=START - timedelta(days=60))
    assert daily.run(daily_deps(store, None, clock))["tokens"] == {}
