"""Independent reads side by side (docs/CONTRACTS.md §72).

A route that needs several reads that do not depend on each other runs them at once on a small pool kept for the life
of the container, instead of one after another. Each read is the same call as before; only the waiting overlaps.
``recent_views`` has read DynamoDB from threads this way since §70.
"""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

# Below botocore's 10 connections per client, so no read waits for a connection.
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="api-read")


def together(*calls: Callable[[], Any]) -> list[Any]:
    """Runs every call at once and returns their results in order. The first error is raised, as if run in turn."""
    if len(calls) < 2:
        return [c() for c in calls]
    futures = [_pool.submit(c) for c in calls]
    return [f.result() for f in futures]
