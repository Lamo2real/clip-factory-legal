"""The owner's People: add, rename, limit, pause, resend and delete (docs/CONTRACTS.md §109, ADR-176).

Cognito holds each person's name, email and sign-in state; DynamoDB holds only ``PROFILE`` (role, status, monthly job
limit, feature flags) and ``USAGE#{month}``. There is no copy of a name or an email in the table.

* **Add**: ``AdminCreateUser`` with a generated temporary password; Cognito sends the invitation, rendered by the
  ``CustomMessage`` trigger (``invite_email``). The person opens the link in the email, which carries the password in
  the URL fragment, and chooses their own.
* **Pause**: the account is disabled, signed out everywhere, and ``PROFILE.status`` says ``paused`` (so an access
  token that is still valid for up to 15 minutes is stopped by the API within a few seconds, ``tenant.resolve``).
* **Delete**: ``status=deleting``, the Cognito user goes, then an async self-invoke runs the purge (all their items,
  files, vectors, secrets and registry rows). The purge is idempotent and resumes itself when it runs out of time.
"""

from __future__ import annotations

import contextlib
import re
import secrets as rng
import time
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any

from . import db, maillist, tenant
from .clock import iso
from .errors import ApiError, bad_request, conflict, not_found
from .log import log

if TYPE_CHECKING:
    from .app import App

DAILY_INVITES = 20  # Cognito's own sender allows about 50 emails a day for the whole pool: stay well under
MAX_NAME = 60
MAX_EMAIL = 254
PURGE_SECONDS = 22.0  # one run's budget inside the Lambda's 29 s; unfinished work re-invokes itself
PURGE_ROUNDS = 60
_EMAIL = re.compile(r"^[^@\s<>\"',;:()\[\]\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$")
_LOWER = "abcdefghijkmnpqrstuvwxyz"  # no l, o
_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"  # no I, O
_DIGITS = "23456789"  # no 0, 1
_ALL = _LOWER + _UPPER + _DIGITS

INVITES_PK = tenant.OWNER_PK


@dataclass
class PeopleDeps:
    """What the People screen needs. ``cognito`` is the cognito-idp client; ``lambda_client`` + ``function_name`` start
    the purge (this same function, async). Off (``None`` on ``App``) when ``USER_POOL_ID`` is not set."""

    cognito: Any
    pool_id: str
    lambda_client: Any
    function_name: str
    daily_invites: int = DAILY_INVITES


def people_from_env(reg: str, lambda_client: Any) -> PeopleDeps | None:
    import os

    import boto3

    pool = os.environ.get("USER_POOL_ID", "")
    if not pool:
        return None
    from .app import _short_config

    return PeopleDeps(
        cognito=boto3.client("cognito-idp", region_name=reg, config=_short_config()),
        pool_id=pool,
        lambda_client=lambda_client,
        function_name=os.environ.get("AWS_LAMBDA_FUNCTION_NAME", ""),
    )


def _deps(app: App) -> PeopleDeps:
    if app.people is None:
        raise ApiError(503, "unavailable", "Adding people is not switched on yet.")
    return app.people


def _code(e: Exception) -> str:
    response = getattr(e, "response", None) or {}
    return str(response.get("Error", {}).get("Code") or "")


# --- input -------------------------------------------------------------------------------------------------------------


def clean_name(value: Any) -> str:
    name = " ".join(str(value or "").split())
    if not name:
        raise bad_request("Type a name.", "name")
    if len(name) > MAX_NAME:
        raise bad_request("That name is too long.", "name")
    return name


def clean_email(value: Any) -> str:
    email = str(value or "").strip().lower()
    if not email:
        raise bad_request("Type an email.", "email")
    if len(email) > MAX_EMAIL or not _EMAIL.match(email):
        raise bad_request("That does not look like an email.", "email")
    return email


def clean_limit(value: Any, field: str = "jobLimit") -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= tenant.MAX_JOB_LIMIT:
        raise bad_request(f"Pick a number from 0 to {tenant.MAX_JOB_LIMIT}.", field)
    return value


def temp_password() -> str:
    """14 characters from an alphabet without look-alikes (no 0 O o 1 l I) and no symbols (it travels in a link):
    at least one upper, lower and number, so it meets the pool's rules."""
    chars = [rng.choice(_UPPER), rng.choice(_LOWER), rng.choice(_DIGITS)]
    chars += [rng.choice(_ALL) for _ in range(11)]
    rng.SystemRandom().shuffle(chars)
    return "".join(chars)


# --- reading -----------------------------------------------------------------------------------------------------------


def _attrs(user: dict[str, Any]) -> dict[str, str]:
    raw = user.get("Attributes") or user.get("UserAttributes") or []
    return {str(a.get("Name")): str(a.get("Value") or "") for a in raw}


def _status(cognito: dict[str, Any], profile: dict[str, Any] | None) -> str:
    if profile and profile.get("status") == tenant.STATUS_DELETING:
        return "deleting"
    if cognito.get("Enabled") is False or (profile and profile.get("status") == tenant.STATUS_PAUSED):
        return "paused"
    if cognito.get("UserStatus") == "FORCE_CHANGE_PASSWORD":
        return "invited"
    return "active"


def _public(
    cognito: dict[str, Any],
    profile: dict[str, Any] | None,
    usage: dict[str, Any] | None,
    owner: str,
    mail_row: dict[str, Any] | None = None,
) -> dict[str, Any]:
    attrs = _attrs(cognito)
    sub = attrs.get("sub", "")
    is_owner = sub == owner
    limit = None if is_owner else (profile or {}).get("jobLimit", tenant.default_job_limit())
    created = (profile or {}).get("createdAt") or _iso_date(cognito.get("UserCreateDate"))
    return {
        "id": sub,
        "name": attrs.get("name", ""),
        "email": attrs.get("email", ""),
        "role": tenant.ROLE_OWNER if is_owner else tenant.ROLE_MEMBER,
        "status": "active" if is_owner else _status(cognito, profile),
        "jobLimit": limit,
        "jobsThisMonth": int((usage or {}).get("jobs") or 0),
        "createdAt": created,
        "lastSeenAt": (profile or {}).get("lastSeenAt"),
        **_list_fields(profile, mail_row, is_owner),
    }


def _list_fields(profile: dict[str, Any] | None, mail_row: dict[str, Any] | None, is_owner: bool) -> dict[str, Any]:
    """§112: where a person stands on the owner's email list. ``list``: ``subscribed``, ``left`` or ``none`` (the owner
    added them and never asked); ``source``: ``signup`` or ``invited``; ``mailState``: the sending state when it is
    not simply subscribed (``bounced``, ``complained``)."""
    proof = (profile or {}).get("consent")
    return {
        "list": "none" if is_owner else maillist.view(profile),
        "source": "signup" if (profile or {}).get("source") == "signup" else "invited",
        "consentAt": proof.get("at") if isinstance(proof, dict) else None,
        "consentVersion": proof.get("version") if isinstance(proof, dict) else None,
        "mailState": (mail_row or {}).get("state"),
    }


def _iso_date(value: Any) -> str | None:
    return iso(value) if isinstance(value, datetime) else None


def invites_left(app: App) -> int:
    item = app.store.get(INVITES_PK, _invites_sk(app.clock()))
    used = int((item or {}).get("n") or 0)
    return max(0, _deps(app).daily_invites - used)


def _invites_sk(now: datetime) -> str:
    return f"INVITES#{now.strftime('%Y-%m-%d')}"


def list_people(app: App) -> dict[str, Any]:
    deps = _deps(app)
    owner = tenant.owner_id(app.store) or ""
    found: list[dict[str, Any]] = []
    token: str | None = None
    while True:
        kwargs: dict[str, Any] = {"UserPoolId": deps.pool_id, "Limit": 60}
        if token:
            kwargs["PaginationToken"] = token
        out = deps.cognito.list_users(**kwargs)
        found.extend(out.get("Users", []))
        token = out.get("PaginationToken")
        if not token:
            break
    month = tenant.usage_sk(tenant.month_of(app.clock()))
    ids = [_attrs(u).get("sub", "") for u in found]
    keys: list[tuple[str, str]] = []
    for sub in ids:
        if sub:
            keys += [
                (db.user_pk(sub), tenant.PROFILE_SK),
                (db.user_pk(sub), month),
                (maillist.MAILLIST_PK, maillist.sk_of(sub)),
            ]
    items = app.store.batch_get(keys) if keys else []
    profiles = {str(i["pk"]): i for i in items if i.get("sk") == tenant.PROFILE_SK}
    usage = {str(i["pk"]): i for i in items if i.get("sk") == month}
    rows = {str(i["sk"]): i for i in items if i.get("pk") == maillist.MAILLIST_PK}
    people = [
        _public(u, profiles.get(db.user_pk(sub)), usage.get(db.user_pk(sub)), owner, rows.get(maillist.sk_of(sub)))
        for u, sub in zip(found, ids, strict=True)
        if sub
    ]
    people.sort(key=lambda p: (p["role"] != tenant.ROLE_OWNER, str(p["createdAt"] or ""), p["name"].lower()))
    members = [p for p in people if p["role"] != tenant.ROLE_OWNER]
    summary = {
        "total": len(members),
        "subscribed": sum(1 for p in members if p["list"] == "subscribed"),
        "left": sum(1 for p in members if p["list"] == "left"),
        "invited": sum(1 for p in members if p["source"] == "invited"),
    }
    return {
        "users": people,
        "summary": summary,
        "defaultJobLimit": tenant.default_job_limit(),
        "invitesLeftToday": invites_left(app),
    }


def get_person(app: App, user_id: str) -> dict[str, Any]:
    deps = _deps(app)
    owner = tenant.owner_id(app.store) or ""
    try:
        cognito = deps.cognito.admin_get_user(UserPoolId=deps.pool_id, Username=user_id)
    except Exception as e:
        if _code(e) != "UserNotFoundException":
            raise
        raise not_found("We could not find that person.") from e
    profile = tenant.get_profile(app.store, user_id, fresh=True)
    usage = app.store.get(db.user_pk(user_id), tenant.usage_sk(tenant.month_of(app.clock())))
    return _public(cognito, profile, usage, owner, maillist.row_of(app.store, user_id))


def _profile_or_404(app: App, user_id: str) -> db.Item:
    profile = tenant.get_profile(app.store, user_id, fresh=True) if tenant.is_user_id(user_id) else None
    if profile is None:
        raise not_found("We could not find that person.")
    return profile


# --- the invitation allowance ------------------------------------------------------------------------------------------


def _take_invite(app: App) -> None:
    """One of today's emails (Cognito's own sender is small). 429 ``daily_email_limit`` when they are used up."""
    sk = _invites_sk(app.clock())
    try:
        app.store.update_expr(
            INVITES_PK,
            sk,
            "SET #t = :t, #ttl = :ttl ADD #n :one",
            condition="attribute_not_exists(#n) OR #n < :cap",
            names={"#t": "type", "#n": "n", "#ttl": "ttl"},
            values={
                ":t": "invites",
                ":one": 1,
                ":cap": _deps(app).daily_invites,
                ":ttl": int(app.clock().timestamp()) + 3 * 86400,
            },
        )
    except db.ConditionFailed as e:
        raise ApiError(429, "daily_email_limit", "That is all the invitations for today. Try again tomorrow.") from e


def _give_back_invite(app: App) -> None:
    try:
        app.store.update_expr(
            INVITES_PK,
            _invites_sk(app.clock()),
            "ADD #n :minus",
            condition="attribute_exists(#n) AND #n > :zero",
            names={"#n": "n"},
            values={":minus": -1, ":zero": 0},
        )
    except db.ConditionFailed:
        return


# --- add ---------------------------------------------------------------------------------------------------------------


def create_person(app: App, owner_id: str, *, name: Any, email: Any, job_limit: Any = None) -> dict[str, Any]:
    deps = _deps(app)
    name = clean_name(name)
    email = clean_email(email)
    limit = tenant.default_job_limit() if job_limit is None else clean_limit(job_limit)
    _take_invite(app)
    try:
        out = deps.cognito.admin_create_user(
            UserPoolId=deps.pool_id,
            Username=email,
            UserAttributes=[
                {"Name": "email", "Value": email},
                {"Name": "email_verified", "Value": "true"},
                {"Name": "name", "Value": name},
            ],
            TemporaryPassword=temp_password(),
            DesiredDeliveryMediums=["EMAIL"],
            ClientMetadata={"kind": "invite"},
        )
    except Exception as e:
        _give_back_invite(app)
        code = _code(e)
        if code == "UsernameExistsException":
            raise ApiError(409, "email_taken", "That email already has an account.", "email") from e
        if code in {"InvalidParameterException", "InvalidPasswordException"}:
            raise bad_request("That email could not be used.", "email") from e
        log("error", "users.create_failed", error=code or type(e).__name__)
        raise
    cognito = out.get("User") or {}
    sub = _attrs(cognito).get("sub", "")
    if not sub:
        _give_back_invite(app)
        raise ApiError(502, "internal", "Cognito did not answer as expected. Try again.")
    try:
        app.store.put(
            tenant.new_profile(sub, created_by=owner_id, now=iso(app.clock()), job_limit=limit), if_absent=True
        )
    except Exception:
        _rollback_user(deps, email)
        _give_back_invite(app)
        raise
    log("info", "users.invited", userId=sub)
    return _public(cognito, tenant.get_profile(app.store, sub, fresh=True), None, owner_id)


def _rollback_user(deps: PeopleDeps, username: str) -> None:
    try:
        deps.cognito.admin_delete_user(UserPoolId=deps.pool_id, Username=username)
    except Exception as e:
        log("error", "users.rollback_failed", error=_code(e) or type(e).__name__)


# --- change ------------------------------------------------------------------------------------------------------------


def update_person(
    app: App, user_id: str, *, name: Any = None, job_limit: Any = None, enabled: Any = None
) -> dict[str, Any]:
    deps = _deps(app)
    profile = _profile_or_404(app, user_id)
    if profile.get("status") == tenant.STATUS_DELETING:
        raise conflict("That person is being deleted.")
    fields: dict[str, Any] = {}
    if name is not None:
        new_name = clean_name(name)
        deps.cognito.admin_update_user_attributes(
            UserPoolId=deps.pool_id, Username=user_id, UserAttributes=[{"Name": "name", "Value": new_name}]
        )
    if job_limit is not None:
        fields["jobLimit"] = clean_limit(job_limit)
    if enabled is not None:
        if not isinstance(enabled, bool):
            raise bad_request("enabled must be true or false.", "enabled")
        if enabled and profile.get("listState") == tenant.LIST_UNSUBSCRIBED:
            # §112: leaving the list is the person's own choice; only they can undo it ("Join the list again").
            raise conflict("They left the list; they have to join again themselves.")
        if enabled:
            deps.cognito.admin_enable_user(UserPoolId=deps.pool_id, Username=user_id)
            fields["status"] = tenant.STATUS_ACTIVE
        else:
            deps.cognito.admin_disable_user(UserPoolId=deps.pool_id, Username=user_id)
            deps.cognito.admin_user_global_sign_out(UserPoolId=deps.pool_id, Username=user_id)
            fields["status"] = tenant.STATUS_PAUSED
    if fields:
        app.store.update(db.user_pk(user_id), tenant.PROFILE_SK, fields)
        tenant.forget(app.store, user_id)
        log("info", "users.updated", userId=user_id, fields=",".join(sorted(fields)))
    return get_person(app, user_id)


def resend(app: App, user_id: str) -> dict[str, Any]:
    """ "Send the invitation again" (invited) or "Send a new password" (active): a new temporary password, then the
    same email again. The email always shows Cognito's live ``{####}``, so it is right whichever password Cognito
    holds after the resend."""
    deps = _deps(app)
    _profile_or_404(app, user_id)
    person = get_person(app, user_id)
    if person["status"] == "paused":
        raise conflict("Resume them first.")
    if person["status"] == "deleting":
        raise conflict("That person is being deleted.")
    _take_invite(app)
    try:
        deps.cognito.admin_set_user_password(
            UserPoolId=deps.pool_id, Username=user_id, Password=temp_password(), Permanent=False
        )
        if person["status"] == "active":
            deps.cognito.admin_user_global_sign_out(UserPoolId=deps.pool_id, Username=user_id)
        deps.cognito.admin_create_user(
            UserPoolId=deps.pool_id,
            Username=user_id,
            MessageAction="RESEND",
            DesiredDeliveryMediums=["EMAIL"],
            ClientMetadata={"kind": "invite" if person["status"] == "invited" else "reset"},
        )
    except Exception as e:
        _give_back_invite(app)
        log("error", "users.resend_failed", error=_code(e) or type(e).__name__)
        raise
    return {"sent": True, "kind": "invite" if person["status"] == "invited" else "reset"}


# --- delete ------------------------------------------------------------------------------------------------------------


def delete_person(app: App, user_id: str) -> dict[str, Any]:
    deps = _deps(app)
    profile = _profile_or_404(app, user_id)
    person = None
    if profile.get("status") != tenant.STATUS_DELETING:
        person = get_person(app, user_id)
    app.store.update(db.user_pk(user_id), tenant.PROFILE_SK, {"status": tenant.STATUS_DELETING})
    tenant.forget(app.store, user_id)
    try:
        deps.cognito.admin_delete_user(UserPoolId=deps.pool_id, Username=user_id)
    except Exception as e:
        if _code(e) != "UserNotFoundException":
            raise
    start_purge(app, user_id)
    log("info", "users.delete_started", userId=user_id)
    base = person or {
        "id": user_id,
        "name": "",
        "email": "",
        "role": tenant.ROLE_MEMBER,
        "jobLimit": profile.get("jobLimit"),
        "jobsThisMonth": 0,
        "createdAt": profile.get("createdAt"),
        "lastSeenAt": profile.get("lastSeenAt"),
    }
    return {**base, "status": "deleting"}


def start_purge(app: App, user_id: str, round_no: int = 1) -> None:
    deps = _deps(app)
    if not deps.function_name:
        raise ApiError(503, "unavailable", "Deleting people is not switched on yet.")
    import json

    deps.lambda_client.invoke(
        FunctionName=deps.function_name,
        InvocationType="Event",
        Payload=json.dumps({"action": "purge_user", "userId": user_id, "round": round_no}).encode(),
    )


def purge_from_event(app: App, event: dict[str, Any]) -> dict[str, Any]:
    user_id = str(event.get("userId") or "")
    round_no = int(event.get("round") or 1)
    if not tenant.is_user_id(user_id):
        return {"purged": False, "reason": "bad_user"}
    done = purge_user(app, user_id)
    if not done and round_no < PURGE_ROUNDS:
        start_purge(app, user_id, round_no + 1)
    elif not done:
        log("error", "users.purge_gave_up", userId=user_id)
    return {"purged": done}


def _item_keys(user_id: str, item: dict[str, Any]) -> list[str]:
    """Every file key a stored item names, kept to this person's own folders (and ``jobs/``)."""
    mine = tuple(f"{p}/{user_id}/" for p in ("uploads", "skills", "private", "ask", "logos", "refs"))
    job_id = str(item.get("jobId") or "")
    own_job = (f"jobs/{job_id}/",) if job_id and "/" not in job_id and item.get("userId", user_id) == user_id else ()
    found: list[str] = []
    for name, value in item.items():
        is_key = isinstance(value, str) and (name == "key" or name.endswith("Key"))
        if is_key and str(value).startswith((*mine, *own_job)):
            found.append(str(value))
    return found


def purge_user(app: App, user_id: str, *, budget: float = PURGE_SECONDS) -> bool:
    """Removes everything a deleted person had. True when finished, False when out of time (call again). Never touches
    the owner: it refuses the owner's id. Idempotent: each step skips what is already gone."""
    owner = tenant.owner_id(app.store)
    if owner is None or user_id == owner or not tenant.is_user_id(user_id):
        log("error", "users.purge_refused")
        return True
    started = time.monotonic()
    store = app.store
    pk = db.user_pk(user_id)
    _revoke_grants(app, user_id)  # before the items are read: the normal Disconnect also writes a few
    items = store.query_all(pk, "")
    # 1. files named by items (jobs/{jobId}/, logos, refs) and the whole of the person's own folders
    job_ids = [str(i["jobId"]) for i in items if str(i.get("sk", "")).startswith("JOB#") and i.get("jobId")]
    for job_id in job_ids:
        app.media.delete_prefix(f"jobs/{job_id}/")
        if time.monotonic() - started > budget:
            return False
    for prefix in ("uploads", "skills", "private", "ask", "logos", "refs"):
        app.media.delete_prefix(f"{prefix}/{user_id}/")
    for item in items:
        for key in _item_keys(user_id, item):
            try:
                app.media.delete(key)
            except Exception as e:  # a missing or denied key must not stop the purge
                log("warning", "users.purge_file_failed", error=type(e).__name__)
    # 2. vectors
    if app.vectors is not None:
        for item in items:
            if str(item.get("sk", "")).startswith("CLIP#") and item.get("clipId"):
                try:
                    app.vectors.delete_clip(user_id, str(item["clipId"]))
                except Exception as e:
                    log("warning", "users.purge_vector_failed", error=type(e).__name__)
    if time.monotonic() - started > budget:
        return False
    # 3. secrets and the account registry
    _purge_secrets_and_accounts(app, user_id, items)
    # 4. the registries that list people
    from .autopost import OWNERS_PK as AUTOPOST
    from .money import OWNERS_PK as MONEY

    for registry in (AUTOPOST, MONEY, db.CROWNERS_PK, db.TOKENOWNERS_PK):
        store.delete(registry, pk)
    _forget_follows(app, user_id)
    # 5. every item in the person's partition, the profile last
    _keep_consent_proof(app, user_id, items)
    gone_ai = _keep_ai_totals(app, pk, items)  # before any JOB# or USAGE# goes: a later run cannot add them up again
    rest = [i for i in items if i.get("sk") != tenant.PROFILE_SK]
    rest.sort(key=lambda i: str(i.get("sk", "")).startswith(("JOB#", "USAGE#")))  # counted below, so they go last
    for item in rest:
        store.delete(str(item["pk"]), str(item["sk"]))
        if time.monotonic() - started > budget:
            return False
    if not _delete_profile_and_count(app, user_id, items, gone_ai):
        return False
    tenant.forget(store, user_id)
    log("info", "users.purged", userId=user_id, items=len(items))
    return True


def _keep_ai_totals(app: App, pk: str, items: list[dict[str, Any]]) -> dict[str, float]:
    """What the person's videos cost in AI, by month, kept on the PROFILE (``goneAiUsd``) until it goes too. A run
    that stops halfway leaves it there, and the next run uses it instead of the few items that are left."""
    from . import job_delete

    profile = next((i for i in items if i.get("sk") == tenant.PROFILE_SK), None)
    if profile is None:
        return {}
    kept = profile.get("goneAiUsd")
    if kept:
        return {str(month): float(value) for month, value in kept.items()}
    totals: dict[str, float] = {}
    for item in items:
        sk = str(item.get("sk", ""))
        if sk.startswith("JOB#"):
            month, dollars = str(item.get("createdAt") or "")[:7], job_delete.ai_dollars(item)
        elif sk.startswith("USAGE#"):
            month, dollars = sk.removeprefix("USAGE#"), float(item.get("deletedAiUsd") or 0)
        else:
            continue
        if month and dollars:
            totals[month] = round(totals.get(month, 0) + dollars, 6)
    if totals:
        app.store.update(pk, tenant.PROFILE_SK, {"goneAiUsd": totals})
    return totals


def _delete_profile_and_count(
    app: App, user_id: str, items: list[dict[str, Any]], gone_ai: Mapping[str, float]
) -> bool:
    """The profile goes last, in one transaction with the anonymous monthly counts that stay (§126,
    ``TENANT/METRICS#{yyyy-mm}``: ``deleted``, ``joinedDeleted`` and ``aiUsd``; no id, name or email). False when the
    profile is still there, so the purge runs again."""
    from . import people_numbers

    store = app.store
    pk = db.user_pk(user_id)
    profile = next((i for i in items if i.get("sk") == tenant.PROFILE_SK), None)
    if profile is None:
        store.delete(pk, tenant.PROFILE_SK)
        return True
    this_month = tenant.month_of(app.clock())
    counts: dict[str, dict[str, float]] = {this_month: {"deleted": 1}}
    joined = str(profile.get("createdAt") or "")[:7]
    if joined:
        counts.setdefault(joined, {})["joinedDeleted"] = 1
    recent = {this_month, people_numbers.shift(this_month, -1)}  # what the 28-day AI cost can still reach
    for month, dollars in gone_ai.items():
        if month in recent:
            counts.setdefault(month, {})["aiUsd"] = dollars
    updates = [
        db.count_request(tenant.OWNER_PK, f"{people_numbers.MONTH_PREFIX}{month}", "metrics", amounts)
        for month, amounts in counts.items()
    ]
    try:
        store.delete_counted(pk, tenant.PROFILE_SK, updates)
    except db.ConditionFailed:
        log("warning", "users.purge_count_failed", userId=user_id)
        return False
    return True


def _keep_consent_proof(app: App, user_id: str, items: list[dict[str, Any]]) -> None:
    """§112: the person's row on the email list goes with them. One small record stays as proof that they agreed (when,
    which words, which version; never an email or a name) and when they left and were removed."""
    profile = next((i for i in items if i.get("sk") == tenant.PROFILE_SK), None)
    row = maillist.row_of(app.store, user_id)
    if profile is not None:
        proof = maillist.consent_log_item(profile, row, app.clock())
        if proof is not None:
            with contextlib.suppress(db.ConditionFailed):
                app.store.put(proof, if_absent=True)  # a resumed purge never overwrites the first record
    if row is not None:
        app.store.delete(maillist.MAILLIST_PK, maillist.sk_of(user_id))


def _revoke_grants(app: App, user_id: str) -> None:
    """Ends the person's grants at each platform (YouTube and Meta policies expect it) with the same Disconnect the
    person has, which revokes, deletes the token and frees the account. Best effort: a failure never stops the purge."""
    from .oauth import SETUP_ORDER
    from .routes import setup as setup_routes

    env = app.oauth
    if env is None:
        return
    scope = tenant.secret_scope(app.store, user_id)
    if not scope:  # never the owner's names
        return
    for platform in SETUP_ORDER:
        try:
            if env.secrets.read(env.secrets.name(platform, "token", scope), fresh=True) is not None:
                setup_routes._disconnect(app, env, user_id, platform, reason="deleted")
        except Exception as e:
            log("warning", "users.purge_revoke_failed", platform=platform, error=type(e).__name__)


def _purge_secrets_and_accounts(app: App, user_id: str, items: list[dict[str, Any]]) -> None:
    from .oauth import SETUP_ORDER
    from .oauth.callback import handle_claim

    oauth = app.oauth
    for item in items:
        if str(item.get("sk", "")).startswith("ACCOUNT#"):
            platform = str(item.get("platform") or "")
            tenant.release_account(app.store, user_id, platform, str(item.get("accountId") or ""))
            tenant.release_account(app.store, user_id, platform, handle_claim(platform, item.get("handle")))
    if oauth is None:
        return
    secrets = oauth.secrets
    for platform in SETUP_ORDER:
        token = secrets.read(secrets.name(platform, "token", user_id), fresh=True)
        fb_user = str((token or {}).get("userId") or "")
        if fb_user:
            tenant.release_account(app.store, user_id, "meta", fb_user)
        secrets.delete(secrets.name(platform, "token", user_id))
        secrets.delete(secrets.name(platform, "pending", user_id))
        secrets.delete(secrets.name(platform, "app", user_id))  # §124: their own developer app, after the revoke
        app.store.delete(db.rate_pk(platform, user_id), db.RATE_SK)
    _remove_files(app, user_id, items)


def _remove_files(app: App, user_id: str, items: list[dict[str, Any]]) -> None:
    """Their TikTok verification files leave the web bucket (§124). Only names they hold: never anyone else's."""
    from .routes.setup import TTFILE

    for item in items:
        if str(item.get("sk", "")) != "SETUP#tiktok":
            continue
        for name in item.get("files") or []:
            if app.web_files is None or tenant.account_holder(app.store, TTFILE, str(name)) != user_id:
                continue
            try:
                app.web_files.delete(str(name))
            except Exception as e:  # the claim stays, so nobody else can take the name over
                log("warning", "users.purge_file_failed", error=type(e).__name__)
                continue
            tenant.release_account(app.store, user_id, TTFILE, str(name))


def _forget_follows(app: App, user_id: str) -> None:
    from .follow import FOLLOWED_PK

    for row in app.store.query_all(FOLLOWED_PK, ""):
        if str(row.get("sk", "")).endswith(f"#{user_id}"):
            app.store.delete(str(row["pk"]), str(row["sk"]))
