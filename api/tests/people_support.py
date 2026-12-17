"""A fake Cognito user pool for the People tests (docs/CONTRACTS.md §107)."""

from __future__ import annotations

import itertools
from datetime import UTC, datetime
from typing import Any

from clipfactory_api import tenant
from clipfactory_api.users import PeopleDeps
from fakes import client_error

POOL = "eu-north-1_TESTPOOL"
FUNCTION = "cf-prod-api"


class FakeCognito:
    """``cognito-idp``: the admin calls the People screen uses, with Cognito's own states and errors."""

    def __init__(self, owner_sub: str, owner_email: str = "owner@example.test") -> None:
        self.users: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self._ids = itertools.count(1)
        self.users[owner_sub] = self._make(owner_sub, owner_email, "Owner", "CONFIRMED")

    @staticmethod
    def _make(sub: str, email: str, name: str, status: str) -> dict[str, Any]:
        return {
            "Username": sub,
            "Enabled": True,
            "UserStatus": status,
            "UserCreateDate": datetime(2026, 11, 1, tzinfo=UTC),
            "Attributes": [
                {"Name": "sub", "Value": sub},
                {"Name": "email", "Value": email},
                {"Name": "name", "Value": name},
            ],
        }

    def _find(self, username: str) -> dict[str, Any]:
        for sub, user in self.users.items():
            email = next(a["Value"] for a in user["Attributes"] if a["Name"] == "email")
            if username in {sub, email}:
                return user
        raise client_error("UserNotFoundException", 400)

    def _sub(self, user: dict[str, Any]) -> str:
        return str(user["Username"])

    def admin_create_user(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_create_user", kw))
        if kw.get("MessageAction") == "RESEND":
            user = self._find(kw["Username"])
            if user["UserStatus"] != "FORCE_CHANGE_PASSWORD":
                raise client_error("UnsupportedUserStateException", 400)
            return {"User": user}
        attrs = {a["Name"]: a["Value"] for a in kw["UserAttributes"]}
        for existing in self.users.values():
            if any(a["Name"] == "email" and a["Value"] == attrs["email"] for a in existing["Attributes"]):
                raise client_error("UsernameExistsException", 400)
        sub = f"00000000-0000-4000-8000-{next(self._ids):012d}"
        user = self._make(sub, attrs["email"], attrs.get("name", ""), "FORCE_CHANGE_PASSWORD")
        self.users[sub] = user
        return {"User": user}

    def admin_get_user(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_get_user", kw))
        return dict(self._find(kw["Username"]))

    def list_users(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("list_users", kw))
        return {"Users": list(self.users.values())}

    def admin_update_user_attributes(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_update_user_attributes", kw))
        user = self._find(kw["Username"])
        for new in kw["UserAttributes"]:
            for attr in user["Attributes"]:
                if attr["Name"] == new["Name"]:
                    attr["Value"] = new["Value"]
        return {}

    def admin_disable_user(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_disable_user", kw))
        self._find(kw["Username"])["Enabled"] = False
        return {}

    def admin_enable_user(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_enable_user", kw))
        self._find(kw["Username"])["Enabled"] = True
        return {}

    def admin_user_global_sign_out(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_user_global_sign_out", kw))
        self._find(kw["Username"])
        return {}

    def admin_set_user_password(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_set_user_password", kw))
        user = self._find(kw["Username"])
        user["UserStatus"] = "CONFIRMED" if kw.get("Permanent") else "FORCE_CHANGE_PASSWORD"
        return {}

    def admin_delete_user(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(("admin_delete_user", kw))
        user = self._find(kw["Username"])
        del self.users[self._sub(user)]
        return {}

    def names(self) -> list[str]:
        return [n for n, _ in self.calls]


class FakePeopleLambda:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def invoke(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(kw)
        return {"StatusCode": 202}


def people(owner_sub: str) -> tuple[PeopleDeps, FakeCognito, FakePeopleLambda]:
    cognito = FakeCognito(owner_sub)
    lam = FakePeopleLambda()
    return PeopleDeps(cognito=cognito, pool_id=POOL, lambda_client=lam, function_name=FUNCTION), cognito, lam


def warm(store: Any, owner: str) -> None:
    """The owner pointer, in the store's short memory (tests that never write the TENANT item)."""
    import time

    store.tenant_cache["owner"] = (time.monotonic(), owner)


__all__ = ["FUNCTION", "POOL", "FakeCognito", "FakePeopleLambda", "people", "tenant", "warm"]
