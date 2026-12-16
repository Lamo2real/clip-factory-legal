"""/v1/setup/{platform}/waiting: Post the waiting clips (docs/CONTRACTS.md §17.6, the 2026-12-14 section).

Clips kept before a place was connected wait there (``pending_integration``). Connecting releases them by itself
(``release.release_waiting``), but only as many as fit in the answer's time, never a clip that was still being posted,
and never a TikTok post without the owner's choice or a campaign post. The ones left wait for this tap on the
platform's "When it's done" card: the tap is the owner's Upload for them. It runs the same release (Try again's
steps, §14.5), newest first, and asks before each clip that the account the card showed is still the connected one
(the same-account check): a Connect again to another account in between stops it.

Nothing here reads or writes auto-posting (§46): its switch, schedule and runs are untouched. Only Clip Factory's own
``ACCOUNT#`` and ``POST#`` items in the owner's partition are read, so a Clip Factory clip only ever goes to Clip
Factory's connected account.
"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping
from typing import Any

from .. import posts, release, validate
from ..app import App
from ..errors import ApiError, conflict, not_found
from ..http import Request, Response, ok
from ..log import log
from ..oauth import SETUP_ORDER, label

CHANGED = "The connected account changed. Look at the page again."
NOT_CONNECTED = "{platform} is not connected. Press Connect again."


def _platform(app: App, req: Request) -> str:
    if app.oauth is None:  # like every /v1/setup route (§17.4)
        raise ApiError(503, "unavailable", "Posting setup is not switched on for this app yet.")
    platform = req.params["platform"]
    if platform not in SETUP_ORDER:
        raise not_found("We do not support that platform.")
    return platform


def fingerprint(platform: str, account: Mapping[str, Any]) -> str:
    """A short stand-in for the connected account's identity (the internal ``accountId`` never leaves the API, §17.4):
    the page sends it back with the tap, and it must still match before each clip goes."""
    identity = str(account.get("accountId") or account.get("handle") or account.get("name") or "")
    return hashlib.sha256(f"{platform}|{identity}".encode()).hexdigest()[:16]


def _current(app: App, user_id: str, platform: str) -> str | None:
    account = posts.connected_account(app.store, user_id, platform, consistent=True)
    return fingerprint(platform, account) if account is not None else None


def get_waiting(app: App, req: Request) -> Response:
    """How many clips wait for this place and would go with the tap (0 when it is not connected)."""
    platform = _platform(app, req)
    account = _current(app, req.user_id, platform)
    if account is None:
        return ok({"platform": platform, "clips": 0})
    return ok(
        {
            "platform": platform,
            "clips": len(release.waiting_clips(app.store, req.user_id, platform)),
            "account": account,
        }
    )


def post_waiting(app: App, req: Request) -> Response:
    """The owner's tap: the waiting clips of this place go up, newest first, while the answer's time lasts."""
    platform = _platform(app, req)
    body = req.json()
    validate.only_keys(body, {"account"})
    seen = validate.required_string(body, "account", max_len=64)
    current = _current(app, req.user_id, platform)
    if current is None:
        raise conflict(NOT_CONNECTED.format(platform=label(platform)))
    if current != seen:
        raise conflict(CHANGED)

    def still_same() -> bool:
        return _current(app, req.user_id, platform) == seen

    sent = release.release_waiting(
        app.store,
        app.flows,
        req.user_id,
        platform,
        deadline=req.started + release.ANSWER_SECONDS,
        newest_first=True,
        still_same=still_same,
    )
    left = len(release.waiting_clips(app.store, req.user_id, platform))
    log("info", "waiting.posted", platform=platform, sent=sent, left=left)
    return ok({"platform": platform, "sent": sent, "left": left})
