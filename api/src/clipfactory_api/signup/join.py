"""Turning a confirmed sign-up into a member (docs/CONTRACTS.md §111): the pending consent becomes the person's profile
and their row on the list, in one all-or-nothing write. Safe to run twice (the Cognito trigger retries, and the
signed-in ``POST /v1/me/join`` repeats it as a self-heal)."""

from __future__ import annotations

import hashlib
from datetime import datetime
from typing import Any

from .. import db, maillist, tenant
from ..clock import iso
from ..log import log
from . import config as cfg_mod
from . import consent as consent_mod

PENDING_SK = "PENDING"
PENDING_DAYS = 30  # a person may take a while to find the code


def email_key(email: str) -> str:
    """The pending item's key: a hash of the lower-cased email, so the item never holds one."""
    return "SIGNUP#" + hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:32]


def pending_item(email: str, now: datetime) -> db.Item:
    return {
        "pk": email_key(email),
        "sk": PENDING_SK,
        "type": "signup",
        "consent": consent_mod.proof(iso(now), "signup"),
        "ttl": maillist.ttl_in(now, PENDING_DAYS),
    }


def read_pending(store: db.Store, email: str) -> dict[str, Any] | None:
    item = store.get(email_key(email), PENDING_SK)
    proof = (item or {}).get("consent")
    return dict(proof) if isinstance(proof, dict) and proof.get("text") and proof.get("at") else None


def create_member(
    store: db.Store, sub: str, *, email: str, name: str, now: datetime, proof: dict[str, Any], source: str = "signup"
) -> db.Item:
    """The profile (with the consent proof), the list row, and the pending item gone. A second call finds the profile
    there already and changes nothing."""
    existing = tenant.get_profile(store, sub, fresh=True)
    if existing is not None:
        return existing
    limit = cfg_mod.read(store)["jobLimit"]
    profile = tenant.new_profile(sub, created_by=source, now=iso(now), job_limit=limit)
    profile.update(
        {
            "source": source,
            "listState": tenant.LIST_SUBSCRIBED,
            "listChangedAt": proof["at"],
            "consent": proof,
        }
    )
    row = maillist.new_row(sub, email=email, name=name, consent=proof)
    try:
        store.transact(
            puts=[profile, row],
            deletes=[db.delete_request(email_key(email), PENDING_SK)]
            if store.get(email_key(email), PENDING_SK)
            else [],
        )
    except db.ConditionFailed:
        log("info", "signup.member_exists", userId=sub)
    tenant.forget(store, sub)
    return tenant.get_profile(store, sub, fresh=True) or profile
