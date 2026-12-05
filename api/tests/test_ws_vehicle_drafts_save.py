"""A new vehicle from photos only saves itself, and a designing draft shows a real percent.

A draft made with one option, no words and no saved character (``autoSave``) is saved by the API the first time a read
finds it ready: option 1 becomes a vehicle (the name made unique like ``POST /characters`` asks), the draft's photos
are copied inside the bucket as its references with their sides, and ``savedCharacterId`` is stored once however many
readers race. An option that cannot be saved leaves ``saveProblem``. Deleting the job never deletes the vehicle.
``progress`` and ``stageAt`` are read from the task like ``stage`` and never stored. Offline: the repo's fakes.
"""

from __future__ import annotations

from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.workspaces import types as ws
from conftest import Call
from fakes import FakeAgentCore, FakeS3
from ws_support import BASE, caller, install, pk, prefix, seed_item

URL = f"{BASE}/vehicle-drafts"
CAR: dict[str, Any] = {
    "body": "hatchback",
    "length": 1,
    "height": 1,
    "paint": "#d8352a",
    "accent": "#f4f1ea",
    "pattern": "plain",
    "windows": "clear",
    "wheels": {"style": "alloy", "rim": "#c9ccd2", "size": 1},
    "lights": {"front": "round", "rear": "bar"},
    "extra": "none",
    "face": {"eyes": "none", "color": "#1c1842", "mouth": "none"},
    "outline": "#1c1842",
}


@pytest.fixture(autouse=True)
def wired(app: App, agentcore: FakeAgentCore, s3_client: FakeS3) -> None:
    install(app, agentcore, s3_client)


@pytest.fixture
def call(app: App) -> Call:
    return caller(app)


def _option(name: str = "Bolt") -> dict[str, Any]:
    """An option as the agent's ``check_car`` returns it (a whole car CharacterInput)."""
    return {
        "kind": "car",
        "name": name,
        "description": "A small red hatchback.",
        "personality": "",
        "traits": ["quick"],
        "movementStyle": "zippy",
        "expressions": ["neutral"],
        "car": CAR,
        "voice": {"style": "none", "pitch": 1, "noises": [], "sfx": []},
    }


def _photo(call: Call, s3_client: FakeS3, ext: str = "jpg") -> str:
    kind = {"jpg": "image/jpeg", "png": "image/png"}[ext]
    status, up = call(
        "POST",
        f"{BASE}/characters/design/uploads",
        {"filename": f"car.{ext}", "contentType": kind, "size": 2048},
    )
    assert status == 200
    s3_client.objects[f"{prefix()}design/{up['assetId']}.{ext}"] = b"picture-" + up["assetId"].encode()
    return str(up["assetId"])


def _photos_only(call: Call, s3_client: FakeS3) -> tuple[dict[str, Any], list[str]]:
    """What the new vehicle page sends: photos, their sides and count 1 (no vehicle, no words, no name)."""
    photos = [_photo(call, s3_client), _photo(call, s3_client, "png")]
    status, draft = call(
        "POST",
        URL,
        {"design": {"kind": "car", "referenceAssetIds": photos, "referenceSides": ["outside", "inside"], "count": 1}},
    )
    assert status == 201, draft
    return draft, photos


def _finish(store: db.Store, draft: dict[str, Any], *options: dict[str, Any]) -> None:
    store.update(
        pk(), f"TASK#{draft['taskId']}", {"status": "done", "result": {"characters": list(options)}, "model": "m"}
    )


def _vehicles(store: db.Store) -> list[dict[str, Any]]:
    return [dict(c) for c in store.query_all(pk(), "CHAR#") if c.get("kind") == "car"]


def _stored(store: db.Store, draft: dict[str, Any]) -> dict[str, Any]:
    found = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert found is not None
    return dict(found)


def test_count_one_is_accepted_and_only_a_photos_only_vehicle_saves_itself(
    call: Call, store: db.Store, s3_client: FakeS3
) -> None:
    draft, _ = _photos_only(call, s3_client)
    assert (draft["autoSave"], draft["savedCharacterId"], draft["saveProblem"]) == (True, None, None)
    assert store.get(pk(), f"TASK#{draft['taskId']}")["input"]["count"] == 1  # type: ignore[index]
    assert _stored(draft=draft, store=store)["design"]["count"] == 1
    # words, more than one option, a person, or a redesign never save themselves
    p = _photo(call, s3_client)
    for design in (
        {"referenceAssetIds": [p], "count": 1, "description": "red"},
        {"referenceAssetIds": [p], "count": 3},
        {"referenceAssetIds": [p]},
        {"referenceAssetIds": [p], "count": 1, "kind": "person"},
    ):
        status, other = call("POST", URL, {"design": design})
        assert (status, other["autoSave"]) == (201, False), design
        assert "autoSave" not in _stored(store, other)
        call("DELETE", f"{URL}/{other['draftId']}")
    seed_item(store, "CHAR#01J00000000000000000000CC0", ws.TYPE_CHARACTER, characterId="01J00000000000000000000CC0", kind="car", name="Rosso")  # fmt: skip
    status, redo = call(
        "POST", URL, {"design": {"referenceAssetIds": [p], "count": 1, "characterId": "01J00000000000000000000CC0"}}
    )
    assert (status, redo["autoSave"]) == (201, False)


def test_a_ready_photos_only_vehicle_is_saved_once_with_its_photos(
    call: Call, store: db.Store, s3_client: FakeS3
) -> None:
    seed_item(store, "CHAR#01J00000000000000000000CC0", ws.TYPE_CHARACTER, characterId="01J00000000000000000000CC0", kind="car", name="bolt")  # fmt: skip
    draft, photos = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    status, got = call("GET", f"{URL}/{draft['draftId']}")
    assert status == 200
    saved_id = got["savedCharacterId"]
    assert (got["status"], got["progress"], got["saveProblem"], bool(saved_id)) == ("ready", 100, None, True)
    assert got["name"] == "Bolt"  # the job keeps option 1's name
    # one new vehicle, named like POST /characters asks (a clash takes " 2"), with the option's look
    status, body = call("GET", f"{BASE}/characters/{saved_id}")
    assert status == 200
    vehicle = body["character"]
    assert (vehicle["name"], vehicle["kind"], vehicle["car"]["paint"], vehicle["movementStyle"]) == (
        "Bolt 2",
        "car",
        "#d8352a",
        "zippy",
    )
    # its references are the draft's photos, copied inside the bucket under the vehicle, with their sides
    assert [r.get("side") for r in vehicle["references"]] == ["outside", "inside"]
    assert [r["contentType"] for r in vehicle["references"]] == ["image/jpeg", "image/png"]
    char_prefix = f"{prefix()}characters/{saved_id}/refs/"
    assert [src for src, _ in s3_client.copies] == [
        f"{prefix()}design/{photos[0]}.jpg",
        f"{prefix()}design/{photos[1]}.png",
    ]
    assert all(dest.startswith(char_prefix) for _, dest in s3_client.copies)
    for (src, dest), ref in zip(s3_client.copies, vehicle["references"], strict=True):
        assert s3_client.objects[dest] == s3_client.objects[src]
        asset = store.get(pk(), f"ASSET#{ref['assetId']}")
        assert asset is not None
        assert (asset["kind"], asset["characterId"], asset["key"]) == ("character_ref", saved_id, dest)
    # reading again (the list, the job, the characters) never saves a second one
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["savedCharacterId"] == saved_id
    assert [d["savedCharacterId"] for d in call("GET", URL)[1]["items"]] == [saved_id]
    names = [c["name"] for c in call("GET", f"{BASE}/characters")[1]["characters"]]
    assert names == ["bolt", "Bolt 2"]
    assert len(_vehicles(store)) == 2
    assert len(s3_client.copies) == 2
    # Make more keeps the saved vehicle and saves nothing more (the owner picks with Keep it)
    status, more = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert (status, more["savedCharacterId"], more["progress"]) == (202, saved_id, None)
    _finish(store, more, _option("Bolt"), _option("Zip"))
    again = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (again["savedCharacterId"], len(again["options"])) == (saved_id, 3)
    assert len(_vehicles(store)) == 2
    # deleting the job never deletes the vehicle or its pictures
    assert call("DELETE", f"{URL}/{draft['draftId']}") == (204, None)
    assert call("GET", f"{BASE}/characters/{saved_id}")[0] == 200
    assert all(dest in s3_client.objects for _, dest in s3_client.copies)


def test_the_character_list_saves_a_ready_vehicle_first(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    """With no job screen open, the character list still shows the new vehicle as soon as it is ready."""
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Comet"))
    names = [c["name"] for c in call("GET", f"{BASE}/characters")[1]["characters"]]
    assert names == ["Comet"]
    assert _stored(store, draft)["savedCharacterId"] == _vehicles(store)[0]["characterId"]
    assert call("GET", f"{BASE}/characters")[1]["characters"][0]["name"] == "Comet"
    assert len(_vehicles(store)) == 1


def test_two_readers_racing_save_one_vehicle(
    call: Call, store: db.Store, s3_client: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A second reader saving in between: the first one's transaction writes nothing, its copies are deleted, and it
    reads the winner's vehicle."""
    from clipfactory_api.workspaces.routes import vehicle_drafts as routes

    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    real = routes._copy_photos
    raced: list[str] = []

    def copy_then_race(ctx: Any, d: Any, character_id: str) -> Any:
        out = real(ctx, d, character_id)
        if not raced:
            raced.append(character_id)
            assert call("GET", f"{URL}/{draft['draftId']}")[1]["savedCharacterId"]  # the other reader wins
        return out

    monkeypatch.setattr(routes, "_copy_photos", copy_then_race)
    status, got = call("GET", f"{URL}/{draft['draftId']}")
    assert status == 200
    (vehicle,) = _vehicles(store)
    assert got["savedCharacterId"] == vehicle["characterId"] != raced[0]
    lost = f"{prefix()}characters/{raced[0]}/"
    assert not [k for k in s3_client.objects if k.startswith(lost)]  # the loser's copies are gone
    assert len([d for d in s3_client.deleted if d.startswith(lost)]) == 2


def test_an_option_that_cannot_be_saved_leaves_a_save_problem(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, {"kind": "car", "name": "Bolt", "car": CAR})  # no faces: POST /characters refuses it
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["savedCharacterId"], got["saveProblem"]) == (
        "ready",
        None,
        "expressions must be a list.",
    )
    assert _vehicles(store) == []
    assert s3_client.copies == []
    # read again: nothing more is tried
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["saveProblem"] == "expressions must be a list."
    # Try again drops the problem and saves the next good answer
    status, again = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, again["saveProblem"]) == (202, None)
    _finish(store, again, _option("Bolt"))
    done = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (done["saveProblem"], done["savedCharacterId"]) == (None, _vehicles(store)[0]["characterId"])


def test_a_photo_that_is_gone_is_left_out_and_s3_trouble_is_tried_again(
    call: Call, store: db.Store, s3_client: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    draft, photos = _photos_only(call, s3_client)
    del s3_client.objects[f"{prefix()}design/{photos[1]}.png"]
    _finish(store, draft, _option("Bolt"))
    calls = {"n": 0}
    real = s3_client.copy_object

    def flaky(**kw: Any) -> dict[str, Any]:
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("slow down")
        return real(**kw)

    monkeypatch.setattr(s3_client, "copy_object", flaky)
    first = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (first["status"], first["savedCharacterId"], first["saveProblem"]) == ("ready", None, None)
    assert _vehicles(store) == []
    second = call("GET", f"{URL}/{draft['draftId']}")[1]
    (vehicle,) = _vehicles(store)
    assert second["savedCharacterId"] == vehicle["characterId"]
    assert [r.get("side") for r in vehicle["references"]] == ["outside"]


def test_a_saved_job_only_makes_more(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    """Design it again on a job that saved itself would make a design that is never saved (it saves once) nor shown:
    refused, Make more still works."""
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    saved = call("GET", f"{URL}/{draft['draftId']}")[1]["savedCharacterId"]
    assert saved
    status, body = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, body["error"]["message"]) == (409, "It is saved already. Tap Make more for others.")
    assert _stored(store, draft)["status"] == "ready"
    status, more = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert (status, more["savedCharacterId"]) == (202, saved)


def test_saved_jobs_do_not_fill_the_twenty(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    """A job that saved itself with nothing left to pick does not count toward the 20 designs (its vehicle is in the
    cast); a job with options still to pick does."""
    from clipfactory_api.workspaces import vehicle_drafts as rules

    assert not rules.counts_toward_cap({"status": "ready", "savedCharacterId": "C", "options": [{}]})
    assert rules.counts_toward_cap({"status": "ready", "savedCharacterId": "C", "options": [{}, {}]})
    assert rules.counts_toward_cap({"status": "designing", "savedCharacterId": "C", "options": [{}]})
    assert rules.counts_toward_cap({"status": "ready", "options": [{}]})
    for n in range(rules.MAX_DRAFTS):
        seed_item(
            store,
            f"VDESIGN#01J000000000000000000{n:05d}",
            ws.TYPE_VEHICLE_DRAFT,
            draftId=f"01J000000000000000000{n:05d}",
            kind="car",
            status="ready",
            options=[_option(f"Car {n}")],
            savedCharacterId=f"01J0000000000000000000C{n:03d}",
            createdAt="2026-12-01T00:00:00Z",
        )
    _photos_only(call, s3_client)  # a 21st job is still made (201)


def test_deleting_the_saved_vehicle_takes_its_job(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    saved = call("GET", f"{URL}/{draft['draftId']}")[1]["savedCharacterId"]
    other = _photos_only(call, s3_client)[0]
    assert call("DELETE", f"{BASE}/characters/{saved}") == (204, None)
    assert [d["draftId"] for d in call("GET", URL)[1]["items"]] == [other["draftId"]]


def test_progress_and_stage_at_follow_the_task(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    """Read from the task like the stage (never stored): null while queued or unwritten, capped below 100 while
    designing, 100 once ready, null when failed. The task shows them too."""
    draft, _ = _photos_only(call, s3_client)
    url = f"{URL}/{draft['draftId']}"
    sk = f"TASK#{draft['taskId']}"
    got = call("GET", url)[1]
    assert (got["progress"], got["stageAt"]) == (None, None)
    store.update(pk(), sk, {"status": "running", "updatedAt": "2026-12-02T12:00:00Z"})
    assert (call("GET", url)[1]["progress"], call("GET", url)[1]["stageAt"]) == (None, None)  # no stage written yet
    store.update(pk(), sk, {"stage": "looking", "progress": 15, "updatedAt": "2026-12-02T12:00:03Z"})
    got = call("GET", url)[1]
    assert (got["stage"], got["progress"], got["stageAt"]) == ("looking", 15, "2026-12-02T12:00:03Z")
    store.update(pk(), sk, {"stage": "drawing", "progress": 30, "stageAt": "2026-12-02T12:00:05Z"})
    got = call("GET", url)[1]
    assert (got["stage"], got["progress"], got["stageAt"]) == ("drawing", 30, "2026-12-02T12:00:05Z")
    assert [(d["progress"], d["stageAt"]) for d in call("GET", URL)[1]["items"]] == [(30, "2026-12-02T12:00:05Z")]
    status, body = call("GET", f"{BASE}/tasks/{draft['taskId']}")
    assert (status, body["task"]["progress"], body["task"]["stageAt"]) == (200, 30, "2026-12-02T12:00:05Z")
    for odd, shown in ((150, 99), (-4, 0), ("80", None), (True, None), (42.7, 42)):
        store.update(pk(), sk, {"progress": odd})
        assert call("GET", url)[1]["progress"] == shown, odd
    stored = _stored(store, draft)
    assert {"stage", "progress", "stageAt"}.isdisjoint(stored)
    _finish(store, draft, _option("Bolt"))
    got = call("GET", url)[1]
    assert (got["progress"], got["stageAt"]) == (100, None)
    assert call("GET", f"{BASE}/tasks/{draft['taskId']}")[1]["task"]["progress"] == 100
    # failed: no percent
    two, _ = _photos_only(call, s3_client)
    store.update(pk(), f"TASK#{two['taskId']}", {"status": "failed", "error": "x", "progress": 40})
    got = call("GET", f"{URL}/{two['draftId']}")[1]
    assert (got["status"], got["progress"], got["stageAt"]) == ("failed", None, None)
