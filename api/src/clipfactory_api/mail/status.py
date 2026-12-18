"""Can the owner send yet? (docs/CONTRACTS.md §111). The Write email screen works the moment these are true, and until
then shows one card, "Sending needs one setup step", with the steps that are left, written for a child.

The four steps (each ``done`` or not, in this order):

1. ``domain``: a sending domain exists in the setup (Terraform's ``ses_sender_domain``; empty means no SES identity).
2. ``dns``: the three DNS records are added at the domain's DNS provider and SES says the domain is verified.
3. ``production``: AWS has allowed sending to people who are not verified (a support request only the owner can make).
4. ``address``: the owner's postal address is saved (a legal requirement).
"""

from __future__ import annotations

from typing import Any

from .. import db
from ..log import log
from . import settings
from .deps import MailDeps

SUPPORT_URL = "https://console.aws.amazon.com/support/home#/case/create?issueType=service-limit-increase"
PRODUCTION_TEXT = (
    "Use case: a free web app for making short video clips. People sign up on our site, tick a box that says they "
    "want our emails, and confirm their email address with a code. We send them news about the app, a few times a "
    "month at most. Every email has a one-tap unsubscribe link and List-Unsubscribe headers, and we remove bounces "
    "and complaints automatically. Expected volume: under 1,000 emails a month."
)


def _identity(deps: MailDeps) -> dict[str, Any] | None:
    if not (deps.domain and deps.ses):
        return None
    try:
        return dict(deps.ses.get_email_identity(EmailIdentity=deps.domain))
    except Exception as e:
        log("warning", "mail.identity_failed", error=type(e).__name__)
        return {}


def _production(deps: MailDeps) -> bool:
    if deps.ses is None:
        return False
    try:
        return bool(deps.ses.get_account().get("ProductionAccessEnabled"))
    except Exception as e:
        log("warning", "mail.account_failed", error=type(e).__name__)
        return False


def read(store: db.Store, deps: MailDeps | None) -> dict[str, Any]:
    """``{ready, domain, records, steps, productionText, supportUrl}``. ``records`` are the DNS records to copy."""
    cfg = settings.read(store)
    identity = _identity(deps) if deps else None
    domain = deps.domain if deps else ""
    verified = bool(identity and identity.get("VerifiedForSendingStatus"))
    dkim = (identity or {}).get("DkimAttributes") or {}
    records = [
        {"type": "CNAME", "name": f"{t}._domainkey.{domain}", "value": f"{t}.dkim.amazonses.com"}
        for t in (dkim.get("Tokens") or [])
    ]
    production = _production(deps) if deps and domain else False
    address = bool(cfg["address"].strip())
    steps = [
        {
            "id": "domain",
            "done": bool(domain),
            "title": "Choose the web address you send from",
            "detail": "Tell Claude a web address you own (like yourname.com). Claude adds it to Clip Factory's setup.",
        },
        {
            "id": "dns",
            "done": verified,
            "title": "Prove the address is yours",
            "detail": (
                "Copy the three lines below into the place where you manage that web address (your DNS), "
                "then tap Check again. It can take a few minutes."
            ),
        },
        {
            "id": "production",
            "done": production,
            "title": "Ask Amazon to let you send",
            "detail": (
                "Amazon first lets you email only yourself. Open the Amazon page, paste the ready-made words, "
                "and send the request. A person at Amazon answers, usually within a day."
            ),
        },
        {
            "id": "address",
            "done": address,
            "title": "Save your postal address",
            "detail": "The law wants a real address at the bottom of every marketing email. Type it in Settings.",
        },
    ]
    return {
        "ready": all(s["done"] for s in steps),
        "domain": domain,
        "records": records,
        "steps": steps,
        "productionText": PRODUCTION_TEXT,
        "supportUrl": SUPPORT_URL,
        "settings": cfg,
    }
