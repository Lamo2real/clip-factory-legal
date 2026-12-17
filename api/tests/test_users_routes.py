"""The owner's People routes (docs/CONTRACTS.md §109): add, list, rename, limit, pause, resend, delete."""

from __future__ import annotations

import json

import pytest

from clipfactory_api import db, tenant
from clipfactory_api.app import App
from conftest import OTHER, USER, Call, Clock
from people_support import FakeCognito, FakePeopleLambda, people

SAM = {"name": "Sam", "email": "Sam@Example.com", "jobLimit": 5}


@pytest.fixture
def cognito(app: App) -> FakeCognito:
    deps, fake, _lam = people(USER)
    app.people = deps
    return fake


@pytest.fixture
def lam(app: App) -> FakePeopleLambda:
    assert app.people is not None
    return app.people.lambda_client  # type: ignore[no-any-return]


@pytest.fixture
def sam(call: Call, app: App, cognito: FakeCognito) -> str:
    status, body = call("POST", "/v1/users", SAM)
    assert status == 201, body
    return str(body["user"]["id"])


def test_add_makes_a_cognito_user_and_a_profile(call: Call, app: App, cognito: FakeCognito) -> None:
    status, body = call("POST", "/v1/users", SAM)
    assert status == 201
    user = body["user"]
    assert (user["name"], user["email"], user["status"], user["jobLimit"]) == ("Sam", "sam@example.com", "invited", 5)
    create = dict(cognito.calls)["admin_create_user"]
    assert create["DesiredDeliveryMediums"] == ["EMAIL"]
    attrs = {a["Name"]: a["Value"] for a in create["UserAttributes"]}
    assert attrs == {"email": "sam@example.com", "email_verified": "true", "name": "Sam"}
    password = create["TemporaryPassword"]
    assert len(password) >= 12
    assert not set(password) & set("0Oo1lI")  # no look-alikes
    assert any(c.isupper() for c in password)
    assert any(c.islower() for c in password)
    assert any(c.isdigit() for c in password)
    profile = app.store.get(db.user_pk(user["id"]), tenant.PROFILE_SK)
    assert profile is not None
    assert (profile["role"], profile["status"], profile["jobLimit"], profile["createdBy"]) == (
        "member",
        "active",
        5,
        USER,
    )
    assert profile["features"] == {"stories": False}
    stored = json.dumps(app.store._table.all(), default=str)  # type: ignore[attr-defined]
    assert "sam@example.com" not in stored  # no email or name copy in the table
    assert "Sam" not in stored


def test_add_uses_the_default_limit(call: Call, cognito: FakeCognito) -> None:
    _, body = call("POST", "/v1/users", {"name": "Kim", "email": "kim@example.com"})
    assert body["user"]["jobLimit"] == 20


@pytest.mark.parametrize(
    "payload",
    [
        {"name": "", "email": "a@example.com"},
        {"name": "A", "email": "not-an-email"},
        {"name": "A", "email": "a@example.com", "jobLimit": -1},
        {"name": "A", "email": "a@example.com", "jobLimit": "many"},
        {"name": "A" * 61, "email": "a@example.com"},
        {"name": "A", "email": "a@example.com", "role": "owner"},
    ],
)
def test_add_checks_its_input(call: Call, cognito: FakeCognito, payload: dict[str, object]) -> None:
    status, body = call("POST", "/v1/users", payload)
    assert status == 400, body
    assert cognito.names() == []


def test_a_known_email_is_a_conflict_and_gives_the_email_back(call: Call, app: App, cognito: FakeCognito) -> None:
    assert call("POST", "/v1/users", SAM)[0] == 201
    status, body = call("POST", "/v1/users", SAM)
    assert (status, body["error"]["code"]) == (409, "email_taken")
    assert call("GET", "/v1/users")[1]["invitesLeftToday"] == 19


def test_the_daily_email_cap(call: Call, app: App, cognito: FakeCognito) -> None:
    assert app.people is not None
    app.people.daily_invites = 2
    for n in range(2):
        assert call("POST", "/v1/users", {"name": "P", "email": f"p{n}@example.com"})[0] == 201
    status, body = call("POST", "/v1/users", {"name": "P", "email": "p9@example.com"})
    assert (status, body["error"]["code"]) == (429, "daily_email_limit")
    assert [n for n in cognito.names() if n == "admin_create_user"] == ["admin_create_user"] * 2


def test_a_failed_profile_removes_the_cognito_user(
    call: Call, app: App, cognito: FakeCognito, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_a: object, **_k: object) -> None:
        raise RuntimeError("table down")

    monkeypatch.setattr(app.store, "put", boom)
    assert call("POST", "/v1/users", SAM)[0] == 500
    assert len(cognito.users) == 1  # only the owner is left


def test_list_merges_cognito_profile_and_usage(call: Call, app: App, cognito: FakeCognito, sam: str) -> None:
    tenant.charge_job(app.store, tenant.resolve(app.store, sam, app.clock()), app.clock())
    status, body = call("GET", "/v1/users")
    assert status == 200
    assert body["defaultJobLimit"] == 20
    first, second = body["users"]
    assert (first["id"], first["role"], first["jobLimit"], first["status"]) == (USER, "owner", None, "active")
    assert (second["name"], second["status"], second["jobLimit"], second["jobsThisMonth"]) == ("Sam", "invited", 5, 1)


def test_rename_and_limit(call: Call, cognito: FakeCognito, sam: str) -> None:
    status, body = call("PATCH", f"/v1/users/{sam}", {"name": "Samuel", "jobLimit": 40})
    assert status == 200
    assert (body["user"]["name"], body["user"]["jobLimit"]) == ("Samuel", 40)


def test_pause_blocks_at_once_and_resume_restores(call: Call, app: App, cognito: FakeCognito, sam: str) -> None:
    assert call("GET", "/v1/me", sub=sam)[0] == 200
    status, body = call("PATCH", f"/v1/users/{sam}", {"enabled": False})
    assert (status, body["user"]["status"]) == (200, "paused")
    assert {"admin_disable_user", "admin_user_global_sign_out"} <= set(cognito.names())
    status, body = call("GET", "/v1/me", sub=sam)
    assert (status, body["error"]["code"]) == (403, "paused")  # a token that is still valid is stopped
    status, body = call("PATCH", f"/v1/users/{sam}", {"enabled": True})
    assert body["user"]["status"] == "invited"
    assert call("GET", "/v1/me", sub=sam)[0] == 200


def test_resend_invite_sets_a_new_password_and_asks_cognito_to_resend(
    call: Call, cognito: FakeCognito, sam: str
) -> None:
    status, body = call("POST", f"/v1/users/{sam}/resend")
    assert (status, body) == (200, {"sent": True, "kind": "invite"})
    names = cognito.names()
    assert names.index("admin_set_user_password") < len(names) - 1
    last = cognito.calls[-1]
    assert last[0] == "admin_create_user"
    assert last[1]["MessageAction"] == "RESEND"
    assert dict(cognito.calls)["admin_set_user_password"]["Permanent"] is False


def test_resend_to_an_active_person_is_a_new_password(call: Call, cognito: FakeCognito, sam: str) -> None:
    cognito.users[sam]["UserStatus"] = "CONFIRMED"
    status, body = call("POST", f"/v1/users/{sam}/resend")
    assert (status, body["kind"]) == (200, "reset")
    assert "admin_user_global_sign_out" in cognito.names()


def test_resend_to_a_paused_person_asks_to_resume_first(call: Call, cognito: FakeCognito, sam: str) -> None:
    call("PATCH", f"/v1/users/{sam}", {"enabled": False})
    status, body = call("POST", f"/v1/users/{sam}/resend")
    assert (status, body["error"]["message"]) == (409, "Resume them first.")


def test_delete_needs_confirm_then_starts_the_purge(
    call: Call, app: App, cognito: FakeCognito, lam: FakePeopleLambda, sam: str
) -> None:
    assert call("DELETE", f"/v1/users/{sam}")[0] == 400
    status, body = call("DELETE", f"/v1/users/{sam}", {"confirm": True})
    assert (status, body["user"]["status"]) == (202, "deleting")
    assert sam not in cognito.users
    profile = app.store.get(db.user_pk(sam), tenant.PROFILE_SK)
    assert profile is not None
    assert profile["status"] == "deleting"
    (invoke,) = lam.calls
    assert invoke["InvocationType"] == "Event"
    assert invoke["FunctionName"] == "cf-prod-api"
    assert json.loads(invoke["Payload"]) == {"action": "purge_user", "userId": sam, "round": 1}
    # asking again (a retry) is fine
    assert call("DELETE", f"/v1/users/{sam}", {"confirm": True})[0] == 202


def test_the_owner_and_yourself_are_never_changed(call: Call, cognito: FakeCognito, sam: str) -> None:
    for method, path, body in (
        ("PATCH", f"/v1/users/{USER}", {"enabled": False}),
        ("DELETE", f"/v1/users/{USER}", {"confirm": True}),
        ("POST", f"/v1/users/{USER}/resend", None),
    ):
        assert call(method, path, body)[0] == 403, path
    status, _ = call("PATCH", f"/v1/users/{sam}", {"enabled": False})
    assert status == 200
    assert call("DELETE", f"/v1/users/{sam}", {"confirm": True}, sub=sam)[0] == 403  # paused anyway; and never self


def test_an_unknown_id_is_404(call: Call, cognito: FakeCognito) -> None:
    for path in ("/v1/users/not-a-uuid", "/v1/users/00000000-0000-4000-8000-0000000000ff"):
        assert call("PATCH", path, {"enabled": False})[0] == 404, path


def test_a_member_gets_403_owner_only_on_every_users_route(call: Call, cognito: FakeCognito, sam: str) -> None:
    for method, path, body in (
        ("GET", "/v1/users", None),
        ("POST", "/v1/users", SAM),
        ("PATCH", f"/v1/users/{sam}", {"name": "X"}),
        ("POST", f"/v1/users/{sam}/resend", None),
        ("DELETE", f"/v1/users/{sam}", {"confirm": True}),
    ):
        status, got = call(method, path, body, sub=OTHER)
        assert (status, got["error"]["code"]) == (403, "owner_only"), path


def test_off_without_a_pool(call: Call, app: App) -> None:
    app.people = None
    assert call("GET", "/v1/users")[0] == 503


def test_invites_left_follows_the_clock(call: Call, app: App, cognito: FakeCognito, clock: Clock) -> None:
    assert call("POST", "/v1/users", SAM)[0] == 201
    assert call("GET", "/v1/users")[1]["invitesLeftToday"] == 19
    from datetime import timedelta

    clock.now += timedelta(days=1)
    assert call("GET", "/v1/users")[1]["invitesLeftToday"] == 20
