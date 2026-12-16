"""S3 writes under jobs/{jobId}/source/ carry the retention tag the 14-day lifecycle rule matches (CONTRACTS.md §7)."""

from __future__ import annotations

import io
import json
import re
from pathlib import Path
from typing import Any

import pytest

from clipfactory_agent.store import TEMPORARY_TAGGING, Store, is_temporary, source_prefix

REPO = Path(__file__).resolve().parents[2]


class FakeS3:
    def __init__(self) -> None:
        self.calls: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    def __getattr__(self, name: str) -> Any:
        def record(*args: Any, **kwargs: Any) -> dict[str, Any]:
            self.calls.append((name, args, kwargs))
            return {}

        return record


class FakeSession:
    def __init__(self, s3: FakeS3) -> None:
        self.s3 = s3

    def resource(self, *_: Any, **__: Any) -> Any:
        class Resource:
            def Table(self, name: str) -> str:
                return name

        return Resource()

    def client(self, service: str, **_: Any) -> Any:
        return self.s3 if service == "s3" else object()


def make_store() -> tuple[Store, FakeS3]:
    s3 = FakeS3()
    return Store("table", "bucket", "us-east-1", session=FakeSession(s3)), s3


def test_is_temporary_matches_only_job_sources() -> None:
    assert is_temporary(source_prefix("J1") + "video.mp4")
    assert is_temporary("jobs/J1/source/transcript.part2.json")
    assert not is_temporary("jobs/J1/clips/C1/clip.mp4")
    assert not is_temporary("jobs//source/video.mp4")
    assert not is_temporary("jobs/J1/source")
    assert not is_temporary("uploads/U/x.mp4")
    assert not is_temporary("private/U/youtube-cookies.txt")


async def test_source_writes_are_tagged_and_clip_writes_are_not(tmp_path: Path) -> None:
    store, s3 = make_store()
    f = tmp_path / "a.m4a"
    f.write_bytes(b"x")
    await store.put_json("jobs/J/source/meta.json", {"a": 1})
    await store.put_json("jobs/J/clips/C/meta.json", {"a": 1})
    await store.upload(f, "jobs/J/source/audio.m4a", "audio/mp4")
    await store.upload(f, "jobs/J/clips/C/clip.mp4", "video/mp4")
    await store.copy("uploads/U/in.mp4", "jobs/J/source/video.mp4")
    await store.copy("jobs/J/source/video.mp4", "jobs/J/clips/C/raw.mp4")
    await store.tag_temporary("jobs/J/source/transcript.json")

    (put_src, put_clip, up_src, up_clip, cp_src, cp_clip, tag) = s3.calls
    assert put_src[0] == "put_object" and put_src[2]["Tagging"] == TEMPORARY_TAGGING
    assert "Tagging" not in put_clip[2]
    assert up_src[2]["ExtraArgs"] == {"ContentType": "audio/mp4", "Tagging": TEMPORARY_TAGGING}
    assert up_clip[2]["ExtraArgs"] == {"ContentType": "video/mp4"}
    assert cp_src[2]["ExtraArgs"] == {"TaggingDirective": "REPLACE", "Tagging": TEMPORARY_TAGGING}
    assert cp_clip[2]["ExtraArgs"] is None
    assert tag[0] == "put_object_tagging" and tag[2]["Key"] == "jobs/J/source/transcript.json"
    assert tag[2]["Tagging"] == {"TagSet": [{"Key": "cf-retention", "Value": "temporary"}]}


def test_tag_matches_the_infra_lifecycle_rule() -> None:
    variables = (REPO / "infra/modules/storage/variables.tf").read_text()
    key = re.search(r'variable "temporary_tag_key".*?default\s*=\s*"([^"]+)"', variables, re.S)
    value = re.search(r'variable "temporary_tag_value".*?default\s*=\s*"([^"]+)"', variables, re.S)
    assert key and value
    assert f"{key.group(1)}={value.group(1)}" == TEMPORARY_TAGGING


def test_dockerfile_builds_the_venv_where_it_runs() -> None:
    """uv writes absolute shebangs, so the build stage's venv path must equal the runtime one."""
    text = (REPO / "agent/Dockerfile").read_text()
    stages = re.split(r"^FROM ", text, flags=re.M)[1:]
    build = next(s for s in stages if " AS build\n" in s)
    runtime = stages[-1]
    workdir = re.findall(r"^WORKDIR (\S+)", build, re.M)[-1]
    copied = re.search(r"COPY --from=build (\S+)/\.venv (\S+)/\.venv", runtime)
    assert copied and copied.group(1) == workdir == copied.group(2)
    assert "PATH=" + workdir + "/.venv/bin" in runtime


class FakeDdbClient:
    def __init__(self, pages: list[dict[str, Any]]) -> None:
        self.pages = pages
        self.calls: list[dict[str, Any]] = []

    def batch_get_item(self, **kw: Any) -> dict[str, Any]:
        self.calls.append(kw)
        return self.pages.pop(0)


class FakeTable:
    name = "cf-prod-main"

    def __init__(self, client: FakeDdbClient) -> None:
        self.meta = type("Meta", (), {"client": client})()


async def test_clip_statuses_reads_the_owners_clips_and_retries_unprocessed_keys() -> None:
    client = FakeDdbClient(
        [
            {
                "Responses": {"cf-prod-main": [{"clipId": "A", "status": "review"}]},
                "UnprocessedKeys": {"cf-prod-main": {"Keys": [{"pk": "USER#U", "sk": "CLIP#B"}]}},
            },
            {"Responses": {"cf-prod-main": [{"clipId": {"S": "B"}, "status": {"S": "declined"}}]}},
        ]
    )
    store = Store.__new__(Store)
    store.table = FakeTable(client)
    assert await store.clip_statuses("U", ["A", "B", "C", "A"]) == {"A": "review", "B": "declined"}
    keys = client.calls[0]["RequestItems"]["cf-prod-main"]["Keys"]
    assert keys == [{"pk": "USER#U", "sk": f"CLIP#{i}"} for i in "ABC"]
    assert client.calls[1]["RequestItems"] == {"cf-prod-main": {"Keys": [{"pk": "USER#U", "sk": "CLIP#B"}]}}


async def test_put_live_writes_one_small_joblive_item_with_the_agents_fields() -> None:
    puts: list[dict[str, Any]] = []

    class Table:
        def put_item(self, **kw: Any) -> None:
            puts.append(kw["Item"])

    store = Store.__new__(Store)
    store.table = Table()  # type: ignore[assignment]
    await store.put_live(
        "U",
        {
            "jobId": "J1",
            "sessionId": "S",
            "text": "Cutting clip 2 of 10",
            "pct": 20,
            "at": "t",
            "lastChange": "t",
            "ttl": 5,
        },
    )
    row = puts[0]
    assert row["pk"] == "USER#U" and row["sk"] == "JOBLIVE#J1" and row["type"] == "jobLive"
    assert row["text"] == "Cutting clip 2 of 10" and row["lastChange"] == "t"


async def test_put_ref_if_absent_writes_one_reference_item_once() -> None:
    """§77: the hit a follow-up studies becomes one REFVID# item, never written over."""
    import pytest
    from botocore.exceptions import ClientError

    puts: list[dict[str, Any]] = []

    class Table:
        def put_item(self, **kw: Any) -> None:
            if any(p["Item"]["sk"] == kw["Item"]["sk"] for p in puts):
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
            puts.append(kw)

    store = Store.__new__(Store)
    store.table = Table()  # type: ignore[assignment]
    item = {"pk": "USER#U", "sk": "REFVID#R", "status": "analyzing", "size": 0.5}
    assert await store.put_ref_if_absent(item) is True
    assert await store.put_ref_if_absent({**item, "status": "ready"}) is False
    assert len(puts) == 1 and puts[0]["ConditionExpression"] == "attribute_not_exists(pk)"
    with pytest.raises(ValueError):
        await store.put_ref_if_absent({"pk": "USER#U", "sk": "CLIP#C"})


async def test_get_json_or_none_reads_once_and_is_none_when_missing() -> None:
    from botocore.exceptions import ClientError

    class S3:
        def __init__(self) -> None:
            self.calls: list[str] = []

        def get_object(self, **kw: Any) -> dict[str, Any]:
            self.calls.append(kw["Key"])
            if kw["Key"] == "here.json":
                return {"Body": io.BytesIO(b'{"a": 1}')}
            if kw["Key"] == "denied.json":
                raise ClientError({"Error": {"Code": "AccessDenied"}}, "GetObject")
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")

    s3 = S3()
    store = Store.__new__(Store)
    store.s3, store.bucket = s3, "bucket"
    assert await store.get_json_or_none("here.json") == {"a": 1}
    assert await store.get_json_or_none("gone.json") is None
    with pytest.raises(ClientError):
        await store.get_json_or_none("denied.json")
    assert s3.calls == ["here.json", "gone.json", "denied.json"]  # no HEAD first


async def test_delete_keys_sends_busy_keys_once_more_and_logs_what_still_failed(
    capsys: pytest.CaptureFixture[str],
) -> None:
    class S3:
        def __init__(self) -> None:
            self.sent: list[list[str]] = []

        def delete_objects(self, **kw: Any) -> dict[str, Any]:
            keys = [o["Key"] for o in kw["Delete"]["Objects"]]
            self.sent.append(keys)
            if len(self.sent) == 1:
                return {
                    "Errors": [
                        {"Key": "a", "Code": "SlowDown"},
                        {"Key": "b", "Code": "AccessDenied"},
                        {"Key": "c", "Code": "InternalError"},
                    ]
                }
            return {"Errors": [{"Key": "c", "Code": "InternalError"}]}

    s3 = S3()
    store = Store.__new__(Store)
    store.s3, store.bucket = s3, "bucket"
    await store.delete_keys(["a", "b", "c", "d"])
    assert s3.sent == [["a", "b", "c", "d"], ["a", "c"]]
    lines = [json.loads(x) for x in capsys.readouterr().out.splitlines() if "s3.delete_failed" in x]
    assert len(lines) == 1
    assert lines[0]["count"] == 2 and lines[0]["codes"] == ["AccessDenied", "InternalError"]
    assert lines[0]["keys"] == ["b", "c"]


async def test_delete_keys_logs_nothing_when_all_went() -> None:
    s3 = FakeS3()
    store = Store.__new__(Store)
    store.s3, store.bucket = s3, "bucket"
    await store.delete_keys([f"k{i}" for i in range(1500)])
    assert [len(kw["Delete"]["Objects"]) for _, _, kw in s3.calls] == [1000, 500]


async def test_job_clips_reads_every_page() -> None:
    queries: list[dict[str, Any]] = []

    class Table:
        def query(self, **kw: Any) -> dict[str, Any]:
            queries.append(kw)
            if "ExclusiveStartKey" not in kw:
                return {"Items": [{"clipId": "A"}], "LastEvaluatedKey": {"pk": "x"}}
            return {"Items": [{"clipId": "B"}]}

    store = Store.__new__(Store)
    store.table = Table()  # type: ignore[assignment]
    assert [c["clipId"] for c in await store.job_clips("J")] == ["A", "B"]
    assert queries[0]["IndexName"] == "gsi1" and queries[1]["ExclusiveStartKey"] == {"pk": "x"}
