"""Home's views in the last 48 hours (docs/CONTRACTS.md §70). The owner (2026-12-09): "make sure that it is in the
last 48 hours"."""

from __future__ import annotations

import random
from datetime import timedelta
from itertools import pairwise
from typing import Any

import pytest

from clipfactory_api import db, ids
from clipfactory_api import recent_views as rv
from clipfactory_api.clock import iso
from clipfactory_api.recent_views import recent_views
from clipfactory_api.stats import config as stats_config
from clipfactory_api.stats.refresh import StatsDeps, write_result
from conftest import NOW, USER, Call
from fakes import FakeTable

PK = db.user_pk(USER)
SLICES = len(rv.SLICE_DAYS) + 1  # the posts are read in this many age slices side by side (§80)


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
    # Not posted (no status) and no clip: no dots (§86).
    assert body == {"hours": 48, "since": ago(48), "views": 42, "posts": 1, "lastFive": []}


def test_views_that_come_late_start_at_the_first_reading_with_views(store: db.Store) -> None:
    # An Instagram reel posted 60 h ago: hourly snapshots without views (slow insights), then views from 10 h ago.
    post(store, "reel", posted=60, read=1, views=3_000)
    for h in range(59, 9, -1):
        snap(store, "reel", h, None)
    snap(store, "reel", 10, 1_000)
    snap(store, "reel", 5, 2_000)
    assert total(store) == {"hours": 48, "since": ago(48), "views": 2_000, "posts": 1}


def test_its_on_tiktok_is_not_taken_as_new(store: db.Store) -> None:
    # Posted by hand days ago, marked "It's on TikTok" 10 h ago: its postedAt is the tap, its first reading 40,000.
    post(store, "own", posted=10, read=1, views=40_500)
    store.update(PK, db.post_sk("own"), {"by": "you"})
    snap(store, "own", 9, 40_000)
    # The Mac's own post: posted when it says, so it starts at 0.
    post(store, "mac", posted=10, read=1, views=300)
    store.update(PK, db.post_sk("mac"), {"by": "you", "via": "mac"})
    assert total(store) == {"hours": 48, "since": ago(48), "views": 500 + 300, "posts": 2}


# --- the readings kept on the post (``viewsSeenText``, before §76 ``viewsSeen``): the same start with no Query --------


def _deps(store: db.Store) -> StatsDeps:
    return StatsDeps(store=store, cfg=stats_config.load(stats_config.REPO_FILE))


def _stored(store: db.Store, post_id: str) -> dict[str, Any]:
    return store.get(PK, db.post_sk(post_id)) or {}


def _queries(table: FakeTable) -> int:
    return sum(1 for op, _ in table.calls if op == "query")


def test_the_writer_keeps_each_reading_with_views_in_the_same_update(store: db.Store, table: FakeTable) -> None:
    post(store, "p", posted=24 * 5, read=None, views=None)
    t1, t2 = NOW - timedelta(hours=3), NOW - timedelta(hours=1)
    table.calls.clear()
    write_result(_deps(store), _stored(store, "p"), {"views": 100}, None, t1)
    (update,) = [kw for op, kw in table.calls if op == "update_item"]  # no extra write
    assert "ADD" in update["UpdateExpression"]
    assert _stored(store, "p")["viewsSeenText"] == f"{iso(t1)} 100 1"
    assert _stored(store, "p")["viewsSeenCount"] == 1
    write_result(_deps(store), _stored(store, "p"), {"views": 150}, None, t2)
    assert _stored(store, "p")["viewsSeenText"] == f"{iso(t1)} 100 1;{iso(t2)} 150 2"
    assert _stored(store, "p")["viewsSeenCount"] == 2
    assert "viewsSeen" not in _stored(store, "p")
    # A reading with no views is not kept (and its snapshot carries none).
    post(store, "q", posted=24 * 5, read=None, views=None)
    write_result(_deps(store), _stored(store, "q"), {"likes": 3}, None, t1)
    assert "viewsSeen" not in _stored(store, "q")
    assert "viewsSeenText" not in _stored(store, "q")
    assert "viewsSeenCount" not in _stored(store, "q")


def test_an_old_list_moves_into_the_text_at_the_next_reading(store: db.Store) -> None:
    """§76: a post that still has the list (written before the text) keeps every reading, now as text, and the list
    goes in the same update."""
    post(store, "m", posted=24 * 5, read=None, views=None)
    t1, t2 = NOW - timedelta(hours=3), NOW - timedelta(hours=1)
    store.update(PK, db.post_sk("m"), {"viewsSeen": [[iso(t1), 100, 1]], "viewsSeenCount": 1})
    write_result(_deps(store), _stored(store, "m"), {"views": 150}, None, t2)
    stored = _stored(store, "m")
    assert stored["viewsSeenText"] == f"{iso(t1)} 100 1;{iso(t2)} 150 2"
    assert stored["viewsSeenCount"] == 2
    assert "viewsSeen" not in stored


def test_the_text_and_the_old_list_prove_the_same_start() -> None:
    since = NOW - timedelta(hours=48)
    rows = [[ago(50), 1_000, 1], [ago(40), 1_200, 2], [ago(2), 1_500, 3]]
    as_list = {"viewsSeen": rows, "viewsSeenCount": 3}
    as_text = {"viewsSeenText": rv.pack(tuple(r) for r in rows), "viewsSeenCount": 3}
    assert rv.start_from_seen(as_list, since) == rv.start_from_seen(as_text, since) == 1_000
    # The text wins over a list left beside it; an empty text proves nothing; a piece that cannot be read stops it.
    assert rv.start_from_seen({**as_text, "viewsSeen": [[ago(50), 5, 3]]}, since) == 1_000
    assert rv.start_from_seen({"viewsSeenText": "", "viewsSeenCount": 3}, since) is None
    broken = f"{ago(50)} 1000 1;{ago(40)} x 2;{ago(2)} 1500 3"
    assert rv.start_from_seen({"viewsSeenText": broken, "viewsSeenCount": 3}, since) is None
    assert rv.start_from_seen({"viewsSeenText": f"{ago(2)} 1500", "viewsSeenCount": 1}, since) is None


def test_the_list_keeps_48_hours_plus_the_newest_older_reading_and_at_most_200() -> None:
    old = [[ago(h), 10 * i, i + 1] for i, h in enumerate((120, 100, 50, 47, 2))]
    text, n = rv.seen_after({"viewsSeen": old, "viewsSeenCount": 5}, iso(NOW), 999, NOW) or ("", 0)
    seen = rv.seen_entries({"viewsSeenText": text}) or []
    assert n == 6
    assert [e[0] for e in seen if e] == [
        ago(50),
        ago(47),
        ago(2),
        iso(NOW),
    ]  # 120 h and 100 h went; 50 h is the newest older
    assert rv.seen_after({}, iso(NOW), None, NOW) is None
    many = [[iso(NOW - timedelta(minutes=10 * (500 - i))), i, i + 1] for i in range(500)]
    text, n = rv.seen_after({"viewsSeen": many, "viewsSeenCount": 500}, iso(NOW), 7, NOW) or ("", 0)
    seen = [e for e in rv.seen_entries({"viewsSeenText": text}) or [] if e]
    assert len(seen) == rv.SEEN_CAP
    assert seen[-1] == (iso(NOW), 7, 501)
    assert [e[2] for e in seen] == list(range(302, 502))  # the newest, in a row
    # The text carries on from itself the same way.
    again, n2 = rv.seen_after({"viewsSeenText": text, "viewsSeenCount": 501}, ago(-1), 8, NOW) or ("", 0)
    assert n2 == 502
    assert again.split(";")[-1] == f"{ago(-1)} 8 502"


def _covered(store: db.Store, post_id: str, *, start_hours: float, start: int, views: int) -> None:
    post(store, post_id, posted=24 * 10, read=1, views=views)
    snap(store, post_id, start_hours, start)
    snap(store, post_id, 2, views)
    seen = [[ago(start_hours), start, 1], [ago(2), views, 2]]
    store.update(PK, db.post_sk(post_id), {"viewsSeen": seen, "viewsSeenCount": 2})


def test_covered_posts_cost_no_query_and_the_rest_fall_back(store: db.Store, table: FakeTable, call: Call) -> None:
    for i in range(6):
        _covered(store, f"c{i}", start_hours=50, start=1_000, views=1_500)
    table.calls.clear()
    status, body = call("GET", "/v1/insights/recent")
    assert (status, body["views"], body["posts"]) == (200, 6 * 500, 6)
    assert _queries(table) == SLICES  # the posts (one Query per age slice, §80), and nothing per post

    post(store, "old", posted=24 * 10, read=1, views=900)  # written before viewsSeen existed
    snap(store, "old", 49, 400)
    _covered(store, "gap", start_hours=50, start=1_000, views=1_200)
    store.update(PK, db.post_sk("gap"), {"viewsSeenCount": 3})  # two refreshes at once: one reading was lost
    _covered(store, "far", start_hours=97, start=100, views=300)  # its start is too far back to be sure of
    _covered(store, "late", start_hours=30, start=700, views=800)  # first reading inside the window
    table.calls.clear()
    status, body = call("GET", "/v1/insights/recent")
    assert body["views"] == 6 * 500 + 500 + 200 + 200 + 100
    # The four the list cannot prove take the Query path: one look each, and "late" a second (the window side).
    assert _queries(table) == SLICES + 4 + 1


def _strip(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{k: v for k, v in p.items() if k not in {"viewsSeen", "viewsSeenText", "viewsSeenCount"}} for p in items]


@pytest.mark.parametrize("seed", range(20))
def test_the_list_gives_the_same_sum_as_the_snapshots(seed: int, store: db.Store, table: FakeTable) -> None:
    """Posts refreshed by the real writer at random moments (views read or not, pauses, two refreshes at once, a post
    from before the list): the sum from ``viewsSeen`` equals the sum from the snapshots alone, with fewer Queries."""
    rnd = random.Random(seed)
    deps = _deps(store)
    for i in range(12):
        pid = f"s{seed}-{i}"
        posted = rnd.choice([24 * 8, 24 * 4, 60, 30, 5])
        post(store, pid, posted=posted, read=None, views=None)
        moment = NOW - timedelta(hours=posted)
        since = NOW - timedelta(hours=48)
        views = 0
        raced = i % 3 != 0  # every third post has two refreshes at once around the window's start
        while True:
            moment += timedelta(minutes=rnd.choice([16, 45, 60, 90, 240, 600]))
            if moment >= NOW:
                break
            views += rnd.randint(0, 400)
            fast = {"views": views} if rnd.random() < 0.8 else {"likes": rnd.randint(0, 9)}
            if not raced and since - timedelta(hours=2) <= moment < since:
                # The second wrote from the same read as the first, so the first one's reading (just before the
                # window) is lost from the list while its snapshot is kept.
                raced = True
                read = _stored(store, pid)
                write_result(deps, read, {"views": views}, None, since - timedelta(minutes=5))
                views += rnd.randint(1, 400)
                moment = since + timedelta(minutes=12)
                write_result(deps, read, {"views": views}, None, moment)
                continue
            write_result(deps, _stored(store, pid), fast, None, moment)
        if rnd.random() < 0.15:
            store.update(PK, db.post_sk(pid), {}, remove=["viewsSeenText", "viewsSeenCount"])
        elif rnd.random() < 0.2:
            # Written before §76: the same readings as the old list, which the reader still understands.
            text = _stored(store, pid).get("viewsSeenText")
            if text:
                rows = [list(e) for e in rv.seen_entries({"viewsSeenText": text}) or [] if e]
                store.update(PK, db.post_sk(pid), {"viewsSeen": rows}, remove=["viewsSeenText"])
    found = rv.post_items(store, USER, NOW)
    table.calls.clear()
    with_list = recent_views(store, USER, found, NOW)
    used = _queries(table)
    table.calls.clear()
    snapshots_only = recent_views(store, USER, _strip(found), NOW)
    assert with_list == snapshots_only
    assert with_list["posts"] > 0
    assert used < _queries(table)


def test_the_slices_meet_end_to_end_and_cover_every_post_key() -> None:
    """§80: the age slices are one unbroken range from the lowest POST# key to above the highest, newest first."""
    cut = rv.slices(NOW)
    assert len(cut) == len(rv.SLICE_DAYS) + 1
    assert cut[0][1] == rv.POST_HI
    assert cut[-1][0] == rv.POST_LO
    for (lo, _), (_, hi) in pairwise(cut):
        assert lo == hi  # each slice starts where the older one ends
    assert all(lo < hi for lo, hi in cut)


def test_the_slices_read_exactly_the_posts_one_query_reads(store: db.Store, table: FakeTable) -> None:
    """§80: the side-by-side read brings back the same posts, newest first, as the one Query over POST# did, across
    pages, for posts of every age, ids made right at a cut, and ids that are not ULIDs."""
    now_ms = int(NOW.timestamp() * 1000)
    made = [now_ms - round(h * 3_600_000) for h in (0.1, 5, 23.9, 30, 50, 100, 200, 400, 700, 1000, 3000)]
    made += [now_ms - d * 86_400_000 + edge for d in rv.SLICE_DAYS for edge in (-1, 0, 1)]
    for i, ms in enumerate(made):
        pid = ids.ulid(ms)
        store.put({"pk": PK, "sk": db.post_sk(pid), "postId": pid, "postedAt": ago(i), "viewsSeenText": "x" * i})
    for odd in ("p1", "0", "zz-not-a-ulid"):
        store.put({"pk": PK, "sk": db.post_sk(odd), "postId": odd, "postedAt": ago(1)})
    store.put({"pk": PK, "sk": db.stat_sk("p1", ago(1)), "postId": "p1", "views": 3})  # not a post
    one = store.query_all(PK, "POST#", newest_first=True, fields=rv.POST_FIELDS)
    table.page_size = 3
    sliced = rv.post_items(store, USER, NOW)
    assert [p["postId"] for p in sliced] == [p["postId"] for p in one]
    assert sliced == one
    assert len(one) == len(made) + 3


def test_only_three_values_of_metrics_come_back_and_the_sum_is_the_same(store: db.Store) -> None:
    """§81: the watch graph and the rest of ``metrics`` stay in the table; the sum reads only ``views``,
    ``metricsUpdatedAt`` and ``checkedAt``, and comes out the same as from whole posts."""
    post(store, "a", posted=100, read=1, views=900)
    snap(store, "a", 49, 400)
    post(store, "b", posted=10, read=2, views=300)
    post(store, "c", posted=100, read=None, views=None)  # never read: no metrics at all
    curve = {"points": [[i, 1.0 - i / 100] for i in range(100)], "durationSec": 30}
    for pid in ("a", "b"):
        item = store.get(PK, db.post_sk(pid)) or {}
        item["metrics"] = {**item["metrics"], "retention": curve, "extra": {"shares": 4, "saves": 2}}
        if pid == "b":
            item["metrics"]["checkedAt"] = ago(2)
        store.put(item)
    found = rv.post_items(store, USER, NOW)
    by_id = {p["postId"]: p for p in found}
    assert set(by_id["a"]["metrics"]) == {"views", "metricsUpdatedAt"}
    assert set(by_id["b"]["metrics"]) == {"views", "metricsUpdatedAt", "checkedAt"}
    assert "metrics" not in by_id["c"]
    assert (
        recent_views(store, USER, found, NOW)
        == total(store)
        == {
            "hours": 48,
            "since": ago(48),
            "views": 500 + 300,
            "posts": 2,
        }
    )
