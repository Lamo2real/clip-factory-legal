"""The Stats page's small read (§129): one ``STATDAY#`` item per post holds the last views and likes of each day.

The answer must be the old one, number for number, whether nothing, half or everything is summarised."""

from __future__ import annotations

import bisect
import json
import random
import threading
from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import pytest

from clipfactory_api import daily, db, statdays
from clipfactory_api.clock import iso
from clipfactory_api.errors import ApiError
from clipfactory_api.ids import ulid
from clipfactory_api.routes import kpis as route
from clipfactory_api.stats import config, handler, refresh
from conftest import NOW, OTHER, USER, Call, seed_clip
from fakes import FakeTable, _project

PK = db.user_pk(USER)
TTL = 90
PERIODS = (7, 28, 90)


class FastTable(FakeTable):
    """The fake table with a sorted key index for plain main-table queries, so 200,000 snapshots stay quick."""

    def __init__(self) -> None:
        super().__init__()
        self._keys: list[tuple[str, str]] = []
        self._lock = threading.Lock()
        self.returned: list[tuple[str, list[dict[str, Any]]]] = []  # (lowest key asked for, items) per query

    def query(self, **kw: Any) -> dict[str, Any]:
        if kw.get("IndexName") or "FilterExpression" in kw or self.fail_queries:
            return super().query(**kw)
        self.calls.append(("query", kw))
        with self._lock:
            if len(self._keys) != len(self.items):
                self._keys = sorted(self.items)
            keys = self._keys
        values = kw["ExpressionAttributeValues"]
        pk = values[":pk"]
        lo = values.get(":prefix", values.get(":lo", ""))
        hi = values[":prefix"] + "\U0010ffff" if ":prefix" in values else values.get(":hi", "\U0010ffff")
        found = keys[bisect.bisect_left(keys, (pk, lo)) : bisect.bisect_right(keys, (pk, hi))]
        if not kw["ScanIndexForward"]:
            found = found[::-1]
        start = kw.get("ExclusiveStartKey")
        if start:
            found = found[found.index((start["pk"], start["sk"])) + 1 :]
        limit = kw.get("Limit")
        out: dict[str, Any] = {}
        if limit and len(found) > limit:
            found = found[:limit]
            out["LastEvaluatedKey"] = {"pk": found[-1][0], "sk": found[-1][1]}
        items = [self.items[k] for k in found if k in self.items]
        with self._lock:
            self.returned.append((lo, items))
        if "ProjectionExpression" in kw:
            names = kw.get("ExpressionAttributeNames", {})
            wanted = [[names.get(p, p) for p in t.strip().split(".")] for t in kw["ProjectionExpression"].split(",")]
            out["Items"] = [_project(i, wanted) for i in items]
        else:
            out["Items"] = [dict(i) for i in items]
        return out


@pytest.fixture
def table() -> FastTable:
    return FastTable()


@pytest.fixture(autouse=True)
def unpaced(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(statdays, "ITEMS_PER_SECOND", 10**9)


def old_snapshots(store: db.Store, pk: str, posts: Any, now: Any, **_: Any) -> dict[str, list[dict[str, Any]]]:
    """The read the route did before §129: every snapshot of every post."""
    return {
        str(p["postId"]): store.query_between_all(
            pk,
            db.stat_prefix(str(p["postId"])),
            db.stat_prefix(str(p["postId"])) + "~",
            fields=("at", "views", "likes"),
        )
        for p in posts
    }


def put_post(store: db.Store, clip_id: str, posted: Any, *, user: str = USER, **fields: Any) -> dict[str, Any]:
    post_id = ulid(int(posted.timestamp() * 1000))
    item = {
        "pk": db.user_pk(user),
        "sk": db.post_sk(post_id),
        "type": "post",
        "userId": user,
        "postId": post_id,
        "clipId": clip_id,
        "platform": "youtube",
        "status": "posted",
        "postedAt": iso(posted),
        "metrics": {"views": 0, "likes": 0, "extra": {}},
        **fields,
    }
    store.put(item)
    return item


def put_stat(table: FakeTable, post: dict[str, Any], at: str, views: int | None, likes: int | None) -> None:
    """Straight into the fake table (200,000 of them)."""
    pk, sk = str(post["pk"]), db.stat_sk(str(post["postId"]), at)
    item: dict[str, Any] = {"pk": pk, "sk": sk, "type": "stat", "postId": post["postId"], "at": at}
    if views is not None:
        item["views"] = Decimal(views)
    if likes is not None:
        item["likes"] = Decimal(likes)
    table.items[(pk, sk)] = item


def owner(store: db.Store, table: FakeTable) -> list[dict[str, Any]]:
    """300 posts over 100 days, read hourly for their 30-day poll window; only what 90-day TTL has left."""
    rng = random.Random(7)
    clips = [seed_clip(store, status="posted", durationSec=30)["clipId"] for _ in range(20)]
    cutoff = NOW - timedelta(days=TTL)
    for n in range(300):
        posted = NOW - timedelta(hours=8 * n + 1)  # 100 days
        platform = ("youtube", "tiktok", "instagram", "facebook", "x")[n % 5]
        post = put_post(store, clips[n % len(clips)], posted, platform=platform)
        views, likes, last = 0, 0, None
        moment = posted + timedelta(minutes=30)
        while moment <= min(NOW, posted + timedelta(days=30)):
            views += rng.randrange(-2, 9) if views > 5 else rng.randrange(0, 9)  # recounts dip too
            likes += rng.randrange(0, 2)
            if moment >= cutoff:
                at = iso(moment)
                v = None if rng.random() < 0.01 else views
                li = None if rng.random() < 0.01 else likes
                put_stat(table, post, at, v, li)
                last = at
            moment += timedelta(hours=1)
        extra: dict[str, Any] = {"metrics": {"views": views, "likes": likes, "extra": {}}}
        if last:
            extra["lastSnapshotAt"] = last
        post.update(extra)
        store.update(post["pk"], post["sk"], extra)
    return store.query_all(PK, "POST#")


def answers(call: Call) -> list[Any]:
    out = []
    for days in PERIODS:
        status, body = call("GET", "/v1/stats", query={"days": str(days)})
        assert status == 200, body
        out.append(body)
    return out


def read_of(table: FastTable, prefix: str) -> list[dict[str, Any]]:
    return [i for lo, items in table.returned if lo.startswith(prefix) for i in items]


def test_a_big_owner_gets_the_old_answer_in_every_state(
    call: Call, store: db.Store, table: FastTable, monkeypatch: pytest.MonkeyPatch
) -> None:
    posts = owner(store, table)
    assert len(posts) == 300
    assert sum(1 for k in table.items if k[1].startswith("STAT#")) > 150_000
    with monkeypatch.context() as m:
        m.setattr(statdays, "snapshots", old_snapshots)
        expected = answers(call)
    assert expected[2]["reach"]["totalViews"] > 0

    assert answers(call) == expected  # nothing summarised: all from the snapshots

    for n, post in enumerate(posts):
        if n % 2 == 0:
            statdays.backfill(store, post, NOW, TTL)
        elif n % 3 == 0 and post.get("lastSnapshotAt"):
            # only the newest reading has been summarised, as right after the deploy
            newest = store.query_between(
                PK, db.stat_prefix(post["postId"]), db.stat_prefix(post["postId"]) + "~", newest_first=True
            )[0]
            statdays.add(store, PK, post["postId"], newest, previous=newest["at"], now=NOW, ttl_days=TTL)
    assert answers(call) == expected

    for post in posts:
        statdays.backfill(store, post, NOW, TTL)
    table.returned.clear()
    status, body = call("GET", "/v1/stats", query={"days": "90"})
    assert (status, body) == (200, expected[2])
    assert read_of(table, "STAT#") == []  # not one snapshot
    summaries = read_of(table, "STATDAY#")
    assert len(summaries) <= 300
    size = sum(len(json.dumps(i, default=int)) for i in summaries)
    assert size / 8192 <= 300  # read units of one eventually consistent Query: a tenth of a second of the 3,000
    assert answers(call) == expected


def one(store: db.Store, post_id: str) -> list[dict[str, Any]]:
    item = store.get(PK, statdays.sk(post_id))
    assert item
    return statdays.readings_of(item, "")


def add(store: db.Store, at: str, views: int | None, likes: int | None, previous: str | None = None) -> bool:
    return statdays.add(
        store, PK, "p", {"at": at, "views": views, "likes": likes}, previous=previous, now=NOW, ttl_days=TTL
    )


def test_an_older_or_repeated_reading_never_wins_a_day(store: db.Store) -> None:
    late, early = "2026-11-14T11:00:00.000Z", "2026-11-14T09:00:00.000Z"
    add(store, late, 50, 5)
    add(store, early, 10, 1)
    add(store, late, 50, 5)
    assert one(store, "p") == [{"at": late, "views": 50, "likes": 5}]
    newer = "2026-11-14T12:00:00.000Z"
    add(store, newer, None, 6)  # this one said nothing about views: the day keeps the views it had
    assert one(store, "p") == [{"at": late, "views": 50}, {"at": newer, "likes": 6}]


def test_two_writers_both_land(store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    add(store, "2026-11-13T09:00:00.000Z", 1, 1)
    real, raced = store.get, []

    def stale_once(pk: str, key: str) -> Any:
        found = real(pk, key)
        if not raced:
            raced.append(True)
            add(store, "2026-11-14T09:00:00.000Z", 2, 2, "2026-11-13T09:00:00.000Z")
        return found

    monkeypatch.setattr(store, "get", stale_once)
    add(store, "2026-11-15T09:00:00.000Z", 3, 3, "2026-11-13T09:00:00.000Z")
    assert [r["views"] for r in one(store, "p")] == [1, 2, 3]


def test_a_missed_write_is_seen_as_a_gap(store: db.Store) -> None:
    a, b, c = (f"2026-11-1{n}T09:00:00.000Z" for n in (1, 2, 3))
    assert add(store, a, 1, 1, previous=None) is True  # the post's first snapshot: the summary is whole
    assert add(store, c, 3, 3, previous=b) is False  # b was never summarised
    item = store.get(PK, statdays.sk("p"))
    assert (item or {}).get("from") == c


def stats_deps(store: db.Store) -> Any:
    return SimpleNamespace(store=store, config=config.load())


def test_the_poller_writes_the_day_beside_the_snapshot_and_backfills(store: db.Store) -> None:
    post = put_post(store, "c", NOW - timedelta(days=3))
    old = iso(NOW - timedelta(days=2))
    store.put({"pk": PK, "sk": db.stat_sk(post["postId"], old), "at": old, "views": 4, "likes": 1})
    store.update(post["pk"], post["sk"], {"lastSnapshotAt": old})
    post["lastSnapshotAt"] = old
    report = refresh.RefreshReport()
    refresh._put_snapshot(stats_deps(store), post, {"views": 9, "likes": 2}, NOW, final=False, report=report)
    item = store.get(PK, statdays.sk(post["postId"]))
    assert item
    assert (item["from"], item["to"]) == ("", iso(NOW))
    assert [r["views"] for r in statdays.readings_of(item, "")] == [4, 9]
    assert item["ttl"] == int((NOW + timedelta(days=TTL)).timestamp())


def test_the_daily_run_backfills_posts_from_before(store: db.Store) -> None:
    post = put_post(store, "c", NOW - timedelta(days=60))
    old = iso(NOW - timedelta(days=40))
    store.put({"pk": PK, "sk": db.stat_sk(post["postId"], old), "at": old, "views": 4})
    post["lastSnapshotAt"] = old
    store.put(post)
    deps: Any = SimpleNamespace(store=store, budget_seconds=600.0, monotonic=lambda: 0.0)
    daily._statdays(deps, USER, [post], NOW, 0.0)
    item = store.get(PK, statdays.sk(post["postId"]))
    assert (item or {}).get("from") == ""


def logged(out: str, event: str) -> list[dict[str, Any]]:
    return [line for line in map(json.loads, out.splitlines()) if line["event"] == event]


def backfill_posts(store: db.Store, count: int) -> list[dict[str, Any]]:
    at = iso(NOW - timedelta(days=1))
    posts = [put_post(store, "c", NOW - timedelta(days=20 - n), lastSnapshotAt=at) for n in range(count)]
    for post in posts:
        store.put({"pk": PK, "sk": db.stat_sk(post["postId"], at), "at": at, "views": 4})
    return posts


def test_one_failing_post_does_not_stop_the_newer_ones(
    store: db.Store, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    posts = backfill_posts(store, 3)
    real = statdays.backfill

    def middle_raises(s: db.Store, post: Any, now: Any, ttl_days: int) -> bool:
        if post["postId"] == posts[1]["postId"]:
            raise ValueError("bad item")
        return real(s, post, now, ttl_days)

    monkeypatch.setattr(statdays, "backfill", middle_raises)
    deps: Any = SimpleNamespace(store=store, budget_seconds=600.0, monotonic=lambda: 0.0)
    daily._statdays(deps, USER, posts, NOW, 0.0)
    assert [bool(store.get(PK, statdays.sk(p["postId"]))) for p in posts] == [True, False, True]
    [line] = logged(capsys.readouterr().out, "statdays.post_failed")
    assert (line["postId"], line["error"]) == (posts[1]["postId"], "ValueError")


def test_the_backfill_stops_after_five_failures_in_a_row(
    store: db.Store, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    posts = backfill_posts(store, 8)
    asked: list[str] = []

    def down(s: db.Store, post: Any, now: Any, ttl_days: int) -> bool:
        asked.append(post["postId"])
        raise RuntimeError("down")

    monkeypatch.setattr(statdays, "backfill", down)
    deps: Any = SimpleNamespace(store=store, budget_seconds=600.0, monotonic=lambda: 0.0)
    daily._statdays(deps, USER, posts, NOW, 0.0)
    assert len(asked) == 5
    assert len(logged(capsys.readouterr().out, "statdays.stopped")) == 1


def test_reading_missing_snapshots_is_logged_once(
    store: db.Store, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    posts = backfill_posts(store, 2)
    statdays.snapshots(store, PK, posts, NOW)
    [line] = logged(capsys.readouterr().out, "stats.statday_missing")
    assert (line["posts"], line["items"]) == (2, 2)
    assert isinstance(line["ms"], int)

    for post in posts:
        statdays.backfill(store, post, NOW, TTL)
    statdays.snapshots(store, PK, posts, NOW)
    assert logged(capsys.readouterr().out, "stats.statday_missing") == []

    store.delete(PK, statdays.sk(posts[0]["postId"]))
    monkeypatch.setattr(statdays, "READ_SECONDS", -1.0)
    with pytest.raises(ApiError):
        statdays.snapshots(store, PK, posts, NOW)
    [line] = logged(capsys.readouterr().out, "stats.statday_missing")
    assert (line["posts"], line["items"]) == (1, 0)


def test_a_post_that_never_had_a_snapshot_is_read_only_until_the_daily_run(store: db.Store, table: FastTable) -> None:
    never = put_post(store, "c", NOW - timedelta(days=1))
    mac = put_post(store, "c", NOW - timedelta(days=50), platform="tiktok", via="mac")
    deps: Any = SimpleNamespace(store=store, budget_seconds=600.0, monotonic=lambda: 0.0)
    daily._statdays(deps, USER, [never, mac], NOW, 0.0)
    table.returned.clear()
    table.calls.clear()
    assert statdays.snapshots(store, PK, [never, mac], NOW) == {never["postId"]: [], mac["postId"]: []}
    assert len([c for c in table.calls if c[0] == "query"]) == 1  # the summaries, nothing else
    # its first snapshot later lands in the same item
    assert add_to(store, never["postId"], iso(NOW), 3) is True
    assert [r["views"] for r in statdays.snapshots(store, PK, [never], NOW)[never["postId"]]] == [3]


def add_to(store: db.Store, post_id: str, at: str, views: int) -> bool:
    reading = {"at": at, "views": views}
    return statdays.add(store, PK, post_id, reading, previous=None, now=NOW, ttl_days=TTL)


def test_the_daily_run_backfills_an_owner_who_stopped_posting(store: db.Store) -> None:
    old = iso(NOW - timedelta(days=40))
    post = put_post(store, "c", NOW - timedelta(days=60), lastSnapshotAt=old)
    store.put({"pk": PK, "sk": db.stat_sk(post["postId"], old), "at": old, "views": 4})
    store.put({"pk": db.TOKENOWNERS_PK, "sk": PK, "type": "tokenowner", "userId": USER})
    deps: Any = SimpleNamespace(store=store, budget_seconds=600.0, monotonic=lambda: 0.0, clock=lambda: NOW)
    assert daily.owners(store) == []
    daily._statdays_quiet(deps, 0.0)
    assert (store.get(PK, statdays.sk(post["postId"])) or {}).get("from") == ""


def test_disconnect_and_clip_delete_take_the_summary_too(call: Call, store: db.Store) -> None:
    clip = seed_clip(store, status="posted")["clipId"]
    gone = put_post(store, clip, NOW - timedelta(days=1))
    for post in (gone,):
        statdays.add(store, PK, post["postId"], {"at": iso(NOW), "views": 1}, previous=None, now=NOW, ttl_days=TTL)
    handler._forget({"userId": USER, "platform": "youtube"}, stats_deps(store))
    assert store.get(PK, statdays.sk(gone["postId"])) is None

    statdays.add(store, PK, gone["postId"], {"at": iso(NOW), "views": 1}, previous=None, now=NOW, ttl_days=TTL)
    status, _ = call("DELETE", f"/v1/clips/{clip}")
    assert status == 204
    assert store.get(PK, statdays.sk(gone["postId"])) is None


def test_another_persons_summaries_are_never_read(store: db.Store, table: FastTable) -> None:
    mine = put_post(store, "c", NOW - timedelta(days=1), lastSnapshotAt=iso(NOW))
    theirs = db.user_pk(OTHER)
    statdays.add(store, theirs, mine["postId"], {"at": iso(NOW), "views": 77}, previous=None, now=NOW, ttl_days=TTL)
    assert route.statdays.snapshots(store, PK, [mine], NOW) == {mine["postId"]: []}
    assert all(i["pk"] == PK for _, items in table.returned for i in items)


def test_a_throttle_is_a_retryable_503(call: Call, table: FastTable) -> None:
    table.fail_queries = True
    status, body = call("GET", "/v1/stats")
    assert status == 503
    assert body["error"]["code"] == "busy"
    assert body["error"]["retryAfter"] > 0
    assert "Try again" in body["error"]["message"]


def test_a_read_that_would_not_finish_in_time_asks_for_a_retry(
    call: Call, store: db.Store, table: FastTable, monkeypatch: pytest.MonkeyPatch
) -> None:
    post = put_post(store, "c", NOW - timedelta(days=1), lastSnapshotAt=iso(NOW))
    put_stat(table, post, iso(NOW), 1, 1)
    monkeypatch.setattr(statdays, "READ_SECONDS", -1.0)
    status, body = call("GET", "/v1/stats")
    assert (status, body["error"]["code"]) == (503, "busy")
