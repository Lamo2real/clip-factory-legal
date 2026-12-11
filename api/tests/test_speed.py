"""Opening the app shows data at once: the API side (docs/CONTRACTS.md §72)."""

from __future__ import annotations

import threading

import pytest

from clipfactory_api import s3
from clipfactory_api.together import together
from conftest import Call, seed_clip, seed_job
from fakes import FakeS3, FakeTable


def test_clip_links_are_reused_for_a_few_minutes_and_always_have_an_hour_left(monkeypatch: pytest.MonkeyPatch) -> None:
    client = FakeS3()
    media = s3.Media(client, "b")
    now = [1000.0]
    monkeypatch.setattr(s3.time, "monotonic", lambda: now[0])
    first = media.presign_get_shared("jobs/j/clips/c/cover.jpg")
    now[0] += s3.SHARE_SECONDS - 1
    assert media.presign_get_shared("jobs/j/clips/c/cover.jpg") == first
    assert [p[2] for p in client.presigned] == [s3.PRESIGN_SECONDS + s3.SHARE_SECONDS]
    now[0] += 2
    media.presign_get_shared("jobs/j/clips/c/cover.jpg")
    assert len(client.presigned) == 2
    # A plain link is still signed each time, for an hour.
    media.presign_get("k")
    assert client.presigned[-1][2] == s3.PRESIGN_SECONDS


def test_one_clip_asked_for_by_itself_gets_newly_signed_links(call: Call, s3_client: FakeS3, store) -> None:  # type: ignore[no-untyped-def]
    clip = seed_clip(store)
    assert call("GET", "/v1/clips", query={"status": "review"})[0] == 200
    before = len(s3_client.presigned)
    assert call("GET", f"/v1/clips/{clip['clipId']}")[0] == 200
    assert len(s3_client.presigned) > before
    assert all(p[2] == s3.PRESIGN_SECONDS for p in s3_client.presigned[before:])


def test_me_counts_from_the_status_alone(call: Call, store, table: FakeTable) -> None:  # type: ignore[no-untyped-def]
    seed_job(store, status="running")
    seed_clip(store, status="review")
    seed_clip(store, status="posted")
    table.calls.clear()
    status, body = call("GET", "/v1/me")
    assert status == 200
    assert body["counts"] == {"review": 1, "running": 1, "posted": 1}
    owner_reads = [kw for op, kw in table.calls if op == "query" and kw.get("ProjectionExpression")]
    assert len(owner_reads) == 2
    assert all(list(kw["ExpressionAttributeNames"].values()) == ["status"] for kw in owner_reads)


def test_together_runs_side_by_side_and_keeps_the_order() -> None:
    both = threading.Barrier(2, timeout=5)

    def wait_for_the_other(n: int) -> int:
        both.wait()  # only passes when the two run at the same time
        return n

    assert together(lambda: wait_for_the_other(1), lambda: wait_for_the_other(2)) == [1, 2]
    assert together(lambda: 3) == [3]


def test_together_raises_the_first_error() -> None:
    def boom() -> int:
        raise ValueError("down")

    with pytest.raises(ValueError, match="down"):
        together(lambda: 1, boom)
