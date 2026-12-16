"""Numbers over time: the best hour per app and the weekly totals (docs/CONTRACTS.md §91)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from clipfactory_api import db, numbers, s3, weekly
from clipfactory_api.ids import ulid
from conftest import OTHER, USER, Call
from fakes import FakeS3, FakeTable

NOW = datetime(2026, 12, 14, 5, 0, tzinfo=UTC)  # a Monday, the daily run's time


def seed(
    store: db.Store,
    platform: str,
    posted_at: datetime | None,
    *,
    views: int | None = None,
    day7: int | None = None,
    user: str = USER,
    status: str = "posted",
) -> dict[str, Any]:
    post_id = ulid()
    item: dict[str, Any] = {
        "pk": db.user_pk(user),
        "sk": db.post_sk(post_id),
        "type": "post",
        "userId": user,
        "postId": post_id,
        "clipId": ulid(),
        "platform": platform,
        "status": status,
    }
    if posted_at is not None:
        item["postedAt"] = posted_at.isoformat().replace("+00:00", "Z")
    if views is not None:
        item["metrics"] = {"views": views, "likes": 0, "comments": 0, "shares": 0}
    if day7 is not None:
        item.update({"day7State": "frozen", "day7": day7})
    store.put(item)
    return item


def at(days_ago: float, hour: int) -> datetime:
    return (NOW - timedelta(days=days_ago)).replace(hour=hour, minute=10, second=0, microsecond=0)


# --- best hour -------------------------------------------------------------------------------------------------


def test_the_best_hour_is_the_one_whose_posts_got_the_most_day7_views(store: db.Store) -> None:
    for d, hour, v in [(10, 18, 900), (12, 18, 1100), (14, 9, 100), (16, 9, 300), (18, 13, 5000), (20, 21, 50)]:
        seed(store, "tiktok", at(d, hour), views=v, day7=v)
    best = numbers.best_times(store.query_all(db.user_pk(USER), "POST#"), NOW)
    # 13:00 has one huge post, but one post is not a pattern: 18:00 (two posts, median 1000) wins.
    assert best["tiktok"] == {
        "hourUtc": 18,
        "views": 1000,
        "typical": 600,
        "posts": 2,
        "measured": 6,
        "lift": 1.7,
    }
    assert best["youtube"] == {"measured": 0, "needed": numbers.MIN_MEASURED}


def test_posts_without_a_day7_number_or_older_than_90_days_do_not_count(store: db.Store) -> None:
    for d in range(5):
        seed(store, "youtube", at(10 + d, 8), views=100, day7=100)
    seed(store, "youtube", at(3, 8), views=100)  # not frozen yet
    seed(store, "youtube", at(120, 8), views=100, day7=100)  # too old
    seed(store, "youtube", None, status="pending_integration")
    seed(store, "youtube", at(30, 8), status="failed", day7=100)
    assert numbers.best_times(store.query_all(db.user_pk(USER), "POST#"), NOW)["youtube"] == {
        "measured": 5,
        "needed": 1,
    }


def test_enough_posts_but_never_two_at_one_hour_needs_one_more(store: db.Store) -> None:
    for i in range(6):
        seed(store, "x", at(10 + i, i), day7=10)
    assert numbers.best_times(store.query_all(db.user_pk(USER), "POST#"), NOW)["x"] == {"measured": 6, "needed": 1}


def test_ties_go_to_more_posts_then_the_earlier_hour(store: db.Store) -> None:
    for d, hour in [(10, 7), (11, 7), (12, 7), (13, 20), (14, 20), (15, 3), (16, 3)]:
        seed(store, "instagram", at(d, hour), day7=40)
    best = numbers.best_times(store.query_all(db.user_pk(USER), "POST#"), NOW)["instagram"]
    assert best["hourUtc"] == 7
    assert best["lift"] is None  # every hour got the same views: no real lead


# --- weekly totals ---------------------------------------------------------------------------------------------


def test_week_totals_count_posts_views_and_day7_views_per_app_by_utc_iso_week(store: db.Store) -> None:
    seed(store, "youtube", datetime(2026, 11, 30, 0, 5, tzinfo=UTC), views=500, day7=300)  # Monday W49
    seed(store, "tiktok", datetime(2026, 12, 6, 23, 59, tzinfo=UTC), views=200)  # Sunday W49, not frozen yet
    seed(store, "tiktok", datetime(2026, 11, 29, 23, 59, tzinfo=UTC), views=7, day7=7)  # Sunday W48
    weeks = numbers.week_totals(store.query_all(db.user_pk(USER), "POST#"))
    assert set(weeks) == {"2026-W48", "2026-W49"}
    w49 = weeks["2026-W49"]
    assert w49["from"] == "2026-11-30T00:00:00.000Z"
    assert w49["to"] == "2026-12-07T00:00:00.000Z"
    assert (w49["posts"], w49["views"], w49["day7Views"], w49["measured"]) == (2, 700, 300, 1)
    assert w49["platforms"]["tiktok"] == {"posts": 1, "views": 200, "day7Views": 0, "measured": 0}


def test_a_private_test_runs_posts_are_left_out_of_the_week_totals(store: db.Store) -> None:
    seed(store, "youtube", datetime(2026, 11, 30, 0, 5, tzinfo=UTC), views=500, day7=300)
    test_post = seed(store, "youtube", datetime(2026, 12, 1, 9, 0, tzinfo=UTC), views=40)
    store.put({**test_post, "postOptions": {"test": "private"}})
    weeks = numbers.week_totals(store.query_all(db.user_pk(USER), "POST#", fields=numbers.POST_FIELDS))
    w49 = weeks["2026-W49"]
    assert (w49["posts"], w49["views"]) == (1, 500)
    assert w49["platforms"]["youtube"]["posts"] == 1


def test_the_daily_write_keeps_weeks_without_ttl_and_stops_rewriting_final_ones(store: db.Store) -> None:
    old = seed(store, "youtube", datetime(2026, 9, 2, 12, tzinfo=UTC), views=1000, day7=800)
    seed(store, "youtube", at(3, 12), views=50)
    assert numbers.write_owner(store, USER, NOW) == {"weeks": 2}
    pk = db.user_pk(USER)
    final = store.get(pk, numbers.totalweek_sk("2026-W36"))
    fresh = store.get(pk, numbers.totalweek_sk("2026-W50"))
    assert final is not None
    assert fresh is not None
    assert final["final"] is True
    assert fresh["final"] is False
    assert "ttl" not in final
    assert "ttl" not in fresh
    assert final["type"] == "weektotal"
    assert final["views"] == 1000
    # A final week is never written again, even when its post's numbers go away (a platform disconnect).
    store.update(pk, old["sk"], {"metrics": {"views": 0}})
    assert numbers.write_owner(store, USER, NOW + timedelta(days=1)) == {"weeks": 1}
    assert (store.get(pk, numbers.totalweek_sk("2026-W36")) or {})["views"] == 1000
    best = store.get(pk, numbers.BESTTIME_SK)
    assert best is not None
    assert best["type"] == "besttime"
    assert "ttl" not in best


def test_the_write_never_changes_a_post(store: db.Store) -> None:
    post = seed(store, "facebook", at(10, 6), views=3, day7=3)
    numbers.write_owner(store, USER, NOW)
    assert store.get(post["pk"], post["sk"]) == post


def test_one_owner_failing_does_not_stop_the_others(store: db.Store, table: FakeTable) -> None:
    seed(store, "x", at(10, 6), views=3, day7=3, user=OTHER)

    class Broken(db.Store):
        def query_all(self, pk: str, *args: Any, **kw: Any) -> list[dict[str, Any]]:
            if pk == db.user_pk(USER):
                raise RuntimeError("boom")
            return super().query_all(pk, *args, **kw)

    report = numbers.run(Broken(table), [USER, OTHER], NOW)
    assert report == {"owners": 1, "weeks": 1, "failed": 1}


# --- the scheduled run and the route ---------------------------------------------------------------------------


def test_the_scheduled_learn_run_writes_the_numbers_first(store: db.Store, table: FakeTable) -> None:
    post = seed(store, "youtube", at(3, 12), views=50)
    store.update(post["pk"], post["sk"], {"gsi2pk": db.STATS_GSI_PK, "gsi2sk": "2026-12-14T06:00:00.000Z"})
    deps = weekly.WeeklyDeps(
        store=store,
        bedrock=None,
        model_id="m",
        vectors=None,
        media=s3.Media(FakeS3(), "media"),
        clock=lambda: NOW,
        builtins=lambda: [],
    )
    out = weekly.handle({"source": "aws.events"}, deps)
    assert out["action"] == "daily"
    assert out["numbers"] == {"owners": 1, "weeks": 1, "failed": 0}
    assert store.get(db.user_pk(USER), numbers.BESTTIME_SK) is not None


def test_get_numbers_reads_only_the_owners_items(store: db.Store, call: Call) -> None:
    status, body = call("GET", "/v1/numbers")
    assert status == 200
    assert body["numbers"] == {"bestTimes": [], "bestTimesAt": None, "weeks": []}
    for d, hour in [(10, 18), (11, 18), (12, 18), (13, 9), (14, 9), (15, 9)]:
        seed(store, "tiktok", at(d, hour), views=10, day7=10 if hour == 9 else 20)
    seed(store, "tiktok", at(10, 18), views=1, day7=1, user=OTHER)
    numbers.write_owner(store, USER, NOW)
    numbers.write_owner(store, OTHER, NOW)
    status, body = call("GET", "/v1/numbers")
    out = body["numbers"]
    assert [b["platform"] for b in out["bestTimes"]] == ["youtube", "tiktok", "instagram", "facebook", "x"]
    assert out["bestTimes"][1]["hourUtc"] == 18
    assert out["bestTimesAt"] == "2026-12-14T05:00:00.000Z"
    assert [w["week"] for w in out["weeks"]] == ["2026-W49", "2026-W48"]
    assert sum(w["posts"] for w in out["weeks"]) == 6
