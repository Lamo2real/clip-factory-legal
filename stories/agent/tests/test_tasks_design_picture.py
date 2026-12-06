"""A vehicle's photo picture (docs/CONTRACTS.md §68, the free photo version): the same design call returns a loose
box round the whole vehicle on each outside photo and the photo that shows it best. Code clamps, drops, pads and maps
the boxes to asset ids; a bad picture never costs a repair round; and nothing of it ever reaches a story's cast."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest

from lamostories_agent import writer
from lamostories_agent.images import jpeg_orientation, jpeg_size
from lamostories_agent.jsonschema import check
from lamostories_agent.tasks import design
from lamostories_agent.tasks.work import run_task
from test_cast_roles_vehicles import job_with
from test_series_context import CAR
from test_tasks_design_cars import a_car, car_task, seed_photos
from test_tasks_support import PK, USER, WS, FakeModel, reply, services, task_item

PAYLOAD = {"userId": USER, "workspaceId": WS, "taskId": "T1"}


def jpeg(width: int, height: int) -> bytes:
    """A JPEG header that says its size (an APP0 segment, then a baseline frame header), as ``picture`` makes."""
    app0 = b"\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
    sof = b"\xff\xc0\x00\x11\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x03" + b"\x00" * 9
    return b"\xff\xd8" + app0 + sof + b"\xff\xd9"


class ShapedImages:
    """The picture helper, giving each photo in turn the size in ``sizes``."""

    def __init__(self, *sizes: tuple[int, int]) -> None:
        self.sizes = list(sizes)
        self.n = 0

    def __call__(self, path: Path, long_edge: int | None = None) -> bytes:
        w, h = self.sizes[self.n % len(self.sizes)]
        self.n += 1
        return jpeg(w, h)


def run(svc: Any) -> str:
    return asyncio.run(run_task(svc, PAYLOAD))


def sided(asset_ids: list[str], sides: list[str], **extra: Any) -> dict[str, Any]:
    item = car_task(asset_ids, count=1, **extra)
    for ref, side in zip(item["input"]["references"], sides, strict=True):
        ref["side"] = side
    return item


def answer_with(picture: Any, study: Any = None) -> Any:
    data: dict[str, Any] = {"variants": [a_car("Rosso")], "problem": None, "picture": picture}
    if study is not None:
        data["study"] = study
    return reply(data=data)


def texts(model: FakeModel) -> list[str]:
    return [b["text"] for b in model.calls[0]["messages"][0]["content"] if "text" in b]


def test_jpeg_size_reads_the_frame_header() -> None:
    assert jpeg_size(jpeg(1568, 1176)) == (1568, 1176)
    assert jpeg_size(b"\xff\xd8jpeg:1") is None and jpeg_size(b"png") is None and jpeg_size(b"") is None


def test_boxes_are_clamped_padded_dropped_and_mapped_to_asset_ids(tmp_path: Path) -> None:
    picture = {
        "best": 2,  # an inside photo: not a picture
        "boxes": [
            {"n": 1, "x": 0.1, "y": 0.2, "w": 0.6, "h": 0.5},
            {"n": 2, "x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8},  # inside: dropped
            {"n": 3, "x": 0.9, "y": 0.1, "w": 0.5, "h": 0.8},  # clamped to 0.1 wide: too small, dropped
            {"n": 3, "x": -0.2, "y": -0.1, "w": 1.5, "h": 1.4},  # clamped to the whole photo
            {"n": 9, "x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5},  # no such photo
            {"n": True, "x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5},
        ],
    }
    study = {"photos": [{"n": 1, "shows": "front"}, {"n": 3, "shows": "rear_34"}], "best_side": None, "notes": []}
    model = FakeModel(answer_with(picture, study))
    svc, db, s3 = services(tmp_path, model, images=ShapedImages((1568, 1176), (1176, 1568), (1280, 720)))
    ids = seed_photos(db, s3, 3)
    db.seed(sided(ids, ["outside", "inside", "outside"]))
    assert run(svc) == "done"
    assert len(model.calls) == 1  # no repair round
    got = db.get(PK, "TASK#T1")["result"]["picture"]
    assert got["best"] == "P2"  # the study's first side or three-quarter outside photo
    assert set(got["boxes"]) == {"P0", "P2"}
    # 7% of the box's own size on each side: 0.6 wide grows 0.042 a side, 0.5 high grows 0.035 a side
    assert got["boxes"]["P0"] == {"x": 0.058, "y": 0.165, "w": 0.684, "h": 0.57, "aspect": round(1568 / 1176, 4)}
    assert got["boxes"]["P2"] == {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0, "aspect": round(1280 / 720, 4)}
    schema = model.calls[0]["schema"]
    assert "picture" in schema["properties"] and "picture" not in schema["required"]  # optional extra
    assert "required" not in schema["properties"]["picture"]
    said = texts(model)
    assert design.PICTURE_BRIEF in said and said[said.index(design.PICTURE_BRIEF) + 1].startswith("DATA as JSON:")


def test_a_good_best_is_kept() -> None:
    picture = {"best": 3, "boxes": [{"n": 1, "x": 0.1, "y": 0.1, "w": 0.5, "h": 0.5}]}
    study = {"photos": [{"n": 1, "shows": "side"}], "best_side": 1, "notes": []}
    got = design.read_picture(picture, ["A", "B", "C"], None, [1.5, 1.5, 1.5], study)
    assert got is not None and got["best"] == "C" and list(got["boxes"]) == ["A"]


def test_best_falls_back_to_the_first_outside_photo_with_a_box() -> None:
    picture = {"best": None, "boxes": [{"n": 3, "x": 0.2, "y": 0.2, "w": 0.5, "h": 0.5}]}
    study = {"photos": [{"n": 1, "shows": "front"}, {"n": 2, "shows": "side"}], "best_side": 2, "notes": []}
    got = design.read_picture(picture, ["A", "B", "C"], ["outside", "inside", "outside"], [1.0, 1.0, None], study)
    assert got is not None and got["best"] == "C" and got["boxes"]["C"]["aspect"] is None
    # with no box and no side or three-quarter view in the study, nothing is left
    assert design.read_picture({"best": 7, "boxes": []}, ["A"], None, [1.0], {"photos": []}) is None


@pytest.mark.parametrize(
    "bad",
    [
        None,
        "a picture",
        [1, 2],
        {"best": "one", "boxes": "all"},
        {"best": 1.5, "boxes": [None, "x", {"n": 1}, {"n": 1, "x": "a", "y": 0, "w": 1, "h": 1}]},
        {"boxes": [{"n": 1, "x": float("nan"), "y": 0, "w": 1, "h": 1}, {"n": 1, "x": 0, "y": 0, "w": 0.05, "h": 1}]},
    ],
)
def test_a_malformed_picture_never_causes_a_repair(tmp_path: Path, bad: Any) -> None:
    model = FakeModel(answer_with(bad))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 2), count=1))
    assert run(svc) == "done"
    assert len(model.calls) == 1
    result = db.get(PK, "TASK#T1")["result"]
    assert result["character"]["name"] == "Rosso" and "picture" not in result
    # the model client checks every answer against this schema and asks again when it does not fit (models.py):
    # a bad picture must pass that check too, or it would cost a whole second call and could fail the design
    data = {"variants": [a_car("Rosso")], "problem": None, "picture": bad}
    assert not [p for p in check(model.calls[0]["schema"], data) if "picture" in p]


@pytest.mark.parametrize(
    "bad",
    [
        None,
        "a picture",
        {"best": "2", "boxes": [{"n": 1, "x": 0, "y": 0, "w": 1}]},
        {"best": 1.5, "boxes": [None, "x", 3, {"n": "1", "x": "a", "y": None, "w": 1, "h": 1, "extra": True}]},
        {"boxes": {"n": 1}, "extra": 1},
    ],
)
def test_the_client_schema_check_never_rejects_a_bad_picture(tmp_path: Path, bad: Any) -> None:
    model = FakeModel(answer_with(None))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 2), count=1))
    assert run(svc) == "done"
    schema = model.calls[0]["schema"]
    car = a_car("Rosso")
    assert not [p for p in check(schema, {"variants": [car], "problem": None, "picture": bad}) if "picture" in p]
    assert not [p for p in check(schema, {"variants": [car], "problem": None}) if "picture" in p]  # left out


def exif_jpeg(orientation: int, byte_order: bytes = b"MM") -> bytes:
    """A JPEG start with an APP1 Exif segment whose IFD0 holds one Orientation entry."""
    big = byte_order == b"MM"

    def u16(v: int) -> bytes:
        return v.to_bytes(2, "big" if big else "little")

    def u32(v: int) -> bytes:
        return v.to_bytes(4, "big" if big else "little")

    entry = u16(0x0112) + u16(3) + u32(1) + u16(orientation) + b"\x00\x00"
    tiff = byte_order + u16(42) + u32(8) + u16(1) + entry + u32(0)
    body = b"Exif\x00\x00" + tiff
    return b"\xff\xd8\xff\xe1" + (len(body) + 2).to_bytes(2, "big") + body + jpeg(4032, 3024)[2:]


def test_jpeg_orientation_reads_the_exif_tag() -> None:
    assert jpeg_orientation(exif_jpeg(3)) == 3 and jpeg_orientation(exif_jpeg(6, b"II")) == 6
    assert jpeg_orientation(exif_jpeg(1)) == 1
    assert jpeg_orientation(jpeg(10, 10)) is None and jpeg_orientation(b"png") is None and jpeg_orientation(b"") is None
    assert jpeg_orientation(b"\xff\xd8\xff\xe1\x00\x08Exif\x00\x00") is None  # cut short


def test_a_turned_photo_gets_no_box_so_the_web_shows_it_whole(tmp_path: Path) -> None:
    """Orientation 3 (a phone held the other way round) keeps the shape, so the web's shape check cannot catch it: the
    model boxed the upside-down pixels, so the box is left out and the photo is shown whole."""
    box = {"x": 0.35, "y": 0.1, "w": 0.6, "h": 0.5}
    picture = {"best": 1, "boxes": [{"n": 1, **box}, {"n": 2, **box}]}
    model = FakeModel(answer_with(picture))
    svc, db, s3 = services(tmp_path, model, images=ShapedImages((1568, 1176)))
    ids = seed_photos(db, s3, 2)
    s3.objects[f"ws/{USER}/{WS}/design/P0.jpg"] = exif_jpeg(3)
    s3.objects[f"ws/{USER}/{WS}/design/P1.jpg"] = exif_jpeg(1)
    db.seed(car_task(ids, count=1))
    assert run(svc) == "done" and len(model.calls) == 1
    got = db.get(PK, "TASK#T1")["result"]["picture"]
    assert got["best"] == "P0" and set(got["boxes"]) == {"P1"}


def test_only_inside_photos_or_none_ask_for_no_picture(tmp_path: Path) -> None:
    model = FakeModel(answer_with({"best": 1, "boxes": [{"n": 1, "x": 0, "y": 0, "w": 1, "h": 1}]}))
    svc, db, s3 = services(tmp_path, model)
    db.seed(sided(seed_photos(db, s3, 1), ["inside"], description="a red hatchback"))
    assert run(svc) == "done"
    assert "picture" not in model.calls[0]["schema"]["properties"] and design.PICTURE_BRIEF not in texts(model)
    assert "picture" not in db.get(PK, "TASK#T1")["result"]
    model2 = FakeModel(reply(data={"variants": [a_car("Rosso")], "problem": None}))
    svc2, db2, _ = services(tmp_path, model2)
    db2.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a red car"}))
    assert run(svc2) == "done"
    assert "picture" not in model2.calls[0]["schema"]["properties"] and design.PICTURE_BRIEF not in texts(model2)
    assert "picture" not in db2.get(PK, "TASK#T1")["result"]


def test_the_picture_is_never_in_a_storys_cast(tmp_path: Path) -> None:
    ref = {"assetId": "R1", "key": "k", "side": "outside", "box": {"x": 0, "y": 0, "w": 1, "h": 1}, "aspect": 1.5}
    chars = {
        "V1": {
            "name": "Rosso",
            "kind": "car",
            "car": dict(CAR),
            "movementStyle": "zippy",
            "photoPick": "R1",
            "photoPicture": {"assetId": "R1", "url": "https://x", "box": ref["box"], "aspect": 1.5, "picked": True},
            "picture": {"best": "R1", "boxes": {"R1": ref["box"]}},
            "references": [ref],
        },
    }
    job = job_with({"characterIds": ["V1"]}, chars, tmp_path)
    cast, cars = job._cast_now()
    said = json.dumps([cast, cars, writer.cast_brief(cast, chars, cars)])
    for word in ("photoPick", "photoPicture", "picture", "references", "box", "aspect", "R1"):
        assert word not in said, word
