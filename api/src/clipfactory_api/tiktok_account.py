"""The TikTok account a person's own Mac posts to (docs/CONTRACTS.md §110, ADR-177).

A member has no TikTok developer-app login (the app's review is the owner's, and until it passes TikTok keeps API posts
private), so their TikTok is their Mac: the helper logs in to **their** TikTok, reads the handle it is signed in as and
reports it here. The server then

* claims the handle for that person (``ACCTOWNER tiktok#{handle}``, §109): one TikTok account, one person; a handle the
  owner's own accounts hold, or another person holds, is refused with one plain sentence;
* keeps it on the person's helper item (``macAccount``), and for a member writes ``ACCOUNT#tiktok`` as connected with
  ``source: "mac"``, so Upload offers TikTok and the helper's target (``GET /v1/accounts``) is the member's own account;
* switches ``tiktokMac`` on for a member (the install is their consent; the owner's switch stays the owner's).

Nothing here posts. The owner's helper reports too (the same call): that claims Clip Factory's own handle (and each
Clips Funded lane's) for the owner, so no member can ever pin it.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from . import db, posts, settings, tenant
from .clock import iso
from .errors import ApiError
from .oauth import setup as platform_setup
from .tiktok_self import HELPER_SK

HANDLE = re.compile(r"^[A-Za-z0-9._]{2,30}$")
SOURCE_MAC = "mac"
TAKEN = "That TikTok account belongs to someone else. Log in to your own TikTok."
NOT_YOURS = "That is not your TikTok account. Log in to your own TikTok on this Mac."


def clean(raw: Any) -> str:
    """``@name`` → ``name`` (lower case); anything that is not a TikTok handle → ''."""
    name = str(raw or "").strip().lstrip("@")
    return name.lower() if HANDLE.match(name) else ""


def is_mac_account(item: dict[str, Any] | None) -> bool:
    return bool(item) and (item or {}).get("source") == SOURCE_MAC


def register(store: db.Store, user_id: str, handle: str, now: datetime) -> dict[str, Any]:
    """Records ``handle`` (clean, no @) as this person's Mac TikTok. Raises 409 ``account_taken`` when it is not
    theirs to take."""
    owner = tenant.owner_id(store)
    is_owner = owner is None or owner == user_id
    if not is_owner:
        theirs = platform_setup.account_item(store, str(owner), "tiktok") or {}
        if clean(theirs.get("handle")) == handle and theirs.get("status") != "not_connected":
            raise ApiError(409, "account_taken", NOT_YOURS)
        helper = store.get(db.user_pk(str(owner)), HELPER_SK) or {}
        if handle in {clean(h) for h in helper.get("macHandles") or []}:
            raise ApiError(409, "account_taken", NOT_YOURS)
    if not tenant.claim_account(store, user_id, "tiktok", handle):
        if not is_owner:
            raise ApiError(409, "account_taken", TAKEN)
        # The handle is only what a helper says it sees, so a member could have named the owner's (or a Clips Funded
        # lane's) handle first. The owner's own helper always wins it: otherwise that would stop the owner's posting.
        store.put(
            {
                "pk": tenant.acct_pk(),
                "sk": tenant.acct_sk("tiktok", handle),
                "type": "acctowner",
                "userId": user_id,
                "platform": "tiktok",
            }
        )
    pk = db.user_pk(user_id)
    current = store.get(pk, HELPER_SK) or {}
    old = clean((current.get("macAccount") or {}).get("handle")) if isinstance(current.get("macAccount"), dict) else ""
    if old and old != handle:
        tenant.release_account(store, user_id, "tiktok", old)
    stamp = iso(now)
    if is_owner:
        # The owner's helper lists every handle it posts to (Clip Factory's and each Clips Funded lane's): members
        # can never take one of them. A set, grown only.
        store.update_expr(
            pk,
            HELPER_SK,
            "SET #t = if_not_exists(#t, :t), #u = if_not_exists(#u, :u), #a = :a ADD #h :h",
            names={"#t": "type", "#u": "userId", "#a": "macAccount", "#h": "macHandles"},
            values={":t": "machelper", ":u": user_id, ":a": {"handle": f"@{handle}", "at": stamp}, ":h": {handle}},
        )
        return {"handle": f"@{handle}"}
    store.update_expr(
        pk,
        HELPER_SK,
        "SET #t = if_not_exists(#t, :t), #u = if_not_exists(#u, :u), #a = :a",
        names={"#t": "type", "#u": "userId", "#a": "macAccount"},
        values={":t": "machelper", ":u": user_id, ":a": {"handle": f"@{handle}", "at": stamp}},
    )
    existing = platform_setup.account_item(store, user_id, "tiktok") or {}
    if existing.get("status") == "connected" and not is_mac_account(existing):
        return {"handle": f"@{handle}"}  # an API connection already there is theirs; the Mac only adds its target
    platform_setup.put_account(
        store,
        user_id,
        "tiktok",
        "connected",
        now=now,
        fields={
            "handle": f"@{handle}",
            "name": f"@{handle}",
            "accountId": handle,
            "source": SOURCE_MAC,
            "connectedAt": existing.get("connectedAt") or stamp,
        },
    )
    current_settings = settings.load(store, user_id)
    if not (current_settings.get("tiktokMac") or {}).get("on"):
        settings.save(store, user_id, {**current_settings, "tiktokMac": {"on": True}}, stamp)
    return {"handle": f"@{handle}"}


def forget(store: db.Store, user_id: str) -> None:
    """Disconnect on a Mac-only TikTok: the helper's remembered handle goes too, so it does not connect again."""
    try:
        store.update_expr(
            db.user_pk(user_id), HELPER_SK, "REMOVE #a", condition="attribute_exists(pk)", names={"#a": "macAccount"}
        )
    except db.ConditionFailed:
        return


def connected_mac(store: db.Store, user_id: str) -> dict[str, Any] | None:
    found = posts.connected_account(store, user_id, "tiktok")
    return found if is_mac_account(found) else None
