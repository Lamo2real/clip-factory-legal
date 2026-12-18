"""The words a person agrees to when they sign up, and the proof we keep (docs/CONTRACTS.md §111).

Clip Factory is free; the price is being on the owner's email list. The sign-up screen shows these exact words, and
the pre sign-up trigger refuses a sign-up unless the same version and hash arrive with it, so the proof we store is
the text the person really saw. ``config/signup-consent.json`` holds the same strings for the web app; a test in
each half compares them to it, so the words cannot drift. Change the words only with a new ``CONSENT_VERSION``.
"""

from __future__ import annotations

import hashlib

CONSENT_VERSION = "2026-12-18.1"
PARTS: dict[str, str] = {
    "headline": "Clip Factory is free.",
    "price": "The price: you get my emails.",
    "checkbox": "Yes, send me emails",
    "terms": (
        "I can unsubscribe with one tap in any email. Then Clip Factory pauses for me until I join the list again. "
        "My clips and settings are kept."
    ),
}
CONSENT_TEXT = "\n".join(PARTS[k] for k in ("headline", "price", "checkbox", "terms"))


def text_hash(text: str = CONSENT_TEXT) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


CONSENT_HASH = text_hash()


def is_current(version: object, digest: object) -> bool:
    """True only for the version and hash of the words shown today."""
    return version == CONSENT_VERSION and digest == CONSENT_HASH


def proof(at: str, source: str) -> dict[str, str]:
    """What is stored per person: when, the exact words, their version and hash, and how they gave it."""
    return {"at": at, "version": CONSENT_VERSION, "textHash": CONSENT_HASH, "text": CONSENT_TEXT, "source": source}
