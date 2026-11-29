"""Everything in Clips Funded can be deleted (§62): a publishing job's row (a post not sent yet is canceled and never
goes out; a posted one's record goes, never the post on the platform; refused while it is being sent) and a
character's AI picture. Fakes only."""

from __future__ import annotations

from typing import Any

import pytest

import ws_social_support as sup
from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.flows import story_flow
from clipfactory_api.flows.story_flow import parse_event, run_story_flow
from clipfactory_api.workspaces import mac, publish
from conftest import USER, Call, Clock
from fakes import FakeDurableContext, FakeHttp, FakeS3, FakeSecretsManager, FakeTable
from ws_support import BASE, BUCKET, caller, character_body, install, pk, prefix, seed_job

WSP = "/v1/workspaces/stories"
JOB_ID = "01JZ0000000000000000000PJ1"
JOB_SK = f"PUBJOB#{JOB_ID}"
JOB = f"{WSP}/publishing/{JOB_ID}"
STORY_SK = f"STORY#{sup.STORY_ID}"


@pytest.fixture
def call(app: App) -> Call:
    return sup.ws_call(app)


@pytest.fixture
def world(app: App, store: db.Store, secrets_client: FakeSecretsManager) -> None:
    sup.install(app, secrets_client, sup.FakeStarter())
    sup.ready(store, secrets_client, "youtube", "tiktok")


def _mac_job(store: db.Store, **fields: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "publishingStatus": "mac",
        "handle": "@lamostories",
        "postOptions": dict(publish.MAC_OPTIONS),
        "aiLabel": True,
        "macState": "waiting",
        "macSince": "2026-11-15T11:59:00.000Z",
        "macSource": "upload",
        "macAttempt": 0,
    }
    return sup.pubjob(store, "tiktok", JOB_ID, **{**base, **fields})


# --- publishing jobs ---------------------------------------------------------------------------------------------


def test_a_queued_post_is_canceled_and_never_goes_out(
    world: None, call: Call, store: db.Store, table: FakeTable, secrets_client: FakeSecretsManager, clock: Clock
) -> None:
    sup.pubjob(store, "youtube")
    assert call("DELETE", JOB) == (204, None)
    assert table.raw(sup.PK, JOB_SK) is None
    assert call("GET", f"{WSP}/publishing")[1]["publishingJobs"] == []
    http = FakeHttp()
    run_story_flow(FakeDurableContext(), sup.flow_event(), sup.flow_deps(store, secrets_client, http, clock))
    assert http.calls == []  # the flow that was started finds nothing to send
    assert table.raw(sup.PK, JOB_SK) is None  # and writes nothing back


def test_a_delete_between_the_flows_read_and_its_claim_wins(
    world: None, call: Call, store: db.Store, table: FakeTable, secrets_client: FakeSecretsManager, clock: Clock
) -> None:
    """The flow read the job queued; the owner deletes it before the flow's conditional queued → publishing."""
    sup.pubjob(store, "youtube")
    http = FakeHttp()
    deps = sup.flow_deps(store, secrets_client, http, clock)
    real = store.update

    def update(*args: Any, **kw: Any) -> Any:
        store.update = real  # type: ignore[method-assign]
        assert call("DELETE", JOB)[0] == 204
        return real(*args, **kw)

    store.update = update  # type: ignore[method-assign]
    target = parse_event(sup.flow_event())
    assert target is not None
    assert story_flow.publish_step(deps, target, JOB_ID, "start") == {"state": "missing"}
    assert http.calls == []
    assert table.raw(sup.PK, JOB_SK) is None


def test_a_flow_that_claims_first_makes_the_delete_a_409(world: None, call: Call, store: db.Store) -> None:
    """The route read it queued; the flow took it (queued → publishing) before the conditional delete."""
    sup.pubjob(store, "youtube")
    real = store.transact

    def transact(**kw: Any) -> None:
        store.transact = real  # type: ignore[method-assign]
        store.update(sup.PK, JOB_SK, {"publishingStatus": "publishing", "updatedAt": "2026-11-15T12:00:00.000Z"})
        real(**kw)

    store.transact = transact  # type: ignore[method-assign]
    status, body = call("DELETE", JOB)
    assert (status, body["error"]["message"]) == (409, publish.SENDING)
    assert store.get(sup.PK, JOB_SK) is not None


def test_a_post_being_sent_is_refused_with_a_plain_sentence(world: None, call: Call, store: db.Store) -> None:
    sup.pubjob(store, "youtube", publishingStatus="publishing", updatedAt="2026-11-15T11:59:30.000Z")
    status, body = call("DELETE", JOB)
    assert (status, body["error"]["message"]) == (409, "It is being posted right now. Wait a minute, then look again.")
    assert store.get(sup.PK, JOB_SK) is not None
    sup.pubjob(store, "youtube", publishHandle={"session": "x"})  # queued, but the platform has part of it
    assert call("DELETE", JOB)[0] == 409


def test_a_post_waiting_for_room_is_canceled_and_the_flow_sends_nothing_more(
    world: None, call: Call, store: db.Store, table: FakeTable, secrets_client: FakeSecretsManager, clock: Clock
) -> None:
    """Waiting for Clip Factory's shared app (G6), nothing sent: the owner deletes it during the wait, and the
    flow's next try (after the wait) never calls the platform."""
    token = {**sup.TOKENS["youtube"], "expiresAt": "2027-01-01T00:00:00.000Z"}
    sup.social(store, secrets_client, "youtube", token=token)
    sup.pubjob(store, "youtube")
    slow = (403, {"error": {"code": 403, "errors": [{"reason": "rateLimitExceeded"}]}})
    http = FakeHttp(slow)
    ctx = FakeDurableContext()
    seen: list[Any] = []
    real_wait = ctx.wait

    def wait(duration: Any, name: str | None = None) -> None:
        if not seen:
            job = table.raw(sup.PK, JOB_SK) or {}
            assert job["waiting"].startswith("Waiting: ")
            seen.append(call("DELETE", JOB))
        real_wait(duration, name=name)

    ctx.wait = wait  # type: ignore[method-assign]
    run_story_flow(ctx, sup.flow_event(), sup.flow_deps(store, secrets_client, http, clock))
    assert seen == [(204, None)]
    assert len(http.calls) == 1  # only the first try, refused by the platform
    assert table.raw(sup.PK, JOB_SK) is None


def test_a_waiting_post_deleted_just_before_the_flow_tries_again_never_goes_out(
    world: None, call: Call, store: db.Store, table: FakeTable, secrets_client: FakeSecretsManager, clock: Clock
) -> None:
    sup.pubjob(store, "youtube", publishingStatus="publishing", waiting="Waiting: x", waitUntil="2026-11-15T12:00:00Z")
    http = FakeHttp()
    deps = sup.flow_deps(store, secrets_client, http, clock)
    real = store.update

    def update(*args: Any, **kw: Any) -> Any:
        store.update = real  # type: ignore[method-assign]
        assert call("DELETE", JOB)[0] == 204
        return real(*args, **kw)

    store.update = update  # type: ignore[method-assign]
    target = parse_event(sup.flow_event())
    assert target is not None
    assert story_flow.publish_step(deps, target, JOB_ID, "start") == {"state": "missing"}
    assert http.calls == []


@pytest.mark.parametrize("status", ["failed", "needs_attention"])
def test_a_failed_row_is_removed(world: None, call: Call, store: db.Store, status: str) -> None:
    sup.pubjob(store, "youtube", publishingStatus=status, error="It did not post. Tap Try again.")
    assert call("DELETE", JOB) == (204, None)
    assert store.get(sup.PK, JOB_SK) is None


def test_a_posted_rows_record_goes_but_the_post_stays_on_the_platform(
    world: None, call: Call, store: db.Store, table: FakeTable
) -> None:
    sup.pubjob(store, "youtube", publishingStatus="posted", url="https://www.youtube.com/shorts/vid123")
    story_before = table.raw(sup.PK, STORY_SK)
    calls = len(table.calls)
    assert call("DELETE", JOB) == (204, None)
    assert store.get(sup.PK, JOB_SK) is None
    assert table.raw(sup.PK, STORY_SK) == story_before  # nothing else changes, and no platform is called
    writes = [n for n, _kw in table.calls[calls:] if n in ("put_item", "update_item", "transact_write_items")]
    assert writes == ["transact_write_items"]  # the one conditional delete


def test_a_stuck_post_is_failed_first_and_then_removed(world: None, call: Call, store: db.Store) -> None:
    sup.pubjob(store, "youtube", publishingStatus="publishing", updatedAt="2026-11-15T01:00:00.000Z")
    assert call("DELETE", JOB) == (204, None)
    assert store.get(sup.PK, JOB_SK) is None


def test_a_mac_post_waiting_for_the_mac_is_canceled_and_cannot_be_claimed(
    world: None, call: Call, store: db.Store
) -> None:
    _mac_job(store)
    assert call("DELETE", JOB) == (204, None)
    assert store.get(sup.PK, JOB_SK) is None
    status, _body = call("POST", f"{JOB}/mac/claim", {"device": "mac-1", "version": "1.2.0"})
    assert status in (404, 409)


def test_a_mac_post_the_mac_is_posting_is_refused(world: None, call: Call, store: db.Store, clock: Clock) -> None:
    at = "2026-11-15T11:59:50.000Z"
    _mac_job(store, macState="working", macDevice="mac-1", macClaimedAt=at, macBeatAt=at, macStep="uploading")
    status, body = call("DELETE", JOB)
    assert (status, body["error"]["message"]) == (409, mac.MAC_WORKING)
    _mac_job(store, macState="stopped", macReason="It stopped.")
    assert call("DELETE", JOB) == (204, None)


def test_an_unknown_post_is_404(world: None, call: Call) -> None:
    assert call("DELETE", f"{WSP}/publishing/01JZ0000000000000000000ZZZ")[0] == 404


# --- a character's AI picture ------------------------------------------------------------------------------------


@pytest.fixture
def chars(app: App, agentcore: Any, s3_client: FakeS3) -> Call:
    install(app, agentcore, s3_client)
    return caller(app)


def _portrait(store: db.Store, s3_client: FakeS3, cid: str, asset_id: str) -> str:
    key = f"{prefix()}characters/{cid}/portrait/{asset_id}.png"
    s3_client.put_object(Bucket=BUCKET, Key=key, Body=b"png")
    store.put(
        {
            "pk": pk(),
            "sk": f"ASSET#{asset_id}",
            "type": "ws_asset",
            "userId": USER,
            "workspaceId": "stories",
            "assetId": asset_id,
            "kind": "portrait",
            "characterId": cid,
            "key": key,
            "contentType": "image/png",
            "bytes": 3,
            "meta": {"current": 1},
            "createdAt": "2026-11-15T11:59:00.000Z",
        }
    )
    return key


def test_removing_the_ai_picture_leaves_the_character_with_none(
    chars: Call, store: db.Store, table: FakeTable, s3_client: FakeS3
) -> None:
    cid = chars("POST", f"{BASE}/characters", character_body("Zed"))[1]["character"]["characterId"]
    job_id = "01J00000000000000000000JOB"
    store.put({"pk": pk(), "sk": f"PJOB#{job_id}", "type": "ws_pjob", "userId": USER, "workspaceId": "stories",
               "jobId": job_id, "status": "ready", "contentType": "character", "contentId": cid})  # fmt: skip
    store.update(pk(), f"CHAR#{cid}", {"portraitJobId": job_id})
    old = _portrait(store, s3_client, cid, "01J00000000000000000000PI1")
    new = _portrait(store, s3_client, cid, "01J00000000000000000000PI2")
    assert chars("GET", f"{BASE}/characters/{cid}")[1]["character"]["portrait"] is not None
    assert chars("DELETE", f"{BASE}/characters/{cid}/portrait") == (204, None)
    character = chars("GET", f"{BASE}/characters/{cid}")[1]["character"]
    assert character["portrait"] is None
    assert character["name"] == "Zed"
    assert not [i for i in table.all() if i.get("kind") == "portrait"]
    assert not {old, new} & set(s3_client.objects)
    stored = store.get(pk(), f"CHAR#{cid}")
    assert stored is not None
    assert "portrait" not in stored
    assert "portraitJobId" not in stored
    assert chars("DELETE", f"{BASE}/characters/{cid}/portrait") == (204, None)  # a second tap: still none


def test_removing_the_picture_while_one_is_being_made_is_refused(chars: Call, store: db.Store) -> None:
    cid = chars("POST", f"{BASE}/characters", character_body("Amy"))[1]["character"]["characterId"]
    job_id = seed_job(
        store, None, contentType="character", contentId=cid, jobType="portrait", heartbeatAt="2026-11-15T11:59:50.000Z"
    )["jobId"]
    store.update(pk(), f"CHAR#{cid}", {"portraitJobId": job_id})
    status, body = chars("DELETE", f"{BASE}/characters/{cid}/portrait")
    assert (status, body["error"]["message"]) == (409, "A picture of Amy is being made. Wait until it is done.")


def test_an_unknown_character_is_404(chars: Call) -> None:
    assert chars("DELETE", f"{BASE}/characters/01J0000000000000000000000Z/portrait")[0] == 404
