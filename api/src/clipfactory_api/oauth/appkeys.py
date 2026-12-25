"""The one place a posting platform's developer-app keys are picked (docs/CONTRACTS.md §124, ADR-189).

Two apps can serve a person: ``shared`` (the owner's, ``{prefix}{platform}/app``) and ``own`` (a member's,
``{prefix}users/{userId}/{platform}/app``). A token is only ever used, refreshed, revoked and kept alive with the app
that issued it: ``appChoice`` and ``appClientId`` are stamped on a member's tokens through the single-use OAuth state
item (a token with no stamp, as all the owner's are, is from the owner's app). There is never a fallback from one app to the other.

``scope`` is ``tenant.secret_scope`` of the signed-in user (or of the consumed state item's user), never anything from
a request. Keys are read uncached: a replaced or deleted key must not linger in a warm container.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from . import OAuthEnv
from .providers import AppKeys, Linked

SHARED = "shared"
OWN = "own"
STAMPS = ("appChoice", "appClientId")


def choice_of(item: Mapping[str, Any] | None) -> str:
    """Which app a token, state item or Account belongs to."""
    return OWN if (item or {}).get("appChoice") == OWN else SHARED


def for_choice(env: OAuthEnv, platform: str, scope: str, choice: str) -> AppKeys | None:
    """The keys of one of the two apps. The owner (``scope == ""``) has no "own" app apart from the shared one."""
    if choice == OWN and not scope:
        return None
    name = env.secrets.name(platform, "app", scope if choice == OWN else None)
    return AppKeys.from_secret(env.secrets.read(name, fresh=True))


def for_token(env: OAuthEnv, platform: str, scope: str, token: Mapping[str, Any]) -> AppKeys | None:
    """The keys of the app that issued ``token``, or None when that app is gone or is now another one."""
    return issued(for_choice(env, platform, scope, choice_of(token)), token)


def issued(keys: AppKeys | None, token: Mapping[str, Any]) -> AppKeys | None:
    """``keys`` when they are still the app that issued ``token`` (a token from before the stamp names none)."""
    issued_to = token.get("appClientId")
    return None if keys is None or (issued_to and issued_to != keys.client_id) else keys


def stamp(linked: Linked, choice: str, client_id: str) -> None:
    """Marks a freshly exchanged token (or the Meta ``pending`` secret) with its app."""
    marks = {"appChoice": choice, "appClientId": client_id}
    if linked.token:
        linked.token.update(marks)
    if linked.pending is not None:
        linked.pending.update(marks)
