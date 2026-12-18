"""The owner's email list: the unsubscribe token and pages, the pause, "Join the list again", the People columns, and
what a delete keeps (docs/CONTRACTS.md §112)."""

from __future__ import annotations

import pytest

from clipfactory_api import db, maillist, tenant
from clipfactory_api.app import App
from clipfactory_api.mail import token
from clipfactory_api.signup import consent, join
from conftest import NOW, USER, Call, Clock
from mail_support import KEYS, mail_deps
from people_support import people

SUB = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee"
EMAIL = "pat@example.com"
AGREED = {"version": consent.CONSENT_VERSION, "textHash": consent.CONSENT_HASH}


@pytest.fixture
def member(app: App) -> str:
    app.mail = mail_deps()
    join.create_member(
        app.store, SUB, email=EMAIL, name="Pat", now=NOW, proof=consent.proof("2026-11-15T12:00:00.000Z", "signup")
    )
    app.email_lookup = lambda _sub, _token: EMAIL
    app.name_lookup = lambda _sub, _token: "Pat"
    return SUB


def _link(sub: str) -> str:
    return token.make(sub, KEYS)


# --- the token --------------------------------------------------------------------------------------------------


def test_a_token_names_only_its_person() -> None:
    tok = _link(SUB)
    assert token.verify(tok, KEYS) == SUB
    assert "@" not in tok
    assert token.verify(tok, {"v1": b"x" * 32}) is None  # another key


@pytest.mark.parametrize("bad", ["", "v1", "v1..", "v2.abc.def", "x" * 500, "v1.%%%.%%%", "v1.QUJD.QUJD", "{{token}}"])
def test_a_bad_token_is_nobody(bad: str) -> None:
    assert token.verify(bad, KEYS) is None


def test_a_token_for_one_person_does_not_open_another() -> None:
    first, second = _link(SUB).split("."), _link("someone-else-entirely").split(".")
    assert token.verify(".".join([first[0], second[1], first[2]]), KEYS) is None  # their id, our mac
    assert token.verify(".".join([first[0], first[1], second[2]]), KEYS) is None


def test_an_old_key_keeps_working_during_a_rotation() -> None:
    old = token.make(SUB, KEYS)
    both = {"v1": KEYS["v1"], "v2": b"n" * 32}
    assert token.verify(old, both) == SUB
    assert token.verify(token.make(SUB, both, "v2"), both) == SUB


# --- the public unsubscribe routes --------------------------------------------------------------------------------


def test_a_get_only_reads_it_never_unsubscribes(call: Call, app: App, member: str) -> None:
    status, body = call("GET", f"/v1/unsub/{_link(member)}", sub=None)
    assert (status, body) == (200, {"valid": True, "state": "subscribed"})
    assert tenant.get_profile(app.store, member, fresh=True).get("listState") == "subscribed"  # type: ignore[union-attr]


def test_a_bad_link_is_a_kind_nothing(call: Call, app: App, member: str) -> None:
    assert call("GET", "/v1/unsub/v1.nope.nope", sub=None)[1] == {"valid": False, "state": "none"}
    status, body = call("POST", "/v1/unsub/v1.nope.nope", sub=None)
    assert (status, body["error"]["code"]) == (400, "bad_link")


def test_the_one_tap_post_unsubscribes_at_once_and_the_form_body_is_ignored(call: Call, app: App, member: str) -> None:
    status, body = call(
        "POST", f"/v1/unsub/{_link(member)}", sub=None, raw="List-Unsubscribe=One-Click"
    )  # RFC 8058: a form body, no JSON
    assert (status, body) == (200, {"valid": True, "state": "left"})
    profile = tenant.get_profile(app.store, member, fresh=True)
    assert profile is not None
    assert (profile["listState"], profile["status"]) == ("unsubscribed", "active")  # paused by the list, not disabled
    row = maillist.row_of(app.store, member)
    assert row is not None
    assert row["state"] == "unsubscribed"
    assert row["unsubAt"]
    assert maillist.subscribers(app.store) == []
    assert call("GET", f"/v1/unsub/{_link(member)}", sub=None)[1]["state"] == "left"
    assert call("POST", f"/v1/unsub/{_link(member)}", sub=None)[0] == 200  # again: fine


def test_the_owners_own_test_link_changes_nothing(call: Call, app: App, member: str) -> None:
    assert call("GET", f"/v1/unsub/{_link(USER)}", sub=None)[1] == {"valid": True, "state": "test"}
    assert call("POST", f"/v1/unsub/{_link(USER)}", sub=None)[1]["state"] == "test"


def test_the_unsubscribe_routes_are_off_without_the_key(call: Call, app: App) -> None:
    app.mail = None
    assert call("GET", "/v1/unsub/v1.a.b", sub=None)[0] == 503


# --- the pause and "Join the list again" ----------------------------------------------------------------------------


def test_leaving_pauses_everything_but_keeps_the_data(call: Call, app: App, member: str) -> None:
    assert call("GET", "/v1/jobs", sub=member)[0] == 200
    app.store.put({"pk": db.user_pk(member), "sk": "SETTINGS", "type": "settings", "keep": "me"})
    call("POST", f"/v1/unsub/{_link(member)}", sub=None)
    status, body = call("GET", "/v1/jobs", sub=member)
    assert (status, body["error"]["code"]) == (403, "list_paused")
    assert call("GET", "/v1/me", sub=member)[1]["error"]["code"] == "list_paused"
    assert app.store.get(db.user_pk(member), "SETTINGS") is not None
    who = tenant.member_of(app.store, member)
    assert who is not None
    assert who.status == tenant.STATUS_PAUSED


def test_a_person_who_left_can_still_see_the_join_screen(call: Call, app: App, member: str) -> None:
    call("POST", f"/v1/unsub/{_link(member)}", sub=None)
    status, body = call("GET", "/v1/me/list", sub=member)
    assert status == 200
    assert body["state"] == "left"
    assert body["current"]["parts"]["checkbox"] == "Yes, send me emails"
    assert body["consent"]["version"] == consent.CONSENT_VERSION


def test_join_the_list_again_records_new_proof_and_resumes(call: Call, app: App, member: str, clock: Clock) -> None:
    call("POST", f"/v1/unsub/{_link(member)}", sub=None)
    status, _ = call("POST", "/v1/me/list/join", {"version": "old", "textHash": "x"}, sub=member)
    assert status == 409  # the words must be the ones shown today
    status, body = call("POST", "/v1/me/list/join", AGREED, sub=member)
    assert (status, body) == (200, {"state": "subscribed"})
    assert call("GET", "/v1/jobs", sub=member)[0] == 200
    profile = tenant.get_profile(app.store, member, fresh=True)
    assert profile is not None
    assert profile["consent"]["source"] == "rejoin"
    assert len(profile["consentHistory"]) == 1
    assert profile["consentHistory"][0]["source"] == "signup"
    row = maillist.row_of(app.store, member)
    assert row is not None
    assert row["state"] == "subscribed"
    assert [r["userId"] for r in maillist.subscribers(app.store)] == [member]


def test_the_owner_cannot_resume_a_person_who_left_the_list(call: Call, app: App, member: str) -> None:
    deps, cognito, _lam = people(USER)
    app.people = deps
    cognito.users[member] = cognito._make(member, EMAIL, "Pat", "CONFIRMED")
    call("POST", f"/v1/unsub/{_link(member)}", sub=None)
    status, body = call("PATCH", f"/v1/users/{member}", {"enabled": True})
    assert (status, body["error"]["code"]) == (409, "conflict")
    assert "join again themselves" in body["error"]["message"]
    assert "admin_enable_user" not in cognito.names()


# --- the owner's People ----------------------------------------------------------------------------------------


def test_people_show_the_list_state_and_a_summary(call: Call, app: App, member: str) -> None:
    deps, cognito, _lam = people(USER)
    app.people = deps
    cognito.users[member] = cognito._make(member, EMAIL, "Pat", "CONFIRMED")
    assert call("POST", "/v1/users", {"name": "Sam", "email": "sam@example.com"})[0] == 201
    gone = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee"
    cognito.users[gone] = cognito._make(gone, "gone@example.com", "Gone", "CONFIRMED")
    join.create_member(
        app.store,
        gone,
        email="gone@example.com",
        name="Gone",
        now=NOW,
        proof=consent.proof("2026-11-15T12:00:00.000Z", "signup"),
    )
    maillist.leave(app.store, gone, NOW)
    out = call("GET", "/v1/users")[1]
    by_email = {u["email"]: u for u in out["users"]}
    assert by_email[EMAIL]["list"] == "subscribed"
    assert by_email[EMAIL]["source"] == "signup"
    assert by_email[EMAIL]["consentVersion"] == consent.CONSENT_VERSION
    assert by_email[EMAIL]["consentAt"]
    assert by_email["sam@example.com"]["list"] == "none"
    assert by_email["sam@example.com"]["source"] == "invited"
    assert by_email["gone@example.com"]["list"] == "left"
    assert by_email["owner@example.test"]["list"] == "none"
    assert out["summary"] == {"total": 3, "subscribed": 1, "left": 1, "invited": 1}


# --- deleting a person -----------------------------------------------------------------------------------------


def test_a_delete_keeps_only_the_proof_and_drops_the_email(app: App, member: str, clock: Clock) -> None:
    from clipfactory_api import users

    maillist.leave(app.store, member, NOW)
    deps, cognito, _lam = people(USER)
    app.people = deps
    cognito.users[member] = cognito._make(member, EMAIL, "Pat", "CONFIRMED")
    assert users.purge_user(app, member) is True
    assert maillist.row_of(app.store, member) is None
    assert app.store.get(db.user_pk(member), tenant.PROFILE_SK) is None
    kept = app.store.get(tenant.OWNER_PK, f"CONSENTLOG#{member}")
    assert kept is not None
    assert kept["version"] == consent.CONSENT_VERSION
    assert kept["textHash"] == consent.CONSENT_HASH
    assert kept["unsubAt"]
    assert kept["deletedAt"]
    assert EMAIL not in str(kept)
    assert "Pat" not in str(kept)
    assert users.purge_user(app, member) is True  # a resumed purge keeps the first record
    assert app.store.get(tenant.OWNER_PK, f"CONSENTLOG#{member}") == kept
