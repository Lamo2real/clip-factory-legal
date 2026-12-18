"""/v1/users: the owner's People (docs/CONTRACTS.md §109). Every route is owner only (``route(..., owner=True)``)."""

from __future__ import annotations

from .. import reviews, tenant, users, validate
from ..app import App
from ..errors import ApiError, bad_request
from ..http import Request, Response, ok


def _target(app: App, req: Request) -> str:
    """The person in the path. Never the owner and never yourself: you cannot pause, limit or delete either."""
    user_id = req.params["id"]
    if not tenant.is_user_id(user_id):
        raise ApiError(404, "not_found", "We could not find that person.")
    if user_id == req.user_id or user_id == tenant.owner_id(app.store):
        raise ApiError(403, "forbidden", "You cannot change the owner.")
    return user_id


def list_users(app: App, req: Request) -> Response:
    return ok(users.list_people(app))


def create(app: App, req: Request) -> Response:
    body = req.json()
    validate.only_keys(body, {"name", "email", "jobLimit"})
    person = users.create_person(
        app, req.user_id, name=body.get("name"), email=body.get("email"), job_limit=body.get("jobLimit")
    )
    return ok({"user": person}, 201)


def patch(app: App, req: Request) -> Response:
    user_id = _target(app, req)
    body = req.json()
    validate.only_keys(body, {"name", "jobLimit", "enabled"})
    if not body:
        raise bad_request("Nothing to change.")
    person = users.update_person(
        app, user_id, name=body.get("name"), job_limit=body.get("jobLimit"), enabled=body.get("enabled")
    )
    return ok({"user": person})


def resend(app: App, req: Request) -> Response:
    user_id = _target(app, req)
    return ok(users.resend(app, user_id))


def delete(app: App, req: Request) -> Response:
    user_id = _target(app, req)
    body = req.json()
    validate.only_keys(body, {"confirm"})
    if body.get("confirm") is not True:
        raise bad_request("Say confirm to delete.", "confirm")
    return ok({"user": users.delete_person(app, user_id)}, 202)


def get_reviews(app: App, req: Request) -> Response:
    """``GET /v1/users/app-reviews`` → ``{reviews: {meta, google, tiktok}}``, each ``todo``, ``sent`` or ``approved``."""
    return ok({"reviews": reviews.read(app.store)})


def put_reviews(app: App, req: Request) -> Response:
    """``PUT /v1/users/app-reviews`` ``{review, state}`` → the same shape. The owner's own memory aid (§110)."""
    body = req.json()
    validate.only_keys(body, {"review", "state"})
    return ok({"reviews": reviews.write(app.store, body.get("review"), body.get("state"), app.clock())})
