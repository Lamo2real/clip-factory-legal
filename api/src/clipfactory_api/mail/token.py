"""The unsubscribe token in every marketing email's link (docs/CONTRACTS.md §112).

``v1.{base64url(sub)}.{base64url(HMAC-SHA256(key, "unsub|v1|" + sub)[:16])}``. No email in it, no expiry (an unsubscribe
link must keep working), bound to this one purpose, and compared in constant time. The leading ``v1`` is the key's id
in the secret ``{"v1": "..."}``, so a key can be rotated by adding ``v2`` (old links keep verifying until ``v1`` is
removed). Whoever holds a person's link can unsubscribe that person and nothing else.
"""

from __future__ import annotations

import base64
import hashlib
import hmac

CURRENT = "v1"
_PURPOSE = "unsub"
_MAC_BYTES = 16
MAX_TOKEN = 200


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _mac(key: bytes, kid: str, sub: str) -> bytes:
    return hmac.new(key, f"{_PURPOSE}|{kid}|{sub}".encode(), hashlib.sha256).digest()[:_MAC_BYTES]


def make(sub: str, keys: dict[str, bytes], kid: str = CURRENT) -> str:
    return f"{kid}.{_b64(sub.encode())}.{_b64(_mac(keys[kid], kid, sub))}"


def verify(token: str, keys: dict[str, bytes]) -> str | None:
    """The person's id, or None for anything that is not a token this key made."""
    if not token or len(token) > MAX_TOKEN:
        return None
    parts = token.split(".")
    if len(parts) != 3 or parts[0] not in keys:
        return None
    try:
        sub = _unb64(parts[1]).decode("utf-8")
        given = _unb64(parts[2])
    except (ValueError, UnicodeDecodeError):
        return None
    if not sub or not hmac.compare_digest(given, _mac(keys[parts[0]], parts[0], sub)):
        return None
    return sub
