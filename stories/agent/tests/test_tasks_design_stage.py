"""A design job's stage (docs/CONTRACTS.md §66, §67): ``looking`` before the photos (only with photos), ``drawing``
right before the model call, ``checking`` once an answer is in (and through a repair round); each write best effort."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest

from lamostories_agent.tasks import design
from lamostories_agent.tasks.characters import strip_brands
from lamostories_agent.tasks.fence import Fence
from lamostories_agent.tasks.work import run_task
from test_tasks_design_cars import a_car, answer, car_task, seed_photos
from test_tasks_support import PK, USER, WS, FakeDynamo, FakeModel, good_character, reply, services, task_item

PAYLOAD = {"userId": USER, "workspaceId": WS, "taskId": "T1"}


def run(svc: Any) -> str:
    return asyncio.run(run_task(svc, PAYLOAD))


def watch(db: FakeDynamo) -> list[str]:
    """Every stage the task carried, in the order it was written."""
    seen: list[str] = []

    def on_write(op: str, pk: str, sk: str) -> None:
        stage = (db.items.get((pk, sk)) or {}).get("stage")
        if sk == "TASK#T1" and stage and (not seen or seen[-1] != stage):
            seen.append(stage)

    db.on_write = on_write
    return seen


def seed_photo(db: FakeDynamo, s3: Any) -> str:
    return seed_photos(db, s3, 1)[0]


def test_a_person_from_words_only_draws(tmp_path: Path) -> None:
    svc, db, _ = services(tmp_path, FakeModel(reply(data=good_character())))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"description": "a nervous driver"}))
    assert run(svc) == "done"
    assert stages == ["drawing", "checking"]  # no photos: never "looking"


def test_a_person_from_a_photo_looks_then_draws(tmp_path: Path) -> None:
    seen_at_call: list[str | None] = []

    def answer_and_note(call: dict[str, Any]) -> Any:
        seen_at_call.append((db.get(PK, "TASK#T1") or {}).get("stage"))
        return reply(data=good_character())

    svc, db, s3 = services(tmp_path, FakeModel(answer_and_note))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"referenceAssetId": seed_photo(db, s3)}))
    assert run(svc) == "done"
    assert stages == ["looking", "drawing", "checking"]
    assert seen_at_call == ["drawing"]  # written before the model is asked


def test_a_repair_round_is_checking(tmp_path: Path) -> None:
    bad = good_character()
    bad["movementStyle"] = "moonwalk"
    svc, db, _ = services(tmp_path, FakeModel(reply(data=bad), reply(data=good_character())))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"description": "x"}))
    assert run(svc) == "done"
    assert stages == ["drawing", "checking"]


def test_a_car_from_photos_looks_draws_and_checks(tmp_path: Path) -> None:
    model = FakeModel(
        answer(a_car("Rosso"), a_car("Ruby"), a_car("Ruby")),  # the second Ruby repeats the first: asked again
        answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket")),
    )
    svc, db, s3 = services(tmp_path, model)
    stages = watch(db)
    db.seed(car_task(seed_photos(db, s3, 2)))
    assert run(svc) == "done"
    assert stages == ["looking", "drawing", "checking"]


def test_a_car_answered_first_time_is_checking_once_the_answer_is_in(tmp_path: Path) -> None:
    """§67: the drawing is done when the answer arrives, so a clean answer says ``checking`` too (with 85), never
    "Drawing" up to 97; the stage is written with the answer, not before it."""
    seen_at_call: list[str | None] = []

    def answer_and_note(call: dict[str, Any]) -> Any:
        seen_at_call.append((db.get(PK, "TASK#T1") or {}).get("stage"))
        return answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket"))

    svc, db, _ = services(tmp_path, FakeModel(answer_and_note))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 3, "description": "a red car"}))
    assert run(svc) == "done"
    assert stages == ["drawing", "checking"]
    assert seen_at_call == ["drawing"]
    task = db.get(PK, "TASK#T1")
    assert task is not None and task["progress"] == 97 and task["stage"] == "checking"


def test_a_stage_write_that_fails_never_fails_the_task(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    real = Fence.try_write

    def flaky(self: Fence, fields: dict[str, Any], remove: Any = ()) -> bool:
        if "stage" in fields:
            raise RuntimeError("throttled")
        return real(self, fields, remove)

    monkeypatch.setattr(Fence, "try_write", flaky)
    svc, db, s3 = services(tmp_path, FakeModel(reply(data=good_character())))
    db.seed(task_item("T1", "character_design", input={"referenceAssetId": seed_photo(db, s3)}))
    assert run(svc) == "done"
    task = db.get(PK, "TASK#T1")
    assert task is not None and "stage" not in task and task["result"]["character"]["name"] == "Pip"


def test_a_stopped_task_is_not_written_again(tmp_path: Path) -> None:
    """A stage write refused by the fence (the owner pressed Cancel) ends the run without a result."""

    def stop_then_answer(call: dict[str, Any]) -> Any:
        item = db.items[(PK, "TASK#T1")]
        item["status"] = "failed"
        item["error"] = "Stopped. Tap Try again."
        return answer(a_car("Rosso"), a_car("Ruby"), a_car("Ruby"))  # a repair round would write "checking"

    svc, db, _ = services(tmp_path, FakeModel(stop_then_answer, answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket"))))
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 3, "description": "a red car"}))
    run(svc)
    task = db.get(PK, "TASK#T1")
    assert task is not None and task["status"] == "failed" and task["error"] == "Stopped. Tap Try again."
    assert task.get("stage") == "drawing" and task["result"] is None


# --- the percent (2026-12-04): real milestones that only go up -------------------------------------------------


def watch_progress(db: FakeDynamo) -> list[int]:
    """Every percent the task carried, in the order it was written."""
    seen: list[int] = []

    def on_write(op: str, pk: str, sk: str) -> None:
        value = (db.items.get((pk, sk)) or {}).get("progress")
        if sk == "TASK#T1" and value is not None and (not seen or seen[-1] != value):
            seen.append(int(value))

    db.on_write = on_write
    return seen


def test_a_car_from_two_photos_answered_first_time_counts_up_by_its_milestones(tmp_path: Path) -> None:
    seen_at_call: list[Any] = []

    def answer_and_note(call: dict[str, Any]) -> Any:
        task = db.get(PK, "TASK#T1") or {}
        seen_at_call.append((task.get("stage"), task.get("progress")))
        return answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket"))

    svc, db, s3 = services(tmp_path, FakeModel(answer_and_note))
    progress = watch_progress(db)
    db.seed(car_task(seed_photos(db, s3, 2)))
    assert run(svc) == "done"
    # start, looking, photo 1 and 2 of 2, asked, the answer, options 1..3 of 3 (below the repair mark: a first
    # answer may still go back), taken
    assert progress == [2, 5, 15, 25, 30, 85, 86, 87, 97]
    assert seen_at_call == [("drawing", 30)]  # written before the model is asked
    task = db.get(PK, "TASK#T1")
    assert task is not None and task["status"] == "done" and isinstance(task["stageAt"], str)


def test_a_repair_round_never_moves_the_percent_down(tmp_path: Path) -> None:
    model = FakeModel(
        answer(a_car("Rosso"), a_car("Ruby"), a_car("Ruby")),  # the second Ruby repeats the first: asked again
        answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket")),
    )
    svc, db, s3 = services(tmp_path, model)
    progress = watch_progress(db)
    stages = watch_stages_too(db)
    db.seed(car_task(seed_photos(db, s3, 1)))
    assert run(svc) == "done"
    assert progress == sorted(set(progress))  # strictly up
    assert progress[:4] == [2, 5, 25, 30] and 85 in progress and 88 in progress and 92 in progress
    assert progress[-1] == 97 and all(p < 88 for p in progress[: progress.index(88)])
    assert stages == ["looking", "drawing", "checking"]


def watch_stages_too(db: FakeDynamo) -> list[str]:
    """Chains a stage watcher after the percent watcher already on ``db``."""
    before = db.on_write
    assert before is not None
    seen: list[str] = []

    def on_write(op: str, pk: str, sk: str) -> None:
        before(op, pk, sk)
        stage = (db.items.get((pk, sk)) or {}).get("stage")
        if sk == "TASK#T1" and stage and (not seen or seen[-1] != stage):
            seen.append(stage)

    db.on_write = on_write
    return seen


def test_a_person_from_words_counts_up_too(tmp_path: Path) -> None:
    svc, db, _ = services(tmp_path, FakeModel(reply(data=good_character())))
    progress = watch_progress(db)
    db.seed(task_item("T1", "character_design", input={"description": "a nervous driver"}))
    assert run(svc) == "done"
    assert progress == [2, 30, 85, 97]
    assert db.get(PK, "TASK#T1")["result"]["character"]["name"] == "Pip"  # type: ignore[index]


def test_a_percent_write_that_fails_never_fails_the_task(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    real = Fence.try_write

    def flaky(self: Fence, fields: dict[str, Any], remove: Any = ()) -> bool:
        if "progress" in fields:
            raise RuntimeError("throttled")
        return real(self, fields, remove)

    monkeypatch.setattr(Fence, "try_write", flaky)
    svc, db, s3 = services(tmp_path, FakeModel(answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket"))))
    db.seed(car_task(seed_photos(db, s3, 2)))
    assert run(svc) == "done"
    task = db.get(PK, "TASK#T1")
    assert task is not None and "progress" not in task and len(task["result"]["characters"]) == 3


def test_photos_only_ask_for_likeness_and_a_name_after_the_photos(tmp_path: Path) -> None:
    model = FakeModel(answer(a_car("Rosso")))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 2), count=1))
    assert run(svc) == "done"
    said = [b["text"] for b in model.calls[0]["messages"][0]["content"] if "text" in b]
    last_photo = max(i for i, t in enumerate(said) if t.startswith("Photo "))
    assert said[last_photo + 1] == design.LIKENESS_BRIEF and said[last_photo + 2] == design.NAME_IT
    assert said[last_photo + 3] == design.PICTURE_BRIEF  # §68: the photo picture's line comes last, before DATA
    assert said[last_photo + 4].startswith("DATA as JSON:")
    assert "never call it realistic" in design.LIKENESS_BRIEF  # honest: the rig is a drawing, not a photo
    assert strip_brands(design.LIKENESS_BRIEF + design.NAME_IT)[1] == []


def test_words_or_no_photos_send_no_name_line(tmp_path: Path) -> None:
    model = FakeModel(answer(a_car("Rosso")))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 1), count=1, description="a red hatchback"))
    assert run(svc) == "done"
    said = [b["text"] for b in model.calls[0]["messages"][0]["content"] if "text" in b]
    assert design.LIKENESS_BRIEF in said and design.NAME_IT not in said
    model2 = FakeModel(answer(a_car("Rosso")))
    svc2, db2, _ = services(tmp_path, model2)
    db2.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a red car"}))
    assert run(svc2) == "done"
    said2 = [b["text"] for b in model2.calls[0]["messages"][0]["content"] if "text" in b]
    assert design.LIKENESS_BRIEF not in said2 and design.NAME_IT not in said2
