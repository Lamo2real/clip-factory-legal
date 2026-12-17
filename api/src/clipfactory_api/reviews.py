"""The owner's platform reviews, one word each (docs/CONTRACTS.md §110, ADR-177).

Letting anyone connect without a hand-added tester needs three reviews, all the owner's to submit: Meta (Instagram and
Facebook), Google (YouTube) and TikTok (Content Posting). The owner keeps one word per review here, ``todo``, ``sent`` or
``approved``, only to remember where each stands. It changes nothing else: the app never reads it to decide anything.
One item, ``TENANT / REVIEWS``, added by this feature; the owner's own routes read and write it.
"""

from __future__ import annotations

from typing import Any

from . import db
from .clock import iso
from .errors import bad_request

PK = "TENANT"
SK = "REVIEWS"
KEYS = ("meta", "google", "tiktok")
STATES = ("todo", "sent", "approved")


def read(store: db.Store) -> dict[str, str]:
    item = store.get(PK, SK) or {}
    return {k: item[k] if item.get(k) in STATES else "todo" for k in KEYS}


def write(store: db.Store, key: Any, state: Any, now: Any) -> dict[str, str]:
    if key not in KEYS:
        raise bad_request("Pick Meta, Google or TikTok.")
    if state not in STATES:
        raise bad_request("Pick To do, Sent or Approved.")
    store.update_expr(
        PK,
        SK,
        "SET #t = if_not_exists(#t, :t), #k = :s, #u = :u",
        names={"#t": "type", "#k": key, "#u": "updatedAt"},
        values={":t": "reviews", ":s": state, ":u": iso(now)},
    )
    return read(store)
