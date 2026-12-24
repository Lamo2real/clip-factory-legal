"""The safety net for many people (docs/CONTRACTS.md §109): every route is classified, and no token or pending secret
can be named without saying whose it is."""

from __future__ import annotations

import re
from pathlib import Path

from clipfactory_api.routes import ROUTES

SRC = Path(__file__).resolve().parents[1] / "src" / "clipfactory_api"

# Owner only: the owner's developer app, money, Content Rewards, the People screen and Ask's search key.
OWNER_PREFIXES = (
    "/v1/users",
    "/v1/getpaid",
    "/v1/contentrewards",
    "/v1/money",
    "/v1/follows/keys",
    "/v1/help/search-key",
    "/v1/mail",
    "/v1/stats",
)
OWNER_EXACT = {
    ("PUT", "/v1/setup/{platform}/keys"),
    ("DELETE", "/v1/setup/{platform}/keys"),
    ("PATCH", "/v1/setup/{platform}"),
    ("POST", "/v1/setup/tiktok/verification-file"),
    ("DELETE", "/v1/setup/tiktok/verification-file/{filename}"),
    # §112: the owner's switch for self sign-up.
    ("GET", "/v1/signup/settings"),
    ("PUT", "/v1/signup/settings"),
}
# §112: no sign-in. Each has its own API Gateway route with no authorizer and a low throttle (modules/api).
PUBLIC = {
    ("GET", "/v1/health"),
    ("GET", "/v1/signup/status"),
    ("GET", "/v1/unsub/{token}"),
    ("POST", "/v1/unsub/{token}"),
}
# §112: signed in, but past one block of the person check, on purpose.
EXEMPT = {
    ("GET", "/v1/me/list"): "list",
    ("POST", "/v1/me/list/join"): "list",
    ("POST", "/v1/me/join"): "join",
}


def _path(pattern: str) -> str:
    return pattern.removeprefix("^").removesuffix("$")


def _template(route: object) -> str:
    """The route's path with ``{name}`` for each parameter (the table keeps only the compiled pattern)."""
    return re.sub(r"\(\?P<(\w+)>\[\^/\]\+\)", r"{\1}", _path(route.pattern.pattern))  # type: ignore[attr-defined]


def test_every_route_is_either_owner_only_or_a_member_route_and_on_purpose() -> None:
    wrong = []
    for r in ROUTES:
        path = _template(r)
        owner_by_rule = path.startswith(OWNER_PREFIXES) or (r.method, path) in OWNER_EXACT
        if (r.method, path) in PUBLIC:
            if not r.public:
                wrong.append(("should be public", r.method, path))
        elif r.owner != owner_by_rule:
            wrong.append(("owner flag", r.method, path, r.owner))
    assert wrong == []


def test_the_public_and_exempt_routes_are_exactly_the_listed_ones() -> None:
    assert {(r.method, _template(r)) for r in ROUTES if r.public} == PUBLIC
    assert {(r.method, _template(r)): r.exempt for r in ROUTES if r.exempt} == EXEMPT


def test_the_owner_only_set_is_not_empty_and_has_the_people_routes() -> None:
    owners = {(r.method, _template(r)) for r in ROUTES if r.owner}
    assert ("GET", "/v1/users") in owners
    assert ("POST", "/v1/getpaid/bank/key") in owners
    assert len(owners) > 40


def test_no_token_or_pending_secret_is_named_without_a_scope() -> None:
    """``Secrets.name`` raises for a token or pending secret with no scope; this finds the callers that would."""
    call = re.compile(r"\.name\(\s*[^,()]+,\s*\"(token|pending)\"\s*\)")
    offenders = []
    for path in SRC.rglob("*.py"):
        if "workspaces" in path.parts or path.name == "secrets.py":
            continue
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if call.search(line):
                offenders.append(f"{path.relative_to(SRC)}:{number}")
    assert offenders == []


def test_the_member_secret_path_is_inside_the_existing_iam_globs() -> None:
    """infra grants ``platforms/*``, ``*/token*`` and ``*/pending*`` (``*`` spans ``/`` in IAM), and nothing for app."""
    from clipfactory_api.oauth.secrets import Secrets

    secrets = Secrets(None)
    member = secrets.name("tiktok", "token", "abc-123")
    assert member.startswith("cf-prod/platforms/")
    assert member.endswith("/tiktok/token")
    assert "/app" not in member.removeprefix("cf-prod/platforms/")
