"""API Gateway HTTP API (payload v2) → router → JSON response (docs/CONTRACTS.md §5).

API Gateway's CORS configuration answers preflights and adds the CORS headers, so this layer only has to make
sure an OPTIONS request that reaches it is harmless. Every error leaves as
``{"error": {"code", "message"}}`` with a plain-English message; unexpected failures are logged with the
request id and returned as ``internal`` without details. Every error body also carries the API Gateway
``requestId`` next to ``error`` (§19.6), so the owner can hand over one code that finds the one log line.
"""

from __future__ import annotations

import base64
import binascii
import gzip
import json
import os
import re
import time
import traceback
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from . import tenant as tenant_mod
from .app import App, from_env
from .errors import ApiError, bad_request, busy, not_found, too_large
from .log import log

MAX_BODY_BYTES = 64 * 1024
# §96: an answer at least this long leaves gzipped when the browser says it takes gzip (JSON shrinks to a fifth or less).
GZIP_MIN_BYTES = 1024

JsonBody = dict[str, Any]


@dataclass
class Request:
    method: str
    path: str
    query: dict[str, str]
    raw_body: bytes
    user_id: str
    claims: dict[str, Any]
    token: str
    request_id: str
    params: dict[str, str] = field(default_factory=dict)
    started: float = field(default_factory=time.monotonic)  # when the request arrived (time.monotonic)
    # §40.5.6: Your bank's Check now passes the caller's IP address, User-Agent and Accept-Language to Enable Banking
    # for that one read (never stored, never logged). Header names are lower-cased.
    headers: dict[str, str] = field(default_factory=dict)
    source_ip: str = ""
    # §109: who is calling (role, job limit, features). Set by ``dispatch`` on every signed-in route.
    tenant: tenant_mod.Tenant | None = None

    def json(self, max_bytes: int = MAX_BODY_BYTES) -> JsonBody:
        if not self.raw_body.strip():
            return {}
        if len(self.raw_body) > max_bytes:
            raise too_large("The request is too large.")
        try:
            body = json.loads(self.raw_body)
        except (ValueError, UnicodeDecodeError) as e:
            raise bad_request("The request body is not valid JSON.") from e
        if not isinstance(body, dict):
            raise bad_request("The request body must be a JSON object.")
        return body


@dataclass(frozen=True)
class Response:
    status: int
    body: JsonBody | None = None
    headers: dict[str, str] = field(default_factory=dict)


Handler = Callable[[App, Request], Response]


@dataclass(frozen=True)
class Route:
    method: str
    pattern: re.Pattern[str]
    handler: Handler
    public: bool = False
    owner: bool = False  # §109: only the owner may call it (a member gets 403 ``owner_only``)
    # §112: a signed-in route that skips part of the person check. ``"join"``: no profile needed yet (a person who just
    # signed up and whose profile is not there yet); ``"list"``: a person who left the email list may call it.
    exempt: str = ""


def route(
    method: str, path: str, handler: Handler, *, public: bool = False, owner: bool = False, exempt: str = ""
) -> Route:
    """``path`` uses ``{name}`` for one path segment, e.g. ``/v1/jobs/{jobId}``. ``owner=True``: owner only (§109)."""
    regex = re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", path)
    return Route(method, re.compile(f"^{regex}$"), handler, public, owner, exempt)


def ok(body: JsonBody, status: int = 200) -> Response:
    return Response(status, body)


def no_content() -> Response:
    return Response(204)


def _json_response(
    status: int,
    body: JsonBody | None,
    extra_headers: Mapping[str, str] | None = None,
    *,
    gzip_ok: bool = False,
) -> dict[str, Any]:
    headers = {"content-type": "application/json", "cache-control": "no-store"}
    for name, value in (extra_headers or {}).items():
        headers[name.lower()] = value
    text = "" if body is None else json.dumps(body, separators=(",", ":"), ensure_ascii=False)
    out: dict[str, Any] = {"statusCode": status, "headers": headers, "body": text}
    if gzip_ok and len(text) >= GZIP_MIN_BYTES:
        # API Gateway's HTTP API does not compress; the Lambda does (no cost: a few ms of CPU on a long answer).
        packed = gzip.compress(text.encode(), compresslevel=5, mtime=0)
        headers["content-encoding"] = "gzip"
        headers["vary"] = "accept-encoding"
        out["body"] = base64.b64encode(packed).decode("ascii")
        out["isBase64Encoded"] = True
    return out


def _accepts_gzip(event: Mapping[str, Any]) -> bool:
    headers = {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}
    return "gzip" in headers.get("accept-encoding", "").lower()


def error_response(
    status: int,
    code: str,
    message: str,
    request_id: str = "",
    *,
    field: str | None = None,
    extra: Mapping[str, Any] | None = None,
    headers: Mapping[str, str] | None = None,
) -> dict[str, Any]:
    error: JsonBody = {"code": code, "message": message}
    if field:
        error["field"] = field
    error.update(extra or {})
    return _json_response(status, {"error": error, "requestId": request_id}, headers)


def _path(event: Mapping[str, Any]) -> str:
    path = str(event.get("rawPath") or "/")
    stage = (event.get("requestContext") or {}).get("stage")
    # A named stage shows up in rawPath; the $default stage does not.
    if stage and stage != "$default" and path.startswith(f"/{stage}/"):
        path = path[len(stage) + 1 :]
    return path.rstrip("/") or "/"


def _body(event: Mapping[str, Any]) -> bytes:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            return base64.b64decode(raw, validate=False)
        except (ValueError, binascii.Error) as e:
            raise bad_request("The request body could not be read.") from e
    return raw.encode() if isinstance(raw, str) else bytes(raw)


def _claims(event: Mapping[str, Any]) -> dict[str, Any]:
    authorizer = (event.get("requestContext") or {}).get("authorizer") or {}
    claims = (authorizer.get("jwt") or {}).get("claims") or {}
    return dict(claims) if isinstance(claims, Mapping) else {}


def _bearer(event: Mapping[str, Any]) -> str:
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    value = str(headers.get("authorization") or "")
    return value[7:].strip() if value[:7].lower() == "bearer " else ""


INTERNAL_MESSAGE = "Something went wrong in Clip Factory. Try again in a moment."


THROTTLED = frozenset({"ThrottlingException", "ProvisionedThroughputExceededException", "RequestLimitExceeded"})


def dispatch(
    event: Mapping[str, Any],
    app: App | Callable[[], App],
    routes: list[Route],
    *,
    internal_message: str = INTERNAL_MESSAGE,
    feature: str | None = None,
) -> dict[str, Any]:
    """``internal_message`` is the 500 sentence in the calling app's own name (Clips Funded passes its own, §93 K1).
    ``feature``: the app is the owner's only (Clips Funded passes ``"stories"``, §109): anyone else gets 403 before
    any per-person item is read. The ``features.stories`` flag is kept, off; turning it on needs this check and
    that Lambda's table grant widened (and its secret path made per person), see ADR-176."""
    context = event.get("requestContext") or {}
    method = str((context.get("http") or {}).get("method") or "GET").upper()
    path = _path(event)
    request_id = str(context.get("requestId") or "")
    if method == "OPTIONS":
        return {"statusCode": 204, "headers": {"cache-control": "no-store"}, "body": ""}
    route = "unmatched"  # the route's pattern once matched: never the raw path, which holds ids
    try:
        matched: tuple[Route, dict[str, str]] | None = None
        path_known = False
        for candidate in routes:
            m = candidate.pattern.match(path)
            if not m:
                continue
            path_known = True
            if candidate.method == method:
                matched = (candidate, m.groupdict())
                break
        if matched is None:
            if path_known:
                return error_response(405, "bad_request", "That action is not allowed here.", request_id)
            raise not_found("That address does not exist.")
        chosen, params = matched
        route = chosen.pattern.pattern
        claims = _claims(event)
        user_id = str(claims.get("sub") or "")
        if not chosen.public and not user_id:
            raise ApiError(401, "unauthorized", "Please sign in again.")
        request = Request(
            method=method,
            path=path,
            query={str(k): str(v) for k, v in (event.get("queryStringParameters") or {}).items()},
            raw_body=_body(event),
            user_id=user_id,
            claims=claims,
            token=_bearer(event),
            request_id=request_id,
            params=params,
            headers={str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()},
            source_ip=str((context.get("http") or {}).get("sourceIp") or ""),
        )
        resolved = app if isinstance(app, App) else app()
        if not chosen.public:
            if feature:
                request.tenant = tenant_mod.resolve_owner_only(resolved.store, user_id)
            elif chosen.exempt == "join":
                request.tenant = None
            elif chosen.exempt == "list":
                request.tenant = tenant_mod.resolve(resolved.store, user_id, resolved.clock(), allow_left=True)
            else:
                request.tenant = tenant_mod.resolve(resolved.store, user_id, resolved.clock())
            if chosen.owner:
                tenant_mod.require_owner(request.tenant)
        started = time.perf_counter()
        response = chosen.handler(resolved, request)
        # ms: how long the route took (§72), so read-logs can list the slow ones.
        ms = round((time.perf_counter() - started) * 1000)
        log(
            "info",
            "http",
            method=method,
            path=route,
            status=response.status,
            ms=ms,
            requestId=request_id,
        )
        return _json_response(response.status, response.body, response.headers, gzip_ok=_accepts_gzip(event))
    except ApiError as e:
        log("info", "http.error", method=method, path=route, status=e.status, code=e.code, requestId=request_id)
        return error_response(e.status, e.code, e.message, request_id, field=e.field, extra=e.extra, headers=e.headers)
    except Exception as e:
        if _aws_code(e) in THROTTLED:
            return _throttled(method, route, _aws_code(e), request_id)
        log(
            "error",
            "http.internal",
            method=method,
            path=route,
            error=type(e).__name__,
            where=_where(e, 8),
            awsCode=_aws_code(e),
            requestId=request_id,
        )
        return error_response(500, "internal", internal_message, request_id)


def _throttled(method: str, route: str, code: str | None, request_id: str) -> dict[str, Any]:
    """§129: AWS was asked too fast. Nothing is broken: 503, a kind sentence and when to try again."""
    log("warning", "http.throttled", method=method, path=route, awsCode=code, requestId=request_id)
    late = busy()
    return error_response(late.status, late.code, late.message, request_id, extra=late.extra, headers=late.headers)


def _aws_code(e: BaseException) -> str | None:
    """The AWS error code (e.g. ``AccessDeniedException``) of a botocore ``ClientError``: a short code, never a message."""
    code = (
        getattr(e, "response", {}).get("Error", {}).get("Code")
        if isinstance(getattr(e, "response", None), dict)
        else None
    )
    return str(code)[:80] if code else None


def _where(e: BaseException, frames: int = 3) -> str:
    """The last few frames as ``file:line func``: enough to find the bug, with no locals or message text."""
    tail = traceback.extract_tb(e.__traceback__)[-frames:]
    return " < ".join(f"{os.path.basename(f.filename)}:{f.lineno} {f.name}" for f in reversed(tail))


_app: App | None = None


def _get_app() -> App:
    global _app
    if _app is None:
        _app = from_env()
    return _app


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    if event.get("action") == "purge_user" and "requestContext" not in event:
        # §109: the owner deleted a person; the purge runs on its own (an IAM-only direct invoke: API Gateway events
        # always carry requestContext, so nobody on the internet can send this).
        from .users import purge_from_event

        return purge_from_event(_get_app(), event)
    from .routes import ROUTES

    return dispatch(event, _get_app, ROUTES)


def _warm() -> None:
    """§96: on a real Lambda, load the routes and build the app while the container starts (the init phase runs with
    extra CPU and is not part of any request), so a cold request only runs its route. A failure here is only logged: the
    first request then builds the app and shows the real error."""
    if os.environ.get("_HANDLER") != "clipfactory_api.http.handler" or not os.environ.get("TABLE_NAME"):
        return  # not this function's container (tests, the other Lambdas that import this module)
    try:
        from .routes import ROUTES  # noqa: F401

        _get_app()
    except Exception as e:  # never stop the container from starting
        log("warning", "http.warm_failed", error=type(e).__name__)


_warm()
