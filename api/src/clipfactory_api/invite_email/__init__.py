"""Cognito CustomMessage trigger: the owner's invite email and the sign-in code email (CONTRACTS §109).

The event holds the person's temporary password, so this module never logs it. If anything fails the event goes back
unchanged and Cognito sends the pool's own invite template (kept in Terraform as the fallback).
"""

from __future__ import annotations

import logging
import os
from typing import Any

from .template import INVITE_SUBJECT, NEW_CODE_SUBJECT, RESET_SUBJECT, SIGNUP_SUBJECT, render_code, render_invite

log = logging.getLogger(__name__)

_INVITE = "CustomMessage_AdminCreateUser"
_CODE = ("CustomMessage_ForgotPassword",)
# §111: a person who signs up themselves gets the code that finishes it (and a new one when they ask again).
_SIGNUP = ("CustomMessage_SignUp", "CustomMessage_ResendCode")


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    try:
        _fill(event)
    except Exception as exc:  # any failure falls back to the pool's own template
        # Only the type: the event holds the temporary password.
        log.error("invite email fell back to the default template: %s", type(exc).__name__)
    return event


def _fill(event: dict[str, Any]) -> None:
    source = event.get("triggerSource", "")
    request = event["request"]
    app_url = os.environ["APP_URL"]
    code = request["codeParameter"]
    response = event.setdefault("response", {})
    if source == _INVITE:
        attrs = request.get("userAttributes") or {}
        meta = request.get("clientMetadata") or {}
        name = str(meta.get("name") or attrs.get("name") or "")
        kind = "reset" if meta.get("kind") == "reset" else "invite"
        email = str(attrs.get("email") or "")
        if not email:
            return
        html = render_invite(
            name=name,
            email=email,
            app_url=app_url,
            code_placeholder=code,
            username_placeholder=request.get("usernameParameter", "{username}"),
            kind=kind,
        )
        response["emailSubject"] = NEW_CODE_SUBJECT if kind == "reset" else INVITE_SUBJECT
        response["emailMessage"] = html
    elif source in _CODE:
        response["emailSubject"] = RESET_SUBJECT
        response["emailMessage"] = render_code(code_placeholder=code, app_url=app_url)
    elif source in _SIGNUP:
        response["emailSubject"] = SIGNUP_SUBJECT
        response["emailMessage"] = render_code(
            code_placeholder=code,
            app_url=app_url,
            subject=SIGNUP_SUBJECT,
            title="Almost there",
            note="Type this code in Clip Factory to finish signing up.",
        )
