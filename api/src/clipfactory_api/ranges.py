"""Whole-owner reads cut by age and read side by side (docs/CONTRACTS.md §96, after §80).

DynamoDB reads every item whole, one 1 MB page at a time, whatever comes back, so one Query over an owner's ``CLIP#`` or
``POST#`` items walked its pages one after another. An id is a ULID that starts with the time it was made, so the range
splits by age into slices that together hold exactly the same items; each slice is its own Query and they run at once.
The answer is the same items in the same order as one Query over the whole range.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable, Sequence
from datetime import datetime
from functools import partial
from itertools import pairwise
from typing import Any

from . import db, ids
from .clock import utcnow

Item = dict[str, Any]
# Where the range is cut, in days before now. The newest items (the ones most often read) get the narrowest slices; the
# last cut leaves the oldest ones in one slice.
DAYS = (1, 3, 7, 14, 30, 60, 120, 240)
HIGH = "\U0010ffff"  # above every key character


def slices(prefix: str, now: datetime) -> list[tuple[str, str]]:
    """``(lo, hi)`` pairs, oldest first, that meet end to end and together cover every ``prefix`` key. A cut is a ULID
    time prefix, shorter than any id, so no id sits on a cut."""
    now_ms = int(now.timestamp() * 1000)
    cuts = [prefix + ids.time_prefix(now_ms - days * 86_400_000) for days in sorted(DAYS, reverse=True)]
    return list(pairwise([prefix, *cuts, prefix + HIGH]))


def calls(
    store: db.Store,
    pk: str,
    prefix: str,
    *,
    now: datetime | None = None,
    newest_first: bool = False,
    fields: Sequence[str] | None = None,
    where_in: tuple[str, Iterable[str]] | None = None,
    consistent: bool = False,
) -> list[Callable[[], list[Item]]]:
    """One call per slice, in the order the items should come back. Run them with ``together`` (all at the top level of
    the route, so none waits inside the pool) and join the results with ``joined``."""
    ordered = slices(prefix, now or utcnow())
    if newest_first:
        ordered.reverse()
    return [
        partial(
            store.query_between_all,
            pk,
            lo,
            hi,
            newest_first=newest_first,
            fields=fields,
            where_in=where_in,
            consistent=consistent,
        )
        for lo, hi in ordered
    ]


def joined(parts: Iterable[list[Item]]) -> list[Item]:
    return [item for part in parts for item in part]
