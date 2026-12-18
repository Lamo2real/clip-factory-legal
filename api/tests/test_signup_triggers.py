"""Self sign-up's Cognito triggers and the self-heal route (docs/CONTRACTS.md §112)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from clipfactory_api import db, maillist, tenant
from clipfactory_api.app import App
from clipfactory_api.signup import config as cfg_mod
from clipfactory_api.signup import consent, join, triggers
from conftest import OTHER, USER, Call

SUB = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
EMAIL = "new.person@example.com"
GOOD = {"consent": "yes", "version": consent.CONSENT_VERSION, "textHash": consent.CONSENT_HASH}


def _pre(meta: dict[str, str] | None = None, email: str = EMAIL, source: str = "PreSignUp_SignUp") -> dict[str, object]:
    return {
        "triggerSource": source,
        "request": {"userAttributes": {"email": email}, "clientMetadata": meta},
        "response": {},
    }


def _post(sub: str = SUB, email: str = EMAIL, source: str = "PostConfirmation_ConfirmSignUp") -> dict[str, object]:
    return {"triggerSource": source, "request": {"userAttributes": {"sub": sub, "email": email, "name": "New"}}}


@pytest.fixture(autouse=True)
def _wire(monkeypatch: pytest.MonkeyPatch, store: db.Store) -> None:
    monkeypatch.setattr(triggers, "_store", store)


def _open(store: db.Store, cap: int = 20, job_limit: int | None = None) -> None:
    cfg_mod.write(store, open_=True, daily_cap=cap, job_limit=job_limit)


def _refusal(event: dict[str, object]) -> str:
    with pytest.raises(Exception, match="SIGNUP_") as e:
        triggers.handler(event)
    return str(e.value)


def test_the_consent_words_match_the_golden_file() -> None:
    golden = json.loads((Path(__file__).resolve().parents[2] / "config" / "signup-consent.json").read_text())
    assert golden["version"] == consent.CONSENT_VERSION
    assert golden["parts"] == consent.PARTS
    assert golden["text"] == consent.CONSENT_TEXT
    assert golden["sha256"] == consent.CONSENT_HASH


def test_sign_ups_ship_closed(store: db.Store) -> None:
    assert cfg_mod.read(store)["open"] is False
    assert _refusal(_pre(GOOD)) == "SIGNUP_CLOSED"
    assert store.get(tenant.OWNER_PK, cfg_mod.counter_sk(datetime.now(UTC))) is None  # a refusal counts nothing


@pytest.mark.parametrize(
    "meta",
    [
        None,
        {},
        {**GOOD, "consent": "no"},
        {**GOOD, "version": "old"},
        {**GOOD, "textHash": "0" * 64},
        {"consent": "yes"},
    ],
)
def test_no_consent_no_sign_up(store: db.Store, meta: dict[str, str] | None) -> None:
    _open(store)
    assert _refusal(_pre(meta)) == "SIGNUP_NO_CONSENT"
    assert store.get(join.email_key(EMAIL), join.PENDING_SK) is None


def test_a_good_sign_up_stores_the_pending_proof_and_does_not_confirm(store: db.Store) -> None:
    _open(store)
    event = _pre(GOOD, email="New.Person@Example.com")
    out = triggers.handler(event)
    assert out is event
    assert "autoConfirmUser" not in out["response"]  # the emailed code is still required
    pending = store.get(join.email_key(EMAIL), join.PENDING_SK)
    assert pending is not None
    assert pending["consent"]["text"] == consent.CONSENT_TEXT
    assert pending["consent"]["version"] == consent.CONSENT_VERSION
    assert "ttl" in pending
    assert EMAIL not in json.dumps(pending)  # keyed by a hash, never holds the email


def test_the_daily_cap_counts_attempts_and_says_full(store: db.Store) -> None:
    _open(store, cap=2)
    triggers.handler(_pre(GOOD, email="a@example.com"))
    triggers.handler(_pre(GOOD, email="a@example.com"))  # the same person again still costs an email
    assert _refusal(_pre(GOOD, email="b@example.com")) == "SIGNUP_FULL"
    today = datetime.now(UTC)
    assert cfg_mod.status(store, today) == {"open": True, "full": True}
    assert cfg_mod.status(store, today + timedelta(days=1)) == {"open": True, "full": False}  # a new UTC day


def test_the_owners_add_person_passes_untouched(store: db.Store) -> None:
    event = _pre(None, source="PreSignUp_AdminCreateUser")
    assert triggers.handler(event) is event  # closed, no consent, still fine


def test_an_outside_identity_provider_is_refused(store: db.Store) -> None:
    _open(store)
    assert _refusal(_pre(GOOD, source="PreSignUp_ExternalProvider")) == "SIGNUP_CLOSED"


def test_any_failure_refuses_the_sign_up(monkeypatch: pytest.MonkeyPatch, store: db.Store) -> None:
    _open(store)
    monkeypatch.setattr(join, "pending_item", lambda *_a: (_ for _ in ()).throw(RuntimeError("boom")))
    assert _refusal(_pre(GOOD)) == "SIGNUP_ERROR"


def test_confirmation_makes_the_member_with_proof(store: db.Store) -> None:
    _open(store, job_limit=5)
    triggers.handler(_pre(GOOD))
    triggers.handler(_post())
    profile = store.get(db.user_pk(SUB), tenant.PROFILE_SK)
    assert profile is not None
    assert (profile["role"], profile["status"], profile["jobLimit"]) == ("member", "active", 5)
    assert (profile["source"], profile["createdBy"], profile["listState"]) == ("signup", "signup", "subscribed")
    assert profile["consent"]["text"] == consent.CONSENT_TEXT
    assert profile["features"] == {"stories": False}
    row = maillist.row_of(store, SUB)
    assert row is not None
    assert (row["email"], row["state"], row["version"]) == (EMAIL, "subscribed", consent.CONSENT_VERSION)
    assert store.get(join.email_key(EMAIL), join.PENDING_SK) is None  # used up


def test_confirmation_twice_changes_nothing(store: db.Store) -> None:
    triggers.handler(_pre(GOOD, source="PreSignUp_AdminCreateUser"))
    _open(store)
    triggers.handler(_pre(GOOD))
    triggers.handler(_post())
    first = store.get(db.user_pk(SUB), tenant.PROFILE_SK)
    triggers.handler(_post())
    assert store.get(db.user_pk(SUB), tenant.PROFILE_SK) == first


def test_a_forgot_password_confirmation_is_ignored(store: db.Store) -> None:
    _open(store)
    triggers.handler(_pre(GOOD))
    triggers.handler(_post(source="PostConfirmation_ConfirmForgotPassword"))
    assert store.get(db.user_pk(SUB), tenant.PROFILE_SK) is None


def test_confirmation_never_fails_cognito(store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    _open(store)
    triggers.handler(_pre(GOOD))
    monkeypatch.setattr(join, "create_member", lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("boom")))
    event = _post()
    assert triggers.handler(event) is event


# --- the signed-in self-heal ------------------------------------------------------------------------------------


def test_self_heal_makes_the_profile_from_the_pending_proof(
    call: Call, app: App, store: db.Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    _open(store)
    triggers.handler(_pre(GOOD))
    app.email_lookup = lambda _sub, _token: EMAIL
    status, body = call("POST", "/v1/me/join", {}, sub=SUB)
    assert (status, body) == (201, {"joined": True})
    assert tenant.get_profile(store, SUB, fresh=True)["listState"] == "subscribed"  # type: ignore[index]
    status, body = call("POST", "/v1/me/join", {}, sub=SUB)
    assert (status, body) == (200, {"joined": True})  # again: nothing new


def test_self_heal_without_stored_proof_needs_the_words_again(call: Call, app: App, store: db.Store) -> None:
    app.email_lookup = lambda _sub, _token: EMAIL
    status, body = call("POST", "/v1/me/join", {}, sub=SUB)
    assert (status, body["error"]["code"]) == (409, "consent_missing")
    assert body["error"]["current"]["textHash"] == consent.CONSENT_HASH
    agreed = {"version": consent.CONSENT_VERSION, "textHash": consent.CONSENT_HASH}
    status, body = call("POST", "/v1/me/join", agreed, sub=SUB)
    assert (status, body["error"]["code"]) == (403, "no_access")  # closed: no new people
    _open(store)
    status, _ = call("POST", "/v1/me/join", agreed, sub=SUB)
    assert status == 201


def test_a_person_with_no_profile_cannot_use_anything_else(call: Call) -> None:
    status, body = call("GET", "/v1/jobs", sub=SUB)
    assert (status, body["error"]["code"]) == (403, "no_access")


def test_the_owner_and_members_are_not_made_again(call: Call, app: App) -> None:
    assert call("POST", "/v1/me/join", {}, sub=OTHER)[0] == 200
    assert call("POST", "/v1/me/join", {}, sub=USER)[0] == 200  # the owner has no profile: nothing to make


def test_a_cap_of_zero_lets_nobody_in(store: db.Store) -> None:
    _open(store, cap=0)
    with pytest.raises(Exception, match="SIGNUP_FULL"):
        triggers.handler(_pre(GOOD))


def test_the_cap_has_a_ceiling_under_cognitos_own_email_limit() -> None:
    assert cfg_mod.MAX_DAILY_CAP <= 40


def test_an_unverified_email_is_never_looked_up() -> None:
    from clipfactory_api.app import _cognito_lookups

    class Fake:
        def __init__(self, verified: str) -> None:
            self.verified = verified

        def get_user(self, AccessToken: str) -> dict[str, object]:
            attrs = [{"Name": "email", "Value": "x@example.com"}, {"Name": "email_verified", "Value": self.verified}]
            return {"UserAttributes": attrs}

    assert _cognito_lookups(Fake("false"))[0]("s1", "t") is None
    assert _cognito_lookups(Fake("true"))[0]("s2", "t") == "x@example.com"
