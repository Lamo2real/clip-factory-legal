"""Many people, one owner (docs/CONTRACTS.md §109, ADR-176).

The owner adds people; every person is their own tenant, keyed by their Cognito ``sub``. The data layer was always
per user (``USER#{sub}``), so a tenant needs only three small things, all added, none renamed:

* ``TENANT / OWNER {userId}``: who the owner is. Terraform seeds it from the owner's Cognito user (no email in the
  repo). The owner stays on the original keys: no data moves, no secret is renamed.
* ``USER#{sub} / PROFILE``: a member's role, status, monthly job limit and feature flags. Name and email stay in
  Cognito only. The owner has no PROFILE.
* ``USER#{sub} / USAGE#{yyyy-mm} {jobs}``: the jobs a person started this month (the owner's money pays for them).

``resolve`` runs in ``http.dispatch`` for every signed-in route, so a paused or deleted person is stopped on
everything at once. ``secret_scope`` says whose token secret to use (``""`` = the owner's original names).
"""

from __future__ import annotations

import os
import re
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from . import db
from .errors import ApiError
from .log import log

OWNER_PK = "TENANT"
OWNER_SK = "OWNER"
PROFILE_SK = "PROFILE"
DEFAULT_JOB_LIMIT = 20
MAX_JOB_LIMIT = 1000
CACHE_SECONDS = 5.0  # short: a pause or delete is seen by every warm container within this many seconds
OWNER_CACHE_SECONDS = 600.0
LAST_SEEN_EVERY_S = 3600
ACTIVITY_MONTHS = 24  # §126: how many months of "opened the app" day marks a person keeps

ROLE_OWNER = "owner"
ROLE_MEMBER = "member"
STATUS_ACTIVE = "active"
STATUS_PAUSED = "paused"
STATUS_DELETING = "deleting"

# §112: the owner's email list. ``PROFILE.listState`` is absent for people the owner added (nobody asked them), and
# ``subscribed`` or ``unsubscribed`` for people who signed up themselves. Unsubscribed pauses the app (never deletes).
LIST_SUBSCRIBED = "subscribed"
LIST_UNSUBSCRIBED = "unsubscribed"

# What a member may use. Clips Funded is the owner's only (§109); the flag is kept, off, so it can be offered later.
MEMBER_FEATURES: dict[str, bool] = {"stories": False}
OWNER_FEATURES: dict[str, bool] = {
    "stories": True,
    "money": True,
    "contentRewards": True,
    "follows": True,
    "developerKeys": True,
}

_USER_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")


@dataclass(frozen=True)
class Tenant:
    user_id: str
    role: str = ROLE_OWNER
    status: str = STATUS_ACTIVE
    job_limit: int | None = None  # None: no limit (the owner)
    features: dict[str, bool] = field(default_factory=dict)

    @property
    def is_owner(self) -> bool:
        return self.role == ROLE_OWNER

    def can(self, feature: str) -> bool:
        return bool(self.features.get(feature))


def default_job_limit() -> int:
    try:
        value = int(os.environ.get("DEFAULT_MEMBER_JOB_LIMIT", "") or DEFAULT_JOB_LIMIT)
    except ValueError:
        return DEFAULT_JOB_LIMIT
    return min(max(value, 0), MAX_JOB_LIMIT)


def is_user_id(value: str) -> bool:
    return bool(_USER_ID.match(value))


# --- keys ------------------------------------------------------------------------------------------------------------


def usage_sk(month: str) -> str:
    return f"USAGE#{month}"


def month_of(now: datetime) -> str:
    return now.strftime("%Y-%m")


def next_reset(now: datetime) -> str:
    """When a person's jobs come back: the first of next month, as ``yyyy-mm-01`` (§110)."""
    year, month = (now.year + 1, 1) if now.month == 12 else (now.year, now.month + 1)
    return f"{year:04d}-{month:02d}-01"


def reset_words(now: datetime) -> str:
    """``1 Jan``: the same day for the sentence a member reads."""
    year, month = (now.year + 1, 1) if now.month == 12 else (now.year, now.month + 1)
    return f"1 {datetime(year, month, 1).strftime('%b')}"


def acct_pk() -> str:
    return "ACCTOWNER"


def acct_sk(platform: str, account_id: str) -> str:
    return f"{platform}#{account_id}"


# --- the owner and each person ---------------------------------------------------------------------------------------


def _cached(store: db.Store, key: str, ttl: float) -> Any | None:
    hit = store.tenant_cache.get(key)
    if hit and time.monotonic() - hit[0] < ttl:
        return hit[1]
    return None


def _remember(store: db.Store, key: str, value: Any) -> None:
    if len(store.tenant_cache) > 500:
        store.tenant_cache.clear()
    store.tenant_cache[key] = (time.monotonic(), value)


def forget(store: db.Store, user_id: str) -> None:
    store.tenant_cache.pop(f"profile:{user_id}", None)


def owner_id(store: db.Store) -> str | None:
    """The owner's user id (the ``TENANT/OWNER`` pointer), or None until Terraform has written it."""
    hit = _cached(store, "owner", OWNER_CACHE_SECONDS)
    if hit:
        return str(hit)
    item = store.get(OWNER_PK, OWNER_SK)
    found = str(item["userId"]) if item and item.get("userId") else None
    if found:
        _remember(store, "owner", found)
    return found


def get_profile(store: db.Store, user_id: str, *, fresh: bool = False) -> db.Item | None:
    key = f"profile:{user_id}"
    if not fresh:
        hit = _cached(store, key, CACHE_SECONDS)
        if hit is not None:
            return hit or None
    item = store.get(db.user_pk(user_id), PROFILE_SK)
    if item is not None and str(item.get("status") or STATUS_ACTIVE) == STATUS_ACTIVE:
        _remember(store, key, item)  # a paused or deleting person is never cached: the next call reads it fresh
    return item


def new_profile(user_id: str, *, created_by: str, now: str, job_limit: int) -> db.Item:
    return {
        "pk": db.user_pk(user_id),
        "sk": PROFILE_SK,
        "type": "profile",
        "userId": user_id,
        "role": ROLE_MEMBER,
        "status": STATUS_ACTIVE,
        "jobLimit": job_limit,
        "features": dict(MEMBER_FEATURES),
        "createdAt": now,
        "createdBy": created_by,
    }


def blocked(profile: db.Item | None) -> str | None:
    """Why a person may not use the app right now: ``deleting``, ``paused`` (the owner paused them), ``list_paused``
    (they left the email list, §112) or None. No profile is not "blocked" here: that is ``no_access``."""
    if profile is None:
        return None
    status = str(profile.get("status") or STATUS_ACTIVE)
    if status == STATUS_DELETING:
        return "deleting"
    if status != STATUS_ACTIVE:
        return "paused"
    if profile.get("listState") == LIST_UNSUBSCRIBED:
        return "list_paused"
    return None


def resolve(store: db.Store, user_id: str, now: datetime, *, allow_left: bool = False) -> Tenant:
    """Who is calling. Raises 503 ``setup_pending`` (no owner pointer yet), 403 ``no_access`` (not added by the owner
    and never signed up), 403 ``paused`` (paused or being deleted) or 403 ``list_paused`` (left the email list, §112;
    ``allow_left`` lets the few routes that offer "Join the list again" through)."""
    owner = owner_id(store)
    if owner is None:
        raise ApiError(503, "setup_pending", "Clip Factory is still being set up. Try again in a minute.")
    if user_id == owner:
        return Tenant(user_id, ROLE_OWNER, STATUS_ACTIVE, None, dict(OWNER_FEATURES))
    profile = get_profile(store, user_id)
    if profile is None:
        raise ApiError(403, "no_access", "This email has not been invited yet. Open the link in your invite email.")
    status = str(profile.get("status") or STATUS_ACTIVE)
    if status != STATUS_ACTIVE:
        raise ApiError(403, "paused", "Your account is paused for now.")
    if blocked(profile) == "list_paused" and not allow_left:
        raise ApiError(
            403,
            "list_paused",
            "Clip Factory is paused for you because you left the email list. Join the list again to use it.",
        )
    limit = profile.get("jobLimit")
    features = {**MEMBER_FEATURES, **{k: bool(v) for k, v in (profile.get("features") or {}).items()}}
    tenant = Tenant(
        user_id,
        ROLE_MEMBER,
        status,
        limit if isinstance(limit, int) and not isinstance(limit, bool) else default_job_limit(),
        features,
    )
    _touch(store, profile, now)
    return tenant


def member_of(store: db.Store, user_id: str) -> Tenant | None:
    """For work that runs with no request (the daily learn run): the person as a member with their job limit, or None
    for the owner (never limited) and for anyone with no profile. A paused or deleting person comes back as paused."""
    owner = owner_id(store)
    if owner is None or user_id == owner:
        return None
    profile = get_profile(store, user_id, fresh=True)
    if profile is None:
        return None
    limit = profile.get("jobLimit")
    paused_by_list = profile.get("listState") == LIST_UNSUBSCRIBED  # §112: left the email list: no work for them either
    return Tenant(
        user_id,
        ROLE_MEMBER,
        STATUS_PAUSED if paused_by_list else str(profile.get("status") or STATUS_ACTIVE),
        limit if isinstance(limit, int) and not isinstance(limit, bool) else default_job_limit(),
        dict(MEMBER_FEATURES),
    )


def resolve_owner_only(store: db.Store, user_id: str) -> Tenant:
    """For an app that is the owner's alone (Clips Funded): the owner passes, anyone else gets 403 ``owner_only``
    without a read of their own items (that Lambda's table grant holds only the owner pointer)."""
    owner = owner_id(store)
    if owner is None:
        raise ApiError(503, "setup_pending", "Clip Factory is still being set up. Try again in a minute.")
    if user_id != owner:
        raise ApiError(403, "owner_only", "Only the owner can use this.")
    return Tenant(user_id, ROLE_OWNER, STATUS_ACTIVE, None, dict(OWNER_FEATURES))


def _touch(store: db.Store, profile: db.Item, now: datetime) -> None:
    """``lastSeenAt``, at most once an hour, and the day in ``activity`` (§126: ``{"2026-12": bits}``, bit 0 is the 1st),
    in the same update; a new date is written at once. No page, IP or device. Best effort: never fails a request."""
    from .clock import iso, parse

    last = parse(profile.get("lastSeenAt"))
    marks = dict(profile.get("activity") or {})
    month, bit = month_of(now), 1 << (now.day - 1)
    new_day = not int(marks.get(month) or 0) & bit
    if not new_day and last is not None and (now - last).total_seconds() < LAST_SEEN_EVERY_S:
        return
    fields: dict[str, Any] = {"lastSeenAt": iso(now)}
    if new_day:
        marks[month] = int(marks.get(month) or 0) | bit
        from .people_numbers import shift

        oldest = shift(month, -ACTIVITY_MONTHS)  # by date, not by count: someone who seldom opens it keeps no old days
        fields["activity"] = {m: marks[m] for m in sorted(marks) if m > oldest}
    try:
        updated = store.update(str(profile["pk"]), PROFILE_SK, fields)
        _remember(store, f"profile:{profile['userId']}", updated)
    except Exception as e:
        log("warning", "tenant.last_seen_failed", error=type(e).__name__)


def secret_scope(store: db.Store, user_id: str) -> str:
    """``""`` for the owner (the original secret names) and the user id for everyone else (§109). With no owner pointer
    yet it is ``""``: only the owner exists before the pointer does, and a member can never be added without it."""
    owner = owner_id(store)
    return "" if owner is None or user_id == owner else user_id


def require_owner(tenant: Tenant | None) -> None:
    if tenant is None or not tenant.is_owner:
        raise ApiError(403, "owner_only", "Only the owner can do this.")


# --- jobs a person may start (the owner's money) ------------------------------------------------------------------


def jobs_used(store: db.Store, user_id: str, now: datetime) -> int:
    item = store.get(db.user_pk(user_id), usage_sk(month_of(now)))
    value = item.get("jobs") if item else 0
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0


def charge_job(store: db.Store, tenant: Tenant, now: datetime) -> None:
    """Counts one job start this month. A member over the limit gets 429 ``job_limit`` and nothing is counted. The
    owner is never blocked (their use is still counted, for the screen)."""
    pk, sk = db.user_pk(tenant.user_id), usage_sk(month_of(now))
    values: dict[str, Any] = {":one": 1, ":t": "usage"}
    update = "SET #t = :t ADD #j :one"
    condition: str | None = None
    if tenant.job_limit is not None:
        values[":limit"] = tenant.job_limit
        condition = "attribute_not_exists(#j) OR #j < :limit"
    try:
        if tenant.job_limit is not None and tenant.job_limit <= 0:
            raise db.ConditionFailed  # a limit of 0 means none at all, even before the first one is counted
        store.update_expr(pk, sk, update, condition=condition, names={"#t": "type", "#j": "jobs"}, values=values)
    except db.ConditionFailed as e:
        used = jobs_used(store, tenant.user_id, now)
        limit = tenant.job_limit or 0
        message = (
            "Jobs are switched off for your account."
            if limit <= 0
            else f"You've used all {limit} jobs for this month. They come back on {reset_words(now)}."
        )
        raise ApiError(
            429, "job_limit", message, extra={"used": used, "limit": limit, "resetsAt": next_reset(now)}
        ) from e


def refund_job(store: db.Store, tenant: Tenant, now: datetime) -> None:
    """Gives one back when a job could not be started after it was counted. Best effort."""
    try:
        store.update_expr(
            db.user_pk(tenant.user_id),
            usage_sk(month_of(now)),
            "ADD #j :minus",
            condition="attribute_exists(#j) AND #j > :zero",
            names={"#j": "jobs"},
            values={":minus": -1, ":zero": 0},
        )
    except db.ConditionFailed:
        return


# --- which person owns which platform account (§109, the per-user "same account" check) --------------------------------


def claim_account(store: db.Store, user_id: str, platform: str, account_id: str) -> bool:
    """Writes ``ACCTOWNER {platform}#{accountId} -> userId`` when it is free or already this person's. False when
    someone else holds it: one platform account belongs to one person."""
    if not account_id:
        return True
    item = {
        "pk": acct_pk(),
        "sk": acct_sk(platform, account_id),
        "type": "acctowner",
        "userId": user_id,
        "platform": platform,
    }
    try:
        store.put_when(item, "attribute_not_exists(pk) OR #u = :u", names={"#u": "userId"}, values={":u": user_id})
    except db.ConditionFailed:
        return False
    return True


def account_holder(store: db.Store, platform: str, account_id: str) -> str | None:
    if not account_id:
        return None
    item = store.get(acct_pk(), acct_sk(platform, account_id))
    return str(item["userId"]) if item and item.get("userId") else None


def release_account(store: db.Store, user_id: str, platform: str, account_id: str) -> None:
    """Frees the account when this person held it (a disconnect, or the person was deleted)."""
    if not account_id:
        return
    store.delete_if(acct_pk(), acct_sk(platform, account_id), {"userId": [user_id]})
