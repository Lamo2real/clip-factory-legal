"""Cognito's PreSignUp and PostConfirmation triggers for self sign-up (docs/CONTRACTS.md §112, ADR-179).

Cognito's SignUp is a public API, so the checks live here, not in the web form:

* **PreSignUp** (only ``PreSignUp_SignUp``): the owner's switch is on, the sign-up carries the consent of today's words
  (version and hash), and today's cap is not used up. It stores the pending consent proof. Any error refuses the
  sign-up (it fails closed). The owner's own "Add person" (``AdminCreateUser``) passes through untouched. It never
  confirms anyone: the person still has to type the emailed code.
* **PostConfirmation** (only ``ConfirmSignUp``; a forgot-password confirmation is ignored): makes the member. It never
  fails the confirmation: a person it could not make is made by their first signed-in call (``POST /v1/me/join``).

Refusals carry a code in the message that the web reads: ``SIGNUP_CLOSED``, ``SIGNUP_FULL``, ``SIGNUP_NO_CONSENT``,
``SIGNUP_ERROR``. This file imports only boto3 (Cognito waits 5 seconds for a trigger).
"""

from __future__ import annotations

import os
import re
from datetime import UTC, datetime
from typing import Any

from .. import db
from ..log import log
from . import config as cfg_mod
from . import consent as consent_mod
from . import join as join_mod

_EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}$")
_store: db.Store | None = None


class Refused(Exception):
    """The sign-up is refused; the message is the code the web reads."""


def _get_store() -> db.Store:
    global _store
    if _store is None:
        import boto3

        _store = db.Store(boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"]))
    return _store


def handler(event: dict[str, Any], context: object = None) -> dict[str, Any]:
    source = str(event.get("triggerSource") or "")
    now = datetime.now(UTC)
    if source == "PreSignUp_AdminCreateUser":
        return event  # the owner's invitation: no consent asked, never counted
    if source == "PreSignUp_SignUp":
        try:
            pre_sign_up(_get_store(), event, now)
        except Refused as e:
            raise Exception(str(e)) from None  # Cognito shows the message: "PreSignUp failed with error SIGNUP_FULL."
        except Exception as e:
            log("error", "signup.pre_failed", error=type(e).__name__)
            raise Exception("SIGNUP_ERROR") from None
        return event
    if source.startswith("PreSignUp_"):
        raise Exception("SIGNUP_CLOSED")  # external identity providers are not used
    if source == "PostConfirmation_ConfirmSignUp":
        try:
            post_confirmation(_get_store(), event, now)
        except Exception as e:
            log("error", "signup.post_failed", error=type(e).__name__)  # never fail the confirmation
    return event


def pre_sign_up(store: db.Store, event: dict[str, Any], now: datetime) -> None:
    request = event.get("request") or {}
    meta = request.get("clientMetadata") or {}
    email = str((request.get("userAttributes") or {}).get("email") or "").strip().lower()
    cfg = cfg_mod.read(store)
    if not cfg["open"]:
        raise Refused("SIGNUP_CLOSED")
    if meta.get("consent") != "yes" or not consent_mod.is_current(meta.get("version"), meta.get("textHash")):
        raise Refused("SIGNUP_NO_CONSENT")
    if not _EMAIL.match(email):
        raise Refused("SIGNUP_ERROR")
    if not cfg_mod.take_one(store, now, cfg["dailyCap"]):
        raise Refused("SIGNUP_FULL")
    store.put(join_mod.pending_item(email, now))


def post_confirmation(store: db.Store, event: dict[str, Any], now: datetime) -> None:
    attrs = (event.get("request") or {}).get("userAttributes") or {}
    sub = str(attrs.get("sub") or "")
    email = str(attrs.get("email") or "").strip().lower()
    if not sub or not email:
        return
    proof = join_mod.read_pending(store, email)
    if proof is None:
        log("warning", "signup.no_pending", userId=sub)  # the first signed-in call asks for the consent again
        return
    join_mod.create_member(store, sub, email=email, name=str(attrs.get("name") or ""), now=now, proof=proof)
    log("info", "signup.member_made", userId=sub)
