"""/v1/setup and /v1/accounts: the posting setup list, keys, Check it, Connect and Disconnect (docs/CONTRACTS.md §17.4).

Keys and tokens go to Secrets Manager only: a response carries masked hints, never a key; nothing here logs one.

A member uses the owner's developer app with one tap (``keysMode`` "shared") or their own, through the same steps
(``own``, §124). Which keys are used is ``oauth.appkeys``'s to say; the scope is always the signed-in user's.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from .. import posts, release, tenant, tiktok_account, validate
from ..app import App
from ..clock import iso
from ..errors import ApiError, bad_request, conflict, not_found
from ..http import Request, Response, no_content, ok
from ..ids import ulid
from ..log import log
from ..oauth import (
    META,
    MONEY_GRANT,
    PAYMENTS_GRANT,
    PKCE,
    SETUP_ORDER,
    STATE_SECONDS,
    OAuthEnv,
    appkeys,
    callback,
    formats,
    label,
    money_capable,
    providers,
    setup,
    state,
    state_label,
)
from ..oauth.providers import AppKeys
from ..oauth.tokens import ReconnectNeededError, SecretsTokenProvider
from ..platforms import errors as platform_errors
from ..platforms.base import NotConnectedError, RetryablePublishError, obj

TIKTOK_FILE = re.compile(r"^tiktok[A-Za-z0-9_-]{4,64}\.txt$")
MAX_FILE_BYTES = 4096
REVIEW_STATES = ("draft", "in_review", "live", "not_approved")
KEYS_MODES = (appkeys.SHARED, appkeys.OWN)
TTFILE = "ttfile"  # ``ACCTOWNER ttfile#{filename}``: whose verification file it is (§124)
MAX_MEMBER_FILES = 3
# TikTok's verification file is this one line; a member's file may be nothing else.
TIKTOK_SIGNATURE = re.compile(r"^tiktok-developers-site-verification=[A-Za-z0-9_-]{8,128}\s*$")
FILE_TAKEN = "That file is already in use. Download your own from TikTok."


def _platform(req: Request) -> str:
    platform = req.params["platform"]
    if platform not in SETUP_ORDER:
        raise not_found("We do not support that platform.")
    return platform


def _env(app: App) -> OAuthEnv:
    if app.oauth is None:
        raise ApiError(503, "unavailable", "Posting setup is not switched on for this app yet.")
    return app.oauth


def _owner_email(app: App, req: Request) -> str:
    return str(req.claims.get("email") or app.email_lookup(req.user_id, req.token) or "")


def _scope(app: App, req: Request) -> str:
    """Whose secrets this request may touch: "" is the owner. A member is never "", whatever the store says."""
    scope = tenant.secret_scope(app.store, req.user_id)
    if not scope and req.tenant is not None and not req.tenant.is_owner:
        raise ApiError(503, "unavailable", "Try again in a moment.")
    return scope


def _setups(app: App, req: Request) -> list[dict[str, Any]]:
    env = _env(app)
    secrets = env.secrets
    return setup.all_setups(
        app.store,
        req.user_id,
        app.clock(),
        keys_saved=lambda p: secrets.read(secrets.name(p, "app")) is not None,  # the owner's app (read for members)
    )


def _entry(app: App, req: Request, platform: str) -> dict[str, Any]:
    return next(s for s in _setups(app, req) if s["platform"] == platform)


def _setup_body(app: App, req: Request, platform: str) -> Response:
    return ok({"setup": _entry(app, req, platform)})


def _own_only(app: App, req: Request, platform: str) -> None:
    """A member's keys routes act on their own app only: never a write to the owner's (§124)."""
    if _entry(app, req, platform)["keysMode"] != appkeys.OWN:
        raise ApiError(409, "shared_mode", f"{label(platform)} uses one tap. Pick your own keys first.")


# --- the list --------------------------------------------------------------------------------------------------


def get_setup(app: App, req: Request) -> Response:
    env = _env(app)
    found = _setups(app, req)
    return ok(
        {
            "platforms": found,
            "ready": sum(1 for s in found if s["ready"]),
            "values": setup.values(env, _owner_email(app, req)),
        }
    )


def get_platform(app: App, req: Request) -> Response:
    _env(app)
    return _setup_body(app, req, _platform(req))


def patch_platform(app: App, req: Request) -> Response:
    platform = _platform(req)
    _env(app)
    body = req.json()
    now = app.clock()
    scope = _scope(app, req)
    if "keysMode" in body:
        validate.only_keys(body, {"keysMode"})
        return _pick_mode(app, req, platform, scope, body.get("keysMode"))
    # A member ticking through their own steps has chosen them: the screen must not flip to one tap under their hands.
    own = bool(scope) and _entry(app, req, platform)["keysMode"] == appkeys.OWN
    sticky: dict[str, Any] = {"keysMode": appkeys.OWN} if own else {}
    if "gate" in body:
        validate.only_keys(body, {"gate", "state"})
        if platform != "tiktok" or body.get("gate") != "app_review":
            raise bad_request("Only TikTok's app review status can be picked here.")
        value = body.get("state")
        if value not in REVIEW_STATES:
            raise bad_request("Pick Draft, In review, Live or Not approved.")
        setup.set_gate(
            app.store, req.user_id, platform, "app_review", state=setup.APP_REVIEW[value], now=now, value=value
        )
        if sticky:
            setup.record(app.store, req.user_id, platform, now, sticky)
        return _setup_body(app, req, platform)
    validate.only_keys(body, {"step", "done"})
    step = body.get("step")
    if not isinstance(step, str) or not setup.STEP_ID.match(step):
        raise bad_request("That step is not known.")
    done = validate.boolean(body.get("done"), "done")
    if done:
        current = setup.item(app.store, req.user_id, platform).get("stepsDone") or []
        if step not in current and len(current) >= setup.MAX_STEPS:
            raise bad_request("Too many steps are ticked.")
        setup.record(app.store, req.user_id, platform, now, sticky, add_steps=[step])
    else:
        setup.record(app.store, req.user_id, platform, now, sticky, drop_steps=[step])
    return _setup_body(app, req, platform)


def _pick_mode(app: App, req: Request, platform: str, scope: str, mode: Any) -> Response:
    """A member picks one tap or their own app. Nothing connected changes: a token keeps the app that issued it."""
    if not scope:
        raise bad_request("Only people you added pick this.")
    if mode not in KEYS_MODES:
        raise bad_request("Pick one tap or your own keys.")
    if mode == appkeys.SHARED:
        account = setup.account_item(app.store, req.user_id, platform) or {}
        if not _entry(app, req, platform)["sharedAvailable"] and not setup.shared_connection(account):
            raise conflict(f"One tap is not ready for {label(platform)} yet.")
    setup.record(app.store, req.user_id, platform, app.clock(), {"keysMode": mode}, remove=["check"])
    return _setup_body(app, req, platform)


# --- keys ----------------------------------------------------------------------------------------------------------


def put_keys(app: App, req: Request) -> Response:
    platform = _platform(req)
    env = _env(app)
    scope = _scope(app, req)
    if scope:
        _own_only(app, req, platform)
    body = req.json()
    validate.only_keys(body, formats.KEY_NAMES)
    needed = formats.needs(platform)
    if "configId" in body and "configId" not in needed:
        raise bad_request(f"{label(platform)} does not use a Configuration ID.")
    for name in needed:
        if body.get(name) in (None, ""):
            raise bad_request(
                {
                    "clientId": "Paste the first key.",
                    "clientSecret": "Paste the secret.",
                    "configId": "Paste the Configuration ID.",
                }[name]
            )
    cleaned = {name: formats.check(platform, name, body[name]) for name in needed}
    now = app.clock()
    previous = setup.item(app.store, req.user_id, platform)
    changed = previous.get("keysClientId") not in (None, cleaned["clientId"])
    # The old token was issued to the old app: it can only be revoked with the old keys, so read them first.
    choice = appkeys.OWN if scope else appkeys.SHARED
    old_keys = appkeys.for_choice(env, platform, scope, choice) if changed else None
    secret: dict[str, Any] = {**cleaned, "userId": req.user_id, "savedAt": iso(now)}
    env.secrets.write(env.secrets.name(platform, "app", scope), secret, platform=platform)
    if changed:
        account = setup.account_item(app.store, req.user_id, platform) or {}
        # A member's connection through the shared app is not this app's: it stays until they Connect again.
        if account.get("status") not in (None, "not_connected") and appkeys.choice_of(account) == choice:
            _disconnect(app, env, req.user_id, platform, reason="keys_changed", keys=old_keys)
    setup.record(
        app.store,
        req.user_id,
        platform,
        now,
        {
            "keysSavedAt": iso(now),
            "keyHints": {name: formats.hint(name, value) for name, value in cleaned.items()},
            "keysClientId": cleaned["clientId"],
            **({"keysMode": appkeys.OWN} if scope else {}),
        },
        remove=["check"],
    )
    log("info", "setup.keys_saved", platform=platform, changed=changed)
    return _setup_body(app, req, platform)


def delete_keys(app: App, req: Request) -> Response:
    platform = _platform(req)
    env = _env(app)
    scope = _scope(app, req)
    if scope:
        _own_only(app, req, platform)
    account = setup.account_item(app.store, req.user_id, platform) or {}
    if not scope or appkeys.choice_of(account) == appkeys.OWN:
        _disconnect(app, env, req.user_id, platform)
    env.secrets.delete(env.secrets.name(platform, "app", scope))
    setup.record(
        app.store, req.user_id, platform, app.clock(), remove=["keysSavedAt", "keyHints", "keysClientId", "check"]
    )
    log("info", "setup.keys_deleted", platform=platform)
    return no_content()


# --- Check it ------------------------------------------------------------------------------------------------------


def check(app: App, req: Request) -> Response:
    platform = _platform(req)
    env = _env(app)
    scope = _scope(app, req)
    mode = _entry(app, req, platform)["keysMode"] if scope else appkeys.SHARED
    keys = appkeys.for_choice(env, platform, scope, mode)
    if keys is None:
        raise conflict(_no_keys(platform, scope, mode))
    now = app.clock()
    code, message = providers.check_keys(env, platform, keys)
    result: dict[str, Any] = {"at": iso(now), "ok": code == "ok", "code": code, "message": message, "account": "none"}
    account = setup.account_item(app.store, req.user_id, platform) or {}
    if code == "ok" and account.get("status") in {"connected", "needs_reconnect"}:
        result.update(_check_account(app, env, platform, account, started=req.started))
    elif code == "ok":
        result.update({"code": "not_connected", "message": providers.check_message("not_connected", platform)})
    setup.record(app.store, req.user_id, platform, now, {"check": result})
    return ok({"check": result, "setup": _entry(app, req, platform)})


def _no_keys(platform: str, scope: str, mode: str) -> str:
    if scope and mode == appkeys.SHARED:  # nothing for a member to paste
        return f"{label(platform)} is not available yet."
    return f"Paste your {label(platform)} keys first."


def _check_account(
    app: App, env: OAuthEnv, platform: str, account: dict[str, Any], *, started: float
) -> dict[str, Any]:
    tokens = SecretsTokenProvider(app.store, env)
    try:
        creds = tokens.credentials(platform, account)
    except ReconnectNeededError:
        return _dead(platform)
    except NotConnectedError:
        return {"code": "not_connected", "message": providers.check_message("not_connected", platform)}
    except Exception as e:
        log("warning", "setup.check_token_failed", platform=platform, error=type(e).__name__)
        return {"ok": False, "code": "platform_down", "message": providers.check_message("platform_down", platform)}
    verdict = providers.check_profile(env, platform, creds.app, creds.data, creds.access_token)
    now = app.clock()
    if verdict == "dead":
        tokens.mark_dead(platform, account)
        return _dead(platform)
    if verdict == "credits_empty":
        setup.set_gate(app.store, str(account.get("userId")), platform, "credits", state="action", now=now)
        return {
            "ok": False,
            "code": "credits_empty",
            "message": providers.check_message("credits_empty", platform),
            "account": "ok",
        }
    if verdict == "platform_down":
        return {"ok": False, "code": "platform_down", "message": providers.check_message("platform_down", platform)}
    if account.get("status") == "needs_reconnect":
        user_id = str(account.get("userId"))
        setup.mark_account(app.store, user_id, platform, now, remove=["reason"], status="connected")
        # Connected again: the waiting clips go out, done before the answer is due (§17.6). Never raises.
        release.release_waiting(app.store, app.flows, user_id, platform, deadline=started + release.ANSWER_SECONDS)
    return {"account": "ok", "message": f"Everything works. Clip Factory can post to {label(platform)}."}


def _dead(platform: str) -> dict[str, Any]:
    return {
        "ok": False,
        "code": "token_dead",
        "message": providers.check_message("token_dead", platform),
        "account": "dead",
    }


# --- TikTok verification file --------------------------------------------------------------------------------------


def tiktok_file(app: App, req: Request) -> Response:
    _env(app)
    body = req.json()
    validate.only_keys(body, {"filename", "content"})
    filename = body.get("filename")
    content = body.get("content")
    if not isinstance(filename, str) or not TIKTOK_FILE.match(filename):
        raise bad_request("Use the file TikTok gave you. Its name starts with tiktok and ends with .txt.")
    if (
        not isinstance(content, str)
        or not content.strip()
        or len(content.encode()) > MAX_FILE_BYTES
        or any(not (32 <= ord(c) < 127 or c in "\r\n\t") for c in content)
    ):
        raise bad_request("That is not TikTok's file. Download it again from TikTok.")
    if app.web_files is None:
        raise ApiError(503, "unavailable", "Posting setup is not switched on for this app yet.")
    scope = _scope(app, req)
    if scope:
        _claim_file(app, req.user_id, filename, content)
        setup.record(app.store, req.user_id, "tiktok", app.clock(), add_files=[filename])
        app.web_files.put(filename, content)
    else:
        app.web_files.put(filename, content)
        setup.record(app.store, req.user_id, "tiktok", app.clock(), add_files=[filename])
        # The owner's file is the owner's, whoever named it first.
        app.store.put(
            {
                "pk": tenant.acct_pk(),
                "sk": tenant.acct_sk(TTFILE, filename),
                "type": "acctowner",
                "userId": req.user_id,
                "platform": TTFILE,
            }
        )
    log("info", "setup.tiktok_file", action="put")
    return _setup_body(app, req, "tiktok")


def _claim_file(app: App, user_id: str, filename: str, content: str) -> None:
    """A member's file sits at the web root beside everyone's: only TikTok's own format, one person per name, at most
    ``MAX_MEMBER_FILES`` each, and never one of the owner's."""
    if not TIKTOK_SIGNATURE.match(content):
        raise bad_request("That is not TikTok's file. Download it again from TikTok.")
    owner = tenant.owner_id(app.store)
    if owner and filename in (setup.item(app.store, owner, "tiktok").get("files") or []):
        raise conflict(FILE_TAKEN)
    mine = set(setup.item(app.store, user_id, "tiktok").get("files") or [])
    if filename not in mine and len(mine) >= MAX_MEMBER_FILES:
        raise conflict(f"You have {MAX_MEMBER_FILES} files. Remove one first.")
    if not tenant.claim_account(app.store, user_id, TTFILE, filename):
        raise conflict(FILE_TAKEN)


def delete_tiktok_file(app: App, req: Request) -> Response:
    _env(app)
    filename = req.params["filename"]
    if not TIKTOK_FILE.match(filename):
        raise not_found("We could not find that file.")
    if app.web_files is None:
        raise ApiError(503, "unavailable", "Posting setup is not switched on for this app yet.")
    if _scope(app, req) and tenant.account_holder(app.store, TTFILE, filename) != req.user_id:
        raise not_found("We could not find that file.")
    app.web_files.delete(filename)
    setup.record(app.store, req.user_id, "tiktok", app.clock(), drop_files=[filename])
    holder = tenant.account_holder(app.store, TTFILE, filename)
    if holder:
        tenant.release_account(app.store, holder, TTFILE, filename)
    log("info", "setup.tiktok_file", action="delete")
    return no_content()


# --- accounts: connect, choose, disconnect, TikTok creator info ---------------------------------------------------


def list_accounts(app: App, req: Request) -> Response:
    _env(app)
    return ok({"accounts": posts.accounts(app.store, req.user_id)})


def connect(app: App, req: Request) -> Response:
    platform = _platform(req)
    env = _env(app)
    body = req.json()
    validate.only_keys(body, {"grant"})
    grant = body.get("grant")
    if grant is not None and grant not in (MONEY_GRANT, PAYMENTS_GRANT):
        raise bad_request('grant can be "money" or "payments".')
    money = grant == MONEY_GRANT
    payments = grant == PAYMENTS_GRANT
    scope = _scope(app, req)
    if payments:
        tenant.require_owner(req.tenant)  # Get paid is the owner's: its AdSense token is one app-wide secret
    choice = appkeys.SHARED
    if money and (held := posts.connected_account(app.store, req.user_id, platform)) is not None:
        # §25.4: money reading goes on top of the connection, so it uses the app that issued its token (§124).
        token = env.secrets.read(env.secrets.name(platform, "token", scope), fresh=True)
        choice = appkeys.choice_of(token or held)
        keys = appkeys.for_token(env, platform, scope, token or {"appChoice": choice})
    else:
        if scope:
            choice = _entry(app, req, platform)["keysMode"]
        keys = appkeys.for_choice(env, platform, scope, choice)
    if payments:
        # §40.6 "Allow payment reading": YouTube only, with its saved keys; YouTube need not be connected.
        if not env.payment_scopes.get(platform):
            raise bad_request(f"{label(platform)} does not share payments with apps, so there is nothing to allow.")
        if keys is None:
            raise conflict("Paste your YouTube keys first. Tap Set up YouTube.")
    elif keys is None or (platform in {"instagram", "facebook"} and not keys.config_id):
        raise conflict(_no_keys(platform, scope, choice))
    if money:
        # §25.4 "Allow money reading": only where it means something, and only on top of a working connection.
        if not money_capable(env, platform):
            raise bad_request(f"{label(platform)} does not share money with apps, so there is nothing to allow.")
        if posts.connected_account(app.store, req.user_id, platform) is None:
            raise conflict(f"Connect {label(platform)} first in Settings › Posting › Set up posting.")
    now = app.clock()
    if platform in {"instagram", "facebook"}:
        _drop_pending(app, env, req.user_id, platform)  # a new Connect never leaves an old list of Page tokens behind
    exp = int(now.timestamp()) + STATE_SECONDS
    key = env.state_key()
    nonce = state.new_nonce()
    signed = state.sign(key, state_label(platform, grant), nonce, exp)  # payments: its own label (§40.6)
    app.store.put(
        {
            "pk": setup.oauth_pk(nonce),
            "sk": setup.OAUTH_SK,
            "type": "oauth",
            "userId": req.user_id,
            "platform": platform,
            "redirectUri": env.redirect_uri(platform),
            "createdAt": iso(now),
            "ttl": exp + 300,
            **({"grant": grant} if grant else {}),
            **({"appChoice": choice, "appClientId": keys.client_id} if scope and not payments else {}),
        },
        if_absent=True,
    )
    challenge = state.pkce(key, nonce)[1] if PKCE.get(platform) else None
    rerequest = (
        grant is None and setup.item(app.store, req.user_id, platform).get("lastResult") == "missing_permissions"
    )
    url = providers.authorize_url(
        env, platform, keys, signed, challenge, rerequest=rerequest, money=money, payments=payments
    )
    log("info", "setup.connect_started", platform=platform, grant=grant or "connect")
    return ok({"authorizeUrl": url, "expiresAt": iso(now + timedelta(seconds=STATE_SECONDS))})


def choose(app: App, req: Request) -> Response:
    platform = _platform(req)
    env = _env(app)
    if platform not in {"instagram", "facebook"}:
        raise bad_request(f"{label(platform)} has nothing to pick.")
    body = req.json()
    validate.only_keys(body, {"accountId"})
    choice = validate.required_string(body, "accountId", max_len=64)
    now = app.clock()
    item = setup.item(app.store, req.user_id, platform)
    gone = conflict("That list is too old. Press Connect again.")
    choices = item.get("choices") or []
    expires = item.get("choicesExpireAt")
    if not expires or expires <= iso(now):
        _drop_pending(app, env, req.user_id, platform)  # the list is too old: its tokens must not stay behind
        raise gone
    if not any(c.get("id") == choice for c in choices):
        raise gone
    pending = env.secrets.read(
        env.secrets.name(platform, "pending", tenant.secret_scope(app.store, req.user_id)), fresh=True
    )
    if pending is None:
        raise gone
    try:
        linked = providers.chosen(platform, pending, choice, list(env.scopes.get(platform, ())))
    except providers.Fail as e:
        raise gone from e
    callback.save(app.store, env, req.user_id, platform, linked)
    log("info", "setup.chosen", platform=platform)
    # Connected now: the clips waiting for this place go out (§17.6). Never raises.
    release.release_waiting(app.store, app.flows, req.user_id, platform, deadline=req.started + release.ANSWER_SECONDS)
    return _setup_body(app, req, platform)


def _drop_pending(app: App, env: OAuthEnv, user_id: str, platform: str) -> None:
    """Delete the Meta ``pending`` secret (the user token and every Page token) and the choices that went with it."""
    env.secrets.delete(env.secrets.name(platform, "pending", tenant.secret_scope(app.store, user_id)))
    setup.record(app.store, user_id, platform, app.clock(), remove=["choices", "choicesExpireAt"])


def disconnect(app: App, req: Request) -> Response:
    platform = _platform(req)
    _disconnect(app, _env(app), req.user_id, platform)
    return no_content()


def _disconnect(
    app: App,
    env: OAuthEnv,
    user_id: str,
    platform: str,
    *,
    reason: str | None = None,
    keys: AppKeys | None = None,
) -> None:
    """Revoke (best effort), delete the token and pending secrets, Account ``not_connected``; YouTube data that came
    from the API is forgotten (YouTube Developer Policies). ``keys`` are the app keys the token was issued to (the
    old keys when they were just replaced); by default the saved keys are used."""
    secrets = env.secrets
    scope = tenant.secret_scope(app.store, user_id)
    token = secrets.read(secrets.name(platform, "token", scope), fresh=True)
    if token is not None:
        issued_to = keys or appkeys.for_token(env, platform, scope, token)
        if platform in META and _meta_grant_shared(env, platform, issued_to, token, scope):
            # Removing the app would also cut the other Meta platform off (§82 R3): only this one's token goes.
            log("info", "oauth.meta_app_removal", platform=platform, result="kept_for_other")
        else:
            providers.revoke(env, platform, issued_to, token)
    secrets.delete(secrets.name(platform, "token", scope))
    secrets.delete(secrets.name(platform, "pending", scope))
    now = app.clock()
    held = setup.account_item(app.store, user_id, platform)
    tenant.release_account(app.store, user_id, platform, str((held or {}).get("accountId") or ""))
    if scope:  # §124: the handle a member claimed goes with the connection
        tenant.release_account(
            app.store, user_id, platform, callback.handle_claim(platform, (held or {}).get("handle"))
        )
    if platform == "tiktok" and (held or {}).get("source") == "mac":
        tiktok_account.forget(app.store, user_id)  # a Mac-only TikTok (§110): the helper's remembered handle goes too
    setup.put_account(app.store, user_id, platform, "not_connected", now=now, fields={"reason": reason})
    setup.record(app.store, user_id, platform, now, remove=["choices", "choicesExpireAt"])
    if platform == "youtube" and app.invoker is not None:
        try:
            app.invoker.forget(user_id, platform)
        except Exception as e:  # the token is gone either way; the next forget (or a reconnect) cleans up
            log("error", "setup.forget_failed", platform=platform, error=type(e).__name__)
    log("info", "setup.disconnected", platform=platform, reason=reason)


def _meta_grant_shared(env: OAuthEnv, platform: str, keys: AppKeys | None, token: dict[str, Any], scope: str) -> bool:
    """True when Clip Factory's other Meta platform (Instagram for Facebook and back) is connected through the same
    Meta app and the same Facebook user (or either user is unknown): one ``DELETE /me/permissions`` would end both.
    Only Clip Factory's own secrets are read; Clips Funded always has its own Meta app and never revokes (§45.13.6)."""
    other = "facebook" if platform == "instagram" else "instagram"
    other_token = env.secrets.read(env.secrets.name(other, "token", scope), fresh=True)
    if other_token is None:
        return False
    other_keys = appkeys.for_token(env, other, scope, other_token)
    if keys is None or other_keys is None or other_keys.client_id != keys.client_id:
        return False
    mine, theirs = str(token.get("userId") or ""), str(other_token.get("userId") or "")
    return not mine or not theirs or mine == theirs


def creator_info(app: App, req: Request) -> Response:
    env = _env(app)
    account = posts.connected_account(app.store, req.user_id, "tiktok")
    if account is None:
        raise conflict("Connect TikTok first.")
    tokens = SecretsTokenProvider(app.store, env)
    try:
        creds = tokens.credentials("tiktok", account)
        status, body = providers.creator_info(env, creds.access_token)
    except ReconnectNeededError as e:
        raise conflict(str(e)) from e
    except NotConnectedError as e:
        raise conflict("Connect TikTok first.") from e
    except (RetryablePublishError, providers.Fail) as e:
        # TikTok was slow, busy or down (also while refreshing the token): nothing is wrong on our side.
        log("warning", "setup.creator_info_failed", error=type(e).__name__)
        raise ApiError(503, "platform_down", "TikTok did not answer. Try again in a minute.") from e
    error = obj(body.get("error"))
    if status != 200 or str(error.get("code") or "ok") != "ok":
        problem = platform_errors.classify("tiktok", status, body)
        if problem.kind == "reconnect":
            tokens.mark_dead("tiktok", account)
        if problem.retryable:  # TikTok answered with 5xx or "slow down": a try-again, not a conflict
            log("warning", "setup.creator_info_failed", error=problem.kind)
            raise ApiError(503, "platform_down", "TikTok did not answer. Try again in a minute.")
        raise conflict(problem.sentence)
    data = obj(body.get("data"))
    options = [str(o) for o in data.get("privacy_level_options") or []]
    setup.set_gate(
        app.store, req.user_id, "tiktok", "posting_audit", state=providers.posting_audit(data), now=app.clock()
    )
    return ok(
        {
            "creator": {
                "nickname": str(data.get("creator_nickname") or ""),
                "username": str(data.get("creator_username") or ""),
                "avatarUrl": str(data.get("creator_avatar_url") or ""),
                "privacyOptions": options,
                "commentDisabled": bool(data.get("comment_disabled")),
                "duetDisabled": bool(data.get("duet_disabled")),
                "stitchDisabled": bool(data.get("stitch_disabled")),
                "maxDurationSec": int(data.get("max_video_post_duration_sec") or 0),
            }
        }
    )


# --- web files (TikTok verification) -------------------------------------------------------------------------------


class WebFiles:
    """Puts and deletes ``tiktok*.txt`` files at the root of the web bucket and clears CloudFront's copy."""

    def __init__(self, s3: Any, bucket: str, cloudfront: Any, distribution_id: str) -> None:
        self._s3 = s3
        self.bucket = bucket
        self._cloudfront = cloudfront
        self.distribution_id = distribution_id

    def put(self, filename: str, content: str) -> None:
        self._check(filename)
        self._s3.put_object(
            Bucket=self.bucket,
            Key=filename,
            Body=content.encode(),
            ContentType="text/plain; charset=utf-8",
            CacheControl="no-cache",
        )
        self._invalidate(filename)

    def delete(self, filename: str) -> None:
        self._check(filename)
        self._s3.delete_object(Bucket=self.bucket, Key=filename)
        self._invalidate(filename)

    @staticmethod
    def _check(filename: str) -> None:
        if not TIKTOK_FILE.match(filename):
            raise ValueError("only TikTok verification files")

    def _invalidate(self, filename: str) -> None:
        try:
            self._cloudfront.create_invalidation(
                DistributionId=self.distribution_id,
                InvalidationBatch={"Paths": {"Quantity": 1, "Items": [f"/{filename}"]}, "CallerReference": ulid()},
            )
        except Exception as e:  # no-cache already makes the next read fresh within the default TTL
            log("warning", "setup.invalidation_failed", error=type(e).__name__)
