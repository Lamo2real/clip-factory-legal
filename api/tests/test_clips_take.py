"""Edit your take in Review (docs/CONTRACTS.md §82): ``PATCH /v1/clips/{clipId}/take`` stores the owner's words as the
new field ``takeEdit`` (``take`` never changes) and asks the agent to draw them over the clip's own take, keeping any
logo and text edit on. In-memory items, the fake bucket and the fake agent runtime only."""

from __future__ import annotations

from typing import Any

from clipfactory_api import db
from clipfactory_api.clock import iso
from clipfactory_api.ids import ulid
from conftest import NOW, OTHER, USER, Call, seed_clip
from fakes import FakeAgentCore, FakeS3, FakeTable

TAKE = "Honestly this is the best save of the whole season"
NEW = "Nobody saw that coming, not even the streamer"
SHOWN = {"startSec": 0.4, "endSec": 4.4, "bottom": 1168}
LOGO_LAYER = {"layerId": "l1", "logoId": "L0001", "x": 0.85, "y": 0.1, "size": 0.22, "key": "logos/x/L0001.png"}


def take_clip(store: db.Store, s3_client: FakeS3, **fields: Any) -> dict[str, Any]:
    return seed_clip(store, s3_client, take=TAKE, takeShown=dict(SHOWN), **fields)


def patch(call: Call, clip_id: str, body: Any, **kw: Any) -> tuple[int, Any]:
    return call("PATCH", f"/v1/clips/{clip_id}/take", body, **kw)


def raw(table: FakeTable, clip_id: str) -> dict[str, Any]:
    found = table.raw(db.user_pk(USER), db.clip_sk(clip_id))
    assert found is not None
    return found


def test_a_new_take_is_stored_as_its_own_field_and_drawn_by_the_agent(
    call: Call, store: db.Store, table: FakeTable, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    clip = take_clip(store, s3_client)
    status, body = patch(call, clip["clipId"], {"take": f"  {NEW}  \n"})
    assert status == 200
    shown = body["clip"]
    assert (shown["take"], shown["takeEdit"]) == (TAKE, NEW)  # the take it was made with never changes
    assert shown["overlay"] == {
        "rev": 1,
        "status": "working",
        "take": {"text": NEW, "was": TAKE, **{k: float(v) for k, v in SHOWN.items()}},
    }
    (made,) = agentcore.calls
    assert made["payload"] == {
        "action": "overlay",
        "userId": USER,
        "clipId": clip["clipId"],
        "jobId": clip["jobId"],
        "rev": 1,
    }
    stored = raw(table, clip["clipId"])
    assert (stored["take"], stored["takeEdit"], stored["overlayRev"]) == (TAKE, NEW, 1)
    assert stored["overlay"]["startedAt"] == iso(NOW)
    assert stored["videoKey"] == clip["videoKey"]  # the agent puts the edited file live, not the API


def test_the_take_edit_keeps_a_logo_edit_on_and_a_logo_edit_keeps_the_take(
    call: Call, store: db.Store, table: FakeTable, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    clip = take_clip(
        store,
        s3_client,
        cr={"active": True},
        overlay={"rev": 3, "status": "ready", "startedAt": iso(NOW), "logos": [dict(LOGO_LAYER)]},
    )
    assert patch(call, clip["clipId"], {"take": NEW})[0] == 200
    stored = raw(table, clip["clipId"])["overlay"]
    assert stored["rev"] == 4
    assert [{k: v if isinstance(v, str) else float(v) for k, v in x.items()} for x in stored["logos"]] == [LOGO_LAYER]
    assert stored["take"]["text"] == NEW
    # A later Make it with words only keeps the edited take drawn.
    status, body = call(
        "PUT", f"/v1/clips/{clip['clipId']}/overlay", {"text": {"text": "Hi", "x": 0.5, "y": 0.5, "size": "m"}}
    )
    assert status == 200
    assert body["clip"]["overlay"]["take"]["text"] == NEW
    assert len(agentcore.calls) == 2


def test_the_clips_own_words_put_the_original_back(
    call: Call, store: db.Store, table: FakeTable, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    clip_id, job_id = ulid(), ulid()
    original = f"jobs/{job_id}/clips/{clip_id}/clip.mp4"
    edit = f"jobs/{job_id}/clips/{clip_id}/edit-1.mp4"
    take = {"text": NEW, "was": TAKE, **SHOWN}
    s3_client.objects[edit] = b"edited"
    take_clip(
        store,
        s3_client,
        clipId=clip_id,
        job_id=job_id,
        takeEdit=NEW,
        overlay={"rev": 1, "status": "ready", "startedAt": iso(NOW), "take": take},
        overlayRev=1,
        origVideoKey=original,
        editKey=edit,
        videoKey=edit,
    )
    status, body = patch(call, clip_id, {"take": TAKE})
    assert status == 200
    assert "takeEdit" not in body["clip"]
    assert "overlay" not in body["clip"]
    stored = raw(table, clip_id)
    assert stored["videoKey"] == original
    assert not {"overlay", "editKey", "origVideoKey", "takeEdit"} & set(stored)
    assert edit not in s3_client.objects
    assert agentcore.calls == []  # nothing to draw


def test_the_same_words_again_change_nothing(
    call: Call, store: db.Store, table: FakeTable, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    clip = take_clip(store, s3_client)
    before = raw(table, clip["clipId"])
    assert patch(call, clip["clipId"], {"take": TAKE})[0] == 200
    assert raw(table, clip["clipId"]) == before
    assert agentcore.calls == []


def test_a_take_must_keep_the_takes_limits(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    clip = take_clip(store, s3_client)
    path_id = clip["clipId"]
    sentence = "Write 4 to 16 words, up to 90 letters, with no # or @."
    for bad in (
        "Too short",
        " ".join(["word"] * 17),
        "x" * 40 + " " + "y" * 60,
        "Watch this #clip right now",
        "Hey @you look at this",
        5,
        None,
    ):
        status, body = patch(call, path_id, {"take": bad})
        assert (status, body["error"]["message"]) == (400, sentence), bad
    assert (
        patch(call, path_id, {"take": "THIS IS SO GOOD"})[1]["error"]["message"]
        == "Write it without all capital letters."
    )
    assert patch(call, path_id, {})[0] == 400
    assert patch(call, path_id, {"take": NEW, "x": 1})[0] == 400
    # Emoji and control characters go, as with the model's own take.
    assert (
        patch(call, path_id, {"take": "Best \U0001f525 save\u200b of the whole night"})[1]["clip"]["takeEdit"]
        == "Best save of the whole night"
    )


def test_only_a_take_that_can_be_drawn_over_is_edited(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    old = seed_clip(store, s3_client, take=TAKE)  # made before takeShown was kept
    assert patch(call, old["clipId"], {"take": NEW})[1]["error"]["message"] == "This clip's take can't be changed."
    none = seed_clip(store, s3_client, takeShown=dict(SHOWN))
    assert patch(call, none["clipId"], {"take": NEW})[0] == 409
    spoken = take_clip(store, s3_client, takeSpoken=True)
    status, body = patch(call, spoken["clipId"], {"take": NEW})
    assert (status, body["error"]["message"]) == (409, "A voice already says this take, so it stays as it is.")
    for state in ("confirmed", "posted", "declined"):
        done = take_clip(store, s3_client, status=state)
        assert patch(call, done["clipId"], {"take": NEW})[0] == 409
    mine = take_clip(store, s3_client)
    assert patch(call, mine["clipId"], {"take": NEW}, sub=OTHER)[0] == 404


def test_an_agent_that_cannot_be_reached_says_so_on_the_clip(
    call: Call, store: db.Store, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    agentcore.fail = True
    clip = take_clip(store, s3_client)
    status, body = patch(call, clip["clipId"], {"take": NEW})
    assert status == 200
    assert body["clip"]["overlay"]["status"] == "failed"
    assert body["clip"]["overlay"]["error"] == "Clip Factory couldn't start the edit. Tap Make it to try again."
    assert body["clip"]["takeEdit"] == NEW
