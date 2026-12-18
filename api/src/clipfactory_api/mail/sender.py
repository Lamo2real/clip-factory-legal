"""The campaign sender and the bounce handler: one small Lambda (docs/CONTRACTS.md §112).

* **SQS** (a campaign's recipients, 10 a message): for each person it re-reads their list row (someone who left in the
  meantime is skipped), claims ``MAILCAMP#{id} / R#{sub}`` (a retry never sends twice), sends through SES and records
  ``sent``, ``skipped`` or ``failed`` with the SES message id and counts it on the campaign. It paces itself under
  ``SES_RATE`` sends a second, and when SES says "slow down" it puts the person back and fails the message so the queue
  retries it later.
* **SNS** (SES events from the configuration set): a permanent bounce marks the address ``bounced`` (no more mail); a spam
  complaint marks it ``complained`` and counts as leaving the list (the app pauses for them, like an unsubscribe).

At most once per person: a person claimed but not recorded (a crash between the two) is not sent again.
"""

from __future__ import annotations

import json
import os
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from .. import db, maillist
from ..clock import iso
from ..log import log
from . import settings
from .campaigns import pk_of, recipient_ttl
from .deps import MailDeps, mail_from_env
from .send import build

DEFAULT_RATE = 5.0  # sends a second per running copy (two copies at most), under SES's default of 14 a second


class Throttled(Exception):
    """SES asked us to slow down: the message goes back to the queue."""


def _code(e: Exception) -> str:
    return str((getattr(e, "response", None) or {}).get("Error", {}).get("Code") or type(e).__name__)


def _tags(sub: str, campaign_id: str) -> dict[str, str]:
    return {"sub": sub, "campaign": campaign_id}


def send_to(
    store: db.Store,
    deps: MailDeps,
    cfg: dict[str, str],
    meta: dict[str, Any],
    *,
    sub: str,
    now: datetime,
) -> str:
    """One person: ``sent``, ``skipped`` or ``failed``."""
    campaign_id = str(meta["campaignId"])
    pk = pk_of(campaign_id)
    row = maillist.row_of(store, sub)
    claim = {
        "pk": pk,
        "sk": f"R#{sub}",
        "type": "mailrecipient",
        "userId": sub,
        "status": "sending",
        "at": iso(now),
        "ttl": recipient_ttl(now),
    }
    if row is None or row.get("state") != maillist.STATE_SUBSCRIBED or not row.get("email"):
        _record(store, pk, claim, "skipped", counter="skipped", first=True)
        return "skipped"
    try:
        store.put(claim, if_absent=True)
    except db.ConditionFailed:
        return "skipped"  # already claimed by an earlier try: never twice
    request = build(
        deps,
        cfg,
        sub=sub,
        to=str(row["email"]),
        subject=str(meta["subject"]),
        body_html=str(meta["bodyHtml"]),
        tags=_tags(sub, campaign_id),
    )
    try:
        out = deps.ses.send_email(**request)
    except Exception as e:
        code = _code(e)
        if code in {"TooManyRequestsException", "ThrottlingException", "LimitExceededException"}:
            store.delete(pk, f"R#{sub}")  # not sent: put back, the queue tries again later
            raise Throttled from e
        log("warning", "mail.send_failed", campaignId=campaign_id, code=code)
        _record(store, pk, claim, "failed", counter="failed", extra={"error": code})
        return "failed"
    _record(store, pk, claim, "sent", counter="sent", extra={"messageId": str(out.get("MessageId") or "")})
    return "sent"


def _record(
    store: db.Store,
    pk: str,
    claim: dict[str, Any],
    status: str,
    *,
    counter: str,
    extra: dict[str, Any] | None = None,
    first: bool = False,
) -> None:
    if first:
        try:
            store.put({**claim, "status": status}, if_absent=True)
        except db.ConditionFailed:
            return  # counted before
    else:
        store.update(pk, str(claim["sk"]), {"status": status, **(extra or {})})
    store.update_expr(pk, "META", "ADD #c :one", names={"#c": counter}, values={":one": 1})


def handle_queue(
    store: db.Store,
    deps: MailDeps,
    records: list[dict[str, Any]],
    *,
    rate: float = DEFAULT_RATE,
    sleep: Callable[[float], None] = time.sleep,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> None:
    cfg = settings.read(store)
    gap = 1.0 / rate if rate > 0 else 0.0
    for record in records:
        body = json.loads(record["body"])
        meta = store.get(pk_of(str(body["c"])), "META")
        if meta is None:
            log("warning", "mail.campaign_missing")
            continue
        for sub in body["s"]:
            outcome = send_to(store, deps, cfg, meta, sub=str(sub), now=clock())
            if outcome == "sent":
                sleep(gap)


def handle_events(store: db.Store, records: list[dict[str, Any]], now: datetime) -> None:
    """SES event notifications through SNS."""
    for record in records:
        try:
            event = json.loads(record["Sns"]["Message"])
        except (KeyError, ValueError):
            continue
        kind = str(event.get("eventType") or event.get("notificationType") or "")
        tags = (event.get("mail") or {}).get("tags") or {}
        sub = (tags.get("sub") or [""])[0]
        if not sub:
            continue
        if kind == "Complaint":
            maillist.leave(store, sub, now, state=maillist.STATE_COMPLAINED, why="complaint")
        elif kind == "Bounce" and (event.get("bounce") or {}).get("bounceType") == "Permanent":
            row = maillist.row_of(store, sub)
            if row is not None and row.get("state") == maillist.STATE_SUBSCRIBED:
                store.update(maillist.MAILLIST_PK, maillist.sk_of(sub), {"state": maillist.STATE_BOUNCED})
                log("info", "mail.bounced", userId=sub)


_store: db.Store | None = None
_deps: MailDeps | None = None


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    global _store, _deps
    if _store is None:
        import boto3

        _store = db.Store(boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"]))
        _deps = mail_from_env(os.environ.get("AWS_REGION", "eu-north-1"))
    records = event.get("Records") or []
    if records and records[0].get("eventSource") == "aws:sqs":
        if _deps is None:
            raise RuntimeError("the mail settings are not configured")
        handle_queue(_store, _deps, records, rate=float(os.environ.get("SES_RATE") or DEFAULT_RATE))
    elif records and records[0].get("EventSource") == "aws:sns":
        handle_events(_store, records, datetime.now(UTC))
    return {"ok": True}
