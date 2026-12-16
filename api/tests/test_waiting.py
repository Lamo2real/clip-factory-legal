"""Post the waiting clips (docs/CONTRACTS.md §17.6, P2-1): the tap on a platform's When it's done card sends the
clips still waiting for that place, newest first, with the same-account check before each clip, and never touches
auto-posting."""

from __future__ import annotations

from typing import Any

import pytest

from clipfactory_api import db, release
from clipfactory_api.routes import waiting
from conftest import CLIP_FLOW_ARN, USER, Call, seed_clip
from fakes import FakeLambda, FakeTable

PK = db.user_pk(USER)


def _connect(store: db.Store, platform: str = "instagram", account_id: str = "1785", **fields: Any) -> None:
    store.put(
        {
            "pk": PK,
            "sk": f"ACCOUNT#{platform}",
            "type": "account",
            "userId": USER,
            "platform": platform,
            "status": "connected",
            "accountId": account_id,
            "handle": "@lamo.clips",
            **fields,
        }
    )


def _clip(store: db.Store, clip_id: str, status: str = "posted", **fields: Any) -> dict[str, Any]:
    return seed_clip(
        store, clipId=clip_id, status=status, publishState="started", postsCreated=True, flowRun=1, **fields
    )


def _post(store: db.Store, clip: dict[str, Any], platform: str, status: str, **fields: Any) -> str:
    post_id = f"P{platform}{clip['clipId'][-6:]}"
    store.put(
        {
            "pk": PK,
            "sk": db.post_sk(post_id),
            "gsi1pk": f"CLIP#{clip['clipId']}",
            "gsi1sk": f"POST#{platform}",
            "type": "post",
            "userId": USER,
            "postId": post_id,
            "clipId": clip["clipId"],
            "platform": platform,
            "status": status,
            **fields,
        }
    )
    ids = list((store.get(clip["pk"], clip["sk"]) or {}).get("postIds") or [])
    store.update(clip["pk"], clip["sk"], {"postIds": [*ids, post_id]})
    return post_id


def _starts(lambda_client: FakeLambda) -> list[str]:
    return [c["DurableExecutionName"] for c in lambda_client.calls if c["FunctionName"] == CLIP_FLOW_ARN]


# ULIDs: a bigger id is a newer clip.
OLD = "01JA0000000000000000000001"
MID = "01JA0000000000000000000002"
NEW = "01JA0000000000000000000003"


def _three_waiting(store: db.Store) -> None:
    for clip_id in (OLD, MID, NEW):
        _post(store, _clip(store, clip_id), "instagram", "pending_integration")


def test_the_card_counts_only_the_clips_the_tap_would_send(call: Call, store: db.Store) -> None:
    _connect(store)
    _three_waiting(store)
    in_review = _clip(store, "01JA0000000000000000000009", status="review")  # never uploaded
    _post(store, in_review, "instagram", "pending_integration")
    campaign = _clip(store, "01JA0000000000000000000008", campaignId="c1")  # waits for Post now (§39.3)
    _post(store, campaign, "instagram", "pending_integration", campaignId="c1")
    other = _clip(store, "01JA0000000000000000000007")
    _post(store, other, "facebook", "pending_integration")  # another place
    code, body = call("GET", "/v1/setup/instagram/waiting")
    assert code == 200
    assert body["clips"] == 3
    assert body["account"] == waiting.fingerprint("instagram", {"accountId": "1785"})
    assert "1785" not in str(body)  # the internal id never leaves the API


def test_nothing_waits_on_a_place_that_is_not_connected(call: Call, store: db.Store) -> None:
    _three_waiting(store)
    assert call("GET", "/v1/setup/instagram/waiting") == (200, {"platform": "instagram", "clips": 0})
    code, body = call("POST", "/v1/setup/instagram/waiting", {"account": "abc"})
    assert code == 409
    assert body["error"]["message"] == "Instagram is not connected. Press Connect again."


def test_the_tap_sends_the_waiting_clips_newest_first_and_leaves_auto_posting_alone(
    call: Call, store: db.Store, table: FakeTable, lambda_client: FakeLambda
) -> None:
    _connect(store)
    _three_waiting(store)
    store.put({"pk": PK, "sk": "SETTINGS", "type": "settings", "autoPost": {"on": True, "everyHours": 6}})
    store.put({"pk": PK, "sk": "AUTOPOST#run#1", "type": "autopost_run", "state": "done"})
    untouched = [i for i in table.all() if not str(i["sk"]).startswith(("POST#", "CLIP#"))]
    _, seen = call("GET", "/v1/setup/instagram/waiting")
    code, body = call("POST", "/v1/setup/instagram/waiting", {"account": seen["account"]})
    assert code == 200
    assert body == {"platform": "instagram", "sent": 3, "left": 0}
    assert _starts(lambda_client) == [f"clip-{NEW}-2", f"clip-{MID}-2", f"clip-{OLD}-2"]
    for clip_id in (OLD, MID, NEW):
        post = table.raw(PK, db.post_sk(f"Pinstagram{clip_id[-6:]}")) or {}
        assert (post["status"], post["flowRun"]) == ("queued", 2)
    # Auto-posting (its switch, schedule and runs) and every other item stay exactly as they were.
    assert [i for i in table.all() if not str(i["sk"]).startswith(("POST#", "CLIP#"))] == untouched
    # A second tap finds nothing waiting and sends nothing twice.
    assert call("POST", "/v1/setup/instagram/waiting", {"account": seen["account"]})[1]["sent"] == 0
    assert len(_starts(lambda_client)) == 3


def test_a_tap_for_an_account_that_is_no_longer_connected_sends_nothing(
    call: Call, store: db.Store, lambda_client: FakeLambda
) -> None:
    _connect(store)
    _three_waiting(store)
    _, seen = call("GET", "/v1/setup/instagram/waiting")
    _connect(store, account_id="9999")  # Connect again picked another account meanwhile
    code, body = call("POST", "/v1/setup/instagram/waiting", {"account": seen["account"]})
    assert code == 409
    assert body["error"]["message"] == waiting.CHANGED
    assert _starts(lambda_client) == []


def test_the_same_account_check_runs_before_each_clip(
    call: Call, store: db.Store, lambda_client: FakeLambda, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The account changes after the first clip went: the clips left keep waiting."""
    _connect(store)
    _three_waiting(store)
    real = release.restart
    checks: list[str] = []

    def restart_then_switch(*args: Any, **kw: Any) -> dict[str, Any]:
        out = real(*args, **kw)
        checks.append(str(args[2]["clipId"]))
        _connect(store, account_id="9999")
        return out

    monkeypatch.setattr(release, "restart", restart_then_switch)
    _, seen = call("GET", "/v1/setup/instagram/waiting")
    code, body = call("POST", "/v1/setup/instagram/waiting", {"account": seen["account"]})
    assert code == 200
    assert checks == [NEW]
    assert _starts(lambda_client) == [f"clip-{NEW}-2"]
    # The account is another one now, so the card shows a different account (and asks again before anything goes).
    assert body == {"platform": "instagram", "sent": 1, "left": 2}


def test_a_tiktok_post_without_the_owners_choice_is_not_sent(call: Call, store: db.Store) -> None:
    _connect(store, "tiktok", "open-1")
    clip = _clip(store, NEW)
    _post(store, clip, "tiktok", "pending_integration")
    assert call("GET", "/v1/setup/tiktok/waiting")[1]["clips"] == 0


def test_the_body_is_checked(call: Call, store: db.Store) -> None:
    _connect(store)
    assert call("POST", "/v1/setup/instagram/waiting", {})[0] == 400
    assert call("POST", "/v1/setup/instagram/waiting", {"account": "a", "more": 1})[0] == 400
    assert call("GET", "/v1/setup/myspace/waiting")[0] == 404
