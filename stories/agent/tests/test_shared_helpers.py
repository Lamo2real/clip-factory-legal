"""The shared helpers the creative agents and the job runner lean on: ownership, exception classes, the redacting
log, cleanup of cancelled children, and the chat's quiet S3 reads (docs/CONTRACTS.md §45.3, §45.11.1)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from lamostories_agent import keys, models, proc
from lamostories_agent.chat import tools
from lamostories_agent.providers import ProviderFailed
from lamostories_agent.tasks import ask, common
from lamostories_agent.tasks.fence import MSG_LIVE, Fence
from lamostories_agent.util import JobCanceled, JobSuperseded, UserFacingError
from test_tasks_support import PK, USER, WS, FakeModel, services


def test_owned_is_strict_unless_missing_owner_fields_are_allowed() -> None:
    mine = {"userId": "u1", "workspaceId": "stories"}
    old = {"sk": "IDEA#1"}  # written before the owner fields existed
    foreign = {"userId": "u2", "workspaceId": "stories"}
    assert keys.owned(mine, "u1", "stories") and common.owned(mine, "u1", "stories")
    assert not keys.owned(old, "u1", "stories") and not common.owned(old, "u1", "stories")
    assert keys.owned(old, "u1", "stories", allow_missing=True)
    assert not keys.owned(foreign, "u1", "stories", allow_missing=True)
    assert not keys.owned({"userId": "u1", "workspaceId": "other"}, "u1", "stories", allow_missing=True)
    assert not keys.owned(None, "u1", "stories", allow_missing=True)


def test_the_task_keys_are_the_shared_ones() -> None:
    assert common.ws_pk is keys.ws_pk and common.ws_prefix is keys.ws_prefix and common.registry_pk is keys.registry_pk
    with pytest.raises(ValueError):
        common.ws_pk("u1", "clips")  # Clip Factory has no Clips Funded partition
    with pytest.raises(ValueError):
        common.ws_pk("u#1", "stories")
    assert len(common.ulid()) == 26 and common.now_iso().endswith("Z")


def test_the_owners_sentences_are_known_by_class_and_by_their_sentence() -> None:
    assert ask.owner_sentence(models.AgentOff("Switch it on.")) == "Switch it on."
    assert ask.owner_sentence(UserFacingError("Tap Try again.")) == "Tap Try again."
    assert ask.is_model_problem(models.ModelRefused("No.")) and not ask.is_model_problem(models.AgentOff("Off."))
    provider = ProviderFailed("Luma isn't ready yet.", state="not_ready")
    assert ask.is_owner_error(provider) and ask.owner_sentence(provider) == "Luma isn't ready yet."
    assert not ask.is_owner_error(RuntimeError("boom")) and ask.owner_sentence(RuntimeError("boom")) is None

    class Renamed(models.ModelUnavailable):  # a subclass under another name is still the client's sentence
        pass

    assert ask.is_owner_error(Renamed("Pick another model."))
    assert isinstance(JobSuperseded(), ask.STOPPED) and isinstance(JobCanceled(), ask.STOPPED)
    assert isinstance(common.Superseded(), ask.STOPPED)


def test_the_task_log_blanks_presigned_links_and_url_logins(capsys: pytest.CaptureFixture[str]) -> None:
    common.log(
        "warn",
        "stories.test",
        url="https://b.s3.amazonaws.com/k?X-Amz-Signature=abc",
        proxy="http://user:secret@proxy.example:8080/",
        long="x" * 2000,
    )
    line = json.loads(capsys.readouterr().err)
    assert line["url"] == "[presigned link]"
    assert "secret" not in line["proxy"] and line["proxy"].startswith("http://<redacted>@")
    assert len(line["long"]) == 1500


def test_reap_waits_for_cancelled_children_and_lets_its_own_cancel_through() -> None:
    async def scenario() -> tuple[bool, bool]:
        stubborn_done = asyncio.Event()

        async def stubborn() -> None:
            try:
                await asyncio.sleep(60)
            except asyncio.CancelledError:
                await asyncio.sleep(0.2)  # cleanup that takes a while
                stubborn_done.set()
                raise

        async def failing() -> None:
            raise RuntimeError("the child's own error is never raised here")

        async def cleaner(children: list[asyncio.Task[None]]) -> None:
            for c in children:
                c.cancel()
            await proc.reap(children)

        child = asyncio.create_task(stubborn())
        bad = asyncio.create_task(failing())
        await asyncio.sleep(0)
        outer = asyncio.create_task(cleaner([child, bad]))
        await asyncio.sleep(0.05)
        outer.cancel()  # a cancel that lands while the cleaner waits for its children
        try:
            await outer
            passed_through = False
        except asyncio.CancelledError:
            passed_through = True
        await proc.reap([child])
        return passed_through, stubborn_done.is_set()

    passed_through, cleaned = asyncio.run(scenario())
    assert passed_through and cleaned


def test_reap_of_nothing_returns_at_once() -> None:
    asyncio.run(proc.reap([]))


def test_the_chat_logs_an_s3_read_that_fails_for_another_reason_than_missing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    svc, db, s3 = services(tmp_path, FakeModel())
    sk = "MSG#C1#M2"
    db.seed({"pk": PK, "sk": sk, "userId": USER, "workspaceId": WS, "status": "streaming", "sessionId": "s1"})
    tb = tools.Toolbox(svc, USER, WS, PK, Fence(svc.store, PK, sk, "s1", live=MSG_LIVE), catalog=svc.catalog)
    prefix = keys.ws_prefix(USER, WS)
    s3.objects[prefix + "stories/S1/script/v1.json"] = b"not json"
    assert tb._s3_json(prefix + "stories/S1/script/missing.json") is None
    assert "chat_s3_read_failed" not in capsys.readouterr().err  # a missing file is normal
    assert tb._s3_json(prefix + "stories/S1/script/v1.json") is None
    line = json.loads(capsys.readouterr().err.strip().splitlines()[-1])
    assert line["event"] == "stories.chat_s3_read_failed" and line["key_kind"] == "v1.json"
    assert USER not in json.dumps(line)  # the key itself (it holds the user id) is never logged
