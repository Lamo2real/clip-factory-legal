"""One marketing email, built and sent through Amazon SES (docs/CONTRACTS.md §112).

Every message carries ``List-Unsubscribe`` (the one-tap https address) and ``List-Unsubscribe-Post: List-Unsubscribe=One-Click``
(RFC 8058), a visible unsubscribe link in the body, and the owner's postal address. There is no ``mailto:`` unsubscribe:
nobody reads a mailbox for it, so it would promise what nothing does."""

from __future__ import annotations

from email.header import Header
from typing import Any

from . import template, token
from .deps import MailDeps

SUBJECT_MAX = 150
TEST_PREFIX = "[Test] "


def from_address(domain: str, from_name: str) -> str:
    name = from_name.replace('"', "").strip()
    shown = name if name.isascii() else Header(name, "utf-8").encode()
    return f'"{shown}" <hello@{domain}>' if name else f"hello@{domain}"


def unsub_links(deps: MailDeps, sub: str) -> tuple[str, str]:
    """``(the page with one big button, the one-tap address for mail apps)``."""
    tok = token.make(sub, deps.keys())
    return f"{deps.app_url}/unsubscribe/{tok}", f"{deps.api_url}/v1/unsub/{tok}"


def build(
    deps: MailDeps, cfg: dict[str, str], *, sub: str, to: str, subject: str, body_html: str, tags: dict[str, str]
) -> dict[str, Any]:
    """The SES v2 ``SendEmail`` arguments for one person."""
    page, one_tap = unsub_links(deps, sub)
    html, text = template.render(
        subject=subject, body_html=body_html, unsub_url=page, address=cfg["address"], from_name=cfg["fromName"]
    )
    request: dict[str, Any] = {
        "FromEmailAddress": from_address(deps.domain, cfg["fromName"]),
        "Destination": {"ToAddresses": [to]},
        "Content": {
            "Simple": {
                "Subject": {"Data": subject, "Charset": "UTF-8"},
                "Body": {"Html": {"Data": html, "Charset": "UTF-8"}, "Text": {"Data": text, "Charset": "UTF-8"}},
                "Headers": [
                    {"Name": "List-Unsubscribe", "Value": f"<{one_tap}>"},
                    {"Name": "List-Unsubscribe-Post", "Value": "List-Unsubscribe=One-Click"},
                ],
            }
        },
        "EmailTags": [{"Name": k, "Value": v} for k, v in tags.items()],
    }
    if cfg.get("replyTo"):
        request["ReplyToAddresses"] = [cfg["replyTo"]]
    if deps.config_set:
        request["ConfigurationSetName"] = deps.config_set
    return request
