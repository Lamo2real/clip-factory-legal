"""The signed-in person's own place on the email list (docs/CONTRACTS.md §112).

These routes skip part of the person check (``exempt``): ``/v1/me/list`` and ``/v1/me/list/join`` work for a person who left
the list (that is the "Join the list again" screen), and ``/v1/me/join`` works for a person whose profile is not there yet
(the self-heal when the sign-up trigger could not make it)."""

from __future__ import annotations

from typing import Any

from .. import maillist, tenant, validate
from ..app import App
from ..errors import ApiError, conflict
from ..http import Request, Response, ok
from ..signup import config as cfg_mod
from ..signup import consent as consent_mod
from ..signup import join as join_mod


def _current() -> dict[str, Any]:
    return {
        "version": consent_mod.CONSENT_VERSION,
        "textHash": consent_mod.CONSENT_HASH,
        "parts": dict(consent_mod.PARTS),
        "text": consent_mod.CONSENT_TEXT,
    }


def _member(req: Request) -> None:
    if req.tenant is not None and req.tenant.is_owner:
        raise conflict("The owner is not on the list.")


def get_list(app: App, req: Request) -> Response:
    """``{state, consent, current}``: ``subscribed``, ``left`` or ``none``; the proof kept (time and version, not the
    words); and the words to show above "Join the list again"."""
    _member(req)
    profile = tenant.get_profile(app.store, req.user_id, fresh=True)
    proof = (profile or {}).get("consent")
    consent = {"at": proof.get("at"), "version": proof.get("version")} if isinstance(proof, dict) else None
    return ok({"state": maillist.view(profile), "consent": consent, "current": _current()})


def _agreed(body: dict[str, Any]) -> None:
    validate.only_keys(body, {"version", "textHash"})
    if not consent_mod.is_current(body.get("version"), body.get("textHash")):
        raise ApiError(
            409,
            "consent_changed",
            "The words changed. Read them again and tap once more.",
            extra={"current": _current()},
        )


def join_list(app: App, req: Request) -> Response:
    """``POST /v1/me/list/join {version, textHash}``: "Join the list again". Records the new proof and resumes use."""
    _member(req)
    body = req.json()
    _agreed(body)
    if tenant.get_profile(app.store, req.user_id, fresh=True) is None:
        raise ApiError(403, "no_access", "Sign up first.")
    email = app.email_lookup(req.user_id, req.token) or ""
    if not email:
        raise conflict("We could not read your email address. Sign in again.")
    name = app.name_lookup(req.user_id, req.token) or ""
    maillist.join(app.store, req.user_id, email=email, name=name, now=app.clock(), source="rejoin")
    return ok({"state": "subscribed"})


def join_self_heal(app: App, req: Request) -> Response:
    """``POST /v1/me/join {version?, textHash?}``: a person who confirmed their email but has no profile yet. It finds
    the consent the sign-up stored for their email and makes the profile. With no stored consent (it expired) it needs the
    words agreed again, and only while sign-ups are open. Safe to repeat."""
    owner = tenant.owner_id(app.store)
    if owner is not None and req.user_id == owner:
        return ok({"joined": True})  # the owner needs no profile
    if tenant.get_profile(app.store, req.user_id) is not None:
        return ok({"joined": True})
    if owner is None:
        raise ApiError(503, "setup_pending", "Clip Factory is still being set up. Try again in a minute.")
    email = (app.email_lookup(req.user_id, req.token) or "").strip().lower()
    if not email:
        raise conflict("We could not read your email address. Sign in again.")
    body = req.json()
    validate.only_keys(body, {"version", "textHash"})
    now = app.clock()
    proof = join_mod.read_pending(app.store, email)
    if proof is None:
        if not body:
            raise ApiError(409, "consent_missing", "Tick the box to finish joining.", extra={"current": _current()})
        _agreed(body)
        if not cfg_mod.read(app.store)["open"]:
            raise ApiError(403, "no_access", "Sign-ups are paused for now.")
        proof = consent_mod.proof(now.isoformat(timespec="milliseconds").replace("+00:00", "Z"), "signup")
    name = app.name_lookup(req.user_id, req.token) or ""
    join_mod.create_member(app.store, req.user_id, email=email, name=name, now=now, proof=proof)
    return ok({"joined": True}, 201)
