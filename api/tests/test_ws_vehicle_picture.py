"""A vehicle's picture is its own photo (docs/CONTRACTS.md §68, ADR-128).

The design call returns a box around the vehicle on each outside photo and the best one. The draft keeps that picture
(a Make more never replaces it), the vehicle that saves itself gets each box on its copied reference and ``photoPick``
on the item, in the same transaction. On read a vehicle shows its pick, else the first boxed outside photo, else the
first outside photo whole (an older vehicle gets a picture with no write). ``PUT …/picture`` changes the pick, fenced
on ``refsVersion``. A person never has one, and nothing here reaches the portrait or a series cover. Offline: the
repo's fakes.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.workspaces import vehicle_drafts as rules
from clipfactory_api.workspaces.routes import core
from conftest import Call
from fakes import FakeAgentCore, FakeS3
from ws_support import BASE, caller, install, pk, prefix, seed_character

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
NOW = datetime(2026, 12, 5, tzinfo=UTC)
BOX = {"x": 0.1, "y": 0.2, "w": 0.7, "h": 0.5}


@pytest.fixture(autouse=True)
def wired(app: App, agentcore: FakeAgentCore, s3_client: FakeS3) -> None:
    install(app, agentcore, s3_client)


@pytest.fixture
def call(app: App) -> Call:
    return caller(app)


def _option(name: str = "Bolt") -> dict[str, Any]:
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


def _photo(call: Call, s3_client: FakeS3) -> str:
    status, up = call(
        "POST", f"{BASE}/characters/design/uploads", {"filename": "car.jpg", "contentType": "image/jpeg", "size": 2048}
    )
    assert status == 200
    s3_client.objects[f"{prefix()}design/{up['assetId']}.jpg"] = b"picture-" + up["assetId"].encode()
    return str(up["assetId"])


def _draft(call: Call, s3_client: FakeS3, sides: list[str]) -> tuple[dict[str, Any], list[str]]:
    photos = [_photo(call, s3_client) for _ in sides]
    status, draft = call("POST", URL, {"design": {"kind": "car", "referenceAssetIds": photos, "referenceSides": sides, "count": 1}})  # fmt: skip
    assert status == 201, draft
    return draft, photos


def _finish(store: db.Store, draft: dict[str, Any], picture: Any, *options: dict[str, Any]) -> None:
    result: dict[str, Any] = {"characters": list(options or [_option()])}
    if picture is not None:
        result["picture"] = picture
    store.update(pk(), f"TASK#{draft['taskId']}", {"status": "done", "result": result, "model": "m"})


def _car(store: db.Store, refs: list[dict[str, Any]], **fields: Any) -> dict[str, Any]:
    return seed_character(
        store,
        name="Rosso",
        kind="car",
        car=CAR,
        look=None,
        voice={"style": "none", "pitch": 1, "noises": [], "sfx": []},
        expressions=["neutral"],
        references=refs,
        **fields,
    )


def _ref(asset_id: str, cid: str = "c", **extra: Any) -> dict[str, Any]:
    key = f"{prefix()}characters/{cid}/refs/{asset_id}.jpg"
    return {"assetId": asset_id, "key": key, "contentType": "image/jpeg", "createdAt": "x", **extra}


def test_a_photos_only_vehicle_saves_its_boxes_and_pick(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    draft, (front, inside, side) = _draft(call, s3_client, ["outside", "inside", "outside"])
    picture = {
        "best": side,
        "boxes": {
            front: {**BOX, "aspect": 1.5},
            side: {"x": 0, "y": 0.25, "w": 1, "h": 0.5, "aspect": 0.75},
            inside: {**BOX, "aspect": 1.5},  # an inside photo never gets a box
            "01J0000000000000000000ZZZZ": {**BOX, "aspect": 1.5},  # not a photo of this job
        },
    }
    _finish(store, draft, picture)
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    stored = dict(store.get(pk(), f"VDESIGN#{draft['draftId']}") or {})
    assert set(stored["picture"]["boxes"]) == {front, side}
    assert stored["picture"]["best"] == side
    # the job shows the best photo with its box
    assert got["photoPicture"]["assetId"] == side
    assert (got["photoPicture"]["box"], got["photoPicture"]["aspect"], got["photoPicture"]["picked"]) == (
        {"x": 0, "y": 0.25, "w": 1, "h": 0.5},
        0.75,
        False,
    )
    saved = dict(store.get(pk(), f"CHAR#{got['savedCharacterId']}") or {})
    refs = saved["references"]
    assert [r["side"] for r in refs] == ["outside", "inside", "outside"]
    assert {r["assetId"] for r in refs}.isdisjoint({front, inside, side})  # copied under new ids
    assert (refs[0]["box"], refs[0]["aspect"]) == (BOX, 1.5)
    assert "box" not in refs[1]
    assert "aspect" not in refs[1]
    assert refs[2]["box"] == {"x": 0, "y": 0.25, "w": 1, "h": 0.5}
    assert saved["photoPick"] == refs[2]["assetId"]
    assert "photoPick" not in saved["car"]
    assert "box" not in saved["car"]
    shown = call("GET", f"{BASE}/characters/{saved['characterId']}")[1]["character"]
    assert shown["photoPicture"]["assetId"] == refs[2]["assetId"]
    assert shown["photoPicture"]["picked"] is True
    assert shown["photoPicture"]["url"] == next(r["url"] for r in shown["references"] if r["assetId"] == refs[2]["assetId"])  # fmt: skip
    assert shown["portrait"] is None  # the paid AI picture is untouched


def test_the_pick_falls_back_to_the_first_boxed_photo(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    draft, (_a, b) = _draft(call, s3_client, ["outside", "outside"])
    _finish(store, draft, {"best": "nonsense", "boxes": {b: {**BOX, "aspect": 1.2}}})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    saved = dict(store.get(pk(), f"CHAR#{got['savedCharacterId']}") or {})
    assert saved["photoPick"] == saved["references"][1]["assetId"]
    assert got["photoPicture"]["assetId"] == b


def test_a_job_without_a_picture_saves_no_pick_and_shows_the_first_photo_whole(
    call: Call, store: db.Store, s3_client: FakeS3
) -> None:
    draft, _ = _draft(call, s3_client, ["inside", "outside"])
    _finish(store, draft, {"best": 7, "boxes": "broken"})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert got["photoPicture"] is None
    assert "picture" not in dict(store.get(pk(), f"VDESIGN#{draft['draftId']}") or {})
    saved = dict(store.get(pk(), f"CHAR#{got['savedCharacterId']}") or {})
    assert "photoPick" not in saved
    shown = call("GET", f"{BASE}/characters/{saved['characterId']}")[1]["character"]
    outside = saved["references"][1]["assetId"]
    assert (shown["photoPicture"]["assetId"], shown["photoPicture"]["box"], shown["photoPicture"]["picked"]) == (
        outside,
        None,
        False,
    )


def test_make_more_keeps_the_picture(call: Call, store: db.Store, s3_client: FakeS3) -> None:
    draft, (a, b) = _draft(call, s3_client, ["outside", "outside"])
    _finish(store, draft, {"best": a, "boxes": {a: {**BOX, "aspect": 1.5}}})
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["photoPicture"]["assetId"] == a
    status, more = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert status == 202
    _finish(store, more, {"best": b, "boxes": {b: {**BOX, "aspect": 1.5}}}, _option("Zip"))
    again = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert again["photoPicture"]["assetId"] == a
    assert dict(store.get(pk(), f"VDESIGN#{draft['draftId']}") or {})["picture"]["best"] == a
    # a job that had none takes the new one (pure rule)
    sets = rules.settle_sets(
        {"status": "designing", "more": True, "photos": [{"assetId": b, "side": "outside"}], "options": [_option()]},
        {"status": "done", "result": {"characters": [_option()], "picture": {"best": b, "boxes": {}}}},
        NOW,
    )
    assert sets is not None
    assert sets["picture"] == {"best": b, "boxes": {}}


def test_a_person_job_never_has_a_picture() -> None:
    person = {"status": "designing", "kind": "person", "photos": [{"assetId": "A", "side": "outside"}]}
    task = {"status": "done", "result": {"characters": [{"kind": "person", "name": "Pip"}], "picture": {"best": "A"}}}
    sets = rules.settle_sets(person, task, NOW)
    assert sets is not None
    assert "picture" not in sets


def test_an_older_vehicle_shows_its_first_outside_photo_whole_and_a_person_has_none(
    call: Call, store: db.Store
) -> None:
    car = _car(store, [_ref("01J00000000000000000000IN1", side="inside"), _ref("01J00000000000000000000OUT"), _ref("01J00000000000000000000OU2", side="outside")])  # fmt: skip
    shown = call("GET", f"{BASE}/characters/{car['characterId']}")[1]["character"]
    assert shown["photoPicture"]["assetId"] == "01J00000000000000000000OUT"
    assert (shown["photoPicture"]["box"], shown["photoPicture"]["aspect"], shown["photoPicture"]["picked"]) == (
        None,
        None,
        False,
    )
    only_inside = _car(
        store, [_ref("01J00000000000000000000IN2", side="inside")], characterId="01J0000000000000000000CAR2"
    )
    assert call("GET", f"{BASE}/characters/{only_inside['characterId']}")[1]["character"]["photoPicture"] is None
    person = seed_character(store, name="Pip", references=[_ref("01J00000000000000000000PP1")])
    assert call("GET", f"{BASE}/characters/{person['characterId']}")[1]["character"]["photoPicture"] is None


def test_the_pick_route(call: Call, store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    a, b, inside = "01J00000000000000000000AAA", "01J00000000000000000000BBB", "01J00000000000000000000III"
    car = _car(store, [_ref(a, box=BOX, aspect=1.5), _ref(b), _ref(inside, side="inside")])
    url = f"{BASE}/characters/{car['characterId']}/picture"
    shown = call("GET", f"{BASE}/characters/{car['characterId']}")[1]["character"]
    assert (shown["photoPicture"]["assetId"], shown["photoPicture"]["box"]) == (a, BOX)  # the first boxed photo
    status, body = call("PUT", url, {"assetId": b})
    assert status == 200
    picture = body["character"]["photoPicture"]
    assert (picture["assetId"], picture["box"], picture["picked"]) == (b, None, True)
    item = dict(store.get(pk(), f"CHAR#{car['characterId']}") or {})
    assert (item["photoPick"], item["version"], item["refsVersion"]) == (b, 1, 1)  # an open editor stays valid
    for bad in ({"assetId": inside}, {"assetId": "01J00000000000000000000ZZZ"}, {"assetId": 3}, {}):
        status, body = call("PUT", url, bad)
        assert (status, body["error"]["message"]) == (400, "Pick an outside photo."), bad
    assert call("PUT", url, {"assetId": a, "more": 1})[0] == 400
    person = seed_character(store, name="Pip", references=[_ref("01J00000000000000000000PP1")])
    status, body = call("PUT", f"{BASE}/characters/{person['characterId']}/picture", {"assetId": "01J00000000000000000000PP1"})  # fmt: skip
    assert (status, body["error"]["message"]) == (400, "Only vehicles have a photo picture.")
    assert call("PUT", f"{BASE}/characters/01J0000000000000000000NONE/picture", {"assetId": a})[0] == 404
    # fenced on refsVersion: a photo change in between is a 409 and nothing is written
    real = core._character

    def stale(ctx: Any) -> Any:
        item = real(ctx)
        store.update(pk(), f"CHAR#{car['characterId']}", {"refsVersion": 5})
        return item

    monkeypatch.setattr(core, "_character", stale)
    assert call("PUT", url, {"assetId": a})[0] == 409
    monkeypatch.undo()
    assert dict(store.get(pk(), f"CHAR#{car['characterId']}") or {})["photoPick"] == b


def test_a_put_keeps_the_pick_and_deletes_clear_it(call: Call, store: db.Store) -> None:
    a, b = "01J00000000000000000000AAA", "01J00000000000000000000BBB"
    car = _car(store, [_ref(a, box=BOX, aspect=1.5), _ref(b, box=BOX, aspect=1.5)], photoPick=b)
    cid = car["characterId"]
    shown = call("GET", f"{BASE}/characters/{cid}")[1]["character"]
    body = {k: shown[k] for k in ("name", "description", "personality", "traits", "movementStyle", "expressions", "voice", "kind", "car")}  # fmt: skip
    status, put = call("PUT", f"{BASE}/characters/{cid}", {**body, "version": 1})
    assert status == 200, put
    assert put["character"]["photoPicture"]["assetId"] == b
    item = dict(store.get(pk(), f"CHAR#{cid}") or {})
    assert item["photoPick"] == b
    assert item["references"][1]["box"] == BOX
    # deleting another photo keeps the pick; deleting the picked one clears it, and the box goes with its reference
    assert call("DELETE", f"{BASE}/characters/{cid}/references/{a}")[0] == 200
    assert dict(store.get(pk(), f"CHAR#{cid}") or {})["photoPick"] == b
    status, body = call("DELETE", f"{BASE}/characters/{cid}/references/{b}")
    assert status == 200
    item = dict(store.get(pk(), f"CHAR#{cid}") or {})
    assert "photoPick" not in item
    assert item["references"] == []
    assert body["character"]["photoPicture"] is None
    # deleting the vehicle takes the whole item
    car2 = _car(store, [_ref(a, cid="d")], characterId="01J0000000000000000000CAR2", photoPick=a)
    assert call("DELETE", f"{BASE}/characters/{car2['characterId']}") == (204, None)
    assert store.get(pk(), f"CHAR#{car2['characterId']}") is None


def test_a_photo_picture_is_never_a_series_cover(call: Call, store: db.Store) -> None:
    a = "01J00000000000000000000AAA"
    car = _car(store, [_ref(a, box=BOX, aspect=1.5)], photoPick=a)
    assert call("GET", f"{BASE}/characters/{car['characterId']}")[1]["character"]["photoPicture"]["assetId"] == a
    pip = seed_character(store, name="Pip")
    status, body = call(
        "POST", f"{BASE}/series", {"name": "Rides", "castIds": [car["characterId"], pip["characterId"]]}
    )
    assert status == 201, body
    assert body["series"]["coverUrl"] is None
