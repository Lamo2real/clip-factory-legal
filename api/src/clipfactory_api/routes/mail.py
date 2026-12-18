"""The owner's Emails: write one and send it to the whole list (docs/CONTRACTS.md §112). Every route is owner only."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from .. import maillist, validate
from ..app import App
from ..errors import ApiError
from ..http import Request, Response, ok
from ..mail import campaigns, send, settings, status, template
from ..mail.deps import MailDeps

SAMPLE_ADDRESS = "Your postal address goes here"


def _deps(app: App) -> MailDeps | None:
    return app.mail


def get_status(app: App, req: Request) -> Response:
    """``{ready, domain, records, steps, productionText, supportUrl, settings, subscribed}``."""
    return ok({**status.read(app.store, _deps(app)), "subscribed": len(maillist.subscribers(app.store))})


def get_settings(app: App, req: Request) -> Response:
    return ok({"settings": settings.read(app.store)})


def put_settings(app: App, req: Request) -> Response:
    body = req.json()
    validate.only_keys(body, {"fromName", "replyTo", "address"})
    return ok({"settings": settings.write(app.store, body)})


def _draft(req: Request) -> tuple[str, str]:
    body = req.json(max_bytes=200 * 1024)
    validate.only_keys(body, {"subject", "body", "confirmCount", "requestId"})
    return campaigns.clean_subject(body.get("subject")), campaigns.clean_body(body.get("body"))


def preview(app: App, req: Request) -> Response:
    """``POST /v1/mail/preview {subject, body}`` → ``{subject, html, text, body}``: the whole email as people get it
    (the web shows ``html`` in a sandboxed frame). ``body`` is the cleaned body the server would send."""
    subject, body = _draft(req)
    cfg = settings.read(app.store)
    deps = _deps(app)
    base = deps.app_url if deps else ""
    html, text = template.render(
        subject=subject,
        body_html=body,
        unsub_url=f"{base}/unsubscribe/preview",
        address=cfg["address"] or SAMPLE_ADDRESS,
        from_name=cfg["fromName"],
    )
    return ok({"subject": subject, "html": html, "text": text, "body": body})


def _need_sending(app: App) -> MailDeps:
    deps = _deps(app)
    state = status.read(app.store, deps)
    if deps is None or deps.ses is None or not state["ready"]:
        raise ApiError(409, "mail_not_ready", "Sending needs one setup step first.", extra={"steps": state["steps"]})
    return deps


def test_email(app: App, req: Request) -> Response:
    """``POST /v1/mail/test {subject, body}``: sends it to the owner's own address, with the real footer and headers."""
    subject, body = _draft(req)
    deps = _need_sending(app)
    if not deps.api_url and req.headers.get("host"):  # the API cannot know its own address at deploy time (a cycle)
        deps = replace(deps, api_url="https://" + req.headers["host"])
    to = campaigns.owner_email(app, req)
    request = send.build(
        deps,
        settings.read(app.store),
        sub=req.user_id,
        to=to,
        subject=send.TEST_PREFIX + subject,
        body_html=body,
        tags={"campaign": "test"},
    )
    try:
        deps.ses.send_email(**request)
    except Exception as e:
        code = str((getattr(e, "response", None) or {}).get("Error", {}).get("Code") or "")
        if code == "MessageRejected":
            raise ApiError(
                409, "mail_not_ready", "Amazon will not send to this address yet. Finish the setup steps first."
            ) from e
        raise
    return ok({"sent": True})


def send_all(app: App, req: Request) -> Response:
    """``POST /v1/mail/send {subject, body, confirmCount, requestId?}``: everyone on the list now. ``confirmCount`` is
    the number the sheet showed; if the list changed, 409 ``count_changed`` and nothing goes. ``requestId`` makes a
    double tap harmless."""
    body = req.json(max_bytes=200 * 1024)
    validate.only_keys(body, {"subject", "body", "confirmCount", "requestId"})
    result: dict[str, Any] = campaigns.send(
        app,
        req.user_id,
        subject=body.get("subject"),
        body=body.get("body"),
        confirm_count=body.get("confirmCount"),
        request_id=body.get("requestId"),
    )
    return ok(result, 202)


def list_campaigns(app: App, req: Request) -> Response:
    return ok({"campaigns": campaigns.list_campaigns(app.store)})
