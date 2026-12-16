"""DELETE /v1/clips/{clipId}: a kept clip (confirmed, posted, post-failed, or kept after a job delete) can be deleted.
It goes with its files, vector, posts and stats; nothing is taken down on a platform; never while it is being sent,
and never another owner's clip."""

from __future__ import annotations

from typing import Any

from clipfactory_api import db
from clipfactory_api.vectors import Vectors
from conftest import OTHER, USER, Call, seed_clip
from fakes import FakeS3, FakeS3Vectors
from test_performance import seed_post


def stat(store: db.Store, post: dict[str, Any], at: str) -> dict[str, Any]:
    item = {"pk": db.user_pk(USER), "sk": db.stat_sk(post["postId"], at), "type": "stat", "views": 3}
    store.put(item)
    return item


def test_delete_a_posted_clip_removes_it_its_files_posts_stats_and_vector(
    call: Call, store: db.Store, s3_client: FakeS3, vectors: Vectors, s3v: FakeS3Vectors
) -> None:
    clip = seed_clip(store, s3_client, status="posted", decidedAt="2026-11-15T09:00:00.000Z")
    extra = f"jobs/{clip['jobId']}/clips/{clip['clipId']}/edit.mp4"
    s3_client.objects[extra] = b"x"
    yt = seed_post(store, clip, "youtube")
    tt = seed_post(store, clip, "tiktok", "failed", error="nope")
    snaps = [stat(store, yt, "2026-11-15T10:00:00.000Z"), stat(store, yt, "2026-11-15T11:00:00.000Z")]
    crsub = {"pk": db.user_pk(USER), "sk": db.crsub_sk(yt["postId"]), "type": "crsub"}
    store.put(crsub)
    other_clip = seed_clip(store, s3_client, status="posted")
    other_post = seed_post(store, other_clip, "youtube")
    s3v.vectors[clip["clipId"]] = {"key": clip["clipId"], "metadata": {}}

    status, body = call("DELETE", f"/v1/clips/{clip['clipId']}")

    assert status == 204
    assert body is None
    assert store.get(clip["pk"], clip["sk"]) is None
    assert store.get(yt["pk"], yt["sk"]) is None
    assert store.get(tt["pk"], tt["sk"]) is None
    assert all(store.get(s["pk"], s["sk"]) is None for s in snaps)
    assert not [k for k in s3_client.objects if k.startswith(f"jobs/{clip['jobId']}/clips/{clip['clipId']}/")]
    assert clip["clipId"] not in s3v.vectors
    assert store.get(crsub["pk"], crsub["sk"]) is not None  # what was sent to Content Rewards stays
    assert store.get(other_clip["pk"], other_clip["sk"]) is not None
    assert store.get(other_post["pk"], other_post["sk"]) is not None
    assert other_clip["videoKey"] in s3_client.objects
    assert call("GET", f"/v1/clips/{clip['clipId']}")[0] == 404
    assert call("DELETE", f"/v1/clips/{clip['clipId']}")[0] == 404


def test_delete_a_confirmed_or_failed_clip(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    for state in ("confirmed", "failed", "review", "declined"):
        clip = seed_clip(store, s3_client, status=state)
        assert call("DELETE", f"/v1/clips/{clip['clipId']}")[0] == 204, state
        assert store.get(clip["pk"], clip["sk"]) is None, state


def test_refused_while_it_is_being_sent(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    publishing = seed_clip(store, s3_client, status="publishing")
    queued = seed_clip(store, s3_client, status="confirmed")
    seed_post(store, queued, "youtube", "queued")
    mac = seed_clip(store, s3_client, status="confirmed")
    mac_post = seed_post(store, mac, "tiktok", "mac", macState="working")
    for clip in (publishing, queued, mac):
        status, body = call("DELETE", f"/v1/clips/{clip['clipId']}")
        assert status == 409
        assert body["error"]["code"] == "conflict"
        assert "right now" in body["error"]["message"]
        assert store.get(clip["pk"], clip["sk"]) is not None
        assert clip["videoKey"] in s3_client.objects
    assert "Mac" in call("DELETE", f"/v1/clips/{mac['clipId']}")[1]["error"]["message"]
    assert store.get(mac_post["pk"], mac_post["sk"]) is not None


def test_a_mac_post_waiting_does_not_block(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    clip = seed_clip(store, s3_client, status="confirmed")
    post = seed_post(store, clip, "tiktok", "mac", macState="waiting")
    assert call("DELETE", f"/v1/clips/{clip['clipId']}")[0] == 204
    assert store.get(post["pk"], post["sk"]) is None


def test_never_another_owners_clip(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    theirs = seed_clip(store, s3_client, user=OTHER, status="posted")
    post = seed_post(store, theirs, "youtube")
    assert call("DELETE", f"/v1/clips/{theirs['clipId']}")[0] == 404
    assert store.get(theirs["pk"], theirs["sk"]) is not None
    assert store.get(post["pk"], post["sk"]) is not None
    assert theirs["videoKey"] in s3_client.objects
    assert call("DELETE", "/v1/clips/not-a-ulid")[0] == 404


def test_a_child_that_will_not_delete_is_logged_and_the_rest_still_go(
    call: Call, store: db.Store, s3_client: FakeS3, capsys: Any, monkeypatch: Any
) -> None:
    clip = seed_clip(store, s3_client, status="posted")
    yt = seed_post(store, clip, "youtube")
    snap = stat(store, yt, "2026-11-15T10:00:00.000Z")
    real = store.delete

    def flaky(pk: str, sk: str) -> None:
        if sk == yt["sk"]:
            raise RuntimeError("throttled")
        real(pk, sk)

    monkeypatch.setattr(store, "delete", flaky)
    assert call("DELETE", f"/v1/clips/{clip['clipId']}")[0] == 204
    assert store.get(snap["pk"], snap["sk"]) is None
    assert '"clip.delete_children_failed"' in capsys.readouterr().out
