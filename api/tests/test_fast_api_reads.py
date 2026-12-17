"""Faster tabs, the API side (docs/CONTRACTS.md §96): whole-owner reads cut by age and read at once, only the
attributes a route shows, gzip, and the same answers as before."""

from __future__ import annotations

import base64
import gzip
import itertools
import json
import threading
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from clipfactory_api import clips, db, http, posts, ranges, weeks
from clipfactory_api.clock import iso
from clipfactory_api.ids import ulid
from clipfactory_api.money import clips as money_clips
from clipfactory_api.routes import ROUTES
from conftest import NOW, USER, Call, make_event, seed_clip
from fakes import FakeTable

PK = db.user_pk(USER)
DAY_MS = 86_400_000


def _ago(days: float) -> str:
    return ulid(int((NOW.timestamp() - days * 86_400) * 1000))


def _post(store: db.Store, clip_id: str, age_days: float, **fields: Any) -> dict[str, Any]:
    post_id = _ago(age_days)
    item = {
        "pk": PK,
        "sk": db.post_sk(post_id),
        "gsi1pk": f"CLIP#{clip_id}",
        "gsi1sk": "POST#youtube",
        "type": "post",
        "userId": USER,
        "postId": post_id,
        "clipId": clip_id,
        "platform": "youtube",
        "status": "posted",
        "postedAt": iso(NOW - timedelta(days=age_days)),
        "url": "https://example.com/v",
        "metrics": {"views": 100, "likes": 3, "extra": {"engagedViews": 80, "other": 1}, "retention": {"x": 1}},
        # Long internal fields that must never be read by the lists.
        "viewsSeenText": "2026-11-14T00:00:00Z 90 1;" * 40,
        "statsId": "abc",
        "gsi2pk": "STATS",
        "gsi2sk": f"2026-11-16T00:00:00Z#{post_id}",
        "platformPostId": "yt-1",
        **fields,
    }
    store.put(item)
    return item


AGES = (0.2, 2, 5, 10, 20, 45, 90, 200, 400, 900)


def test_slices_meet_end_to_end_and_cover_every_key() -> None:
    cuts = ranges.slices("POST#", NOW)
    assert len(cuts) == len(ranges.DAYS) + 1
    assert cuts[0][0] == "POST#"
    assert cuts[-1][1] == "POST#" + ranges.HIGH
    assert all(a[1] == b[0] for a, b in itertools.pairwise(cuts))


def test_the_slices_answer_in_the_order_one_read_answers(store: db.Store) -> None:
    made = [seed_clip(store, clipId=_ago(age), status="posted") for age in AGES]
    whole = [c["clipId"] for c in store.query_all(PK, "CLIP#", newest_first=True)]
    assert [c["clipId"] for c in clips.all_clips(store, USER)] == whole
    assert len(whole) == len(made)
    oldest_first = ranges.joined(clip() for clip in ranges.calls(store, PK, "CLIP#", now=NOW))
    assert [c["clipId"] for c in oldest_first] == whole[::-1]


def test_a_post_read_with_only_the_shown_fields_answers_as_a_whole_read_does(store: db.Store) -> None:
    clip = seed_clip(store)
    for age in AGES:
        _post(store, clip["clipId"], age)
    _post(
        store,
        clip["clipId"],
        1,
        status="mac",
        macState="waiting",
        macSince="x",
        postOptions={"brandContent": True, "x": 1},
    )
    _post(
        store,
        clip["clipId"],
        3,
        autoRun="r1",
        postOptions={"test": "private", "secret": "no"},
        refreshStartedAt=iso(NOW),
    )
    _post(store, clip["clipId"], 4, metrics=None)
    whole = [posts.public_post(p, NOW) for p in store.query_all(PK, "POST#", newest_first=True)]
    read = posts.all_posts(store, USER, fields=posts.PUBLIC_READ_FIELDS, now=NOW)
    assert [posts.public_post(p, NOW) for p in read] == whole
    assert all("viewsSeenText" not in p and "statsId" not in p and "gsi2pk" not in p for p in read)


def test_posts_and_insights_answer_the_same_with_the_smaller_read(call: Call, store: db.Store) -> None:
    clip = seed_clip(store)
    for age in AGES:
        _post(store, clip["clipId"], age)
    _post(store, clip["clipId"], 6, metrics=None)
    status, body = call("GET", "/v1/posts")
    assert status == 200
    assert len(body["posts"]) == len(AGES) + 1
    assert body["posts"] == [posts.public_post(p) for p in store.query_all(PK, "POST#", newest_first=True)]
    status, body = call("GET", "/v1/insights")
    assert status == 200
    measured = [posts.public_post(p) for p in store.query_all(PK, "POST#", newest_first=True) if p.get("metrics")]
    assert body["posts"] == measured
    assert len(measured) == len(AGES)


def test_the_review_list_reads_only_a_clips_views_of_its_posts(call: Call, store: db.Store, table: FakeTable) -> None:
    clip = seed_clip(store, status="review")
    _post(store, clip["clipId"], 3)
    _post(store, clip["clipId"], 40, metrics={"views": 11})
    table.calls.clear()
    status, body = call("GET", "/v1/clips", query={"status": "review"})
    assert status == 200
    assert body["clips"][0]["totalViews"] == 111
    reads = [
        kw
        for op, kw in table.calls
        if op == "query" and kw["ExpressionAttributeValues"].get(":lo", "").startswith("POST#")
    ]
    assert len(reads) == len(ranges.DAYS) + 1
    assert {kw["ProjectionExpression"] for kw in reads} == {kw["ProjectionExpression"] for kw in reads[:1]}
    assert all(
        len(kw["ExpressionAttributeNames"]) == 5 for kw in reads
    )  # type, clipId, status, metrics.views (2 names)


def test_this_week_reads_the_same_numbers_with_the_smaller_read(store: db.Store) -> None:
    start, end = datetime(2026, 11, 8, 23, tzinfo=UTC), datetime(2026, 11, 15, 23, tzinfo=UTC)
    clip = seed_clip(store, status="confirmed", decidedAt="2026-11-10T10:00:00.000Z")
    _post(
        store,
        clip["clipId"],
        4,
        metrics={"views": 5, "likes": 2, "shares": 1, "comments": 0, "extra": {"engagedViews": 9, "junk": 1}},
    )
    seed_clip(store, status="review")  # never in a week
    full = weeks.week_entries(store, USER, start, end)
    small = weeks.week_entries(store, USER, start, end, post_fields=weeks.POST_FIELDS)
    assert [c["clipId"] for c, _, _ in small] == [c["clipId"] for c, _, _ in full] == [clip["clipId"]]
    assert [weeks.week_clip(c, p, a, "w", None) for c, p, a in small] == [
        weeks.week_clip(c, p, a, "w", None) for c, p, a in full
    ]


def test_money_per_clip_answers_the_same_with_the_smaller_read(
    store: db.Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    clip = seed_clip(store, status="posted")
    _post(
        store,
        clip["clipId"],
        8,
        revenue={"amountMicros": 5_000_000, "currency": "USD", "through": "2026-11-10", "views": 2000},
        revenueWindows={"30": {"amountMicros": 1, "currency": "USD", "from": "a", "to": "b"}},
    )

    def read() -> Any:
        return money_clips.money_clips(
            store, None, USER, platforms=["youtube"], period="all", sort="money", cursor=None, limit=20
        )

    small = read()
    monkeypatch.setattr(money_clips, "POST_FIELDS", None)
    assert small == read()
    assert small["clips"]


def test_reads_run_at_once(call: Call, store: db.Store, table: FakeTable) -> None:
    clip = seed_clip(store, status="review")
    _post(store, clip["clipId"], 3)
    lock, state = threading.Lock(), {"now": 0, "peak": 0}
    real = table.query

    def slow(**kw: Any) -> Any:
        with lock:
            state["now"] += 1
            state["peak"] = max(state["peak"], state["now"])
        try:
            time.sleep(0.02)
            return real(**kw)
        finally:
            with lock:
                state["now"] -= 1

    table.query = slow  # type: ignore[method-assign]
    assert call("GET", "/v1/clips", query={"status": "review"})[0] == 200
    assert state["peak"] >= 6


def _event(path: str, *, encoding: str | None) -> dict[str, Any]:
    event = make_event("GET", path)
    if encoding:
        event["headers"]["accept-encoding"] = encoding
    return event


def test_a_long_answer_is_gzipped_for_a_browser_that_takes_gzip(app: Any, store: db.Store) -> None:
    for _ in range(12):
        seed_clip(store, status="review", summary="A big moment. " * 20)
    plain = http.dispatch(_event("/v1/clips", encoding=None), app, ROUTES)
    packed = http.dispatch(_event("/v1/clips", encoding="gzip, deflate, br"), app, ROUTES)
    assert "content-encoding" not in plain["headers"]
    assert not plain.get("isBase64Encoded")
    assert packed["headers"]["content-encoding"] == "gzip"
    assert packed["isBase64Encoded"] is True
    assert packed["headers"]["vary"] == "accept-encoding"
    assert packed["headers"]["content-type"] == "application/json"
    unpacked = gzip.decompress(base64.b64decode(packed["body"])).decode()
    assert json.loads(unpacked) == json.loads(plain["body"])
    assert len(packed["body"]) < len(plain["body"]) / 3


def test_a_short_answer_and_an_error_stay_plain(app: Any) -> None:
    out = http.dispatch(_event("/v1/health", encoding="gzip"), app, ROUTES)
    assert "content-encoding" not in out["headers"]
    assert json.loads(out["body"])["ok"] is True
    out = http.dispatch(_event("/v1/nope", encoding="gzip"), app, ROUTES)
    assert out["statusCode"] == 404
    assert "content-encoding" not in out["headers"]


def test_the_app_is_built_at_start_only_on_the_api_function(monkeypatch: pytest.MonkeyPatch) -> None:
    built: list[int] = []
    monkeypatch.setattr(http, "_get_app", lambda: built.append(1))
    monkeypatch.setenv("TABLE_NAME", "t")
    monkeypatch.delenv("_HANDLER", raising=False)
    http._warm()
    monkeypatch.setenv("_HANDLER", "clipfactory_api.hooks.handler")
    http._warm()
    assert built == []
    monkeypatch.setenv("_HANDLER", "clipfactory_api.http.handler")
    http._warm()
    assert built == [1]
    monkeypatch.setattr(http, "_get_app", lambda: (_ for _ in ()).throw(RuntimeError("no env")))
    http._warm()  # a failure never stops the container
