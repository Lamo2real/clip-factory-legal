"""§83: a single new vehicle design draws its one option at ``toon`` 0, and a design task that ends tells Clips
Funded's own API at once, so a vehicle that saves itself is saved then and not on the next read."""

from __future__ import annotations

import asyncio
import copy
import json
from pathlib import Path
from typing import Any

import pytest

from lamostories_agent.tasks import design
from lamostories_agent.tasks import services as task_services
from lamostories_agent.tasks.work import run_task
from test_tasks_design_cars import a_car, a_detailed_car, answer, car_task, seed_photos, spider_detail
from test_tasks_support import PK, USER, WS, FakeModel, character_item, good_character, reply, services, task_item

PAYLOAD = {"userId": USER, "workspaceId": WS, "taskId": "T1"}


def run(svc: Any) -> str:
    return asyncio.run(run_task(svc, PAYLOAD))


@pytest.fixture
def engine_ok(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """The engine's own check passes, and keeps what it was asked to check (the option as it is drawn)."""
    seen: list[dict[str, Any]] = []

    def check(value: dict[str, Any]) -> list[str]:
        seen.append(copy.deepcopy(value))
        return []

    monkeypatch.setattr(design, "character_errors", check)
    return seen


# --- toon 0 for a single design ---------------------------------------------------------------------------------


def test_a_single_new_design_draws_option_one_at_toon_zero(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    model = FakeModel(answer(a_detailed_car("Dart")))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 1), count=1))
    assert run(svc) == "done"
    option = db.get(PK, "TASK#T1")["result"]["character"]
    assert option["car"]["detail"]["toon"] == 0
    assert option["car"]["detail"]["profile"] == spider_detail()["profile"]  # only the cartoon level changes
    assert engine_ok[0]["car"]["detail"]["toon"] == 0  # the engine checks the look that is drawn
    assert "option 1 `toon` 30" in model.texts(0)  # the brief stays word for word


def test_a_single_design_without_toon_gets_one(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    detail = spider_detail()
    del detail["toon"]
    model = FakeModel(answer(a_detailed_car("Dart", detail=detail)))
    svc, db, _ = services(tmp_path, model)
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a grey sports car"}))
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"]["character"]["car"]["detail"]["toon"] == 0


@pytest.mark.parametrize(
    "extra",
    [
        {"count": 3},  # three to pick from: 30, 60, 0 as before
        {"count": 1, "avoid": [{"name": "Dash"}]},  # Make more
    ],
)
def test_several_options_or_make_more_keep_the_usual_toon(
    tmp_path: Path, engine_ok: list[dict[str, Any]], extra: dict[str, Any]
) -> None:
    options = [a_detailed_car(n) for n in ("Dart", "Dash", "Dot")][: int(extra["count"])]
    model = FakeModel(answer(*options))
    svc, db, s3 = services(tmp_path, model)
    db.seed(car_task(seed_photos(db, s3, 1), **extra))
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"]["character"]["car"]["detail"]["toon"] == 30


def test_a_redesign_keeps_the_usual_toon(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    saved = character_item("C1", "Dart", kind="car", car=a_detailed_car("Dart")["car"], description="A grey car.")
    model = FakeModel(answer(a_detailed_car("Dart")))
    svc, db, s3 = services(tmp_path, model)
    db.seed(saved)
    db.seed(car_task(seed_photos(db, s3, 1), count=1, characterId="C1"))
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["result"]["character"]["car"]["detail"]["toon"] == 30


def test_a_plain_look_or_a_boat_gets_no_toon(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    car: dict[str, Any] = {"body": "hatchback"}
    design._most_real(car)
    assert car == {"body": "hatchback"}  # no detail: nothing to set
    boat: dict[str, Any] = {"body": "boat", "detail": {"v": 1}}
    design._most_real(boat)
    assert boat == {"body": "boat", "detail": {"v": 1}}  # no outline, so no cartoon level
    model = FakeModel(answer(a_car("Rosso")))
    svc, db, _ = services(tmp_path, model)
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a red car"}))
    assert run(svc) == "done"
    assert "detail" not in db.get(PK, "TASK#T1")["result"]["character"]["car"]


# --- telling the API that a design ended ------------------------------------------------------------------------


def test_a_done_design_tells_the_api_once_with_its_ids(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    told: list[dict[str, Any]] = []
    model = FakeModel(answer(a_car("Rosso")))
    svc, db, s3 = services(tmp_path, model)
    svc.tell_api = told.append
    db.seed(car_task(seed_photos(db, s3, 1), count=1))
    assert run(svc) == "done"
    assert told == [{"settleDesign": {"userId": USER, "workspaceId": WS, "taskId": "T1"}}]
    assert db.get(PK, "TASK#T1")["status"] == "done"  # written before the API hears of it


def test_a_failed_design_or_another_kind_tells_nothing(tmp_path: Path) -> None:
    told: list[dict[str, Any]] = []
    svc, db, _ = services(tmp_path, FakeModel(answer(problem="no car here")))
    svc.tell_api = told.append
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a red car"}))
    assert run(svc) == "failed"
    svc2, db2, _ = services(tmp_path, FakeModel(reply(data=good_character())))
    svc2.tell_api = told.append
    db2.seed(task_item("T1", "brainstorm", input={"topic": "space", "count": 1}))
    run(svc2)
    assert told == []


def test_a_failing_tell_never_changes_the_task(tmp_path: Path, engine_ok: list[dict[str, Any]]) -> None:
    def broken(_event: dict[str, Any]) -> None:
        raise RuntimeError("throttled")

    svc, db, _ = services(tmp_path, FakeModel(answer(a_car("Rosso"))))
    svc.tell_api = broken
    db.seed(task_item("T1", "character_design", input={"kind": "car", "count": 1, "description": "a red car"}))
    assert run(svc) == "done"
    assert db.get(PK, "TASK#T1")["status"] == "done"


def test_the_teller_invokes_the_stories_api_asynchronously(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[dict[str, Any]] = []

    class FakeLambda:
        def invoke(self, **kw: Any) -> dict[str, Any]:
            calls.append(kw)
            return {"StatusCode": 202}

    made: list[str] = []

    def client(name: str, **_kw: Any) -> FakeLambda:
        made.append(name)
        return FakeLambda()

    import boto3

    monkeypatch.setattr(boto3, "client", client)
    assert task_services._api_teller("", "eu-north-1", None) is None  # not set: the next read saves it
    tell = task_services._api_teller("cf-test-stories-api", "eu-north-1", None)
    assert tell is not None
    tell({"settleDesign": {"taskId": "T1"}})
    tell({"settleDesign": {"taskId": "T2"}})
    assert made == ["lambda"]  # one client, made on the first call
    assert calls[0]["FunctionName"] == "cf-test-stories-api" and calls[0]["InvocationType"] == "Event"
    assert json.loads(calls[1]["Payload"]) == {"settleDesign": {"taskId": "T2"}}
