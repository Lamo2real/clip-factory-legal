"""The owner's email list (docs/CONTRACTS.md §112, ADR-179).

Two items per person who ticked the box, both written together and changed together:

* ``USER#{sub} / PROFILE``: ``listState`` (``subscribed`` or ``unsubscribed``), ``listChangedAt``, and ``consent``: the
  proof (time, the exact words shown, their version and hash, and how it was given), with the earlier proofs kept in
  ``consentHistory``. This one is read on every call (``tenant.resolve``), so leaving the list pauses the app at once.
* ``MAILLIST / P#{sub}``: a copy for sending and export: ``email``, ``name``, ``state`` (``subscribed``,
  ``unsubscribed``, ``bounced``, ``complained``), ``consentAt``, ``version``, ``unsubAt``. One Query on ``MAILLIST``
  lists everyone, with no scan and no index. The email lives here only for that; names and emails stay in Cognito
  otherwise.

Nothing is deleted when a person leaves: their clips and settings stay, and "Join the list again" turns them back on.
Deleting a person removes both items and leaves one small ``TENANT / CONSENTLOG#{sub}`` record (no email) as proof.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from . import db, tenant
from .clock import iso
from .log import log
from .signup import consent as consent_mod

MAILLIST_PK = "MAILLIST"
CONSENTLOG_PREFIX = "CONSENTLOG#"
HISTORY_KEEP = 20
STATE_SUBSCRIBED = "subscribed"
STATE_UNSUBSCRIBED = "unsubscribed"
STATE_BOUNCED = "bounced"
STATE_COMPLAINED = "complained"
TTL_DAYS_PENDING = 30


def sk_of(sub: str) -> str:
    return f"P#{sub}"


def row_of(store: db.Store, sub: str) -> db.Item | None:
    return store.get(MAILLIST_PK, sk_of(sub))


def new_row(sub: str, *, email: str, name: str, consent: dict[str, Any]) -> db.Item:
    return {
        "pk": MAILLIST_PK,
        "sk": sk_of(sub),
        "type": "maillist",
        "userId": sub,
        "email": email,
        "name": name,
        "state": STATE_SUBSCRIBED,
        "consentAt": consent["at"],
        "version": consent["version"],
    }


def subscribers(store: db.Store) -> list[db.Item]:
    """Everyone who may be sent a marketing email right now (state ``subscribed``)."""
    rows = store.query_all(MAILLIST_PK, "P#")
    return [r for r in rows if r.get("state") == STATE_SUBSCRIBED and r.get("email")]


def view(profile: db.Item | None) -> str:
    """The word the People screen and the Join screen use: ``subscribed``, ``left`` or ``none`` (never asked)."""
    state = (profile or {}).get("listState")
    if state == tenant.LIST_SUBSCRIBED:
        return "subscribed"
    if state == tenant.LIST_UNSUBSCRIBED:
        return "left"
    return "none"


def leave(store: db.Store, sub: str, now: datetime, *, state: str = STATE_UNSUBSCRIBED, why: str = "link") -> bool:
    """Takes a person off the list now and pauses their use. Idempotent. Returns False when there is nothing to change
    (no profile: never a member, so never on the list). ``state`` is ``complained`` for a spam report."""
    profile = tenant.get_profile(store, sub, fresh=True)
    if profile is None:
        return False
    stamp = iso(now)
    row = row_of(store, sub)
    updates = []
    if profile.get("listState") != tenant.LIST_UNSUBSCRIBED:
        updates.append(
            db.update_request(
                db.user_pk(sub),
                tenant.PROFILE_SK,
                {"listState": tenant.LIST_UNSUBSCRIBED, "listChangedAt": stamp, "listChangedBy": why},
            )
        )
    if row is not None and row.get("state") not in {STATE_UNSUBSCRIBED, STATE_COMPLAINED}:
        updates.append(db.update_request(MAILLIST_PK, sk_of(sub), {"state": state, "unsubAt": stamp}))
    if updates:
        store.transact(updates=updates)
        tenant.forget(store, sub)
        log("info", "maillist.left", userId=sub, why=why)
    return True


def join(store: db.Store, sub: str, *, email: str, name: str, now: datetime, source: str) -> db.Item:
    """Puts a person on the list with a fresh proof of the words shown today ("Join the list again", or a person with no
    proof yet). The earlier proof moves into ``consentHistory``. Returns the profile."""
    profile = tenant.get_profile(store, sub, fresh=True)
    if profile is None:
        raise LookupError("no profile")
    stamp = iso(now)
    fresh = consent_mod.proof(stamp, source)
    history = list(profile.get("consentHistory") or [])
    old = profile.get("consent")
    if isinstance(old, dict):
        history.append({k: old.get(k) for k in ("at", "version", "textHash", "source")})
    fields = {
        "listState": tenant.LIST_SUBSCRIBED,
        "listChangedAt": stamp,
        "listChangedBy": source,
        "consent": fresh,
        "consentHistory": history[-HISTORY_KEEP:],
    }
    updated = store.update(db.user_pk(sub), tenant.PROFILE_SK, fields)  # the profile first: it lifts the pause
    tenant.forget(store, sub)
    store.put(new_row(sub, email=email, name=name, consent=fresh))
    log("info", "maillist.joined", userId=sub, source=source)
    return updated


def consent_log_item(profile: db.Item, row: db.Item | None, now: datetime) -> db.Item | None:
    """What stays after a person is deleted: only that they agreed (when, which words, which version) and when they
    left and were removed. No email, no name. None for a person who never ticked (the owner added them)."""
    proof = profile.get("consent")
    if not isinstance(proof, dict):
        return None
    sub = str(profile["userId"])
    item: db.Item = {
        "pk": tenant.OWNER_PK,
        "sk": f"{CONSENTLOG_PREFIX}{sub}",
        "type": "consentlog",
        "userId": sub,
        "consentAt": proof.get("at"),
        "version": proof.get("version"),
        "textHash": proof.get("textHash"),
        "history": list(profile.get("consentHistory") or []),
        "deletedAt": iso(now),
    }
    if row and row.get("unsubAt"):
        item["unsubAt"] = row["unsubAt"]
    return item


def ttl_in(now: datetime, days: int) -> int:
    return int(now.timestamp()) + days * 86400
