"""Writing to the whole list (docs/CONTRACTS.md §111): a campaign, its recipients and its counts.

``send`` makes ``MAILCAMP#{id} / META`` (subject, cleaned body, counts) and one row in ``MAILCAMPS`` for the history, takes a
snapshot of who is subscribed now, and queues them 10 to a message. The sender (``sender.py``) works the queue slowly,
re-checks each person just before their email, and claims ``MAILCAMP#{id} / R#{sub}`` so a retry never sends twice.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from .. import db, maillist
from ..clock import iso
from ..errors import ApiError, bad_request, conflict
from ..ids import ulid
from ..log import log
from . import sanitize, status
from .deps import MailDeps

BATCH = 10  # recipients per queue message
RECIPIENT_TTL_DAYS = 400
HISTORY_PK = "MAILCAMPS"
_REQUEST_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")


def pk_of(campaign_id: str) -> str:
    return f"MAILCAMP#{campaign_id}"


def clean_subject(value: Any) -> str:
    subject = " ".join(str(value or "").split())
    if not subject:
        raise bad_request("Type a subject.", "subject")
    if len(subject) > 150:
        raise bad_request("That subject is too long (up to 150 letters).", "subject")
    return subject


def clean_body(value: Any) -> str:
    try:
        body = sanitize.clean(str(value or ""))
    except ValueError as e:
        raise bad_request("That email is too long.", "body") from e
    if not body:
        raise bad_request("Write something in the email.", "body")
    return body


def _counts(meta: dict[str, Any]) -> dict[str, Any]:
    total = int(meta.get("total") or 0)
    sent, skipped, failed = (int(meta.get(k) or 0) for k in ("sent", "skipped", "failed"))
    done = sent + skipped + failed >= total
    return {
        "id": meta["campaignId"],
        "subject": meta.get("subject", ""),
        "createdAt": meta.get("createdAt"),
        "total": total,
        "sent": sent,
        "skipped": skipped,
        "failed": failed,
        "status": "done" if done and meta.get("status") != "failed" else str(meta.get("status") or "sending"),
    }


def list_campaigns(store: db.Store) -> list[dict[str, Any]]:
    rows = store.query_all(HISTORY_PK, "C#", newest_first=True, cap=50)
    metas = {
        str(i["pk"]): i
        for i in store.batch_get([(pk_of(str(r["campaignId"])), "META") for r in rows])
        if i.get("sk") == "META"
    }
    return [_counts(metas[pk_of(str(r["campaignId"]))]) for r in rows if pk_of(str(r["campaignId"])) in metas]


def send(
    app: Any,
    user_id: str,
    *,
    subject: Any,
    body: Any,
    confirm_count: Any,
    request_id: Any,
    test_email: str | None = None,
) -> dict[str, Any]:
    """Queues the campaign for everyone subscribed now. ``confirm_count`` is the number the owner saw in the sheet: if
    the list changed since, nothing is sent (409 ``count_changed``)."""
    deps: MailDeps | None = app.mail
    store: db.Store = app.store
    subject = clean_subject(subject)
    body = clean_body(body)
    if not isinstance(confirm_count, int) or isinstance(confirm_count, bool):
        raise bad_request("Confirm how many people it goes to.", "confirmCount")
    state = status.read(store, deps)
    if deps is None or not state["ready"] or deps.sqs is None or not deps.queue_url:
        raise ApiError(409, "mail_not_ready", "Sending needs one setup step first.", extra={"steps": state["steps"]})
    recipients = maillist.subscribers(store)
    if not recipients:
        raise conflict("Nobody is on the list yet.")
    if len(recipients) != confirm_count:
        raise ApiError(
            409,
            "count_changed",
            f"The list changed. It is now {len(recipients)} people. Check and send again.",
            extra={"count": len(recipients)},
        )
    now: datetime = app.clock()
    if request_id is not None and not (isinstance(request_id, str) and _REQUEST_ID.match(request_id)):
        raise bad_request("That request id is not valid.", "requestId")
    campaign_id = request_id or ulid()
    meta = {
        "pk": pk_of(campaign_id),
        "sk": "META",
        "type": "mailcamp",
        "campaignId": campaign_id,
        "subject": subject,
        "bodyHtml": body,
        "createdAt": iso(now),
        "createdBy": user_id,
        "total": len(recipients),
        "sent": 0,
        "skipped": 0,
        "failed": 0,
        "status": "queueing",
    }
    try:
        store.put(meta, if_absent=True)
    except db.ConditionFailed:
        existing = store.get(pk_of(campaign_id), "META")
        return {"campaign": _counts(existing or meta), "repeat": True}
    store.put({"pk": HISTORY_PK, "sk": f"C#{iso(now)}#{campaign_id}", "type": "mailcamps", "campaignId": campaign_id})
    try:
        _enqueue(deps, campaign_id, [str(r["userId"]) for r in recipients])
    except Exception as e:
        store.update(pk_of(campaign_id), "META", {"status": "failed"})
        log("error", "mail.enqueue_failed", error=type(e).__name__)
        raise ApiError(502, "internal", "The emails could not be queued. Check the list and try again.") from e
    store.update(pk_of(campaign_id), "META", {"status": "sending"})
    log("info", "mail.campaign_queued", campaignId=campaign_id, total=len(recipients))
    return {"campaign": _counts({**meta, "status": "sending"})}


def _enqueue(deps: MailDeps, campaign_id: str, subs: list[str]) -> None:
    messages = [{"c": campaign_id, "s": subs[i : i + BATCH]} for i in range(0, len(subs), BATCH)]
    for start in range(0, len(messages), 10):  # SendMessageBatch takes up to 10 messages
        chunk = messages[start : start + 10]
        entries = [
            {"Id": str(start + n), "MessageBody": json.dumps(m, separators=(",", ":"))} for n, m in enumerate(chunk)
        ]
        out = deps.sqs.send_message_batch(QueueUrl=deps.queue_url, Entries=entries)
        failed = out.get("Failed") or []
        if failed:
            retry = [e for e in entries if e["Id"] in {f["Id"] for f in failed}]
            again = deps.sqs.send_message_batch(QueueUrl=deps.queue_url, Entries=retry)
            if again.get("Failed"):
                raise RuntimeError("queue refused messages")


def recipient_ttl(now: datetime) -> int:
    return maillist.ttl_in(now, RECIPIENT_TTL_DAYS)


def owner_email(app: Any, req: Any) -> str:
    email = str(req.claims.get("email") or app.email_lookup(req.user_id, req.token) or "")
    if not email:
        raise ApiError(409, "conflict", "We could not read your email address. Sign in again.")
    return email
