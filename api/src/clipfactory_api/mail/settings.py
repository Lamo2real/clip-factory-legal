"""The owner's sender details (docs/CONTRACTS.md §111): ``TENANT / MAILCFG {fromName, replyTo, address}``.

The postal address is a legal requirement of marketing email, so a campaign is never sent without it. It lives only in
the table (typed by the owner in Settings), never in the repository."""

from __future__ import annotations

import re
from typing import Any

from .. import db, tenant
from ..errors import bad_request

PK = tenant.OWNER_PK
SK = "MAILCFG"
MAX_NAME = 60
MAX_ADDRESS = 300
DEFAULT_NAME = "Clip Factory"
_EMAIL = re.compile(r"^[^@\s<>\"',;:()\[\]\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$")


def read(store: db.Store) -> dict[str, str]:
    item = store.get(PK, SK) or {}
    return {
        "fromName": str(item.get("fromName") or DEFAULT_NAME),
        "replyTo": str(item.get("replyTo") or ""),
        "address": str(item.get("address") or ""),
    }


def write(store: db.Store, body: dict[str, Any]) -> dict[str, str]:
    current = read(store)
    new = dict(current)
    if "fromName" in body:
        name = " ".join(str(body["fromName"] or "").split())
        if not name or len(name) > MAX_NAME or any(c in name for c in '<>"'):
            raise bad_request("Type a name people will know (up to 60 letters).", "fromName")
        new["fromName"] = name
    if "replyTo" in body:
        reply = str(body["replyTo"] or "").strip().lower()
        if reply and (len(reply) > 254 or not _EMAIL.match(reply)):
            raise bad_request("That does not look like an email.", "replyTo")
        new["replyTo"] = reply
    if "address" in body:
        lines = [" ".join(line.split()) for line in str(body["address"] or "").splitlines()]
        address = "\n".join(line for line in lines if line)
        if len(address) > MAX_ADDRESS:
            raise bad_request("That address is too long.", "address")
        new["address"] = address
    store.put({"pk": PK, "sk": SK, "type": "mailcfg", **new})
    return new
