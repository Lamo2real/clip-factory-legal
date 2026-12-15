"""The 5 dots are the last 5 posts (docs/CONTRACTS.md §84). The owner (2026-12-14): "Last 5 posts"."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from clipfactory_api import db
from clipfactory_api import recent_views as rv
from clipfactory_api.clock import iso
from clipfactory_api.last_five import last_five
from conftest import NOW, USER, Call

PK = db.user_pk(USER)


def ago(days: float) -> str:
    return iso(NOW - timedelta(days=days))


def row(post_id: str, clip_id: str, days: float, views: int | None, **extra: Any) -> dict[str, Any]:
    item: dict[str, Any] = {"postId": post_id, "clipId": clip_id, "status": "posted", "postedAt": ago(days), **extra}
    if views is not None:
        item["metrics"] = {"views": views, "metricsUpdatedAt": ago(0)}
    return item


def test_one_dot_per_clip_newest_first_views_summed_across_apps() -> None:
    found = last_five(
        [
            row("a1", "A", 1, 100, platform="youtube"),
            row("a2", "A", 1, 300, platform="tiktok"),
            row("b1", "B", 2, 50),
            row("c1", "C", 3, 10),
        ],
        NOW,
    )
    # Median of 400, 50, 10 is 50: A and B did well, C did not.
    assert found == [
        {"clipId": "A", "views": 400, "good": True},
        {"clipId": "B", "views": 50, "good": True},
        {"clipId": "C", "views": 10, "good": False},
    ]


def test_at_most_five_and_the_median_takes_the_last_30_days() -> None:
    # 5 newest have 1..5 views; 6 more inside 30 days have 1,000 each; one older than 30 days is left out of the pool.
    items = [row(f"n{i}", f"N{i}", i, 5 - i) for i in range(5)]
    items += [row(f"m{i}", f"M{i}", 10 + i, 1_000) for i in range(6)]
    items.append(row("old", "OLD", 40, 0))
    found = last_five(items, NOW)
    assert [d["clipId"] for d in found] == ["N0", "N1", "N2", "N3", "N4"]
    assert [d["good"] for d in found] == [False] * 5  # the median of the 11 in the pool is 1,000


def test_old_posts_still_make_the_five_and_join_the_pool() -> None:
    found = last_five([row("x", "X", 60, 10), row("y", "Y", 50, 30)], NOW)
    assert found == [{"clipId": "Y", "views": 30, "good": True}, {"clipId": "X", "views": 10, "good": False}]


def test_only_real_posts_count() -> None:
    items = [
        row("t", "TEST", 1, 9_999, postOptions={"test": "private"}),  # a Private test run
        row("f", "FAILED", 1, None, status="failed"),
        row("q", "QUEUED", 1, None, status="queued"),
        row("w", "MACWAIT", 1, None, status="mac"),  # the Mac has not posted it: no numbers
        row("m", "MAC", 2, 20, status="mac"),
        {"postId": "nt", "clipId": "NOTIME", "status": "posted"},  # no postedAt, no numbers
        row("p", "P", 3, None),  # posted, not read yet: 0 views
    ]
    found = last_five(items, NOW)
    assert found == [{"clipId": "MAC", "views": 20, "good": True}, {"clipId": "P", "views": 0, "good": False}]


def test_no_posts_no_dots() -> None:
    assert last_five([], NOW) == []


def test_the_route_reads_it_from_the_same_posts(call: Call, store: db.Store) -> None:
    for item in (
        row("01A", "A", 1, 70),
        row("01B", "B", 2, 30),
        row("01T", "T", 0.5, 5, postOptions={"test": "private"}),
    ):
        store.put({"pk": PK, "sk": db.post_sk(item["postId"]), "platform": "youtube", **item})
    status, body = call("GET", "/v1/insights/recent")
    assert status == 200
    assert body["lastFive"] == [{"clipId": "A", "views": 70, "good": True}, {"clipId": "B", "views": 30, "good": False}]
    # The post read brings back only small values for it, never the whole postOptions map.
    assert "postOptions.test" in rv.POST_FIELDS
    assert "postOptions" not in rv.POST_FIELDS


def test_posts_with_no_views_yet_are_never_bright() -> None:
    found = last_five([row("a1", "A", 1, 0), row("b1", "B", 2, 0), row("c1", "C", 3, None)], NOW)
    assert [d["good"] for d in found] == [False, False, False]
