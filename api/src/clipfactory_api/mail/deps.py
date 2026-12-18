"""What the mail routes need from AWS, built once per container (docs/CONTRACTS.md §112). Off (``None`` on ``App``)
when the unsubscribe key's secret is not configured."""

from __future__ import annotations

import json
import os
import threading
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from ..errors import ApiError


@dataclass
class MailDeps:
    keys: Callable[[], dict[str, bytes]]  # the unsubscribe key(s), read from Secrets Manager once per container
    api_url: str  # the API's public address: the one-tap unsubscribe link in every email's headers
    app_url: str  # the web app: the page the visible unsubscribe link opens
    domain: str = ""  # the verified sender domain; "" until the owner has one (no SES identity then)
    config_set: str = ""
    queue_url: str = ""
    ses: Any = None  # sesv2
    sqs: Any = None


def parse_keys(secret_string: str) -> dict[str, bytes]:
    """The secret holds ``{"v1": "<random text>"}``."""
    raw = json.loads(secret_string)
    return {str(k): str(v).encode("utf-8") for k, v in raw.items() if v}


def secret_keys(client: Any, secret_arn: str) -> Callable[[], dict[str, bytes]]:
    cache: dict[str, dict[str, bytes]] = {}
    lock = threading.Lock()

    def load() -> dict[str, bytes]:
        with lock:
            if "k" not in cache:
                out = client.get_secret_value(SecretId=secret_arn)
                cache["k"] = parse_keys(str(out["SecretString"]))
            return cache["k"]

    return load


def mail_from_env(reg: str, env: Any = None) -> MailDeps | None:
    env = os.environ if env is None else env
    arn = env.get("UNSUB_KEY_SECRET_ARN", "")
    if not arn:
        return None
    import boto3

    from ..app import _short_config

    return MailDeps(
        keys=secret_keys(boto3.client("secretsmanager", region_name=reg, config=_short_config()), arn),
        api_url=env.get("API_URL", "").rstrip("/"),
        app_url=env.get("APP_URL", "").rstrip("/"),
        domain=env.get("SES_SENDER_DOMAIN", ""),
        config_set=env.get("SES_CONFIG_SET", ""),
        queue_url=env.get("MAIL_QUEUE_URL", ""),
        ses=boto3.client("sesv2", region_name=reg, config=_short_config()) if env.get("SES_SENDER_DOMAIN") else None,
        sqs=boto3.client("sqs", region_name=reg, config=_short_config()) if env.get("MAIL_QUEUE_URL") else None,
    )


def need(app: Any) -> MailDeps:
    if app.mail is None:
        raise ApiError(503, "unavailable", "Emails are not switched on yet.")
    return app.mail  # type: ignore[no-any-return]
