"""Shared pieces of Clips Funded's creative agents (``chat``, ``memory``, ``reference``, ``tasks``): plain errors,
workspace checks, item cleaning and a redacting log.

Ids, times and keys come from ``util`` and ``keys`` and are re-exported here. Keys follow docs/CONTRACTS.md §45.3:
every item lives in its workspace's partition ``USER#{userId}#WS#{workspaceId}`` (never ``USER#{userId}`` itself,
which is Clip Factory's).
"""

from __future__ import annotations

import contextlib
import json
import re
import sys
from decimal import Decimal
from typing import Any

from lamostories_agent import keys
from lamostories_agent.keys import registry_pk, ws_pk, ws_prefix
from lamostories_agent.util import Level, now_iso, redact_urls, ulid

__all__ = [
    "INTERNAL",
    "SAFE_ID",
    "Refused",
    "Superseded",
    "TaskFailed",
    "as_dict",
    "as_list",
    "clip",
    "in_workspace",
    "log",
    "now_iso",
    "owned",
    "plain",
    "public",
    "redact",
    "registry_pk",
    "ulid",
    "ws_pk",
    "ws_prefix",
]

SAFE_ID = re.compile(r"^[0-9A-Za-z][0-9A-Za-z._-]{0,79}$")
_PRESIGNED = re.compile(r"https://[^\s\"']*(X-Amz-Signature|X-Amz-Credential|Signature=)[^\s\"']*")


class TaskFailed(Exception):
    """The work stops with this plain sentence for the owner (it names the button, never raw tool output)."""


class Superseded(Exception):
    """The item this run works for was stopped, canceled or taken over by a newer run: write nothing more."""


class Refused(Exception):
    """A fenced write was refused by another item's condition (that item was deleted or changed), while the fence
    itself still holds: the run can still end its own item with a plain sentence."""


def in_workspace(key: str, user_id: str, workspace_id: str) -> bool:
    """True when an S3 key read from an item really is under this workspace's own prefix."""
    return isinstance(key, str) and key.startswith(ws_prefix(user_id, workspace_id)) and ".." not in key


def owned(item: dict[str, Any] | None, user_id: str, workspace_id: str) -> bool:
    """The second, independent check (§45.3): the item's own ``userId`` and ``workspaceId`` match the request."""
    return keys.owned(item, user_id, workspace_id)


def plain(value: Any) -> Any:
    """DynamoDB's Decimals as ints or floats, recursively (what the model and the web see)."""
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, list | tuple | set):
        return [plain(v) for v in value]
    return value


INTERNAL = frozenset(
    {
        "pk",
        "sk",
        "type",
        "userId",
        "ttl",
        "gsi1pk",
        "gsi1sk",
        "gsi2pk",
        "gsi2sk",
        "sessionId",
        "heartbeatAt",
        "key",
        "analysisKey",
        "scriptKey",
        "videoKey",
        "coverKey",
        "stillKeys",
        "requested",
        "override",
        "input",
        "summary",
        "summaryUpToMsgId",
    }
)


def public(item: dict[str, Any] | None) -> dict[str, Any]:
    """An item without its keys and internal attributes (what a tool or a task result may show)."""
    return {k: plain(v) for k, v in (item or {}).items() if k not in INTERNAL}


def redact(text: str) -> str:
    return _PRESIGNED.sub("[presigned link]", text)


def log(level: Level, event: str, **fields: Any) -> None:
    """One JSON line on stderr; presigned links and URL logins are redacted and long values cut."""
    out: dict[str, Any] = {"level": level, "event": event}
    for k, v in fields.items():
        out[k] = redact_urls(redact(v))[:1500] if isinstance(v, str) else v
    with contextlib.suppress(Exception):  # logging must never break the work
        sys.stderr.write(json.dumps(out, default=str) + "\n")


def as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def as_dict(value: Any) -> dict[str, Any]:
    """``value`` when it is a map, else an empty one (items read from the table or a model are never trusted)."""
    return value if isinstance(value, dict) else {}


def clip(text: Any, limit: int) -> str:
    """A string trimmed and cut to ``limit`` characters (never raises)."""
    return str(text if text is not None else "").strip()[:limit]
