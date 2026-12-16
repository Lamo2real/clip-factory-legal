"""``cf-prod-hooks``: the public REST API for platform webhooks and OAuth callbacks (docs/CONTRACTS.md §14.3).

* ``GET /hooks/{platform}``: subscription checks. Meta (Instagram, Facebook) must echo ``hub.challenge`` when
  ``hub.verify_token`` matches the SSM SecureString ``/cf-prod/hooks/verify-token``; YouTube (PubSubHubbub) must echo
  it for its video feed topics. X's CRC check (``crc_token``) is answered with the X app's consumer secret (§83);
  TikTok has no GET check (501).
* ``POST /hooks/{platform}``: the signature is checked first (``verify_signature``, §83): Meta's
  ``x-hub-signature-256`` (or a deauthorize ``signed_request``), TikTok's ``tiktok-signature`` and X's
  ``x-twitter-webhooks-signature``, with the secret from the platform's app keys. A wrong or missing signature is a
  401; with no secret saved the event is "unverified". The raw event is stored as a ``HOOK#`` item (14-day ``ttl``);
  only a "valid" event is acted on (``hooks_process``: a removed post, a removed app).
* ``POST /hooks/twitch`` and ``POST /hooks/kick`` (§24.4, Follow creators): signed deliveries only (401 otherwise),
  stored once by message id, then the creator's live state changes (``follow.webhooks``).
* ``GET /oauth/{platform}/callback``: the OAuth callback of §17.5 (``oauth.callback``). It always answers ``302`` to
  ``{APP_URL}/settings/posting/setup/{platform}?result={code}`` (a fixed path and a listed code: no open redirect).
  Get paid (§40.6) also comes back here: YouTube's "Allow payment reading" and ``whop`` ("Connect Whop", served on
  this callback only, never on ``/hooks/whop``), each to its fixed Get paid page. So does Your bank (§40.5.5):
  ``bank``, served on this callback only, always to the public page ``{APP_URL}/bank-done?result={code}``.
  On ``connected`` the clips waiting for that place go out (``release``, §17.6): it starts the clip flow on the alias
  in ``CLIP_FLOW_ARN``. A Clips Funded state (``w1.``, §45.13.3) is not handled here: it is forwarded, before
  anything else, with ``302`` to Clips Funded's own callback (``STORIES_OAUTH_CALLBACK``, from configuration) with the
  query passed on unchanged.

Query strings (OAuth ``code``/``state``, Meta's verify token) and bodies are never logged.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import os
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import timedelta
from typing import TYPE_CHECKING, Any, Literal
from urllib.parse import quote, urlencode

from . import db
from .clock import Clock, iso, utcnow
from .ids import ulid
from .log import log
from .oauth import OAuthEnv
from .settings import PLATFORMS

if TYPE_CHECKING:
    from .follow.platforms import FollowEnv
    from .follow.webhooks import KickKeys
    from .release import ClipFlowStarter

MAX_BODY_BYTES = 256 * 1024
MAX_CHALLENGE_CHARS = 512
HOOK_TTL = timedelta(days=14)
TOKEN_CACHE_SECONDS = 300
YOUTUBE_TOPIC = "https://www.youtube.com/xml/feeds/videos.xml"
META = frozenset({"instagram", "facebook"})
# §24: Twitch and Kick send Follow creators' webhooks. They are not posting platforms (never in settings.PLATFORMS),
# have no OAuth callback, and every delivery must be signed.
FOLLOW_HOOKS = ("twitch", "kick")
# §40.6: Connect Whop comes back on the OAuth callback only; Whop never sends webhooks here (/hooks/whop is a 404).
# §40.5.5: so does Your bank's BankID return (/oauth/bank/callback → /bank-done; /hooks/bank is a 404).
CALLBACK_ONLY = ("whop", "bank")
STORIES_STATE = "w1."  # §45.13.3: a Clips Funded OAuth state; its callback is Clips Funded's own
HOOK_PLATFORMS: tuple[str, ...] = PLATFORMS + FOLLOW_HOOKS + CALLBACK_ONLY
KEPT_HEADERS = (
    "content-type",
    "user-agent",
    "x-hub-signature-256",
    "x-hub-signature",
    "x-tiktok-signature",
    "tiktok-signature",
    "x-twitter-webhooks-signature",
    "twitch-eventsub-message-id",
    "twitch-eventsub-message-type",
    "twitch-eventsub-message-timestamp",
    "twitch-eventsub-subscription-type",
    "kick-event-message-id",
    "kick-event-type",
    "kick-event-message-timestamp",
    "kick-event-version",
)
Verdict = Literal["valid", "unverified", "invalid"]
TIKTOK_TOLERANCE_SECONDS = 300  # a TikTok signature older (or newer) than this is a replay
SIGNED = frozenset({"instagram", "facebook", "tiktok", "x"})


def _hmac(secret: str, message: bytes) -> bytes:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).digest()


def _same(given: str, expected: str) -> bool:
    return bool(given) and hmac.compare_digest(given.encode("utf-8"), expected.encode("utf-8"))


def _b64url(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _meta_signed_request(secret: str, raw_body: bytes) -> Verdict:
    """Meta's deauthorize callback: a form body ``signed_request=<b64url sig>.<b64url payload>``, the signature being
    HMAC-SHA256 of the payload part with the app secret."""
    from urllib.parse import parse_qs

    try:
        raw = (parse_qs(raw_body.decode("ascii"), max_num_fields=5).get("signed_request") or [""])[0]
        sig_part, payload_part = raw.split(".", 1)
        given = _b64url(sig_part)
    except (UnicodeDecodeError, ValueError, binascii.Error):
        return "invalid"
    return "valid" if hmac.compare_digest(given, _hmac(secret, payload_part.encode("ascii"))) else "invalid"


def _tiktok_parts(header: str) -> tuple[str, str]:
    parts: dict[str, str] = {}
    for piece in header.split(","):
        key, _, value = piece.partition("=")
        parts[key.strip()] = value.strip()
    return parts.get("t", ""), parts.get("s", "").lower()


def verify_signature(
    platform: str,
    headers: Mapping[str, str],
    raw_body: bytes,
    secret: str | None = None,
    now: float | None = None,
) -> Verdict:
    """Checks a webhook's signature with the platform's signing secret (§83). No secret → "unverified" (the event is
    stored, nothing acts on it, and no real event is lost while the keys are not saved). With a secret, a wrong or
    missing signature is "invalid". YouTube's hub has no secret, so YouTube is always "unverified"."""
    if not secret or platform not in SIGNED:
        return "unverified"
    if platform in META:
        header = headers.get("x-hub-signature-256") or ""
        if not header:
            return _meta_signed_request(secret, raw_body)
        expected = "sha256=" + _hmac(secret, raw_body).hex()
        return "valid" if _same(header.lower(), expected) else "invalid"
    if platform == "tiktok":
        stamp, given = _tiktok_parts(headers.get("tiktok-signature") or headers.get("x-tiktok-signature") or "")
        if not stamp.isdigit() or not given:
            return "invalid"
        if abs((time.time() if now is None else now) - int(stamp)) > TIKTOK_TOLERANCE_SECONDS:
            return "invalid"
        expected = _hmac(secret, stamp.encode("ascii") + b"." + raw_body).hex()
        return "valid" if _same(given, expected) else "invalid"
    header = headers.get("x-twitter-webhooks-signature") or ""
    expected = "sha256=" + base64.b64encode(_hmac(secret, raw_body)).decode("ascii")
    return "valid" if _same(header, expected) else "invalid"


def signing_secret(secrets: Any, platform: str) -> str | None:
    """The secret a platform signs its webhooks with, from its app keys (``{platform}/app``): Meta's App secret and
    TikTok's Client secret are the saved ``clientSecret``; X signs with the app's consumer secret, a separate
    ``consumerSecret`` field (X's OAuth 2 Client Secret is not it). None when it is not saved or cannot be read."""
    if secrets is None or platform not in SIGNED:
        return None
    try:
        app = secrets.read(secrets.name(platform, "app"))
    except Exception as e:  # a throttle or access problem: the event stays "unverified", never lost
        log("warning", "hooks.secret_unreadable", platform=platform, error=type(e).__name__)
        return None
    value = (app or {}).get("consumerSecret" if platform == "x" else "clientSecret")
    return str(value) if value else None


@dataclass
class HooksDeps:
    store: db.Store
    app_url: str
    verify_token: Callable[[], str]
    clock: Clock = field(default=utcnow)
    # Tests may replace the check; None: ``verify_signature`` with the secret from ``secrets`` (§83)
    verify: Callable[[str, Mapping[str, str], bytes], Verdict] | None = None
    secrets: Any = None  # oauth.secrets.Secrets on the platforms prefix; None: every event "unverified", no CRC
    oauth: OAuthEnv | None = None  # None: the callback answers result=error (secrets not configured)
    follow: FollowEnv | None = None  # §24: Twitch's EventSub secret; None: every Twitch delivery is a 401
    kick_keys: KickKeys | None = None  # §24: Kick's public key; None: every Kick delivery is a 401
    flows: ClipFlowStarter | None = None  # §17.6: starts the clip flow for posts released on connect; None: none
    # §45.13.3: Clips Funded's callback base (STORIES_OAUTH_CALLBACK); a w1. state is only forwarded there
    stories_oauth_callback: str = ""
    # §40.5.5: Enable Banking's transport for the bank callback (None: urllib) and the clock of its 25 s deadline
    bank_http: Callable[..., Any] | None = None
    bank_monotonic: Callable[[], float] | None = None


def ssm_token_reader(client: Any, name: str, now: Callable[[], float] = time.time) -> Callable[[], str]:
    """Reads the SecureString with decryption, cached per container for 5 minutes."""
    cache: dict[str, tuple[str, float]] = {}
    lock = threading.Lock()

    def read() -> str:
        with lock:
            hit = cache.get(name)
            if hit and now() - hit[1] < TOKEN_CACHE_SECONDS:
                return hit[0]
        value = str(client.get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"])
        with lock:
            cache[name] = (value, now())
        return value

    return read


def _response(
    status: int, body: Any = None, *, text: str | None = None, headers: Mapping[str, str] | None = None
) -> dict[str, Any]:
    out_headers = {"cache-control": "no-store", "x-content-type-options": "nosniff", **(headers or {})}
    if text is not None:
        out_headers["content-type"] = "text/plain; charset=utf-8"
        payload = text
    elif body is None:
        payload = ""
    else:
        out_headers["content-type"] = "application/json"
        payload = json.dumps(body, separators=(",", ":"))
    return {"statusCode": status, "headers": out_headers, "body": payload, "isBase64Encoded": False}


def _error(status: int, code: str, message: str) -> dict[str, Any]:
    return _response(status, {"error": {"code": code, "message": message}})


def _query(event: Mapping[str, Any]) -> dict[str, str]:
    raw = event.get("queryStringParameters") or {}
    return {str(k): str(v) for k, v in raw.items()} if isinstance(raw, Mapping) else {}


def _headers(event: Mapping[str, Any]) -> dict[str, str]:
    raw = event.get("headers") or {}
    return {str(k).lower(): str(v) for k, v in raw.items()} if isinstance(raw, Mapping) else {}


def handle(event: Mapping[str, Any], deps: HooksDeps) -> dict[str, Any]:
    method = str(event.get("httpMethod") or "GET").upper()
    resource = str(event.get("resource") or "")
    params = event.get("pathParameters") or {}
    platform = str(params.get("platform") or "") if isinstance(params, Mapping) else ""
    request_id = str((event.get("requestContext") or {}).get("requestId") or "")
    if (
        platform not in HOOK_PLATFORMS
        or (platform in FOLLOW_HOOKS and resource != "/hooks/{platform}")
        or (platform in CALLBACK_ONLY and resource != "/oauth/{platform}/callback")
    ):
        log("info", "hooks.unknown_platform", method=method, resource=resource, requestId=request_id)
        return _error(404, "not_found", "We do not support that platform.")
    try:
        if platform in FOLLOW_HOOKS and method == "POST":
            out = _follow_hook(platform, event, deps)
        elif platform in FOLLOW_HOOKS:
            out = _error(404, "not_found", "That address does not exist.")
        elif resource == "/hooks/{platform}" and method == "GET":
            out = _verify_subscription(platform, _query(event), deps)
        elif resource == "/hooks/{platform}" and method == "POST":
            out = _receive(platform, event, deps)
        elif resource == "/oauth/{platform}/callback" and method == "GET":
            out = _oauth_callback(platform, event, deps)
        else:
            out = _error(404, "not_found", "That address does not exist.")
    except Exception as e:
        log("error", "hooks.internal", platform=platform, error=type(e).__name__, requestId=request_id)
        out = _error(500, "internal", "Something went wrong on our side. Please try again.")
    log(
        "info",
        "hooks",
        method=method,
        resource=resource,
        platform=platform,
        status=out["statusCode"],
        requestId=request_id,
    )
    return out


def _oauth_callback(platform: str, event: Mapping[str, Any], deps: HooksDeps) -> dict[str, Any]:
    from .oauth import callback

    if str(_query(event).get("state") or "").startswith(STORIES_STATE):
        return _forward_to_stories(platform, event, deps)
    result = "error"
    if deps.oauth is not None:
        try:
            result = callback.handle_callback(
                platform,
                _query(event),
                deps.store,
                deps.oauth,
                deps.flows,
                bank_http=deps.bank_http,
                bank_monotonic=deps.bank_monotonic,
            )
        except Exception as e:  # the owner always lands on the setup page with a plain sentence
            log("error", "hooks.oauth_failed", platform=platform, error=type(e).__name__)
            result = "error"
    headers = {"location": callback.location(deps.app_url, platform, result), "referrer-policy": "no-referrer"}
    return _response(302, headers=headers)


def _forward_to_stories(platform: str, event: Mapping[str, Any], deps: HooksDeps) -> dict[str, Any]:
    """§45.13.3: a ``w1.`` state is Clips Funded': ``302`` to ``{STORIES_OAUTH_CALLBACK}/{platform}/callback`` with
    every query parameter passed on as it came (the target is configuration, never the request). Nothing is read or
    written here; without a configured target the owner lands on Clips Funded's Connections page."""
    base = deps.stories_oauth_callback.rstrip("/")
    if base.startswith("https://"):
        raw = event.get("multiValueQueryStringParameters")
        if isinstance(raw, Mapping) and raw:
            pairs = [(str(k), str(v)) for k, values in raw.items() for v in (values or [])]
        else:
            pairs = list(_query(event).items())
        target = f"{base}/{platform}/callback?{urlencode(pairs, quote_via=quote)}"
    else:
        target = f"{deps.app_url.rstrip('/')}/stories/connections?platform={platform}&result=error"
    return _response(302, headers={"location": target, "referrer-policy": "no-referrer"})


def _challenge(query: Mapping[str, str]) -> str | None:
    value = query.get("hub.challenge")
    return value if value and len(value) <= MAX_CHALLENGE_CHARS else None


def _verify_subscription(platform: str, query: Mapping[str, str], deps: HooksDeps) -> dict[str, Any]:
    if platform in META:
        challenge = _challenge(query)
        given = query.get("hub.verify_token") or ""
        expected = deps.verify_token()
        matches = bool(given and expected) and hmac.compare_digest(given.encode(), expected.encode())
        if query.get("hub.mode") != "subscribe" or not matches or challenge is None:
            return _error(403, "forbidden", "The verify token does not match.")
        return _response(200, text=challenge)
    if platform == "youtube":
        challenge = _challenge(query)
        topic = query.get("hub.topic") or ""
        if (
            query.get("hub.mode") not in {"subscribe", "unsubscribe"}
            or not topic.startswith(YOUTUBE_TOPIC)
            or challenge is None
        ):
            return _error(400, "bad_request", "This is not a valid YouTube subscription check.")
        return _response(200, text=challenge)
    if platform == "x":
        token = query.get("crc_token") or ""
        secret = signing_secret(deps.secrets, "x")
        if secret and 0 < len(token) <= MAX_CHALLENGE_CHARS:
            reply = "sha256=" + base64.b64encode(_hmac(secret, token.encode("utf-8"))).decode("ascii")
            return _response(200, {"response_token": reply})
        if secret:
            return _error(400, "bad_request", "This is not a valid X CRC check.")
    return _error(501, "not_implemented", "Webhooks for this platform arrive in the next phase.")


def _raw_body(event: Mapping[str, Any]) -> tuple[bytes, str, Literal["text", "base64"]]:
    raw = event.get("body") or ""
    text = raw if isinstance(raw, str) else ""
    if event.get("isBase64Encoded"):
        try:
            return base64.b64decode(text, validate=True), text, "base64"
        except (ValueError, binascii.Error):
            return b"", text, "base64"
    return text.encode("utf-8"), text, "text"


def _receive(platform: str, event: Mapping[str, Any], deps: HooksDeps) -> dict[str, Any]:
    body, stored, encoding = _raw_body(event)
    if len(body) > MAX_BODY_BYTES or len(stored) > MAX_BODY_BYTES * 4 // 3 + 4:
        return _error(413, "too_large", "The event is too large.")
    headers = _headers(event)
    now = deps.clock()
    if deps.verify is not None:
        verdict = deps.verify(platform, headers, body)
    else:
        verdict = verify_signature(platform, headers, body, signing_secret(deps.secrets, platform), now.timestamp())
    if verdict == "invalid":
        log("warning", "hooks.bad_signature", platform=platform)
        return _error(401, "unauthorized", "The signature does not match.")
    handled: list[str] = []
    if verdict == "valid":
        from . import hooks_process

        handled = hooks_process.process(platform, headers, body, store=deps.store, secrets=deps.secrets, now=now)
    hook_id = ulid()
    deps.store.put(
        {
            "pk": f"HOOK#{platform}",
            "sk": f"HOOK#{hook_id}",
            "type": "hook",
            "platform": platform,
            "receivedAt": iso(now),
            "headers": {k: headers[k] for k in KEPT_HEADERS if k in headers},
            "body": stored,
            "bodyEncoding": encoding,
            "signature": verdict,
            "ttl": int((now + HOOK_TTL).timestamp()),
            **({"handled": handled} if handled else {}),
        }
    )
    log("info", "hooks.stored", platform=platform, hookId=hook_id, size=len(body), signature=verdict)
    return _response(200, {"ok": True})


def _follow_hook(platform: str, event: Mapping[str, Any], deps: HooksDeps) -> dict[str, Any]:
    """Twitch EventSub and Kick (§24.4): verified first, stored once, then the live state changes."""
    from .follow import webhooks

    body, stored, _encoding = _raw_body(event)
    if len(body) > MAX_BODY_BYTES or len(stored) > MAX_BODY_BYTES * 4 // 3 + 4:
        return _error(413, "too_large", "The event is too large.")
    headers = _headers(event)
    now = deps.clock()
    if platform == "twitch":
        if deps.follow is None:
            return _error(401, "unauthorized", "The signature does not match.")
        outcome = webhooks.twitch(deps.store, deps.follow, headers, body, now)
    else:
        if deps.kick_keys is None:
            return _error(401, "unauthorized", "The signature does not match.")
        outcome = webhooks.kick(deps.store, deps.kick_keys, headers, body, now)
    log("info", "hooks.follow", platform=platform, status=outcome.status, outcome=outcome.note)
    if outcome.text is not None:
        return _response(outcome.status, text=outcome.text)
    return _response(outcome.status, outcome.body)


_deps: HooksDeps | None = None


def _from_env() -> HooksDeps:
    import boto3
    from botocore.config import Config

    from .app import region, table
    from .oauth import money_scopes_from_config, payment_scopes_from_config, scopes_from_config
    from .oauth.secrets import PREFIX, Secrets
    from .stats import config

    env = os.environ
    ssm = boto3.client("ssm", region_name=region(), config=Config(retries={"mode": "standard"}, read_timeout=3))
    store = db.Store(table(env["TABLE_NAME"]))
    oauth = None
    if env.get("OAUTH_STATE_SECRET"):
        sm = boto3.client(
            "secretsmanager", region_name=region(), config=Config(retries={"mode": "standard"}, read_timeout=5)
        )
        secrets = Secrets(sm, env.get("SECRET_PREFIX") or PREFIX)
        state_name = env["OAUTH_STATE_SECRET"]
        oauth = OAuthEnv(
            secrets=secrets,
            app_url=env["APP_URL"],
            hooks_url=env.get("HOOKS_URL", ""),
            state_key=lambda: secrets.read_text(state_name).encode(),
            graph_version=config.load().graph_api_version,
            scopes=scopes_from_config(),
            money_scopes=money_scopes_from_config(),
            payment_scopes=payment_scopes_from_config(),
        )
    from .follow.platforms import FollowEnv
    from .follow.webhooks import KickKeys
    from .platforms.base import urllib_client

    follow_sm = boto3.client(
        "secretsmanager", region_name=region(), config=Config(retries={"mode": "standard"}, read_timeout=5)
    )
    flows = None
    if env.get("CLIP_FLOW_ARN"):
        from .flow_client import FlowClient, make_client

        flows = FlowClient(make_client(region()), "", env["CLIP_FLOW_ARN"])  # the clip flow only, never the job flow
    platform_secrets = Secrets(follow_sm, env.get("SECRET_PREFIX") or PREFIX)
    return HooksDeps(
        store=store,
        app_url=env["APP_URL"],
        verify_token=ssm_token_reader(ssm, env.get("VERIFY_TOKEN_PARAM", "/cf-prod/hooks/verify-token")),
        oauth=oauth,
        follow=FollowEnv(secrets=platform_secrets, hooks_url=env.get("HOOKS_URL", "")),
        secrets=platform_secrets,
        kick_keys=KickKeys(urllib_client),
        flows=flows,
        stories_oauth_callback=env.get("STORIES_OAUTH_CALLBACK", ""),
    )


def get_deps(factory: Callable[[], HooksDeps] = _from_env) -> HooksDeps:
    global _deps
    if _deps is None:
        _deps = factory()
    return _deps


def handler(event: dict[str, Any], _context: Any = None) -> dict[str, Any]:
    return handle(event, get_deps())
