"""§99: when a design task is done, Clips Funded's agent tells its own API Lambda, and the job is settled at once.

``{"settleDesign": {userId, workspaceId, taskId}}`` straight to ``cf-prod-stories-api`` (never through API Gateway):
the draft on that task is settled exactly as a read settles it, so a vehicle from photos only is saved the moment its
design ends instead of on the next read. Anything wrong is refused quietly (the next read still saves it), and an
API Gateway event is never taken for one. Offline: the repo's fakes.
"""

from __future__ import annotations

from typing import Any

import pytest

from clipfactory_api import db
from clipfactory_api.app import App
from clipfactory_api.workspaces import http as ws_http
from clipfactory_api.workspaces.routes import vehicle_drafts
from conftest import USER, Call
from fakes import FakeAgentCore, FakeS3
from test_ws_vehicle_drafts_save import _finish, _option, _photos_only, _stored, _vehicles
from ws_support import BASE, WS, caller, install


@pytest.fixture(autouse=True)
def wired(app: App, agentcore: FakeAgentCore, s3_client: FakeS3) -> None:
    install(app, agentcore, s3_client)


@pytest.fixture
def call(app: App) -> Call:
    return caller(app)


def _event(task_id: str, **over: Any) -> dict[str, Any]:
    return {"userId": USER, "workspaceId": WS, "taskId": task_id, **over}


def test_a_done_design_saves_its_vehicle_with_no_read(
    app: App, call: Call, store: db.Store, s3_client: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    monkeypatch.setattr(ws_http, "_get_app", lambda: app)
    assert ws_http.handler({"settleDesign": _event(draft["taskId"])}) == {"settled": 1}
    stored = _stored(store, draft)
    assert stored["status"] == "ready"
    assert stored["savedCharacterId"]
    (vehicle,) = _vehicles(store)
    assert vehicle["characterId"] == stored["savedCharacterId"]
    assert vehicle["name"] == "Bolt"
    # telling it again, or a read after, saves nothing more
    assert vehicle_drafts.settle_for_task(app, _event(draft["taskId"])) == {"settled": 1}
    status, got = call("GET", f"{BASE}/vehicle-drafts/{draft['draftId']}")
    assert (status, got["savedCharacterId"]) == (200, stored["savedCharacterId"])
    assert len(_vehicles(store)) == 1


def test_a_task_still_running_or_of_another_kind_settles_nothing(
    app: App, call: Call, store: db.Store, s3_client: FakeS3
) -> None:
    draft, _ = _photos_only(call, s3_client)
    assert vehicle_drafts.settle_for_task(app, _event(draft["taskId"])) == {"settled": 0}  # still queued
    assert _stored(store, draft)["status"] == "designing"
    assert _vehicles(store) == []


@pytest.mark.parametrize(
    "bad",
    [
        {"userId": "someone-else"},
        {"userId": "a#b"},
        {"workspaceId": "clips"},
        {"workspaceId": "../x"},
        {"taskId": "not-a-ulid"},
        {"taskId": "01J00000000000000000000ZZZ"},
    ],
)
def test_wrong_ids_settle_nothing_and_never_raise(
    app: App, call: Call, store: db.Store, s3_client: FakeS3, bad: dict[str, Any]
) -> None:
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    assert vehicle_drafts.settle_for_task(app, _event(draft["taskId"], **bad)) == {"settled": 0}
    assert _vehicles(store) == []
    for junk in (None, "x", [], {"userId": 5}):
        assert vehicle_drafts.settle_for_task(app, junk) == {"settled": 0}


def test_an_api_gateway_event_is_never_taken_for_the_agents_call(
    app: App, call: Call, store: db.Store, s3_client: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    draft, _ = _photos_only(call, s3_client)
    _finish(store, draft, _option("Bolt"))
    monkeypatch.setattr(ws_http, "_get_app", lambda: app)
    out = ws_http.handler(
        {
            "settleDesign": _event(draft["taskId"]),
            "requestContext": {"http": {"method": "GET"}},
            "rawPath": "/v1/nowhere",
        }
    )
    assert out.get("statusCode") == 404
    assert _vehicles(store) == []
