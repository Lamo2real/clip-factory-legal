"""Independent reads side by side (docs/CONTRACTS.md §72).

A route that needs several reads that do not depend on each other runs them at once on a small pool kept for the life
of the container, instead of one after another. Each read is the same call as before; only the waiting overlaps.
``recent_views`` has read DynamoDB from threads this way since §70.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any

# Below botocore's 10 connections per client, so no read waits for a connection.
_PREFIX = "api-read"
_pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix=_PREFIX)


def together(*calls: Callable[[], Any]) -> list[Any]:
    """Runs every call at once and returns their results in order. The first error is raised, as if run in turn.

    At most 8 run at a time (the rest wait their turn). Called from inside one of those calls, it runs its own calls
    in turn on that thread: waiting on the same small pool from inside it could leave every thread waiting."""
    if len(calls) < 2 or threading.current_thread().name.startswith(_PREFIX):
        return [c() for c in calls]
    futures = [_pool.submit(c) for c in calls]
    return [f.result() for f in futures]


def start(call: Callable[[], Any]) -> Future[Any]:
    """Starts one call that nothing waits on yet (a write the answer does not read, such as putting the owner on a
    daily run's list) while the route goes on reading; ``.result()`` before answering raises its error, if any."""
    if threading.current_thread().name.startswith(_PREFIX):
        done: Future[Any] = Future()
        try:
            done.set_result(call())
        except Exception as e:
            done.set_exception(e)
        return done
    return _pool.submit(call)
