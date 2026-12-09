"""Home's views in the last 48 hours (docs/CONTRACTS.md §70). The owner (2026-12-09): "make sure that it is in the
last 48 hours"."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from clipfactory_api import db
from clipfactory_api.clock import iso
from clipfactory_api.recent_views import recent_views
from conftest import NOW, USER, Call

PK = db.user_pk(USER)


def ago(hours: float) -> str:
    return iso(NOW - timedelta(hours=hours))


def post(store: db.Store, post_id: str, *, posted: float, read: float | None, views: int | None) -> None:
    item: dict[str, Any] = {
        "pk": PK,
        "sk": db.post_sk(post_id),
        "postId": post_id,
        "platform": "youtube",
        "postedAt": ago(posted),
    }
    if read is not None:
        item["metrics"] = {"views": views, "likes": 0, "metricsUpdatedAt": ago(read)}
    store.put(item)


def snap(store: db.Store, post_id: str, hours: float, views: int | None) -> None:
    at = ago(hours)
    item: dict[str, Any] = {"pk": PK, "sk": db.stat_sk(post_id, at), "postId": post_id, "at": at, "type": "stat"}
    if views is not None:
        item["views"] = views
    store.put(item)


def total(store: db.Store) -> dict[str, Any]:
    return recent_views(store, USER, store.query_all(PK, "POST#", newest_first=True), NOW)


def test_only_the_views_gained_in_the_last_48_hours_count(store: db.Store) -> None:
    # Old post: 10,000 at 50 h ago (the window's start is the newest snapshot at or before 48 h), 10,500 now.
    post(store, "old", posted=24 * 10, read=1, views=10_500)
    snap(store, "old", 100, 8_000)
    snap(store, "old", 50, 10_000)
    snap(store, "old", 20, 10_300)
    # Posted inside the window: all of its views count.
    post(store, "new", posted=10, read=1, views=700)
    snap(store, "new", 9, 100)
    # Not read inside the window (past the poll window): adds 0.
    post(store, "stale", posted=24 * 40, read=24 * 9, views=90_000)
    snap(store, "stale", 24 * 9, 90_000)
    # Never read: adds 0.
    post(store, "none", posted=5, read=None, views=None)
    assert total(store) == {"hours": 48, "since": ago(48), "views": 500 + 700, "posts": 2}


def test_a_snapshot_without_views_is_passed_over(store: db.Store) -> None:
    post(store, "p", posted=24 * 5, read=2, views=1_000)
    snap(store, "p", 60, 400)
    snap(store, "p", 49, None)  # a refresh that read no views
    assert total(store)["views"] == 600


def test_first_read_late_starts_inside_the_window_never_counting_older_views(store: db.Store) -> None:
    post(store, "late", posted=24 * 3, read=1, views=5_000)
    snap(store, "late", 30, 4_000)
    assert total(store) == {"hours": 48, "since": ago(48), "views": 1_000, "posts": 1}


def test_a_lower_count_never_goes_below_zero(store: db.Store) -> None:
    post(store, "p", posted=24 * 5, read=2, views=900)
    snap(store, "p", 50, 1_000)
    assert total(store) == {"hours": 48, "since": ago(48), "views": 0, "posts": 0}


def test_the_route(call: Call, store: db.Store) -> None:
    post(store, "new", posted=3, read=1, views=42)
    status, body = call("GET", "/v1/insights/recent")
    assert status == 200
    assert body == {"hours": 48, "since": ago(48), "views": 42, "posts": 1}
