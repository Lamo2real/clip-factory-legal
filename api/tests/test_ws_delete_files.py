"""Deleting one Library file and one chat picture in Clips Funded (the owner, 29 Nov: "Nothing should not be
deletable"): ``DELETE …/library/{assetId}`` and ``DELETE …/chat/{convId}/attachments/{assetId}``."""

from __future__ import annotations

from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from conftest import OTHER, Call
from fakes import FakeS3, FakeTable
from test_ws_ai_support import FakeRuntime, WsCall, ws_call
from test_ws_ai_support import install as install_ai
from ws_support import BASE, caller, install, pk, prefix, seed_asset, seed_character, seed_story


@pytest.fixture
def call(app: App, s3_client: FakeS3) -> Call:
    install(app, None, s3_client)
    return caller(app)


def _key(story: dict[str, Any], rest: str) -> str:
    return f"{prefix()}stories/{story['storyId']}/{rest}"


def _row(store: db.Store, asset: dict[str, Any]) -> Any:
    return store.get(pk(), asset["sk"])


# --- Library files ----------------------------------------------------------------------------------------------


def test_an_old_version_goes_with_its_file(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client)
    old = seed_asset(store, s3_client, storyId=story["storyId"], key=_key(story, "final/v0.mp4"), meta={"current": 0})
    status, body = call("DELETE", f"{BASE}/library/{old['assetId']}")
    assert status == 204, body
    assert _row(store, old) is None
    assert old["key"] not in s3_client.objects
    assert story["videoKey"] in s3_client.objects  # the video still plays


def test_copies_sounds_and_captions_may_go(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client)
    sid = story["storyId"]
    webm = seed_asset(store, s3_client, storyId=sid, kind="video", key=_key(story, "final/v1.webm"),
                      meta={"current": 1, "format": "webm"})  # fmt: skip
    sound = seed_asset(store, s3_client, storyId=sid, kind="audio", key=_key(story, "audio/mix-v1.m4a"))
    words = seed_asset(store, s3_client, storyId=sid, kind="captions", key=_key(story, "captions/v1.ass"))
    for asset in (webm, sound, words):
        assert call("DELETE", f"{BASE}/library/{asset['assetId']}")[0] == 204
        assert _row(store, asset) is None
        assert asset["key"] not in s3_client.objects


def test_a_file_the_video_needs_is_refused_with_what_to_do(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client)
    sid = story["storyId"]
    final = seed_asset(store, s3_client, storyId=sid, key=story["videoKey"])
    board = seed_asset(store, s3_client, storyId=sid, kind="storyboard", key=story["scriptKey"])
    still_key = next(iter(story["stillKeys"].values()))
    still = seed_asset(store, s3_client, storyId=sid, kind="scene_still", key=still_key, meta={"current": 1})
    clip = seed_asset(store, s3_client, storyId=sid, kind="scene_clip", key=_key(story, "scenes/s1/clip-v1.mp4"))
    # an older row that still names the file the video plays is refused too
    twin = seed_asset(store, s3_client, storyId=sid, key=story["videoKey"], meta={"current": 0})
    for asset in (final, board, still, clip, twin):
        status, body = call("DELETE", f"{BASE}/library/{asset['assetId']}")
        assert status == 409, asset["kind"]
        assert body["error"]["message"] == "The video needs this file. Delete the whole video in Production instead."
        assert _row(store, asset) is not None
        assert asset["key"] in s3_client.objects
    listed = {i["assetId"]: i["inUse"] for i in call("GET", f"{BASE}/library")[1]["items"]}
    assert listed[final["assetId"]] is True
    assert listed[twin["assetId"]] is True


def test_a_video_being_made_keeps_its_files(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client, status="producing", currentJobId="01J0000000000000000000JOB1")
    old = seed_asset(store, s3_client, storyId=story["storyId"], kind="audio", key=_key(story, "audio/v0.m4a"))
    status, body = call("DELETE", f"{BASE}/library/{old['assetId']}")
    assert (status, body["error"]["message"]) == (409, "This video is being made. Try again when it is done.")
    assert _row(store, old) is not None


def test_the_cover_goes_and_the_story_stops_showing_it(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client)
    cover = seed_asset(store, s3_client, storyId=story["storyId"], kind="cover", key=story["coverKey"],
                       contentType="image/jpeg")  # fmt: skip
    listed = {i["assetId"]: i["inUse"] for i in call("GET", f"{BASE}/library")[1]["items"]}
    assert listed[cover["assetId"]] is False
    assert call("DELETE", f"{BASE}/library/{cover['assetId']}")[0] == 204
    after = store.get(pk(), story["sk"])
    assert after is not None
    assert "coverKey" not in after
    assert after["version"] == story["version"] + 1
    assert story["coverKey"] not in s3_client.objects


def test_a_file_another_row_still_names_stays(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    story = seed_story(store, s3_client)
    key = _key(story, "audio/shared.m4a")
    one = seed_asset(store, s3_client, storyId=story["storyId"], kind="audio", key=key, meta={"current": 0})
    seed_asset(store, s3_client, storyId=story["storyId"], kind="audio", key=key)
    assert call("DELETE", f"{BASE}/library/{one['assetId']}")[0] == 204
    assert _row(store, one) is None
    assert key in s3_client.objects


def test_a_characters_own_picture_is_changed_on_its_page(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    key = f"{prefix()}characters/C/refs/r1.png"
    hero = seed_character(store, references=[{"assetId": "01J0000000000000000000REF1", "key": key}])
    own = seed_asset(store, s3_client, characterId=hero["characterId"], kind="character_ref", key=key, version=None)
    copy = seed_asset(store, s3_client, characterId=hero["characterId"], kind="portrait",
                      key=f"{prefix()}characters/C/portrait-old.png", version=None)  # fmt: skip
    status, body = call("DELETE", f"{BASE}/library/{own['assetId']}")
    assert (status, body["error"]["message"]) == (
        409,
        "This is the character's own picture. Change it on the character's page.",
    )
    assert call("DELETE", f"{BASE}/library/{copy['assetId']}")[0] == 204
    assert copy["key"] not in s3_client.objects
    assert key in s3_client.objects


def test_only_this_workspaces_files(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    theirs = seed_asset(store, s3_client, user=OTHER, kind="audio", key=f"{prefix(OTHER)}stories/x/a.m4a")
    mine_pk_theirs = seed_asset(store, s3_client, assetId=theirs["assetId"], kind="audio", userId=OTHER,
                                key=f"{prefix()}stories/x/a.m4a")  # fmt: skip
    hidden = seed_asset(store, s3_client, kind="design_ref", key=f"{prefix()}design/x.png")
    for asset_id in (theirs["assetId"], hidden["assetId"], "not-an-id", "01J0000000000000000000NONE"):
        status, body = call("DELETE", f"{BASE}/library/{asset_id}")
        assert (status, body["error"]["message"]) == (404, "We could not find that file."), asset_id
    assert _row(store, mine_pk_theirs) is not None
    assert theirs["key"] in s3_client.objects
    assert hidden["key"] in s3_client.objects
    assert call("DELETE", f"/v1/workspaces/clips/library/{hidden['assetId']}")[0] == 409


# --- chat pictures ----------------------------------------------------------------------------------------------


@pytest.fixture
def wcall(app: App) -> WsCall:
    assert install_ai(app, FakeRuntime()) is not None
    return ws_call(app)


def _picture(wcall: WsCall, s3_client: FakeS3, conv_id: str) -> tuple[str, str]:
    body = {"filename": "a.png", "contentType": "image/png", "size": 4}
    status, up = wcall("POST", f"{BASE}/chat/{conv_id}/attachments", body)
    assert status == 200, up
    key = f"{prefix()}chat/{conv_id}/{up['assetId']}.png"
    s3_client.objects[key] = b"\x89PNG"
    return str(up["assetId"]), key


def test_take_out_deletes_the_uploaded_picture(wcall: WsCall, s3_client: FakeS3, table: FakeTable) -> None:
    conv_id = wcall("POST", f"{BASE}/chat", {})[1]["conversation"]["convId"]
    asset_id, key = _picture(wcall, s3_client, conv_id)
    assert wcall("DELETE", f"{BASE}/chat/{conv_id}/attachments/{asset_id}")[0] == 204
    assert key not in s3_client.objects
    assert table.raw(pk(), f"CONV#{conv_id}")["uploads"] == {}
    status, _body = wcall(
        "POST", f"{BASE}/chat/{conv_id}/messages", {"text": "hi", "attachments": [{"assetId": asset_id}]}
    )
    assert status == 400  # it is not waiting any more


def test_a_sent_picture_is_removed_and_the_message_still_reads(
    wcall: WsCall, s3_client: FakeS3, table: FakeTable
) -> None:
    conv_id = wcall("POST", f"{BASE}/chat", {})[1]["conversation"]["convId"]
    asset_id, key = _picture(wcall, s3_client, conv_id)
    status, sent = wcall(
        "POST", f"{BASE}/chat/{conv_id}/messages", {"text": "Look", "attachments": [{"assetId": asset_id}]}
    )
    assert status == 202, sent
    path = f"{BASE}/chat/{conv_id}/attachments/{asset_id}"
    status, body = wcall("DELETE", path)
    assert (status, body["error"]["message"]) == (409, "Wait for the answer, or tap Stop.")  # the answer may read it
    answer = table.items[(pk(), f"MSG#{conv_id}#{sent['assistant']['msgId']}")]
    answer.update(status="done", text="Nice.")
    assert wcall("DELETE", path)[0] == 204
    assert key not in s3_client.objects
    messages = wcall("GET", f"{BASE}/chat/{conv_id}")[1]["messages"]
    mine = next(m for m in messages if m["role"] == "user")
    assert (mine["text"], mine["attachments"], mine["picturesRemoved"]) == ("Look", [], 1)
    assert "picturesRemoved" not in next(m for m in messages if m["role"] == "assistant")
    assert wcall("DELETE", path)[0] == 404  # once only


def test_another_owners_chat_picture_is_never_touched(wcall: WsCall, s3_client: FakeS3) -> None:
    conv_id = wcall("POST", f"{BASE}/chat", {})[1]["conversation"]["convId"]
    asset_id, key = _picture(wcall, s3_client, conv_id)
    status, _ = wcall("DELETE", f"{BASE}/chat/{conv_id}/attachments/{asset_id}", sub=OTHER)
    assert status == 404
    assert wcall("DELETE", f"{BASE}/chat/{conv_id}/attachments/nope")[0] == 404
    assert key in s3_client.objects
