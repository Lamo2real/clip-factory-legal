"""``cf-prod-stories-api``: Clips Funded's own Lambda (docs/CONTRACTS.md §45.5, §45.24, ADR-76).

API Gateway sends ``ANY /v1/workspaces``, ``ANY /v1/workspaces/{proxy+}`` and the public
``GET /v1/stories-oauth/{platform}/callback`` (§45.13.3) here; every other path still goes to ``cf-prod-api``, whose
route table (``routes.ROUTES``) does not include these routes. The callback is in ``routes.social.CALLBACK_ROUTES``,
kept apart from the JWT table ``routes.ROUTES``. The request handling, JWT claims
and error envelopes are the shared ``http.dispatch`` (used read-only).

One more event comes straight from Clips Funded's agent (§99), never through API Gateway: ``{"settleDesign": {userId,
workspaceId, taskId}}`` when a design task is done, so its job is settled (and a vehicle that saves itself saved) at
once.
"""

from __future__ import annotations

from typing import Any

from ..app import App
from ..http import dispatch

_app: App | None = None


def _get_app() -> App:
    global _app
    if _app is None:
        from ..app import from_env

        _app = from_env()
    return _app


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    if "settleDesign" in event and "requestContext" not in event:
        # §99: Clips Funded's agent says a design task is done (an IAM-only direct invoke, never API Gateway, whose
        # events always carry requestContext): the job is settled now, so a vehicle that saves itself is saved.
        from .routes.vehicle_drafts import settle_for_task

        return settle_for_task(_get_app(), event["settleDesign"])
    from .routes import ROUTES
    from .routes.social import CALLBACK_ROUTES

    return dispatch(
        event,
        _get_app,
        [*ROUTES, *CALLBACK_ROUTES],
        internal_message="Something went wrong in Clips Funded. Try again in a moment.",
        feature="stories",  # §109: the owner's only; a member needs the flag, which is off
    )
