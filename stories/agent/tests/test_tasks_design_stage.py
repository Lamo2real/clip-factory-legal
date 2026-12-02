"""A design job's stage (docs/CONTRACTS.md §65): ``looking`` before the photos (only with photos), ``drawing`` right
before the model call, ``checking`` when an answer goes back for a repair round; each write best effort."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest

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
    assert stages == ["drawing"]  # no photos: never "looking"


def test_a_person_from_a_photo_looks_then_draws(tmp_path: Path) -> None:
    seen_at_call: list[str | None] = []

    def answer_and_note(call: dict[str, Any]) -> Any:
        seen_at_call.append((db.get(PK, "TASK#T1") or {}).get("stage"))
        return reply(data=good_character())

    svc, db, s3 = services(tmp_path, FakeModel(answer_and_note))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"referenceAssetId": seed_photo(db, s3)}))
    assert run(svc) == "done"
    assert stages == ["looking", "drawing"]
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


def test_a_car_answered_first_time_never_checks(tmp_path: Path) -> None:
    svc, db, _ = services(tmp_path, FakeModel(answer(a_car("Rosso"), a_car("Ruby"), a_car("Rocket"))))
    stages = watch(db)
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 3, "description": "a red car"}))
    assert run(svc) == "done"
    assert stages == ["drawing"]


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
