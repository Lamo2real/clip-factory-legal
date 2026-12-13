"""Split screen on a job (docs/CONTRACTS.md §75): off unless ticked; ticked, a game and the owner's own video."""

from __future__ import annotations

from typing import Any

from clipfactory_api import split_screen
from conftest import OTHER, USER, Call
from fakes import FakeS3

LINK = {"type": "link", "url": "https://kick.com/a/videos/b"}


def game_video(s3_client: FakeS3, user: str = USER, name: str = "subway.mp4") -> str:
    key = f"uploads/{user}/01JABCDEFGHJKMNPQRSTVWXY{len(s3_client.objects):02d}/{name}"
    s3_client.objects[key] = b"x" * 10
    return key


def test_job_keeps_its_split_screen(call: Call, s3_client: FakeS3) -> None:
    key = game_video(s3_client)
    split = {"game": "subway_surfers", "key": key, "filename": "subway.mp4"}
    status, body = call("POST", "/v1/jobs", {"source": LINK, "splitScreen": split})
    assert status == 201
    assert body["job"]["splitScreen"] == split
    status, read = call("GET", f"/v1/jobs/{body['job']['jobId']}")
    assert read["job"]["splitScreen"] == split


def test_other_game_keeps_its_name(call: Call, s3_client: FakeS3) -> None:
    key = game_video(s3_client)
    split = {"game": "other", "gameName": "  GTA   ramps ", "key": key, "filename": "g.mp4"}
    status, body = call("POST", "/v1/jobs", {"source": LINK, "splitScreen": split})
    assert status == 201
    assert body["job"]["splitScreen"] == {"game": "other", "gameName": "GTA ramps", "key": key, "filename": "g.mp4"}


def test_a_picked_game_drops_a_stray_name(call: Call, s3_client: FakeS3) -> None:
    key = game_video(s3_client)
    split = {"game": "minecraft_parkour", "gameName": "x", "key": key, "filename": "m.mp4"}
    status, body = call("POST", "/v1/jobs", {"source": LINK, "splitScreen": split})
    assert status == 201
    assert "gameName" not in body["job"]["splitScreen"]


def test_unticked_is_exactly_as_before(call: Call) -> None:
    for extra in ({}, {"splitScreen": None}):
        status, body = call("POST", "/v1/jobs", {"source": LINK, **extra})
        assert status == 201
        assert "splitScreen" not in body["job"]


def test_split_screen_refusals(call: Call, s3_client: FakeS3) -> None:
    def refused(split: Any, **more: Any) -> tuple[int, str]:
        status, out = call("POST", "/v1/jobs", {"source": LINK, "splitScreen": split, **more})
        return status, out["error"]["message"]

    key = game_video(s3_client)
    ok = {"game": "subway_surfers", "key": key, "filename": "s.mp4"}
    assert refused(ok | {"game": None}) == (400, split_screen.PICK_GAME)
    assert refused(ok | {"game": "fortnite"}) == (400, split_screen.PICK_GAME)
    assert refused({"key": key}) == (400, split_screen.PICK_GAME)
    assert refused(ok | {"game": "other"}) == (400, split_screen.NAME_GAME)
    assert refused(ok | {"game": "other", "gameName": "   "}) == (400, split_screen.NAME_GAME)
    assert refused(ok | {"game": "other", "gameName": "g" * 41}) == (400, split_screen.NAME_GAME)
    assert refused({"game": "subway_surfers"}) == (400, split_screen.ADD_VIDEO)
    assert refused(ok | {"key": ""}) == (400, split_screen.ADD_VIDEO)
    assert refused(ok | {"key": game_video(s3_client, user=OTHER)}) == (400, split_screen.NOT_YOURS)
    assert refused(ok | {"key": f"uploads/{USER}/../{OTHER}/x/a.mp4"}) == (400, split_screen.NOT_YOURS)
    assert refused(ok | {"key": f"uploads/{USER}/01JABCDEFGHJKMNPQRSTVWXYZ9/gone.mp4"}) == (400, split_screen.GONE)
    assert refused(ok | {"extra": 1})[0] == 400
    assert refused("yes")[0] == 400
    assert refused(ok, campaignId="c1") == (400, split_screen.NOT_CAMPAIGN)
