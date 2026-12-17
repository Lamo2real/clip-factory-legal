"""Acting on signed platform webhooks (docs/CONTRACTS.md §83).

``cf-prod-hooks`` calls ``process`` only for an event whose signature checked out (``"valid"``); an ``"unverified"``
event is stored and nothing acts on it, because anyone can post to the public webhook address. Two things happen:

* **A post was taken down on the platform** (a Facebook Page feed ``remove``, TikTok's "no longer public", an X
  tweet delete): the owner's Post with that platform id gets ``removedAt`` (new field, set once). Its status and
  everything else stay as they were.
* **The owner removed the app** (Meta's deauthorize ``signed_request``, TikTok ``authorization.removed``, X
  ``revoke``): the matching connected Account becomes ``needs_reconnect`` (``reason: token_dead``, the reason the
  app already shows as "Connect again") with ``appRemovedAt`` (new field).

The person is found by the platform account the event names (``ACCTOWNER``, §107: members' accounts); when no
person holds it, the owner is the ``userId`` saved in the platform's app keys secret (``{platform}/app``, written by
Save keys), which also covers every account connected before there were members. An
event is matched to that person's own account id (the Page, TikTok user or X user of the Account item; for Meta's
deauthorize, the Facebook user in the token secret), so an event for any other account changes nothing. The
function never raises: it returns short notes of what it did (``post_removed``, ``account_revoked``, ``no_owner``,
``no_match``...), which the hook item keeps as ``handled``.
"""

from __future__ import annotations

import base64
import json
from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Any
from urllib.parse import parse_qs

from . import db, tenant
from .clock import iso
from .log import log
from .oauth import setup

META = ("instagram", "facebook")
# TikTok spells its event "publicaly"; the corrected spelling is accepted too in case TikTok fixes it.
TIKTOK_GONE = frozenset({"post.publish.no_longer_publicaly_available", "post.publish.no_longer_publicly_available"})
TIKTOK_REVOKED = "authorization.removed"
POST_FIELDS = ("pk", "sk", "platform", "platformPostId", "statsId", "removedAt")
MAX_IDS = 50  # one event never names more posts than this


def _json(body: bytes) -> Any:
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return None


def signed_request_payload(body: bytes) -> dict[str, Any] | None:
    """The decoded payload of Meta's form body ``signed_request=<sig>.<payload>`` (the signature is checked by
    ``hooks.verify_signature``), or None."""
    try:
        form = parse_qs(body.decode("ascii"), max_num_fields=5)
    except (UnicodeDecodeError, ValueError):
        return None
    raw = (form.get("signed_request") or [""])[0]
    if raw.count(".") != 1:
        return None
    part = raw.split(".", 1)[1]
    try:
        data = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except (ValueError, TypeError):
        return None
    return data if isinstance(data, dict) else None


# --- what the event says -------------------------------------------------------------------------------------------


def _meta_removed(payload: Any) -> tuple[str, set[str]]:
    """(the Page id, the post and video ids) of every Page feed ``remove`` in a Meta webhook."""
    page = ""
    ids: set[str] = set()
    if not isinstance(payload, Mapping) or payload.get("object") != "page":
        return page, ids
    for entry in payload.get("entry") or []:
        if not isinstance(entry, Mapping):
            continue
        for change in entry.get("changes") or []:
            value = change.get("value") if isinstance(change, Mapping) else None
            if not isinstance(value, Mapping) or change.get("field") != "feed" or value.get("verb") != "remove":
                continue
            page = str(entry.get("id") or "")
            for key in ("post_id", "video_id"):
                found = str(value.get(key) or "")
                if found:
                    ids.add(found)
                    ids.add(found.rsplit("_", 1)[-1])  # a feed post id is "{pageId}_{postId}"
    return page, ids


def _tiktok(payload: Any) -> tuple[str, str, set[str]]:
    """(event, user open id, publish ids)."""
    if not isinstance(payload, Mapping):
        return "", "", set()
    event = str(payload.get("event") or "")
    user = str(payload.get("user_openid") or "")
    content = payload.get("content")
    if isinstance(content, str):
        content = _json(content.encode("utf-8"))
    ids: set[str] = set()
    if isinstance(content, Mapping):
        for key in ("publish_id", "post_id", "video_id"):
            if content.get(key):
                ids.add(str(content[key]))
    return event, user, ids


def _x(payload: Any) -> tuple[str, set[str], str]:
    """(the account the events are for, deleted tweet ids, the user who revoked the app)."""
    if not isinstance(payload, Mapping):
        return "", set(), ""
    for_user = str(payload.get("for_user_id") or "")
    ids: set[str] = set()
    for item in payload.get("tweet_delete_events") or []:
        status = item.get("status") if isinstance(item, Mapping) else None
        if isinstance(status, Mapping) and status.get("id") and str(status.get("user_id") or for_user) == for_user:
            ids.add(str(status["id"]))
    revoked = ""
    user_event = payload.get("user_event")
    if isinstance(user_event, Mapping) and isinstance(user_event.get("revoke"), Mapping):
        source = user_event["revoke"].get("source")
        if isinstance(source, Mapping):
            revoked = str(source.get("user_id") or "")
    return for_user, ids, revoked


# --- what it changes -----------------------------------------------------------------------------------------------


def _owner(secrets: Any, platform: str) -> str:
    app = secrets.read(secrets.name(platform, "app"))
    return str((app or {}).get("userId") or "")


def _account(store: db.Store, user_id: str, platform: str) -> Mapping[str, Any]:
    return setup.account_item(store, user_id, platform) or {}


def mark_removed(store: db.Store, user_id: str, platform: str, ids: Iterable[str], now: datetime) -> int:
    """Sets ``removedAt`` once on the owner's posts on ``platform`` whose platform id is one of ``ids``."""
    wanted = {i for i in ids if i}
    if not wanted or len(wanted) > MAX_IDS * 2:
        return 0
    marked = 0
    for post in store.query_all(db.user_pk(user_id), "POST#", fields=POST_FIELDS):
        if post.get("platform") != platform or post.get("removedAt"):
            continue
        if not ({str(post.get("platformPostId") or ""), str(post.get("statsId") or "")} & wanted):
            continue
        try:
            store.update(str(post["pk"]), str(post["sk"]), {"removedAt": iso(now)}, expect_absent=["removedAt"])
            marked += 1
        except db.ConditionFailed:
            continue
    return marked


def revoke(store: db.Store, user_id: str, platform: str, now: datetime) -> bool:
    """A connected Account becomes ``needs_reconnect`` (``token_dead``); anything else is left as it is."""
    try:
        store.update(
            db.user_pk(user_id),
            setup.account_sk(platform),
            {"status": "needs_reconnect", "reason": "token_dead", "appRemovedAt": iso(now), "updatedAt": iso(now)},
            expect_in={"status": ["connected"]},
        )
    except db.ConditionFailed:
        return False
    return True


def _meta_deauthorized(store: db.Store, secrets: Any, platform: str, user: str, now: datetime) -> list[str]:
    """Meta's deauthorize names the Facebook user, not the Page: each Meta place on the same app whose token was
    issued to that user needs a new Connect. A member who connected with that Facebook user is found through
    ``ACCTOWNER`` (``meta#{facebook user}``, written at connect); anyone else is the owner (the app keys' userId)."""
    notes: list[str] = []
    holder = tenant.account_holder(store, "meta", user)
    app = secrets.read(secrets.name(platform, "app")) or {}
    for place in META:
        other = app if place == platform else (secrets.read(secrets.name(place, "app")) or {})
        if other.get("clientId") != app.get("clientId") or not (holder or other.get("userId")):
            continue
        who = holder or str(other["userId"])
        token = secrets.read(secrets.name(place, "token", tenant.secret_scope(store, who))) or {}
        if user and str(token.get("userId") or "") == user and revoke(store, who, place, now):
            notes.append(f"account_revoked:{place}")
    return notes or ["no_match"]


def _event_account(platform: str, body: bytes, headers: Mapping[str, str]) -> str:
    """The platform account an event names, to find whose it is (a Meta deauthorize is looked up by Facebook user)."""
    payload = _json(body)
    if platform in META:
        page, _ids = _meta_removed(payload)
        return page
    if platform == "tiktok":
        return _tiktok(payload)[1]
    if platform == "x":
        for_user, _ids, revoked = _x(payload)
        return for_user or revoked
    return ""


def process(
    platform: str, headers: Mapping[str, str], body: bytes, *, store: db.Store, secrets: Any, now: datetime
) -> list[str]:
    """Acts on one signed event (see the module doc). Never raises."""
    try:
        return _process(platform, headers, body, store=store, secrets=secrets, now=now)
    except Exception as e:
        log("error", "hooks.process_failed", platform=platform, error=type(e).__name__)
        return ["error"]


def _process(
    platform: str, headers: Mapping[str, str], body: bytes, *, store: db.Store, secrets: Any, now: datetime
) -> list[str]:
    if secrets is None:
        return ["no_secrets"]
    user_id = tenant.account_holder(store, platform, _event_account(platform, body, headers)) or _owner(
        secrets, platform
    )
    if not user_id:
        return ["no_owner"]
    account = _account(store, user_id, platform)
    account_id = str(account.get("accountId") or "")
    notes: list[str] = []
    if platform in META:
        deauth = signed_request_payload(body) if "x-hub-signature-256" not in headers else None
        if deauth is not None:
            return _meta_deauthorized(store, secrets, platform, str(deauth.get("user_id") or ""), now)
        page, ids = _meta_removed(_json(body))
        if platform == "facebook" and ids and page and page == account_id:
            count = mark_removed(store, user_id, platform, ids, now)
            notes.append(f"post_removed:{count}")
    elif platform == "tiktok":
        event, user, ids = _tiktok(_json(body))
        if user and user == account_id:
            if event == TIKTOK_REVOKED and revoke(store, user_id, platform, now):
                notes.append("account_revoked")
            elif event in TIKTOK_GONE and ids:
                notes.append(f"post_removed:{mark_removed(store, user_id, platform, ids, now)}")
    elif platform == "x":
        for_user, ids, revoked = _x(_json(body))
        if account_id and revoked == account_id and revoke(store, user_id, platform, now):
            notes.append("account_revoked")
        if account_id and for_user == account_id and ids:
            notes.append(f"post_removed:{mark_removed(store, user_id, platform, ids, now)}")
    out = notes or ["no_match"]
    log("info", "hooks.processed", platform=platform, handled=",".join(out))
    return out
