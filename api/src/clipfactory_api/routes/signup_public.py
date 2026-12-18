"""Self sign-up's public and owner routes (docs/CONTRACTS.md §112).

Public (no sign-in; API Gateway has a route with no authorizer and a low throttle for each): ``GET /v1/signup/status``
and the unsubscribe pair. A mail client's one-tap unsubscribe (RFC 8058) is a POST with a form body, which these ignore:
the address is the whole request. A GET only reads, because mail scanners open every link in a message and must never
unsubscribe anyone; the page's button does the POST.

Owner only: ``GET/PUT /v1/signup/settings`` (the switch, the daily cap and the monthly limit of a new person).
"""

from __future__ import annotations

from .. import maillist, tenant, validate
from ..app import App
from ..errors import ApiError, bad_request
from ..http import Request, Response, ok
from ..mail import token as token_mod
from ..mail.deps import need
from ..signup import config as cfg_mod


def signup_status(app: App, req: Request) -> Response:
    """``{open, full}``. ``open`` false: "Sign-ups are paused for now"; ``full`` true: "Full today, try tomorrow"."""
    return ok(cfg_mod.status(app.store, app.clock()))


def _who(app: App, raw: str) -> str | None:
    return token_mod.verify(raw, need(app).keys())


def unsub_read(app: App, req: Request) -> Response:
    """``{valid, state}``: ``subscribed``, ``left``, ``test`` (the owner's own test email) or ``none``. Never an email."""
    sub = _who(app, req.params["token"])
    if sub is None:
        return ok({"valid": False, "state": "none"})
    if sub == tenant.owner_id(app.store):
        return ok({"valid": True, "state": "test"})
    return ok({"valid": True, "state": maillist.view(tenant.get_profile(app.store, sub, fresh=True))})


def unsub_do(app: App, req: Request) -> Response:
    sub = _who(app, req.params["token"])
    if sub is None:
        raise ApiError(400, "bad_link", "This link is old or broken.")
    if sub == tenant.owner_id(app.store):
        return ok({"valid": True, "state": "test"})  # the owner's test email: nothing to change
    maillist.leave(app.store, sub, app.clock(), why="link")
    return ok({"valid": True, "state": "left"})


def get_settings(app: App, req: Request) -> Response:
    cfg = cfg_mod.read(app.store)
    return ok({**cfg, "usedToday": cfg_mod.used_today(app.store, app.clock()), "maxDailyCap": cfg_mod.MAX_DAILY_CAP})


def put_settings(app: App, req: Request) -> Response:
    body = req.json()
    validate.only_keys(body, {"open", "dailyCap", "jobLimit"})
    if not body:
        raise bad_request("Nothing to change.")
    flag = body.get("open")
    if flag is not None and not isinstance(flag, bool):
        raise bad_request("open must be true or false.", "open")
    cap = body.get("dailyCap")
    if cap is not None and (isinstance(cap, bool) or not isinstance(cap, int) or not 0 <= cap <= cfg_mod.MAX_DAILY_CAP):
        raise bad_request(f"Pick a number from 0 to {cfg_mod.MAX_DAILY_CAP}.", "dailyCap")
    limit = body.get("jobLimit")
    if limit is not None and (
        isinstance(limit, bool) or not isinstance(limit, int) or not 0 <= limit <= tenant.MAX_JOB_LIMIT
    ):
        raise bad_request(f"Pick a number from 0 to {tenant.MAX_JOB_LIMIT}.", "jobLimit")
    cfg_mod.write(app.store, open_=flag, daily_cap=cap, job_limit=limit)
    return get_settings(app, req)
