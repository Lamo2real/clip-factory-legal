"""Vehicle drafts: a vehicle being designed with AI keeps running when the owner leaves the screen.

A draft owns one ``character_design`` task and mirrors it (designing -> ready or failed), settled on every read. Only
one task per draft, at most 3 designing and 20 drafts per workspace, another owner's draft is a 404 and an unknown key
is a 400. Offline: the repo's fakes.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.workspaces import types as ws
from conftest import OTHER, USER, Call, Clock
from fakes import FakeAgentCore, FakeS3
from ws_support import BASE, caller, install, pk, prefix, seed_item, seed_workspace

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


def _photo(call: Call, s3_client: FakeS3) -> str:
    status, up = call(
        "POST",
        f"{BASE}/characters/design/uploads",
        {"filename": "car.jpg", "contentType": "image/jpeg", "size": 2048},
    )
    assert status == 200
    s3_client.objects[f"{prefix()}design/{up['assetId']}.jpg"] = b"jpeg"
    return str(up["assetId"])


def _make(call: Call, **extra: Any) -> dict[str, Any]:
    status, draft = call("POST", URL, {"design": {"description": "a red hatchback"}, **extra})
    assert status == 201, draft
    return draft  # type: ignore[no-any-return]


def _task(store: db.Store, draft: dict[str, Any]) -> dict[str, Any]:
    task = store.get(pk(), f"TASK#{draft['taskId']}")
    assert task is not None
    return dict(task)


def _finish(store: db.Store, draft: dict[str, Any], **fields: Any) -> None:
    store.update(pk(), f"TASK#{draft['taskId']}", {"status": "done", "model": "fable-5-2", "effort": "high", **fields})


def _car(name: str = "Rosso") -> dict[str, Any]:
    return {"kind": "car", "name": name, "car": CAR}


def test_a_draft_designs_then_is_ready(
    call: Call, store: db.Store, s3_client: FakeS3, agentcore: FakeAgentCore
) -> None:
    photo = _photo(call, s3_client)
    draft = _make(call, name="My car")
    assert set(draft) == {
        "draftId", "workspaceId", "name", "vehicle", "kind", "characterId", "stage", "words", "photos", "status",
        "taskId", "model", "effort", "message", "options", "startedAt", "finishedAt", "version", "createdAt",
        "updatedAt", "progress", "stageAt", "autoSave", "savedCharacterId", "saveProblem", "photoPicture",
    }  # fmt: skip
    assert (draft["kind"], draft["characterId"], draft["stage"]) == ("car", None, "waiting")
    assert (draft["progress"], draft["stageAt"], draft["autoSave"], draft["savedCharacterId"]) == (
        None,
        None,
        False,
        None,
    )
    assert (draft["status"], draft["name"], draft["vehicle"], draft["words"]) == (
        "designing",
        "My car",
        "car",
        "a red hatchback",
    )
    assert (draft["options"], draft["message"], draft["finishedAt"], draft["photos"]) == ([], None, None, [])
    task = _task(store, draft)
    assert (task["kind"], task["status"], task["input"]["kind"]) == ("character_design", "queued", "car")
    assert len(agentcore.calls) == 1
    stored = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert stored is not None
    assert (stored["type"], stored["userId"], stored["more"], stored["named"]) == (
        ws.TYPE_VEHICLE_DRAFT,
        USER,
        False,
        True,
    )
    assert "named" not in draft  # stored only, never shown
    # still going: a read changes nothing
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["status"] == "designing"
    _finish(store, draft, result={"characters": [_car("A"), _car("B"), {"kind": "person", "name": "Not a car"}]})
    status, got = call("GET", f"{URL}/{draft['draftId']}")
    assert status == 200
    assert (got["status"], [o["name"] for o in got["options"]], got["model"], got["effort"]) == (
        "ready",
        ["My car", "My car"],  # §45.53: the name given before Design it is every vehicle's name
        "fable-5-2",
        "high",
    )
    assert got["finishedAt"]
    assert (got["version"], got["name"], got["stage"], got["progress"], got["stageAt"]) == (
        2,
        "My car",
        None,
        100,
        None,
    )
    assert call("GET", URL) == (200, {"items": [got]})
    # nothing was saved as a character by itself
    assert store.query_all(pk(), "CHAR#") == []
    # with photos
    p = _photo(call, s3_client)
    status, with_photo = call(
        "POST", URL, {"design": {"referenceAssetIds": [p], "referenceSides": ["inside"], "vehicle": "truck"}}
    )
    assert status == 201
    assert [(x["assetId"], x["side"]) for x in with_photo["photos"]] == [(p, "inside")]
    assert with_photo["photos"][0]["url"]
    assert with_photo["vehicle"] == "truck"
    assert photo != p


def test_a_single_result_and_a_nameless_draft(call: Call, store: db.Store) -> None:
    draft = _make(call)
    _finish(store, draft, result={"character": _car("Bolt")})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["name"]) == ("ready", "Bolt")
    # a nameless draft keeps each vehicle's own name (only the draft takes the first one's)
    two = _make(call)
    _finish(store, two, result={"characters": [_car("Bolt"), _car("Zap")]})
    got = call("GET", f"{URL}/{two['draftId']}")[1]
    assert (got["name"], [o["name"] for o in got["options"]]) == ("Bolt", ["Bolt", "Zap"])
    # a long name is cut to a vehicle's 30 letters on the vehicles, and kept whole on the draft
    long = _make(call, name="A" * 40)
    _finish(store, long, result={"character": _car("Bolt")})
    got = call("GET", f"{URL}/{long['draftId']}")[1]
    assert (got["name"], got["options"][0]["name"]) == ("A" * 40, "A" * 30)


def test_a_failed_task_fails_the_draft_and_an_empty_answer_too(call: Call, store: db.Store) -> None:
    one = _make(call)
    store.update(pk(), f"TASK#{one['taskId']}", {"status": "failed", "error": "No model today."})
    got = call("GET", f"{URL}/{one['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "No model today.")
    two = _make(call)
    _finish(store, two, result={"characters": []})
    got = call("GET", f"{URL}/{two['draftId']}")[1]
    assert got["status"] == "failed"
    assert got["message"] == "The helper made no vehicle. Tap Try again."
    # §66: a person's empty answer (only cars came back) says so in its own words
    three = _make(call, design={"description": "a kind old baker", "kind": "person"})
    _finish(store, three, result={"characters": [_car()]})
    got = call("GET", f"{URL}/{three['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "The helper made no character. Tap Try again.")


def test_a_task_with_no_heartbeat_fails_the_draft(call: Call, store: db.Store, clock: Clock) -> None:
    draft = _make(call)
    clock.now += timedelta(minutes=4)
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "The helper stopped. Tap Try again.")
    assert _task(store, draft)["status"] == "failed"


def test_a_missing_task_and_a_too_long_run_fail_the_draft(call: Call, store: db.Store, clock: Clock) -> None:
    draft = _make(call)
    store.delete(pk(), f"TASK#{draft['taskId']}")
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["status"] == "designing"  # a moment's grace
    clock.now += timedelta(minutes=2)
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "The helper stopped. Tap Try again.")
    # a task that keeps its heartbeat for 15 minutes is still too long
    slow = _make(call)
    for _ in range(4):
        clock.now += timedelta(minutes=4)
        store.update(pk(), f"TASK#{slow['taskId']}", {"status": "running", "heartbeatAt": clock.now.isoformat()})
    got = call("GET", f"{URL}/{slow['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "It took too long. Tap Try again.")


def test_a_too_long_run_also_ends_its_task(call: Call, store: db.Store, clock: Clock, agentcore: FakeAgentCore) -> None:
    """Past the draft's 15 minutes the task still heartbeating is fenced and its session stopped: it costs nothing
    more, and a late answer cannot write (it found the draft already failed and used model money for nothing)."""
    slow = _make(call)
    session = _task(store, slow)["sessionId"]
    for _ in range(4):
        clock.now += timedelta(minutes=4)
        store.update(pk(), f"TASK#{slow['taskId']}", {"status": "running", "heartbeatAt": clock.now.isoformat()})
    got = call("GET", f"{URL}/{slow['draftId']}")[1]
    assert (got["status"], got["message"]) == ("failed", "It took too long. Tap Try again.")
    task = _task(store, slow)
    assert (task["status"], task["error"]) == ("failed", "It took too long. Tap Try again.")
    assert task["sessionId"] != session
    assert session in agentcore.stopped
    # a second read changes nothing more
    assert call("GET", f"{URL}/{slow['draftId']}")[1]["status"] == "failed"
    assert agentcore.stopped.count(session) == 1


def test_the_agent_switched_off_or_refusing_to_start(call: Call, store: db.Store, agentcore: FakeAgentCore) -> None:
    agentcore.fail = True
    status, draft = call("POST", URL, {"design": {"description": "x"}})
    assert status == 201
    assert (draft["status"], draft["message"]) == ("failed", "The helper did not start. Tap Try again.")
    seed_item(store, "AGENT#character", "ws_agent", agentId="character", name="Character agent", active=False)
    agentcore.fail = False
    status, body = call("POST", URL, {"design": {"description": "x"}})
    assert status == 409
    assert "switched off" in body["error"]["message"]


def test_settling_twice_is_the_same(call: Call, store: db.Store) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car()]})
    first = call("GET", f"{URL}/{draft['draftId']}")[1]
    second = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert first == second
    assert first["version"] == 2


def test_a_double_press_makes_one_task(call: Call, store: db.Store, agentcore: FakeAgentCore) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car()]})
    ready = call("GET", f"{URL}/{draft['draftId']}")[1]
    status, again = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert status == 202
    assert (again["status"], again["taskId"] != ready["taskId"], again["message"]) == ("designing", True, None)
    status, body = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, body["error"]["message"]) == (409, "It is still designing. Wait for it.")
    assert len(store.query_all(pk(), "TASK#")) == 2
    assert len(agentcore.calls) == 2


def test_a_lost_race_never_makes_a_second_task(call: Call, store: db.Store) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car()]})
    ready = call("GET", f"{URL}/{draft['draftId']}")[1]
    # another screen claimed it between this request's read and its write
    store.update(pk(), f"VDESIGN#{draft['draftId']}", {"version": ready["version"] + 1})
    store.update(pk(), f"VDESIGN#{draft['draftId']}", {"status": "designing", "taskId": "01J0000000000000000000000Z"})
    status, body = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, body["error"]["message"]) == (409, "It is still designing. Wait for it.")
    assert len(store.query_all(pk(), "TASK#")) == 1


def test_make_more_appends_and_a_failed_more_keeps_the_options(call: Call, store: db.Store) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car("A"), _car("B")]})
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["status"] == "ready"
    status, more = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert status == 202
    task_input = _task(store, more)["input"]
    assert task_input["count"] == 2
    assert [a["body"] for a in task_input["avoid"]] == ["hatchback", "hatchback"]
    store.update(pk(), f"TASK#{more['taskId']}", {"status": "failed", "error": "Nope."})
    failed = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (failed["status"], len(failed["options"])) == ("failed", 2)
    status, more = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert status == 202
    _finish(store, more, result={"characters": [_car("C"), _car("D"), _car("E")]})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert [o["name"] for o in got["options"]] == ["A", "B", "C", "D"]  # at most 4
    status, body = call("POST", f"{URL}/{draft['draftId']}/design", {"more": True})
    assert (status, body["error"]["message"]) == (409, "You have 4 designs already. Pick one.")
    # design it again replaces the options
    status, again = call("POST", f"{URL}/{draft['draftId']}/design", {"override": {"model": "fable-5-2"}})
    assert status == 202
    assert _task(store, again)["override"] == {"model": "fable-5-2"}
    _finish(store, again, result={"characters": [_car("Z")]})
    assert [o["name"] for o in call("GET", f"{URL}/{draft['draftId']}")[1]["options"]] == ["Z"]


def test_at_most_three_designing_and_twenty_drafts(call: Call, store: db.Store) -> None:
    made = [_make(call) for _ in range(3)]
    status, body = call("POST", URL, {"design": {"description": "x"}})
    assert (status, body["error"]["message"]) == (409, "3 designs are running. Wait for one to finish.")
    _finish(store, made[0], result={"characters": [_car()]})
    assert call("POST", URL, {"design": {"description": "x"}})[0] == 201  # one finished, so there is room
    # fill up to 20 with finished drafts
    for n in range(20 - len(store.query_all(pk(), "VDESIGN#"))):
        seed_item(store, f"VDESIGN#01J00000000000000000{n:05d}", ws.TYPE_VEHICLE_DRAFT, draftId=f"01J00000000000000000{n:05d}", status="ready", name="", vehicle="car", design={}, photos=[], options=[], taskId="", version=1, createdAt="2026-11-01T00:00:00.000Z", updatedAt="2026-11-01T00:00:00.000Z")  # fmt: skip
    status, body = call("POST", URL, {"design": {"description": "x"}})
    assert (status, body["error"]["message"]) == (409, "You have 20 designs. Delete one first.")


def test_the_caps_count_every_kind(call: Call) -> None:
    """§66: 3 designing across persons, vehicles and redesigns."""
    _make(call)
    _make(call, design={"description": "a baker", "kind": "person"})
    _make(call, design={"description": "a pilot", "kind": "person"})
    status, body = call("POST", URL, {"design": {"description": "a nurse", "kind": "person"}})
    assert (status, body["error"]["message"]) == (409, "3 designs are running. Wait for one to finish.")


def test_delete_ends_a_designing_task_and_is_harmless_twice(
    call: Call, store: db.Store, agentcore: FakeAgentCore
) -> None:
    draft = _make(call)
    session = _task(store, draft)["sessionId"]
    store.update(pk(), f"TASK#{draft['taskId']}", {"status": "running"})
    assert call("DELETE", f"{URL}/{draft['draftId']}") == (204, None)
    assert call("DELETE", f"{URL}/{draft['draftId']}") == (204, None)
    assert call("GET", f"{URL}/{draft['draftId']}")[0] == 404
    task = _task(store, draft)
    assert (task["status"], task["error"]) == ("failed", "Deleted.")
    assert session in agentcore.stopped
    # a finished draft's task is left as it is
    done = _make(call)
    _finish(store, done, result={"characters": [_car()]})
    assert call("GET", f"{URL}/{done['draftId']}")[1]["status"] == "ready"
    assert call("DELETE", f"{URL}/{done['draftId']}") == (204, None)
    assert _task(store, done)["status"] == "done"
    assert call("DELETE", f"{URL}/not-an-id") == (404, call("DELETE", f"{URL}/not-an-id")[1])


def test_another_owner_sees_nothing_and_cannot_touch_it(app: App, call: Call, store: db.Store) -> None:
    draft = _make(call)
    seed_workspace(store, OTHER, "stories")
    theirs = caller(app)
    assert theirs("GET", URL, sub=OTHER) == (200, {"items": []})
    assert theirs("GET", f"{URL}/{draft['draftId']}", sub=OTHER)[0] == 404
    assert theirs("POST", f"{URL}/{draft['draftId']}/design", {}, sub=OTHER)[0] == 404
    assert theirs("POST", f"{URL}/{draft['draftId']}/cancel", sub=OTHER)[0] == 404
    assert theirs("DELETE", f"{URL}/{draft['draftId']}", sub=OTHER) == (204, None)
    assert call("GET", f"{URL}/{draft['draftId']}")[0] == 200  # still there


@pytest.mark.parametrize(
    "body",
    [
        {"design": {"description": "x"}, "extra": 1},
        {"design": {"description": "x", "nope": 1}},
        {"design": {"description": "x", "kind": "dragon"}},
        {"design": {"description": "x", "kind": "person", "vehicle": "truck"}},
        {"design": {"kind": "person"}},
        {"design": {}},
        {"design": {"description": "x"}, "name": "n" * 61},
        {"design": {"description": "x", "count": 9}},
        {"name": "no design"},
    ],
)
def test_a_bad_body_is_400_and_starts_no_task(call: Call, store: db.Store, body: dict[str, Any]) -> None:
    assert call("POST", URL, body)[0] == 400
    assert store.query_all(pk(), "TASK#") == []
    assert store.query_all(pk(), "VDESIGN#") == []


def test_a_redesign_body_is_checked(call: Call) -> None:
    draft = _make(call)
    assert call("POST", f"{URL}/{draft['draftId']}/design", {"nope": 1})[0] == 400
    assert call("POST", f"{URL}/{draft['draftId']}/design", {"more": "yes"})[0] == 400


def _delete_while_settling(monkeypatch: pytest.MonkeyPatch, store: db.Store, draft: dict[str, Any]) -> None:
    from clipfactory_api.workspaces import jobs

    real = jobs.settle_task

    def settle_then_delete(*args: Any, **kw: Any) -> Any:
        out = real(*args, **kw)
        store.delete(pk(), f"VDESIGN#{draft['draftId']}")
        return out

    monkeypatch.setattr(jobs, "settle_task", settle_then_delete)


def test_a_draft_deleted_while_settling_is_gone(call: Call, store: db.Store, monkeypatch: pytest.MonkeyPatch) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car()]})
    _delete_while_settling(monkeypatch, store, draft)
    assert call("GET", f"{URL}/{draft['draftId']}")[0] == 404
    draft2 = _make(call)
    _finish(store, draft2, result={"characters": [_car()]})
    _delete_while_settling(monkeypatch, store, draft2)
    status, body = call("GET", URL)
    assert status == 200
    assert [d["draftId"] for d in body["items"] if d["draftId"] == draft2["draftId"]] == []


def test_a_redo_clears_the_old_model_and_effort(call: Call, store: db.Store) -> None:
    draft = _make(call)
    _finish(store, draft, result={"characters": [_car()]})
    ready = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (ready["model"], ready["effort"]) == ("fable-5-2", "high")
    again = call("POST", f"{URL}/{draft['draftId']}/design", {})[1]
    assert (again["status"], again["model"], again["effort"]) == ("designing", None, None)


def _seed_character(store: db.Store, kind: str, name: str, **fields: Any) -> str:
    char_id = "01J00000000000000000000C" + ("P0" if kind == "person" else "C0")
    seed_item(store, f"CHAR#{char_id}", ws.TYPE_CHARACTER, characterId=char_id, kind=kind, name=name, **fields)
    return char_id


def test_the_stage_follows_the_task(call: Call, store: db.Store) -> None:
    """§66: waiting while queued or not there yet, else what the agent wrote, "drawing" when it wrote nothing. Never
    stored on the draft."""
    draft = _make(call)
    url = f"{URL}/{draft['draftId']}"
    assert call("GET", url)[1]["stage"] == "waiting"
    store.update(pk(), f"TASK#{draft['taskId']}", {"status": "running"})
    assert call("GET", url)[1]["stage"] == "drawing"
    store.update(pk(), f"TASK#{draft['taskId']}", {"stage": "looking"})
    assert call("GET", url)[1]["stage"] == "looking"
    assert [d["stage"] for d in call("GET", URL)[1]["items"]] == ["looking"]
    store.update(pk(), f"TASK#{draft['taskId']}", {"stage": "checking"})
    assert call("GET", url)[1]["stage"] == "checking"
    store.update(pk(), f"TASK#{draft['taskId']}", {"stage": "nonsense"})
    assert call("GET", url)[1]["stage"] == "drawing"
    stored = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert stored is not None
    assert "stage" not in stored
    _finish(store, draft, result={"characters": [_car()]})
    assert call("GET", url)[1]["stage"] is None
    # the task shows its stage too
    task = seed_task_of(store, stage="drawing")
    status, body = call("GET", f"{BASE}/tasks/{task}")
    assert (status, body["task"]["stage"]) == (200, "drawing")


def seed_task_of(store: db.Store, **fields: Any) -> str:
    from ws_support import seed_task

    return str(seed_task(store, kind="character_design", **fields)["taskId"])


def test_a_new_person_design(call: Call, store: db.Store) -> None:
    """§66: a person is a design job too: kind person, the typed name stamps every option, only non-car options."""
    draft = _make(call, design={"description": "a kind old baker", "kind": "person"}, name="Nana")
    assert (draft["kind"], draft["characterId"], draft["status"]) == ("person", None, "designing")
    task = _task(store, draft)
    assert (task["input"]["kind"], task["input"]["count"]) == ("person", 1)
    stored = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert stored is not None
    assert (stored["kind"], stored["named"], stored["design"]["kind"], "vehicle" in stored) == (
        "person",
        True,
        "person",
        False,
    )
    person = {"kind": "person", "name": "Bea", "look": {"hair": "grey"}}
    _finish(store, draft, result={"characters": [person, _car("Not a person")]})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["name"], [o["name"] for o in got["options"]]) == ("ready", "Nana", ["Nana"])
    assert got["options"][0]["look"] == {"hair": "grey"}
    # a nameless person takes the helper's name; Try again designs a person again
    two = _make(call, design={"description": "a pilot", "kind": "person"})
    _finish(store, two, result={"character": {"kind": "person", "name": "Ace"}})
    got = call("GET", f"{URL}/{two['draftId']}")[1]
    assert (got["name"], got["options"][0]["name"]) == ("Ace", "Ace")
    status, again = call("POST", f"{URL}/{two['draftId']}/design", {})
    assert (status, again["kind"]) == (202, "person")
    assert _task(store, again)["input"]["kind"] == "person"


def test_an_older_draft_without_kind_is_a_car(call: Call, store: db.Store) -> None:
    draft = _make(call)
    stored = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert stored is not None
    old = {k: v for k, v in stored.items() if k not in ("kind",)}
    old["design"] = {k: v for k, v in stored["design"].items() if k != "kind"}
    store.put(old)
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert got["kind"] == "car"
    _finish(store, draft, result={"characters": [_car("Old")]})
    assert call("GET", f"{URL}/{draft['draftId']}")[1]["options"][0]["name"] == "Old"
    status, again = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, again["kind"]) == (202, "car")
    assert _task(store, again)["input"]["kind"] == "car"


def test_a_redesign_of_a_saved_character(call: Call, store: db.Store) -> None:
    """§66: ``characterId`` must be this workspace's character of the same kind; the draft takes its name, and stamps
    no name on the options, nor takes option 1's."""
    person = _seed_character(store, "person", "Grandpa Joe")
    car = _seed_character(store, "car", "Rosso", car={**CAR, "body": "pickup"})
    draft = _make(call, design={"description": "older", "kind": "person", "characterId": person}, name="Typed")
    assert (draft["kind"], draft["characterId"], draft["name"]) == ("person", person, "Grandpa Joe")
    assert _task(store, draft)["input"]["characterId"] == person
    stored = store.get(pk(), f"VDESIGN#{draft['draftId']}")
    assert stored is not None
    assert (stored["named"], stored["design"]["characterId"]) == (False, person)
    _finish(store, draft, result={"character": {"kind": "person", "name": "Joe Again"}})
    got = call("GET", f"{URL}/{draft['draftId']}")[1]
    assert (got["status"], got["name"], got["options"][0]["name"]) == ("ready", "Grandpa Joe", "Joe Again")
    # Try again keeps the character
    status, again = call("POST", f"{URL}/{draft['draftId']}/design", {})
    assert (status, again["characterId"]) == (202, person)
    assert _task(store, again)["input"]["characterId"] == person
    # a car redesign keeps its vehicle family
    cdraft = _make(call, design={"description": "red", "kind": "car", "characterId": car})
    assert (cdraft["kind"], cdraft["vehicle"], cdraft["name"]) == ("car", "truck", "Rosso")
    # the wrong kind is a 400, a gone or another's character a 404, and nothing is made
    before = len(store.query_all(pk(), "TASK#"))
    status, body = call("POST", URL, {"design": {"description": "x", "kind": "car", "characterId": person}})
    assert (status, body["error"]["message"]) == (400, "Keep the same kind: this character is a person.")
    assert call("POST", URL, {"design": {"description": "x", "characterId": person}})[0] == 400  # missing = car
    status, body = call("POST", URL, {"design": {"description": "x", "characterId": "01J0000000000000000000000Q"}})
    assert (status, body["error"]["message"]) == (404, "We could not find that character.")
    assert len(store.query_all(pk(), "TASK#")) == before


def test_cancel_stops_a_designing_draft_and_its_task(call: Call, store: db.Store, agentcore: FakeAgentCore) -> None:
    draft = _make(call)
    session = _task(store, draft)["sessionId"]
    store.update(pk(), f"TASK#{draft['taskId']}", {"status": "running", "stage": "drawing"})
    status, got = call("POST", f"{URL}/{draft['draftId']}/cancel")
    assert status == 200
    assert (got["status"], got["message"], got["stage"]) == ("failed", "Stopped. Tap Try again.", None)
    task = _task(store, draft)
    assert (task["status"], task["error"]) == ("failed", "Stopped. Tap Try again.")
    assert session in agentcore.stopped
    # again: unchanged, and Try again starts it once more
    status, same = call("POST", f"{URL}/{draft['draftId']}/cancel")
    assert (status, same) == (200, got)
    assert call("POST", f"{URL}/{draft['draftId']}/design", {})[1]["status"] == "designing"
    # a ready draft is returned as it is
    ready = _make(call)
    _finish(store, ready, result={"characters": [_car()]})
    status, body = call("POST", f"{URL}/{ready['draftId']}/cancel")
    assert (status, body["status"]) == (200, "ready")
    # gone, a bad id, or another owner's: 404
    assert call("POST", f"{URL}/01J0000000000000000000000Q/cancel")[0] == 404
    assert call("POST", f"{URL}/nope/cancel")[0] == 404


def test_a_stop_refused_by_a_heartbeat_is_tried_again(
    call: Call, store: db.Store, agentcore: FakeAgentCore, monkeypatch: pytest.MonkeyPatch
) -> None:
    """§66: the stop is fenced on the heartbeat just read; one landing in between refuses it, so it is read and tried
    again (Cancel and Delete have already changed the draft: nothing else would ever end the task)."""
    from clipfactory_api.workspaces import jobs

    real = jobs.give_up_task
    beats: list[str] = []

    def beat_first(store_: db.Store, task: Any, *args: Any, **kwargs: Any) -> None:
        if not beats:  # the agent's heartbeat lands between the read and the fenced write
            beats.append("x")
            store.update(pk(), f"TASK#{task['taskId']}", {"heartbeatAt": "2026-12-02T12:00:09Z"})
        real(store_, task, *args, **kwargs)

    monkeypatch.setattr(jobs, "give_up_task", beat_first)
    for route in ("cancel", "delete"):
        beats.clear()
        draft = _make(call)
        session = _task(store, draft)["sessionId"]
        store.update(pk(), f"TASK#{draft['taskId']}", {"status": "running", "heartbeatAt": "2026-12-02T12:00:00Z"})
        if route == "cancel":
            assert call("POST", f"{URL}/{draft['draftId']}/cancel")[0] == 200
        else:
            assert call("DELETE", f"{URL}/{draft['draftId']}") == (204, None)
        assert beats == ["x"]
        assert _task(store, draft)["status"] == "failed"
        assert session in agentcore.stopped


def test_deleting_a_character_ends_its_redesign_jobs(call: Call, store: db.Store, agentcore: FakeAgentCore) -> None:
    """§66: a deleted character's redesign jobs go with it (a running one's task is ended first); others stay."""
    person = _seed_character(store, "person", "Grandpa Joe")
    running = _make(call, design={"description": "older", "kind": "person", "characterId": person})
    session = _task(store, running)["sessionId"]
    store.update(pk(), f"TASK#{running['taskId']}", {"status": "running"})
    ready = _make(call, design={"description": "younger", "kind": "person", "characterId": person})
    _finish(store, ready, result={"character": {"kind": "person", "name": "Joe"}})
    other = _make(call)
    assert call("DELETE", f"{BASE}/characters/{person}") == (204, None)
    assert [d["draftId"] for d in call("GET", URL)[1]["items"]] == [other["draftId"]]
    task = _task(store, running)
    assert (task["status"], task["error"]) == ("failed", "Deleted.")
    assert session in agentcore.stopped
    assert _task(store, ready)["status"] == "done"
