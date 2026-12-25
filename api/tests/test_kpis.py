"""The Stats page (``GET /v1/stats``): reach, views per day, efficiency, learnings, journey and forecasts."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

import pytest

from clipfactory_api import db, kpis, money
from clipfactory_api.ids import ulid
from conftest import NOW, OTHER, USER, Call, seed_clip, seed_job

PK = db.user_pk(USER)
TODAY = NOW.date()


def day(n: int) -> str:
    """The day ``n`` days before today, as YYYY-MM-DD."""
    return (TODAY - timedelta(days=n)).isoformat()


def at(n: int, hour: int = 10) -> str:
    return f"{day(n)}T{hour:02d}:00:00.000Z"


def seed_post(store: db.Store, clip_id: str, platform: str, posted_days_ago: int, **metrics: Any) -> str:
    post_id = metrics.pop("postId", None) or ulid()
    extra = metrics.pop("extra", {})
    retention = metrics.pop("retention", None)
    options = metrics.pop("postOptions", None)
    m: dict[str, Any] = {"views": 0, "likes": 0, "comments": 0, "shares": 0, **metrics, "extra": extra}
    if retention is not None:
        m["retention"] = {"points": retention, "readAt": at(0), "source": "test"}
    item: dict[str, Any] = {
        "pk": PK,
        "sk": db.post_sk(post_id),
        "type": "post",
        "postId": post_id,
        "clipId": clip_id,
        "platform": platform,
        "status": "posted",
        "postedAt": at(posted_days_ago, 9),
        "metrics": m,
    }
    if options:
        item["postOptions"] = options
    store.put(item)
    return post_id


def seed_snap(store: db.Store, post_id: str, when: str, views: int, likes: int = 0) -> None:
    store.put(
        {
            "pk": PK,
            "sk": db.stat_sk(post_id, when),
            "type": "stat",
            "postId": post_id,
            "at": when,
            "views": views,
            "likes": likes,
        }
    )


def seed_acct(store: db.Store, platform: str, day_: str, count: int) -> None:
    key = "subscribers" if platform == "youtube" else "followers"
    store.put(
        {
            "pk": PK,
            "sk": money.acctstat_sk(platform, day_),
            "type": "acctstat",
            "platform": platform,
            "day": day_,
            key: count,
            "readAt": f"{day_}T06:00:00Z",
        }
    )


# --- the route ----------------------------------------------------------------------------------------------------


def test_days_must_be_7_28_or_90(call: Call) -> None:
    status, body = call("GET", "/v1/stats", query={"days": "30"})
    assert status == 400
    assert body["error"]["message"] == "Pick 7, 28 or 90 days."
    assert call("GET", "/v1/stats", query={"days": "abc"})[0] == 400
    assert call("GET", "/v1/stats", query={"days": "90"})[0] == 200


def test_owner_only(call: Call) -> None:
    status, _ = call("GET", "/v1/stats", sub=OTHER)
    assert status == 403


def test_an_empty_account_has_every_key_and_no_guess(call: Call) -> None:
    status, body = call("GET", "/v1/stats")
    assert status == 200
    assert set(body) == {
        "generatedAt",
        "days",
        "platforms",
        "cadence",
        "reach",
        "daily",
        "efficiency",
        "learn",
        "journey",
        "forecast",
        "markets",
        "viewers",
        "ifMonetized",
    }
    assert body["markets"] is None
    assert body["viewers"] == {"days": 28, "total": None, "platforms": []}
    assert body["days"] == 28
    assert body["platforms"] == []
    assert body["forecast"] == []
    assert len(body["daily"]) == 28
    assert body["daily"][-1] == {"day": TODAY.isoformat(), "byPlatform": {}, "total": 0, "cumulative": 0}
    assert body["daily"][0]["day"] == day(27)
    reach = body["reach"]
    assert reach["totalViews"] == 0
    assert reach["previousViews"] is None
    assert reach["milestone"] is None
    assert reach["clipsPosted"] == 0
    assert reach["viewsPerClip"] is None
    assert reach["hookRate"] is None
    assert reach["completionRate"] is None
    assert reach["followersGained"] is None
    assert body["cadence"] == {
        "on": False,
        "practice": False,
        "everyHours": 5,
        "perRun": 1,
        "perDay": 4.8,
        "places": [],
    }
    eff = body["efficiency"]
    assert eff["aiDollars"] is None
    assert eff["paidPer1000Usd"] is None
    assert eff["paidEquivalentUsd"] is None
    assert eff["minutesPerClip"] == 20
    assert eff["editingMinutesSaved"] == 0
    assert [j["key"] for j in body["journey"]] == ["onboard", "ingest", "create", "publish", "perform", "learn", "grow"]
    assert {j["state"] for j in body["journey"]} == {"no_data"}
    assert body["learn"] == {
        "byAudience": [],
        "creatorsWithoutAudience": 0,
        "byHook": [],
        "byLength": [],
        "byCreator": [],
        "topClips": [],
    }


def _scenario(store: db.Store) -> dict[str, str]:
    job = seed_job(
        store,
        createdAt=at(10, 8),
        aiCost={"totalDollars": 2.5},
        source={"type": "link", "platform": "youtube", "durationSec": 7200},
    )
    jid = job["jobId"]
    a = seed_clip(
        store,
        job_id=jid,
        status="posted",
        momentType="rage",
        durationSec=30,
        creatorKey="yt:chan1",
        creatorName="Channel One",
        hook="He lost it",
        createdAt=at(10, 10),
    )["clipId"]
    b = seed_clip(
        store,
        job_id=jid,
        status="posted",
        momentType="chaos",
        durationSec=15,
        creatorKey="yt:chan1",
        creatorName="Channel One",
        hook="Total chaos",
        createdAt=at(10, 10),
    )["clipId"]
    seed_clip(store, job_id=jid, status="declined", createdAt=at(10, 10))
    seed_clip(store, job_id=jid, status="review", createdAt=at(10, 10))
    yt = seed_post(
        store,
        a,
        "youtube",
        5,
        views=1000,
        likes=80,
        comments=10,
        shares=10,
        extra={"avgViewPercent": 60, "subscribersGained": 7},
        # 3 s of a 30 s clip is x = 10 %: halfway between 90 and 70.
        retention=[[0, 100], [5, 90], [15, 70], [100, 40]],
    )
    seed_snap(store, yt, at(5, 12), 400, 30)
    seed_snap(store, yt, at(4, 12), 700, 50)
    seed_snap(store, yt, at(4, 20), 800, 60)
    seed_snap(store, yt, at(2, 12), 1000, 80)
    ig = seed_post(
        store,
        b,
        "instagram",
        3,
        views=500,
        likes=40,
        comments=5,
        shares=5,
        extra={"skipRatePercent": 30, "saved": 10},
    )
    seed_snap(store, ig, at(3, 12), 500, 40)
    tt = seed_post(store, a, "tiktok", 5, views=300, likes=30, comments=0, shares=0)
    x = seed_post(
        store,
        b,
        "x",
        3,
        views=200,
        likes=10,
        comments=2,
        shares=4,
        extra={"playback0": 100, "playback100": 25, "linkClicks": 6, "bookmarks": 2},
    )
    # A Private test run's post never counts.
    seed_post(store, a, "facebook", 2, views=99999, postOptions={"test": "private"})
    seed_acct(store, "instagram", day(30), 100)
    seed_acct(store, "instagram", day(28), 110)
    seed_acct(store, "instagram", day(0), 150)
    return {"a": a, "b": b, "yt": yt, "ig": ig, "tt": tt, "x": x, "job": jid}


def test_reach_daily_and_coverage(call: Call, store: db.Store) -> None:
    _scenario(store)
    status, body = call("GET", "/v1/stats")
    assert status == 200
    assert body["platforms"] == ["youtube", "tiktok", "instagram", "x"]
    daily = {d["day"]: d for d in body["daily"]}
    # YouTube: 400 on its first day, then the day's latest (800) minus 400, then 1000 - 800.
    assert daily[day(5)]["byPlatform"]["youtube"] == 400
    assert daily[day(4)]["byPlatform"]["youtube"] == 400
    assert daily[day(2)]["byPlatform"]["youtube"] == 200
    # No snapshot: the post's latest views count on the day it was posted.
    assert daily[day(5)]["byPlatform"]["tiktok"] == 300
    assert daily[day(3)]["byPlatform"]["x"] == 200
    assert daily[day(3)]["byPlatform"]["instagram"] == 500
    assert "facebook" not in daily[day(2)]["byPlatform"]
    assert body["daily"][-1]["cumulative"] == 2000
    reach = body["reach"]
    assert reach["totalViews"] == 2000
    assert reach["clipsPosted"] == 2
    assert reach["viewsPerClip"] == 1000.0
    # likes + comments + shares (+ saves, + bookmarks) over views.
    assert reach["engagementRate"]["value"] == pytest.approx((100 + 60 + 30 + 18) / 2000, abs=1e-4)
    assert reach["engagementRate"]["coverage"] == ["youtube", "tiktok", "instagram", "x"]
    assert reach["shareRate"]["value"] == pytest.approx(19 / 2000, abs=1e-4)
    hook = reach["hookRate"]
    assert hook["coverage"] == ["youtube", "instagram"]
    assert hook["views"] == 1500
    assert hook["value"] == pytest.approx((0.8 * 1000 + 0.7 * 500) / 1500, abs=1e-4)
    done = reach["completionRate"]
    assert done["coverage"] == ["youtube", "x"]  # never TikTok
    assert done["value"] == pytest.approx((0.4 * 1000 + 0.25 * 200) / 1200, abs=1e-4)
    assert reach["linkClickRate"] == {"value": 0.03, "coverage": ["x"], "views": 200}
    # YouTube's subscribers gained (7) plus Instagram's daily count: 110 before the window, 150 today.
    assert reach["followersGained"] == 7 + 40


def test_efficiency_with_a_benchmark(call: Call, store: db.Store) -> None:
    _scenario(store)
    assert call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": 5}})[0] == 200
    body = call("GET", "/v1/stats")[1]
    eff = body["efficiency"]
    assert eff["aiDollars"] == 2.5
    assert eff["costViews"] == 2000
    assert eff["costPer1000Usd"] == 1.25
    assert eff["paidPer1000Usd"] == 5
    assert eff["paidEquivalentUsd"] == 10.0
    assert eff["sourceHours"] == 2.0
    assert eff["viewsPerSourceHour"] == 1000.0
    assert eff["clipsMade"] == 4
    assert eff["clipsPublished"] == 2
    assert eff["publishedShare"] == 0.5
    assert eff["editingMinutesSaved"] == 40
    grow = next(j for j in body["journey"] if j["key"] == "grow")
    assert grow == {"key": "grow", "value": 25.0, "target": 50, "better": "lower", "state": "on_track"}


def test_learn_groups_and_top_clips(call: Call, store: db.Store) -> None:
    ids = _scenario(store)
    learn = call("GET", "/v1/stats")[1]["learn"]
    hooks = {g["key"]: g for g in learn["byHook"]}
    assert hooks["rage"]["label"] == "Rage"
    assert hooks["rage"]["views"] == 1300
    assert hooks["rage"]["clips"] == 1
    assert hooks["rage"]["lift"] == pytest.approx(1300 / 1000 - 1, abs=1e-4)
    assert hooks["chaos"]["viewsPerClip"] == 700.0
    assert [g["key"] for g in learn["byHook"]] == ["rage", "chaos"]  # most views first
    assert [g["key"] for g in learn["byLength"]] == ["under-20", "30-45"]
    assert learn["byLength"][0]["label"] == "Under 20 s"
    assert learn["byCreator"] == [
        {
            "key": "yt:chan1",
            "label": "Channel One",
            "clips": 2,
            "views": 2000,
            "viewsPerClip": 1000.0,
            "lift": 0.0,
            "completion": pytest.approx((0.4 * 1000 + 0.25 * 200) / 1200, abs=1e-4),
            "completionClips": 2,
            "engagementRate": pytest.approx(208 / 2000, abs=1e-4),
            "shareRate": pytest.approx(19 / 2000, abs=1e-4),
        }
    ]
    top = learn["topClips"]
    assert [t["clipId"] for t in top] == [ids["a"], ids["b"]]
    assert top[0] == {
        "clipId": ids["a"],
        "hook": "He lost it",
        "creator": "Channel One",
        "audience": None,
        "platform": "youtube",
        "momentType": "rage",
        "durationSec": 30,
        "views": 1300,
        "hookRate": 0.8,
        "completion": 0.4,
        "shares": 10,
        "followers": 7,
    }
    assert top[1]["platform"] == "instagram"
    assert top[1]["followers"] is None


def test_journey(call: Call, store: db.Store) -> None:
    _scenario(store)
    steps = {j["key"]: j for j in call("GET", "/v1/stats")[1]["journey"]}
    assert steps["onboard"]["value"] == 2.0
    assert steps["onboard"]["state"] == "on_track"
    assert steps["ingest"]["value"] == 2.0
    assert steps["ingest"]["state"] == "watch"
    # 2 posted of 3 decided (one declined; the Review one is not decided).
    assert steps["create"]["value"] == pytest.approx(66.7)
    assert steps["create"]["state"] == "on_track"
    assert steps["publish"]["value"] == 0.5
    assert steps["publish"]["state"] == "watch"
    assert steps["perform"]["value"] == pytest.approx(37.5, abs=0.1)
    assert steps["learn"]["state"] == "no_data"  # not 2 weeks of posting yet
    assert steps["grow"]["state"] == "no_data"  # no benchmark


def test_cadence_reads_the_auto_post_setting(call: Call, store: db.Store) -> None:
    assert call("PUT", "/v1/settings", {"autoPost": {"on": True, "everyHours": 6, "perRun": 2}})[0] == 200
    cadence = call("GET", "/v1/stats")[1]["cadence"]
    assert cadence == {"on": True, "practice": False, "everyHours": 6, "perRun": 2, "perDay": 8, "places": []}


def test_forecast_needs_14_days_and_reads_follower_history(call: Call, store: db.Store) -> None:
    clip = seed_clip(store, status="posted", createdAt=at(40))["clipId"]
    post = seed_post(store, clip, "youtube", 40, views=4000, likes=400)
    for n in range(40, -1, -1):
        seed_snap(store, post, at(n, 12), 100 * (41 - n) - 100 + 100, 10 * (41 - n))
    for n in range(10):
        seed_acct(store, "youtube", day(n), 1000 + 10 * (9 - n))
    body = call("GET", "/v1/stats", query={"days": "7"})[1]
    rows = {(f["platform"], f["metric"]): f for f in body["forecast"]}
    assert list(rows) == [("youtube", "views"), ("youtube", "followers"), ("youtube", "likes")]
    views = rows[("youtube", "views")]
    assert views["state"] == "ok"
    assert views["method"] in ("linear", "exponential")
    assert views["now"] == 4000
    assert views["in30"] > 4000
    assert views["basedOnDays"] == 41
    assert len(views["history"]) == 41
    assert len(views["future"]) == 90
    assert views["history"][-1] == {"day": TODAY.isoformat(), "value": 4000}
    followers = rows[("youtube", "followers")]
    assert followers["state"] == "not_enough"
    assert followers["needDays"] == 4
    assert followers["now"] == 1090
    assert rows[("youtube", "likes")]["now"] == 400


# --- the pure parts -----------------------------------------------------------------------------------------------


def test_hook_rate_per_platform() -> None:
    yt = {"platform": "youtube", "metrics": {"retention": {"points": [[0, 100], [10, 80], [100, 30]]}}}
    assert kpis.hook_rate(yt, 30) == pytest.approx(0.8)
    assert kpis.hook_rate(yt, None) is None
    rewatch = {"platform": "youtube", "metrics": {"retention": {"points": [[0, 130], [100, 110]]}}}
    assert kpis.hook_rate(rewatch, 60) == 1.0  # a ratio over 100 % is kept at 1
    assert kpis.hook_rate(
        {"platform": "instagram", "metrics": {"extra": {"skipRatePercent": 42}}}, 30
    ) == pytest.approx(0.58)
    assert kpis.hook_rate({"platform": "tiktok", "metrics": {"views": 10}}, 30) is None


def test_completion_per_platform() -> None:
    assert kpis.completion({"platform": "x", "metrics": {"extra": {"playback0": 50, "playback100": 10}}}) == 0.2
    assert kpis.completion({"platform": "x", "metrics": {"extra": {"playback0": 0, "playback100": 0}}}) is None
    fb = {"platform": "facebook", "metrics": {"retention": {"points": [[0, 100], [100, 22]]}}}
    assert kpis.completion(fb) == pytest.approx(0.22)
    curve_only = {"platform": "youtube", "metrics": {"retention": {"points": [[0, 100], [100, 35]]}}}
    assert kpis.completion(curve_only) == pytest.approx(0.35)
    # Average percent watched is not "watched to the end": without a curve there is no number.
    average = {"platform": "youtube", "metrics": {"extra": {"avgViewPercent": 90}}}
    assert kpis.completion(average) is None
    both = {"platform": "youtube", "metrics": {**curve_only["metrics"], "extra": {"avgViewPercent": 90}}}
    assert kpis.completion(both) == pytest.approx(0.35)
    assert kpis.completion({"platform": "tiktok", "metrics": {"extra": {}}}) is None


def test_a_post_older_than_the_range_starts_at_its_first_snapshot() -> None:
    days = [date(2026, 11, 10) + timedelta(days=i) for i in range(5)]
    post = {"postedAt": "2026-09-01T00:00:00Z", "metrics": {"views": 900}}
    snaps = [{"at": "2026-11-11T05:00:00Z", "views": 800}, {"at": "2026-11-13T05:00:00Z", "views": 900}]
    out = kpis.post_daily(post, snaps, days)
    assert out[date(2026, 11, 11)] == 0
    assert out[date(2026, 11, 13)] == 100
    assert sum(out.values()) == 100


def test_a_recount_that_dips_is_never_negative() -> None:
    days = [date(2026, 11, 10) + timedelta(days=i) for i in range(3)]
    post = {"postedAt": "2026-11-10T00:00:00Z", "metrics": {"views": 95}}
    snaps = [{"at": "2026-11-10T05:00:00Z", "views": 100}, {"at": "2026-11-11T05:00:00Z", "views": 95}]
    out = kpis.post_daily(post, snaps, days)
    assert out == {days[0]: 100, days[1]: 0, days[2]: 0}


def test_weekly_totals_fill_in_for_a_platform_with_no_posts_left() -> None:
    days = [date(2026, 11, 9) + timedelta(days=i) for i in range(7)]
    weeks = [{"from": "2026-11-09T00:00:00.000Z", "platforms": {"facebook": {"views": 700}}}]
    out = kpis.platform_daily([], {}, weeks, days)
    assert sum(out["facebook"].values()) == pytest.approx(700)
    assert out["facebook"][days[0]] == pytest.approx(100)


def test_follower_series_fills_gaps() -> None:
    items = [{"day": "2026-11-01", "followers": 10}, {"day": "2026-11-04", "followers": 16}]
    assert kpis.follower_series("x", items) == [
        (date(2026, 11, 1), 10),
        (date(2026, 11, 2), 10),
        (date(2026, 11, 3), 10),
        (date(2026, 11, 4), 16),
    ]


# --- the benchmark setting ----------------------------------------------------------------------------------------


def test_stats_benchmarks_default_validate_and_merge(call: Call) -> None:
    settings = call("GET", "/v1/settings")[1]["settings"]
    assert settings["statsBenchmarks"] == {"paidPer1000Usd": None, "editMinutesPerClip": 20, "paidByCountry": {}}
    assert settings["statsAudiences"] == {}
    status, body = call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": 7.5}})
    assert status == 200
    assert body["settings"]["statsBenchmarks"] == {"paidPer1000Usd": 7.5, "editMinutesPerClip": 20, "paidByCountry": {}}
    status, body = call("PUT", "/v1/settings", {"statsBenchmarks": {"editMinutesPerClip": 30}})
    assert body["settings"]["statsBenchmarks"] == {"paidPer1000Usd": 7.5, "editMinutesPerClip": 30, "paidByCountry": {}}
    status, body = call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": None}})
    assert body["settings"]["statsBenchmarks"] == {
        "paidPer1000Usd": None,
        "editMinutesPerClip": 30,
        "paidByCountry": {},
    }
    for bad in (
        {"paidPer1000Usd": 0},
        {"paidPer1000Usd": 101},
        {"paidPer1000Usd": "5"},
        {"paidPer1000Usd": 1.234},
        {"editMinutesPerClip": 0},
        {"editMinutesPerClip": 241},
        {"editMinutesPerClip": 2.5},
        {"other": 1},
    ):
        assert call("PUT", "/v1/settings", {"statsBenchmarks": bad})[0] == 400, bad


# --- version 2: the period before, milestones, audiences, markets, matching cost and views -------------------------


def _one_post(store: db.Store, posted_days_ago: int, views: int, **clip: Any) -> str:
    clip_id = seed_clip(store, status="posted", createdAt=at(posted_days_ago), **clip)["clipId"]
    seed_post(store, clip_id, "tiktok", posted_days_ago, views=views)
    return clip_id


def test_previous_views_cover_the_period_just_before(call: Call, store: db.Store) -> None:
    _one_post(store, 13, 500)  # the first day of the 7 days before the last 7
    _one_post(store, 7, 200)  # their last day
    _one_post(store, 6, 900)
    reach = call("GET", "/v1/stats", query={"days": "7"})[1]["reach"]
    assert (reach["previousViews"], reach["totalViews"]) == (700, 900)
    assert call("GET", "/v1/stats", query={"days": "90"})[1]["reach"]["previousViews"] is None


def test_previous_views_are_hidden_when_posting_began_inside_that_period(call: Call, store: db.Store) -> None:
    _one_post(store, 12, 500)
    _one_post(store, 1, 900)
    assert call("GET", "/v1/stats", query={"days": "7"})[1]["reach"]["previousViews"] is None


def _rows_of(*totals: int) -> list[dict[str, Any]]:
    running, out = 0, []
    for i, total in enumerate(totals):
        running += total
        out.append({"day": (date(2026, 11, 1) + timedelta(days=i)).isoformat(), "total": total, "cumulative": running})
    return out


def test_milestone_counts_days_from_the_window_or_the_first_post() -> None:
    assert kpis.milestone(_rows_of(999), None) is None
    assert kpis.milestone(_rows_of(1000), None) == {"views": 1000, "days": 1}
    rows = _rows_of(0, 0, 3000, 3000, 100)
    assert kpis.milestone(rows, date(2026, 11, 3)) == {"views": 5000, "days": 2}
    assert kpis.milestone(rows, date(2026, 10, 1)) == {"views": 5000, "days": 4}  # posting began before the window
    # Views counted before the first post we still have never give "day 0".
    assert kpis.milestone(_rows_of(1500, 0, 1), date(2026, 11, 3)) == {"views": 1000, "days": 1}


def test_cost_and_ads_are_counted_on_the_same_clips(call: Call, store: db.Store) -> None:
    old_job = seed_job(store, createdAt=at(40), aiCost={"totalDollars": 8.0})["jobId"]
    new_job = seed_job(store, createdAt=at(2), aiCost={"totalDollars": 1.0}, source={"durationSec": 3600})["jobId"]
    old = seed_clip(store, job_id=old_job, status="posted", createdAt=at(40))["clipId"]
    post = seed_post(store, old, "youtube", 20, views=100_000)
    seed_snap(store, post, at(19), 1000)
    seed_snap(store, post, at(1), 100_000)
    new = seed_clip(store, job_id=new_job, status="posted", createdAt=at(2))["clipId"]
    seed_post(store, new, "tiktok", 1, views=2000)
    assert call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": 5}})[0] == 200
    body = call("GET", "/v1/stats", query={"days": "7"})[1]
    eff = body["efficiency"]
    assert body["reach"]["totalViews"] == 101_000  # what the week gained, the old clip's views included
    # ...but the week's $1 is set against the week's clip only, never against the old clip's views.
    assert (eff["aiDollars"], eff["costViews"], eff["costPer1000Usd"], eff["paidEquivalentUsd"]) == (1, 2000, 0.5, 10)
    assert eff["viewsPerSourceHour"] == 2000
    # A window the old clip was posted in counts its job too.
    eff = call("GET", "/v1/stats", query={"days": "28"})[1]["efficiency"]
    assert (eff["aiDollars"], eff["costViews"]) == (9, 102_000)


def test_spend_with_nothing_posted_has_no_cost_per_1000(call: Call, store: db.Store) -> None:
    seed_job(store, createdAt=at(2), aiCost={"totalDollars": 1.0}, source={"durationSec": 3600})
    assert call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": 5}})[0] == 200
    eff = call("GET", "/v1/stats")[1]["efficiency"]
    assert (eff["aiDollars"], eff["costViews"], eff["costPer1000Usd"]) == (1, 0, None)
    assert (eff["paidEquivalentUsd"], eff["viewsPerSourceHour"]) == (None, None)


def test_audiences_group_creators_and_count_the_rest(call: Call, store: db.Store) -> None:
    _one_post(store, 3, 100, creatorKey="yt:a", creatorName="A")
    _one_post(store, 3, 300, creatorKey="yt:b", creatorName="B")
    _one_post(store, 3, 900, creatorKey="yt:c", creatorName="C")
    _one_post(store, 3, 500, creatorKey="yt:d", creatorName="D")
    _one_post(store, 3, 200)  # no creator at all
    patch = {"yt:a": " Gamers ", "yt:b": "gamers", "yt:c": "Students"}
    assert call("PUT", "/v1/settings", {"statsAudiences": patch})[0] == 200
    learn = call("GET", "/v1/stats")[1]["learn"]
    assert [(g["key"], g["label"], g["clips"], g["viewsPerClip"]) for g in learn["byAudience"]] == [
        ("Students", "Students", 1, 900.0),
        ("Gamers", "Gamers", 2, 200.0),
    ]
    assert learn["byAudience"][0]["lift"] == pytest.approx(900 / 400 - 1)
    assert {"completion", "engagementRate", "shareRate"} <= set(learn["byAudience"][0])
    assert learn["creatorsWithoutAudience"] == 1


def test_stats_audiences_merge_remove_and_validate(call: Call) -> None:
    def put(value: Any) -> tuple[int, Any]:
        return call("PUT", "/v1/settings", {"statsAudiences": value})

    assert put({"yt:a": "Gamers", "yt:b": "Parents"})[0] == 200
    body = put({"yt:a": None, "yt:c": "x" * 40})[1]
    assert body["settings"]["statsAudiences"] == {"yt:b": "Parents", "yt:c": "x" * 40}
    assert put({"yt:b": "  "})[1]["settings"]["statsAudiences"] == {"yt:c": "x" * 40}
    assert call("GET", "/v1/settings")[1]["settings"]["statsAudiences"] == {"yt:c": "x" * 40}
    for bad in ([], "Gamers", {"yt:a": "x" * 41}, {"yt:a": 5}, {"": "Gamers"}, {"k" * 201: "Gamers"}):
        status, body = put(bad)
        assert status == 400, bad
        assert body["error"]["message"]
    assert put({f"k{i}": "Gamers" for i in range(199)})[0] == 200  # 200 with the one kept
    assert put({"one-more": "Gamers"})[0] == 400


def test_stats_prices_per_country_merge_remove_and_validate(call: Call) -> None:
    def put(value: Any) -> tuple[int, Any]:
        return call("PUT", "/v1/settings", {"statsBenchmarks": {"paidByCountry": value}})

    assert put({"SE": 9, "US": 12.5})[0] == 200
    body = put({"SE": None, "NO": 100})[1]
    assert body["settings"]["statsBenchmarks"]["paidByCountry"] == {"US": 12.5, "NO": 100}
    other = call("PUT", "/v1/settings", {"statsBenchmarks": {"paidPer1000Usd": 4}})[1]["settings"]
    assert other["statsBenchmarks"]["paidByCountry"] == {"US": 12.5, "NO": 100}
    for bad in ([], {"se": 1}, {"SWE": 1}, {"SE": 0}, {"SE": 101}, {"SE": "5"}, {"SE": 1.234}):
        assert put(bad)[0] == 400, bad
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    codes = [a + b for a in "AB" for b in letters]
    assert put(dict.fromkeys(codes[:28], 1))[0] == 200  # 30 with the two kept
    assert put({codes[28]: 1})[0] == 400


def _seed_countries(store: db.Store, day_: str, rows: list[dict[str, Any]], total: int) -> None:
    store.put(
        {
            "pk": PK,
            "sk": money.acctstat_sk("youtube", day_),
            "type": "acctstat",
            "platform": "youtube",
            "day": day_,
            "subscribers": 10,
            "countries": rows,
            "countriesViews": total,
            "countriesAsOf": day_,
        }
    )


def test_markets_come_from_the_newest_snapshot_that_has_them(call: Call, store: db.Store) -> None:
    _seed_countries(store, day(9), [{"country": "DK", "views": 5}], 5)
    top = {"country": "SE", "views": 600, "avgViewPercent": 80.5, "likes": 30, "comments": 6, "shares": 24}
    rows = [{"country": "ZZ", "views": 700}, top, {"country": "US", "views": 100}]
    rows += [{"country": f"A{c}", "views": 10} for c in "ABCDEFGHI"]
    _seed_countries(store, day(3), rows, 2000)
    seed_acct(store, "youtube", day(0), 11)  # today's read failed for countries
    patch = {"paidPer1000Usd": 5, "paidByCountry": {"US": 12}}
    assert call("PUT", "/v1/settings", {"statsBenchmarks": patch})[0] == 200
    found = call("GET", "/v1/stats")[1]["markets"]
    assert (found["platform"], found["days"], found["asOf"]) == ("youtube", 28, day(3))
    assert len(found["rows"]) == 10  # "unknown" is never a row, but it is in the total
    assert found["rows"][0] == {
        "country": "SE",
        "views": 600,
        "share": 0.3,
        "avgWatched": 0.805,
        "engagementRate": 0.1,
        "paidPer1000Usd": 5,
    }
    assert found["rows"][1]["paidPer1000Usd"] == 12
    assert found["rows"][1]["avgWatched"] is None
    assert found["rows"][1]["engagementRate"] is None


def _seed_audience(store: db.Store, platform: str, day_: str, counts: dict[str, int], basis: str) -> None:
    rows = [{"country": c, "count": n} for c, n in counts.items()]
    kept = {"basis": basis, "asOf": day_, "total": sum(counts.values()), "rows": rows}
    item = {"pk": PK, "sk": money.acctstat_sk(platform, day_), "type": "acctstat", "platform": platform, "day": day_}
    store.put({**item, "audience": kept})


def test_viewers_per_platform_and_in_total_weighed_by_views(call: Call, store: db.Store) -> None:
    clip = seed_clip(store, status="posted", createdAt=at(2))["clipId"]
    for platform, views in (("youtube", 3000), ("instagram", 1000), ("tiktok", 4000)):
        seed_post(store, clip, platform, 1, views=views)
    _seed_countries(store, day(1), [{"country": "ZZ", "views": 20}, {"country": "US", "views": 80}], 100)
    _seed_audience(store, "instagram", day(1), {"SE": 90, "US": 10}, "reached")
    found = call("GET", "/v1/stats")[1]["viewers"]
    by = {p["platform"]: p for p in found["platforms"]}
    assert list(by) == ["youtube", "tiktok", "instagram"]
    assert (by["youtube"]["state"], by["youtube"]["basis"]) == ("ok", "views")
    assert by["youtube"]["rows"] == [{"country": "US", "share": 0.8}]  # "unknown" is in the whole, never a row
    assert by["instagram"]["rows"][0] == {"country": "SE", "share": 0.9}
    assert by["tiktok"] == {"platform": "tiktok", "state": "not_shared", "basis": None, "asOf": None, "rows": []}
    # US: 0.8 x 3/4 + 0.1 x 1/4; SE: 0.9 x 1/4. TikTok's 4,000 views are not in it, and it says so.
    assert found["total"] == {
        "rows": [{"country": "US", "share": 0.625}, {"country": "SE", "share": 0.225}],
        "coverage": ["youtube", "instagram"],
        "viewsCovered": 0.5,
    }


def test_viewers_with_nothing_to_weigh_and_an_old_reading(call: Call, store: db.Store) -> None:
    _seed_audience(store, "instagram", day(1), {"SE": 1}, "followers")
    found = call("GET", "/v1/stats")[1]["viewers"]
    assert found["total"] == {
        "rows": [{"country": "SE", "share": 1.0}],
        "coverage": ["instagram"],
        "viewsCovered": None,
    }
    _seed_audience(store, "facebook", day(2), {"US": 1}, "followers")
    assert call("GET", "/v1/stats")[1]["viewers"]["total"] is None  # two platforms, no views to weigh them by
    store.delete(PK, money.acctstat_sk("facebook", day(2)))
    store.delete(PK, money.acctstat_sk("instagram", day(1)))
    _seed_audience(store, "instagram", day(40), {"SE": 1}, "followers")
    assert call("GET", "/v1/stats")[1]["viewers"] == {"days": 28, "total": None, "platforms": []}


def test_markets_without_any_price() -> None:
    found = kpis.markets([{"day": "2026-11-01", "countries": [{"country": "SE", "views": 1}], "countriesViews": 1}], {})
    assert found is not None
    assert found["rows"][0]["paidPer1000Usd"] is None
    assert kpis.markets([{"day": "2026-11-01", "countries": [], "countriesViews": 0}], {}) is None


def test_cost_counts_all_spend_of_the_window_even_with_nothing_posted(call: Call, store: db.Store) -> None:
    posted = seed_job(store, createdAt=at(2), aiCost={"totalDollars": 1.0}, source={"durationSec": 3600})["jobId"]
    seed_job(store, createdAt=at(2), aiCost={"totalDollars": 5.0}, source={"durationSec": 18000})
    clip = seed_clip(store, job_id=posted, status="posted", createdAt=at(2))["clipId"]
    seed_post(store, clip, "tiktok", 1, views=1000)
    eff = call("GET", "/v1/stats")[1]["efficiency"]
    assert (eff["aiDollars"], eff["costPer1000Usd"], eff["viewsPerSourceHour"]) == (6, 6, pytest.approx(166.7))


def test_top_clips_take_watch_numbers_from_the_best_post_that_has_them(call: Call, store: db.Store) -> None:
    clip = seed_clip(store, status="posted", durationSec=30, creatorKey="yt:a", createdAt=at(2))["clipId"]
    seed_post(store, clip, "tiktok", 1, views=1000)
    seed_post(store, clip, "youtube", 1, views=900, retention=[[0, 100], [10, 80], [100, 40]])
    assert call("PUT", "/v1/settings", {"statsAudiences": {"yt:a": "Gamers"}})[0] == 200
    top = call("GET", "/v1/stats")[1]["learn"]["topClips"][0]
    assert (top["platform"], top["hookRate"], top["completion"], top["audience"]) == ("tiktok", 0.8, 0.4, "Gamers")


def test_a_platform_with_views_but_no_new_post_is_in_the_daily_split(call: Call, store: db.Store) -> None:
    old = seed_clip(store, status="posted", createdAt=at(12))["clipId"]
    post = seed_post(store, old, "tiktok", 12, views=50_000)
    seed_snap(store, post, at(10), 0)
    seed_snap(store, post, at(1), 50_000)
    new = seed_clip(store, status="posted", createdAt=at(2))["clipId"]
    seed_post(store, new, "youtube", 2, views=200)
    body = call("GET", "/v1/stats", query={"days": "7"})[1]
    assert body["platforms"] == ["youtube"]
    assert sum(d["byPlatform"]["tiktok"] for d in body["daily"]) == 50_000


@pytest.mark.parametrize(
    ("key", "value", "shown", "state"),
    [
        ("perform", 34.96, 34.9, "watch"),
        ("perform", 34.6, 34.6, "watch"),
        ("grow", 50.04, 50.1, "watch"),
        ("perform", 35.0, 35.0, "on_track"),
    ],
)
def test_a_missed_target_is_never_rounded_onto_it(key: str, value: float, shown: float, state: str) -> None:
    step = kpis._step(key, value)
    assert (step["value"], step["state"]) == (shown, state)
