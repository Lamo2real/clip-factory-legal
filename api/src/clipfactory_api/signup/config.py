"""Self sign-up's switch and its daily limit (docs/CONTRACTS.md §111).

``TENANT / SIGNUPCFG {open, dailyCap, jobLimit}`` is the owner's. It ships closed: the owner switches it on in Settings
once the legal pages and the sender address are in place. ``TENANT / SIGNUPS#{yyyy-mm-dd} {n}`` counts the day's
attempts (UTC): every attempt costs a Cognito email, so attempts count, not only the ones that finish.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .. import db, tenant

CFG_PK = tenant.OWNER_PK
CFG_SK = "SIGNUPCFG"
DEFAULT_DAILY_CAP = 20
MAX_DAILY_CAP = 40  # Cognito's own sender allows about 50 emails a day for the whole pool until it moves to SES: keep room for the owner's own codes


def counter_sk(now: datetime) -> str:
    return f"SIGNUPS#{now.strftime('%Y-%m-%d')}"


def read(store: db.Store) -> dict[str, Any]:
    """``{open, dailyCap, jobLimit}`` with defaults (closed, 20, the people default). ``jobLimit`` is what a person who
    signs up gets each month."""
    item = store.get(CFG_PK, CFG_SK) or {}
    cap = item.get("dailyCap")
    limit = item.get("jobLimit")
    return {
        "open": item.get("open") is True,
        "dailyCap": cap if isinstance(cap, int) and not isinstance(cap, bool) else DEFAULT_DAILY_CAP,
        "jobLimit": limit if isinstance(limit, int) and not isinstance(limit, bool) else tenant.default_job_limit(),
    }


def write(store: db.Store, *, open_: bool | None, daily_cap: int | None, job_limit: int | None) -> dict[str, Any]:
    current = read(store)
    new = {
        "open": current["open"] if open_ is None else open_,
        "dailyCap": current["dailyCap"] if daily_cap is None else daily_cap,
        "jobLimit": current["jobLimit"] if job_limit is None else job_limit,
    }
    store.put({"pk": CFG_PK, "sk": CFG_SK, "type": "signupcfg", **new})
    return new


def used_today(store: db.Store, now: datetime) -> int:
    item = store.get(CFG_PK, counter_sk(now))
    value = item.get("n") if item else 0
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0


def status(store: db.Store, now: datetime) -> dict[str, bool]:
    """What the public sign-up screen may know: ``open`` (the owner's switch) and ``full`` (today's cap is used up).
    Never the numbers."""
    cfg = read(store)
    return {"open": cfg["open"], "full": cfg["open"] and used_today(store, now) >= cfg["dailyCap"]}


def take_one(store: db.Store, now: datetime, cap: int) -> bool:
    """Counts one attempt against today's cap. False (nothing counted) when the cap is already reached."""
    if cap <= 0:
        return False  # "attribute_not_exists(n)" below would let the day's first attempt through at cap 0
    try:
        store.update_expr(
            CFG_PK,
            counter_sk(now),
            "SET #t = :t, #ttl = :ttl ADD #n :one",
            condition="attribute_not_exists(#n) OR #n < :cap",
            names={"#t": "type", "#n": "n", "#ttl": "ttl"},
            values={":t": "signups", ":one": 1, ":cap": cap, ":ttl": int(now.timestamp()) + 3 * 86400},
        )
    except db.ConditionFailed:
        return False
    return True
