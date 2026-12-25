"""``ifMonetized`` on ``GET /v1/stats`` (docs/CONTRACTS.md §122): an estimate, checked against hand-worked numbers."""

from __future__ import annotations

from typing import Any

import pytest

from clipfactory_api import db, ifmonetized, numbers
from conftest import NOW, Call, seed_clip
from test_kpis import PK, at, day, seed_post, seed_snap


def _clip(store: db.Store, seconds: float | None) -> str:
    return str(seed_clip(store, status="posted", durationSec=seconds)["clipId"])


def _stats(call: Call, days: int = 28) -> dict[str, Any]:
    status, body = call("GET", "/v1/stats", query={"days": str(days)})
    assert status == 200
    return dict(body)


def _rows(body: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {r["platform"]: r for r in body["ifMonetized"]["rows"]}


def _money(row: dict[str, Any]) -> tuple[float, float, float]:
    return row["low"], row["typical"], row["high"]


def test_an_empty_account(call: Call) -> None:
    assert _stats(call)["ifMonetized"] == {
        "asOf": "2026-12-24",
        "currency": "USD",
        "total": {"low": 0.0, "typical": 0.0, "high": 0.0},
        "allTime": None,
        "rows": [],
    }


def test_hand_worked_amounts(call: Call, store: db.Store) -> None:
    clip = _clip(store, 90)
    for platform, views in (("x", 2000), ("youtube", 100_000), ("facebook", 4000)):
        seed_post(store, clip, platform, 3, views=views)
    seed_post(store, clip, "tiktok", 3, views=10_000)
    seed_post(store, clip, "instagram", 3, views=1)
    body = _stats(call)["ifMonetized"]
    rows = {r["platform"]: r for r in body["rows"]}
    assert list(rows) == ["youtube", "tiktok", "instagram", "facebook", "x"]
    assert _money(rows["youtube"]) == (1.0, 5.0, 10.0)
    assert _money(rows["tiktok"]) == (1.5, 3.4, 8.5)
    assert _money(rows["instagram"]) == (0.00001, 0.00003, 0.00015)  # one view is not rounded away
    assert _money(rows["facebook"]) == (0.04, 0.2, 1.2)
    assert _money(rows["x"]) == (0.006, 0.02, 0.2)
    assert body["total"] == pytest.approx({"low": 2.54601, "typical": 8.62003, "high": 19.90015})
    assert body["allTime"] == pytest.approx(body["total"])
    assert rows["tiktok"] == {
        "platform": "tiktok",
        "views": 10_000,
        "paidViews": 10_000,
        "low": 1.5,
        "typical": 3.4,
        "high": 8.5,
        "ratePer1000": 0.34,
        "minClipSeconds": 60,
        "tooShortViews": 0,
        "ifLongerUsd": None,
        "program": "Creator Rewards",
        "note": "not_in_country",
        "sources": list(ifmonetized.PROGRAMS["tiktok"].sources),
    }
    assert [rows[p]["note"] for p in rows] == [None, "not_in_country", "invite_only", "invite_only", None]
    assert rows["youtube"]["minClipSeconds"] is None


@pytest.mark.parametrize(
    ("platform", "seconds", "paid"),
    [
        ("tiktok", 60, True),
        ("tiktok", 59.9, False),
        ("tiktok", None, False),
        ("facebook", 10, True),
        ("facebook", 9.9, False),
        ("facebook", None, False),
        ("youtube", None, True),
        ("x", 1, True),
    ],
)
def test_minimum_clip_length(call: Call, store: db.Store, platform: str, seconds: float | None, paid: bool) -> None:
    seed_post(store, _clip(store, seconds), platform, 3, views=1000)
    body = _stats(call)["ifMonetized"]
    (row,) = body["rows"]
    rate = ifmonetized.PROGRAMS[platform].typical
    assert (row["views"], row["paidViews"], row["tooShortViews"]) == (1000, 1000 if paid else 0, 0 if paid else 1000)
    assert row["typical"] == body["total"]["typical"] == body["allTime"]["typical"] == (rate if paid else 0.0)
    assert row["ifLongerUsd"] == (None if paid else rate)


def test_long_and_short_clips_and_a_post_whose_clip_is_gone(call: Call, store: db.Store) -> None:
    seed_post(store, _clip(store, 75), "tiktok", 3, views=3000)
    seed_post(store, _clip(store, 30), "tiktok", 3, views=2000)
    seed_post(store, "01GONE", "tiktok", 3, views=500)
    row = _rows(_stats(call))["tiktok"]
    assert (row["views"], row["paidViews"], row["tooShortViews"]) == (5500, 3000, 2500)
    assert row["typical"] == pytest.approx(1.02)
    assert row["ifLongerUsd"] == pytest.approx(0.85)


def test_the_window_counts_what_was_gained_and_all_time_counts_everything(call: Call, store: db.Store) -> None:
    long = _clip(store, 61)
    old = seed_post(store, long, "tiktok", 40, views=9000)
    seed_snap(store, old, at(10), 8000)
    seed_snap(store, old, at(2), 9000)
    seed_post(store, _clip(store, 20), "youtube", 60, views=7000)  # no snapshot, posted before the window
    body = _stats(call, 7)["ifMonetized"]
    (row,) = body["rows"]
    assert (row["platform"], row["views"], row["paidViews"]) == ("tiktok", 1000, 1000)
    assert body["total"]["typical"] == pytest.approx(0.34)
    assert body["allTime"]["typical"] == pytest.approx(9 * 0.34 + 7 * 0.05)


@pytest.mark.parametrize(("platform", "posted"), [("youtube", 3), ("youtube", 40), ("tiktok", 3)])
def test_a_recount_that_dips_keeps_the_all_posts_total(call: Call, store: db.Store, platform: str, posted: int) -> None:
    post = seed_post(store, _clip(store, 90), platform, posted, views=990)
    seed_snap(store, post, at(2), 1000)
    body = _stats(call)["ifMonetized"]
    assert body["allTime"] is not None
    assert body["allTime"]["typical"] >= body["total"]["typical"]


def test_a_first_snapshot_inside_the_window_counts_as_the_chart_does(call: Call, store: db.Store) -> None:
    post = seed_post(store, _clip(store, 90), "tiktok", 40, views=1000)
    seed_snap(store, post, at(3), 1000)
    body = _stats(call, 7)["ifMonetized"]
    (row,) = body["rows"]
    assert (row["views"], row["paidViews"], row["tooShortViews"]) == (1000, 1000, 0)
    assert body["allTime"]["typical"] == pytest.approx(0.34)


def test_weekly_totals_count_only_where_there_is_no_minimum(call: Call, store: db.Store) -> None:
    store.put(
        {
            "pk": PK,
            "sk": numbers.totalweek_sk(numbers.week_id(NOW)),
            "type": "weektotal",
            "from": f"{day(13)}T00:00:00.000Z",
            "platforms": {p: {"views": 700} for p in ("youtube", "tiktok", "facebook")},
        }
    )
    body = _stats(call)["ifMonetized"]
    rows = {r["platform"]: r for r in body["rows"]}
    assert (rows["youtube"]["views"], rows["youtube"]["paidViews"]) == (700, 700)
    for platform in ("tiktok", "facebook"):
        assert (rows[platform]["paidViews"], rows[platform]["tooShortViews"]) == (0, 700)
        assert rows[platform]["typical"] == 0.0
    assert body["allTime"] is None  # no post is stored: nothing to call "all time"


def test_views_equal_the_charts_views(call: Call, store: db.Store) -> None:
    long, short = _clip(store, 90), _clip(store, 5)
    for n, platform in enumerate(ifmonetized.PROGRAMS):
        for clip, views in ((long, 1000 + n), (short, 333)):
            post = seed_post(store, clip, platform, 12, views=views)
            seed_snap(store, post, at(11), views // 3)
            seed_snap(store, post, at(4), views)
    for days in (7, 28, 90):
        body = _stats(call, days)
        charted = {p: sum(d["byPlatform"].get(p, 0) for d in body["daily"]) for p in ifmonetized.PROGRAMS}
        assert {p: r["views"] for p, r in _rows(body).items()} == {p: v for p, v in charted.items() if v}
        for row in body["ifMonetized"]["rows"]:
            assert row["paidViews"] + row["tooShortViews"] == row["views"]


@pytest.mark.parametrize(("live", "gone"), [("x", "youtube"), ("youtube", "facebook")])
def test_no_all_posts_total_beside_a_deleted_posts_weekly_total(
    call: Call, store: db.Store, live: str, gone: str
) -> None:
    seed_post(store, _clip(store, 90), live, 3, views=10)
    store.put(
        {
            "pk": PK,
            "sk": numbers.totalweek_sk(numbers.week_id(NOW)),
            "type": "weektotal",
            "from": f"{day(13)}T00:00:00.000Z",
            "platforms": {gone: {"views": 100_000}},
        }
    )
    body = _stats(call)["ifMonetized"]
    assert _rows({"ifMonetized": body})[gone]["views"] == pytest.approx(100_000, abs=7)  # spread over 7 days
    assert body["allTime"] is None
