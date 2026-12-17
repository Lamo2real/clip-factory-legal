"""Opening the app shows data at once: the API side (docs/CONTRACTS.md §72)."""

from __future__ import annotations

import threading
import time
from datetime import timedelta
from functools import partial
from typing import Any

import pytest

from clipfactory_api import db, money, ranges, recent_views, s3
from clipfactory_api.app import App
from clipfactory_api.clock import iso
from clipfactory_api.money import sources as money_sources
from clipfactory_api.stats import STATS_ORDER
from clipfactory_api.together import start, together
from conftest import NOW, USER, Call, Clock, seed_clip, seed_job
from cr_support import FakeCR, FakeInvoker, make_deps, seed_campaign, seed_connection
from fakes import FakeS3, FakeSecretsManager, FakeTable


def test_clip_links_are_reused_for_a_few_minutes_and_always_have_an_hour_left(monkeypatch: pytest.MonkeyPatch) -> None:
    client = FakeS3()
    media = s3.Media(client, "b")
    now = [1000.0]
    monkeypatch.setattr(s3.time, "monotonic", lambda: now[0])
    first = media.presign_get_shared("jobs/j/clips/c/cover.jpg")
    now[0] += s3.SHARE_SECONDS - 1
    assert media.presign_get_shared("jobs/j/clips/c/cover.jpg") == first
    assert [p[2] for p in client.presigned] == [s3.PRESIGN_SECONDS + s3.SHARE_SECONDS]
    now[0] += 2
    media.presign_get_shared("jobs/j/clips/c/cover.jpg")
    assert len(client.presigned) == 2
    # A plain link is still signed each time, for an hour.
    media.presign_get("k")
    assert client.presigned[-1][2] == s3.PRESIGN_SECONDS


def test_one_clip_asked_for_by_itself_gets_newly_signed_links(call: Call, s3_client: FakeS3, store) -> None:  # type: ignore[no-untyped-def]
    clip = seed_clip(store)
    assert call("GET", "/v1/clips", query={"status": "review"})[0] == 200
    before = len(s3_client.presigned)
    assert call("GET", f"/v1/clips/{clip['clipId']}")[0] == 200
    assert len(s3_client.presigned) > before
    assert all(p[2] == s3.PRESIGN_SECONDS for p in s3_client.presigned[before:])


def test_me_counts_from_the_status_alone(call: Call, store, table: FakeTable) -> None:  # type: ignore[no-untyped-def]
    seed_job(store, status="running")
    seed_clip(store, status="review")
    seed_clip(store, status="posted")
    table.calls.clear()
    status, body = call("GET", "/v1/me")
    assert status == 200
    assert body["counts"] == {"review": 1, "running": 1, "posted": 1}
    owner_reads = [kw for op, kw in table.calls if op == "query" and kw.get("ProjectionExpression")]
    assert len(owner_reads) == 2
    assert all(list(kw["ExpressionAttributeNames"].values()) == ["status"] for kw in owner_reads)


def test_together_runs_side_by_side_and_keeps_the_order() -> None:
    both = threading.Barrier(2, timeout=5)

    def wait_for_the_other(n: int) -> int:
        both.wait()  # only passes when the two run at the same time
        return n

    assert together(lambda: wait_for_the_other(1), lambda: wait_for_the_other(2)) == [1, 2]
    assert together(lambda: 3) == [3]


def test_together_raises_the_first_error() -> None:
    def boom() -> int:
        raise ValueError("down")

    with pytest.raises(ValueError, match="down"):
        together(lambda: 1, boom)


# --- first open of Money, Followers, Content Rewards, Review and Home's views (§72) -----------------------------------

LATENCY = 0.02  # every DynamoDB call waits this long, so reads that overlap are seen overlapping


class Meter:
    """Wraps a ``FakeTable``: each call waits ``LATENCY`` and counts; ``peak`` is the most calls in flight at once."""

    def __init__(self, table: FakeTable) -> None:
        self.lock = threading.Lock()
        self.inflight = 0
        self.peak = 0
        for name in ("get_item", "put_item", "update_item", "query"):
            setattr(table, name, self._wrap(getattr(table, name)))
        table.meta.client.batch_get_item = self._wrap(table.meta.client.batch_get_item)  # type: ignore[method-assign]
        self.table = table

    def _wrap(self, fn: Any) -> Any:
        def slow(**kw: Any) -> Any:
            with self.lock:
                self.inflight += 1
                self.peak = max(self.peak, self.inflight)
            try:
                time.sleep(LATENCY)
                return fn(**kw)
            finally:
                with self.lock:
                    self.inflight -= 1

        return slow

    def reset(self) -> None:
        self.table.calls.clear()
        self.peak = 0

    def queries(self, prefix: str) -> list[dict[str, Any]]:
        return [
            kw
            for op, kw in self.table.calls
            if op == "query" and kw["ExpressionAttributeValues"].get(":prefix") == prefix
        ]


PK = db.user_pk(USER)


def _accounts(store: db.Store) -> None:
    for p in STATS_ORDER:
        scopes = [money_sources.MONETARY_SCOPE] if p == "youtube" else []
        store.put(
            {
                "pk": PK,
                "sk": f"ACCOUNT#{p}",
                "type": "account",
                "userId": USER,
                "platform": p,
                "status": "connected",
                "accountId": f"{p}-1",
                "scopes": scopes,
            }
        )
        store.put(
            {
                "pk": PK,
                "sk": money.acctstat_sk(p, "2026-11-15"),
                "type": "acctstat",
                "day": "2026-11-15",
                "followers": 10,
                "subscribers": 10,
                "readAt": "2026-11-15T06:00:00Z",
            }
        )
    store.put({"pk": PK, "sk": money.state_sk("youtube"), "type": "moneystate", "state": "earning"})
    for day in ("2026-11-10", "2026-11-11"):
        store.put(
            {
                "pk": PK,
                "sk": money.revenue_sk("youtube", day),
                "type": "revenue",
                "date": day,
                "amountMicros": 500_000,
                "currency": "USD",
            }
        )


@pytest.mark.parametrize("path", ["/v1/money", "/v1/money/everywhere", "/v1/followers"])
def test_money_and_followers_read_side_by_side_and_read_the_accounts_once(
    call: Call, store: db.Store, table: FakeTable, path: str
) -> None:
    _accounts(store)
    expected = call("GET", path)
    assert expected[0] == 200
    meter = Meter(table)
    meter.reset()
    status, body = call("GET", path)
    assert (status, body) == expected  # the same answer
    assert len(meter.queries("ACCOUNT#")) == 1  # once for every platform, not once per platform
    assert meter.peak >= 3  # the reads overlap
    reads = [op for op, _ in table.calls if op in {"get_item", "query"}]
    assert len(reads) <= {"/v1/money": 5, "/v1/money/everywhere": 7, "/v1/followers": 11}[path]


@pytest.fixture
def cr(app: App, secrets_client: FakeSecretsManager, clock: Clock) -> Any:
    from clipfactory_api.contentrewards import public

    public.reset_limit()
    deps = make_deps(app.store, secrets_client, FakeCR(), clock, media=app.media, invoker=FakeInvoker())
    app.contentrewards = deps
    return deps


@pytest.mark.parametrize("path", ["/v1/contentrewards", "/v1/contentrewards/campaigns", "/v1/contentrewards/money"])
def test_content_rewards_reads_side_by_side(call: Call, cr: Any, store: db.Store, table: FakeTable, path: str) -> None:
    _accounts(store)
    seed_connection(cr, USER, NOW)
    seed_campaign(store, USER, NOW)
    store.put({"pk": PK, "sk": db.CRMONEY_SK, "type": "crmoney", "firstReadDone": True, "paidTotalCents": 900})
    expected = call("GET", path)
    assert expected[0] == 200
    meter = Meter(table)
    meter.reset()
    status, body = call("GET", path)
    assert (status, body) == expected
    assert meter.peak >= 3
    assert len(meter.queries("ACCOUNT#")) <= 1
    if path == "/v1/contentrewards":
        # CRCONN and the campaigns are read once for the campaigns and the money both.
        assert len(meter.queries(db.CAMPAIGN_PREFIX)) == 1
        assert sum(1 for op, kw in table.calls if op == "get_item" and kw["Key"]["sk"] == db.CRCONN_SK) == 1


def test_the_review_list_reads_only_review_clips(call: Call, store: db.Store, table: FakeTable) -> None:
    review = [seed_clip(store, status="review") for _ in range(2)]
    for s in ("posted", "declined", "confirmed", "posted"):
        seed_clip(store, status=s)
    table.calls.clear()
    status, body = call("GET", "/v1/clips", query={"status": "review"})
    assert status == 200
    assert {c["clipId"] for c in body["clips"]} == {c["clipId"] for c in review}
    reads = _clip_reads(table)
    # §96: the range is cut by age into slices read at once; every slice carries the same filter.
    assert len(reads) == len(ranges.DAYS) + 1
    for read in reads:
        assert read["FilterExpression"] == "#w IN (:w0)"
        assert (read["ExpressionAttributeNames"]["#w"], read["ExpressionAttributeValues"][":w0"]) == (
            "status",
            "review",
        )
    # "confirmed" is a group of three, "all" reads every clip with no filter.
    assert {c["status"] for c in call("GET", "/v1/clips", query={"status": "confirmed"})[1]["clips"]} == {"confirmed"}
    table.calls.clear()
    assert len(call("GET", "/v1/clips", query={"status": "all"})[1]["clips"]) == 6
    assert all("FilterExpression" not in read for read in _clip_reads(table))


def _clip_reads(table: FakeTable) -> list[dict[str, Any]]:
    return [
        kw
        for op, kw in table.calls
        if op == "query"
        and kw["ExpressionAttributeValues"].get(":pk") == PK
        and ":lo" in kw["ExpressionAttributeValues"]
        and kw["ExpressionAttributeValues"][":lo"].startswith("CLIP#")
    ]


def _post(store: db.Store, post_id: str, views: int) -> None:
    at = iso(NOW - timedelta(hours=60))
    store.put(
        {
            "pk": PK,
            "sk": db.post_sk(post_id),
            "type": "post",
            "postId": post_id,
            "platform": "youtube",
            "postedAt": iso(NOW - timedelta(days=5)),
            "captions": {"youtubeTitle": "x" * 500},
            "metrics": {"views": views, "metricsUpdatedAt": iso(NOW - timedelta(hours=1))},
        }
    )
    store.put(
        {
            "pk": PK,
            "sk": db.stat_sk(post_id, at),
            "type": "stat",
            "postId": post_id,
            "at": at,
            "views": 100,
            "likes": 3,
            "platform": "youtube",
        }
    )


def test_recent_views_reads_side_by_side_bounded_and_only_what_it_sums(
    call: Call, store: db.Store, table: FakeTable
) -> None:
    posts_count = 12
    for i in range(posts_count):
        _post(store, f"p{i:02d}", 1_000)
    _post(store, "zero", 0)  # 0 views now: gains nothing, whatever it had, so it costs no read
    expected = call("GET", "/v1/insights/recent")
    assert expected[1]["views"] == posts_count * 900
    meter = Meter(table)
    meter.reset()
    assert call("GET", "/v1/insights/recent") == expected
    queries = [kw for op, kw in table.calls if op == "query"]
    # The posts in age slices side by side (§80), then one look per post read in the window (one each here).
    reads = [kw for kw in queries if kw["ExpressionAttributeValues"].get(":lo", "").startswith("POST#")]
    snaps = [kw for kw in queries if kw not in reads]
    assert len(reads) == len(recent_views.SLICE_DAYS) + 1
    assert len(snaps) <= posts_count
    assert 2 <= meter.peak <= 8  # side by side, never more than the pool's 8
    assert all(
        set(kw["ExpressionAttributeNames"].values()) == set(reads[0]["ExpressionAttributeNames"].values())
        for kw in reads
    )
    # Three paths into metrics, not the whole map (§81), and one into postOptions for the dots (§86).
    assert reads[0]["ProjectionExpression"].count(".") == 4
    assert set(reads[0]["ExpressionAttributeNames"].values()) == {
        "postId",
        "metrics",
        "views",
        "metricsUpdatedAt",
        "checkedAt",
        "postedAt",
        "by",
        "via",
        "viewsSeenText",
        "viewsSeen",
        "viewsSeenCount",
        "clipId",
        "status",
        "postOptions",
        "test",
    }
    assert all(set(kw["ExpressionAttributeNames"].values()) <= {"views"} for kw in snaps)
    assert not any("zero" in kw["ExpressionAttributeValues"][":lo"] for kw in snaps)


def test_together_inside_together_runs_in_turn_and_never_waits_on_itself() -> None:
    def inner(n: int) -> list[int]:
        return together(lambda: n, lambda: n + 1)

    # More outer calls than the pool has threads: each inner one runs on its own thread, so nothing waits forever.
    assert together(*[partial(inner, n) for n in range(12)]) == [[n, n + 1] for n in range(12)]
    assert start(lambda: 5).result(timeout=5) == 5


def test_a_filter_needs_a_value(store: db.Store) -> None:
    with pytest.raises(ValueError, match="at least one value"):
        store.query_all(PK, "CLIP#", where_in=("status", []))
