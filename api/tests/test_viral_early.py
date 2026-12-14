"""Make more like a hit, the early number and the early judge (docs/CONTRACTS.md §77, ADR-142). Offline: fakes only."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from clipfactory_api import db, early, viral
from clipfactory_api.async_invoke import AsyncInvoker
from clipfactory_api.clock import iso
from clipfactory_api.ids import ulid
from clipfactory_api.learning_rules import EARLY_BACKFILL_MAX, VIRAL_FLOOR
from clipfactory_api.stats import config, handler
from clipfactory_api.stats.poll import run_tick
from clipfactory_api.stats.refresh import RefreshReport, StatsDeps, write_result
from conftest import LEARN_ARN, USER, seed_clip, seed_job
from fakes import FakeHttp, FakeLambda
from test_stats import NOW as STATS_NOW
from test_stats import Clock, make_deps
from test_stats import seed_post as stats_seed_post

NOW = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
PK = db.user_pk(USER)
CFG = config.load(config.REPO_FILE)
CREATOR = "youtube:id:UCaaaaaaaaaaaaaaaaaaaaaa"


def post_item(
    store: db.Store,
    *,
    platform: str = "youtube",
    age: timedelta = timedelta(hours=24),
    clip_id: str | None = None,
    **fields: Any,
) -> dict[str, Any]:
    post_id = ulid()
    item: dict[str, Any] = {
        "pk": PK,
        "sk": db.post_sk(post_id),
        "type": "post",
        "userId": USER,
        "postId": post_id,
        "clipId": clip_id or ulid(),
        "platform": platform,
        "status": "posted",
        "privacy": "public",
        "postedAt": iso(NOW - age),
        "metrics": {"views": 1},
        **fields,
    }
    store.put(item)
    return item


def read(views: int = 5_000, at: datetime = NOW) -> dict[str, Any]:
    return {"views": views, "viewsUpdatedAt": iso(at)}


def fresh(store: db.Store, post: dict[str, Any]) -> dict[str, Any]:
    found = store.get(post["pk"], post["sk"])
    assert found is not None
    return found


# --- the inline freeze -----------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("platform", "hours", "state"),
    [
        ("youtube", 23.9, None),  # before 24 h: wait
        ("youtube", 24, "frozen"),
        ("tiktok", 30, "frozen"),  # 1.25 x 24 h is still in
        ("x", 30.1, "missing"),  # past 1.25 E: missing, for good
        ("instagram", 48, None),  # Meta waits 72 h
        ("instagram", 72, "frozen"),
        ("facebook", 90, "frozen"),
        ("facebook", 90.5, "missing"),
    ],
)
def test_the_inline_freeze_window(store: db.Store, platform: str, hours: float, state: str | None) -> None:
    post = post_item(store, platform=platform, age=timedelta(hours=hours))
    assert early.freeze_inline(store, post, read(), NOW) == state
    stored = fresh(store, post)
    assert stored.get("earlyState") == state
    if state == "frozen":
        assert stored["early"] == 5_000
        assert stored["earlyAt"] == iso(NOW)
        assert stored["earlyHours"] == (72 if platform in ("instagram", "facebook") else 24)
        assert stored["earlySource"] == {"viewsReadAt": iso(NOW)}
        assert early.early_views(stored) == 5_000
    if state == "missing":
        assert "early" not in stored
        assert early.early_views(stored) is None


def test_only_a_read_with_views_counts(store: db.Store) -> None:
    post = post_item(store, age=timedelta(hours=25))
    # The counts were read now, the views an hour ago (an insights-only refresh): wait for the next read.
    assert early.freeze_inline(store, post, read(at=NOW - timedelta(hours=1)), NOW) is None
    assert early.freeze_inline(store, post, {"viewsUpdatedAt": iso(NOW)}, NOW) is None  # no views at all
    assert "earlyState" not in fresh(store, post)
    assert early.freeze_inline(store, post, read(7_000), NOW) == "frozen"


def test_by_you_is_skipped_and_the_mac_is_frozen(store: db.Store) -> None:
    own = post_item(store, platform="tiktok", by="you")
    mac = post_item(store, platform="tiktok", by="you", via="mac")
    assert early.freeze_inline(store, own, read(), NOW) == "skipped"
    assert "early" not in fresh(store, own)
    assert early.freeze_inline(store, mac, read(), NOW) == "frozen"


def test_the_freeze_happens_once(store: db.Store) -> None:
    post = post_item(store, age=timedelta(hours=24))
    assert early.freeze_inline(store, post, read(5_000), NOW) == "frozen"
    later = NOW + timedelta(hours=1)
    assert early.freeze_inline(store, fresh(store, post), read(9_000, later), later) is None
    assert early.freeze_inline(store, post, read(9_000, later), later) is None  # a stale copy: the condition holds
    assert fresh(store, post)["early"] == 5_000


def test_a_forgotten_post_is_never_frozen(store: db.Store) -> None:
    post = post_item(store)
    store.update(PK, post["sk"], {}, remove=["metrics"])
    assert early.freeze_inline(store, post, read(), NOW) is None
    assert "earlyState" not in fresh(store, post)


def test_write_result_freezes_and_reports_the_owner(store: db.Store) -> None:
    post = post_item(store, platform="tiktok", age=timedelta(hours=26))
    report = RefreshReport()
    write_result(StatsDeps(store=store, cfg=CFG), post, {"views": 12_345}, None, NOW, report=report)
    assert fresh(store, post)["early"] == 12_345
    assert report.early == {USER}
    other = post_item(store, platform="tiktok", age=timedelta(hours=2))
    report = RefreshReport()
    write_result(StatsDeps(store=store, cfg=CFG), other, {"views": 10}, None, NOW, report=report)
    assert report.early == set()


def test_an_early_failure_never_fails_the_refresh(store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*_a: Any, **_k: Any) -> None:
        raise RuntimeError("bad")

    monkeypatch.setattr(early, "freeze_inline", boom)
    post = post_item(store, platform="tiktok", age=timedelta(hours=26))
    metrics = write_result(StatsDeps(store=store, cfg=CFG), post, {"views": 3}, None, NOW, report=RefreshReport())
    assert metrics["views"] == 3
    assert fresh(store, post)["metrics"]["views"] == 3


# --- the tick and the kick ---------------------------------------------------------------------------------------------


def test_the_tick_names_the_owners_with_a_new_early_number(store: db.Store) -> None:
    seed = stats_seed_post(store, "tiktok", "7301234567890123456", age=timedelta(hours=25))
    summary = run_tick(make_deps(store, FakeHttp((200, "tiktok_video_query"))), STATS_NOW)
    assert summary["earlyOwners"] == [USER]
    assert fresh(store, seed)["earlyState"] == "frozen"


class Kicks:
    def __init__(self, fail: bool = False) -> None:
        self.owners: list[str] = []
        self.fail = fail

    def viral(self, user_id: str) -> None:
        if self.fail:
            raise RuntimeError("lambda down")
        self.owners.append(user_id)


def test_the_handler_kicks_learn_once_per_owner(store: db.Store) -> None:
    stats_seed_post(store, "tiktok", "7301234567890123456", age=timedelta(hours=25))
    kicks = Kicks()
    deps = make_deps(store, FakeHttp((200, "tiktok_video_query")))
    out = handler.handle({"source": "aws.events"}, deps, cr=lambda: None, viral=lambda: kicks)
    assert (out["action"], out["earlyOwners"], kicks.owners) == ("tick", [USER], [USER])
    # The next tick finds nothing new: no kick.
    deps = make_deps(store, FakeHttp((200, "tiktok_video_query")), clock=Clock(STATS_NOW + timedelta(minutes=20)))
    handler.handle({"source": "aws.events"}, deps, cr=lambda: None, viral=lambda: kicks)
    assert kicks.owners == [USER]


def test_a_failing_kick_never_fails_the_tick(store: db.Store) -> None:
    stats_seed_post(store, "tiktok", "7301234567890123456", age=timedelta(hours=25))
    deps = make_deps(store, FakeHttp((200, "tiktok_video_query")))
    out = handler.handle({"source": "aws.events"}, deps, cr=lambda: None, viral=lambda: Kicks(fail=True))
    assert out["earlyOwners"] == [USER]


def test_no_kick_without_the_env_and_the_env_kick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(handler, "_viral", None)
    monkeypatch.delenv("LEARN_FUNCTION_ARN", raising=False)
    assert handler._viral_from_env() is None
    fake = FakeLambda()
    monkeypatch.setenv("LEARN_FUNCTION_ARN", LEARN_ARN)
    monkeypatch.setenv("AWS_REGION", "eu-north-1")
    from clipfactory_api import flow_client

    monkeypatch.setattr(flow_client, "make_client", lambda _region: fake)
    invoker = handler._viral_from_env()
    assert isinstance(invoker, AsyncInvoker)
    handler._kick_viral(lambda: invoker, [USER, USER])
    assert [c["payload"] for c in fake.calls] == [{"action": "viral", "userId": USER}]
    assert fake.calls[0]["FunctionName"] == LEARN_ARN


# --- the backfill from STAT# -----------------------------------------------------------------------------------------


def snap(store: db.Store, post: dict[str, Any], hours: float, views: int) -> None:
    from clipfactory_api.clock import parse

    posted = parse(post["postedAt"])
    assert posted is not None
    at = iso(posted + timedelta(hours=hours))
    store.put(
        {
            "pk": PK,
            "sk": db.stat_sk(post["postId"], at),
            "type": "stat",
            "postId": post["postId"],
            "at": at,
            "views": views,
            "viewsReadAt": at,
        }
    )


def test_backfill_takes_the_first_reading_in_the_window(store: db.Store) -> None:
    yt = post_item(store, age=timedelta(days=5))
    snap(store, yt, 20, 100)  # before the window
    snap(store, yt, 26, 900)  # the first in [24 h, 30 h]
    snap(store, yt, 29, 1_200)
    late = post_item(store, platform="instagram", age=timedelta(days=5))
    snap(store, late, 100, 50)  # after 90 h: missing
    own = post_item(store, platform="tiktok", age=timedelta(days=5), by="you")
    young = post_item(store, age=timedelta(hours=26))  # still in its window: the poller's job
    assert early.backfill(store, [yt, late, own, young], NOW, budget=lambda: 10.0) == 3
    got = fresh(store, yt)
    assert (got["earlyState"], got["early"], got["earlySource"]["backfill"]) == ("frozen", 900, True)
    assert got["earlyAt"] == got["earlySource"]["viewsReadAt"]
    assert got["earlySource"]["statKey"].startswith("STAT#")
    assert fresh(store, late)["earlyState"] == "missing"
    assert fresh(store, own)["earlyState"] == "skipped"
    assert "earlyState" not in fresh(store, young)


def test_backfill_cap_and_budget(store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    assert EARLY_BACKFILL_MAX == 300
    monkeypatch.setattr(early, "EARLY_BACKFILL_MAX", 2)
    rows = [post_item(store, age=timedelta(days=3)) for _ in range(3)]
    assert early.backfill(store, rows, NOW, budget=lambda: 0.0) == 0
    assert early.backfill(store, rows, NOW, budget=lambda: 1.0) == 2
    assert early.backfill(store, [fresh(store, r) for r in rows], NOW, budget=lambda: 1.0) == 1


def test_a_backfilled_number_is_never_judged(store: db.Store) -> None:
    clip = seed_clip(store, status="posted")
    post = post_item(store, age=timedelta(days=2), clip_id=clip["clipId"])
    snap(store, post, 25, VIRAL_FLOOR * 2)
    early.backfill(store, [post], NOW, budget=lambda: 1.0)
    assert viral.judge_early(store, USER, [fresh(store, post)], NOW) == []
    assert "earlyVerdict" not in fresh(store, post)


# --- the early judge -------------------------------------------------------------------------------------------------


def frozen_post(
    store: db.Store,
    views: int,
    *,
    platform: str = "youtube",
    creator: str = CREATOR,
    checked: timedelta = timedelta(hours=1),
    **fields: Any,
) -> dict[str, Any]:
    job = seed_job(store, status="ready")
    clip = seed_clip(store, job_id=job["jobId"], status="posted")
    store.update(clip["pk"], clip["sk"], {"creatorKey": creator, "creatorName": "Streamer"})
    return post_item(
        store,
        platform=platform,
        age=timedelta(days=2),
        clip_id=clip["clipId"],
        earlyState="frozen",
        early=views,
        earlyHours=24,
        earlyAt=iso(NOW - checked),
        earlyCheckedAt=iso(NOW - checked),
        earlySource={"viewsReadAt": iso(NOW - checked)},
        **fields,
    )


def baseline(store: db.Store, n: int = 20, views: int = 1_000, **kw: Any) -> list[dict[str, Any]]:
    """Posts judged earlier (they carry a verdict), so only the new ones are judged now."""
    rows = [frozen_post(store, views + (i % 3), **kw) for i in range(n)]
    for r in rows:
        store.update(PK, r["sk"], {"earlyVerdict": {"scope": "creator", "winner": False}})
    return rows


def posts_now(store: db.Store) -> list[dict[str, Any]]:
    return [p for p in store.query_all(PK, "POST#") if p.get("type") == "post"]


def test_creator_scope_needs_3x_and_z_3(store: db.Store) -> None:
    baseline(store)
    hit = frozen_post(store, 3_100)
    near = frozen_post(store, 2_900)  # over 2x (a day-7 winner) but under the early 3x
    hits = viral.judge_early(store, USER, posts_now(store), NOW)
    assert [h.post["postId"] for h in hits] == [hit["postId"]]
    assert (hits[0].check, hits[0].scope, hits[0].hours, hits[0].views) == ("early", "creator", 24, 3_100)
    verdict = fresh(store, hit)["earlyVerdict"]
    assert (verdict["scope"], verdict["winner"], verdict["baseline"]) == ("creator", True, 21)
    assert fresh(store, near)["earlyVerdict"]["winner"] is False


def test_the_early_minimum_of_1000_views(store: db.Store) -> None:
    baseline(store, views=100)
    small = frozen_post(store, 900)  # 9x the median, but under EARLY_MIN_VIEWS
    assert viral.judge_early(store, USER, posts_now(store), NOW) == []
    assert fresh(store, small)["earlyVerdict"]["winner"] is False


def test_the_all_creators_scope(store: db.Store) -> None:
    for c in range(4):
        baseline(store, n=6, creator=f"youtube:id:UC{c}")
    mine = baseline(store, n=5, creator="youtube:id:UCme")
    assert len(mine) == 5
    hit = frozen_post(store, 5_000, creator="youtube:id:UCme")
    hits = viral.judge_early(store, USER, posts_now(store), NOW)
    assert [(h.post["postId"], h.scope) for h in hits] == [(hit["postId"], "all")]


def test_the_floor_with_no_baseline(store: db.Store) -> None:
    top = frozen_post(store, VIRAL_FLOOR)
    under = frozen_post(store, VIRAL_FLOOR - 1, platform="tiktok")
    hits = viral.judge_early(store, USER, posts_now(store), NOW)
    assert [(h.post["postId"], h.scope, h.median) for h in hits] == [(top["postId"], "floor", None)]
    assert fresh(store, top)["earlyVerdict"]["scope"] == "floor"
    assert (fresh(store, under)["earlyVerdict"]["scope"], fresh(store, under)["earlyVerdict"]["winner"]) == (
        "floor",
        False,
    )


def test_judged_once_and_only_within_3_days(store: db.Store) -> None:
    old = frozen_post(store, VIRAL_FLOOR * 2, checked=timedelta(days=4))
    new = frozen_post(store, VIRAL_FLOOR * 2, day7Verdict={"scope": "creator", "winner": False})
    assert [h.post["postId"] for h in viral.judge_early(store, USER, posts_now(store), NOW)] == [new["postId"]]
    assert "earlyVerdict" not in fresh(store, old)
    assert fresh(store, new)["day7Verdict"] == {"scope": "creator", "winner": False}  # untouched
    assert viral.judge_early(store, USER, posts_now(store), NOW) == []  # never judged twice


def test_platforms_are_never_mixed(store: db.Store) -> None:
    baseline(store)  # YouTube posts of about 1,000
    tiktok = frozen_post(store, 9_000, platform="tiktok")
    assert viral.judge_early(store, USER, posts_now(store), NOW) == []
    assert fresh(store, tiktok)["earlyVerdict"]["scope"] == "floor"  # judged on its own (empty) TikTok baseline


@pytest.mark.parametrize(
    "fields", [{"postOptions": {"test": "private"}}, {"privacy": "private"}], ids=["private-test", "not-public"]
)
def test_private_posts_are_never_hits(store: db.Store, fields: dict[str, Any]) -> None:
    post = frozen_post(store, VIRAL_FLOOR * 3, **fields)
    assert viral.judge_early(store, USER, posts_now(store), NOW) == []
    assert fresh(store, post)["earlyVerdict"]["winner"] is True  # judged, never a hit
