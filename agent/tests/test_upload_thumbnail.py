from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from clipfactory_agent import pipeline as pipeline_mod
from clipfactory_agent import proc


async def test_upload_thumbnail_is_a_small_data_address(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[list[str]] = []

    async def run(args: list[str], **kw: Any) -> proc.Result:
        seen.append(args)
        Path(args[-1]).write_bytes(b"\xff\xd8jpeg")
        return proc.Result(b"", "")

    monkeypatch.setattr(proc, "run", run)
    out = await pipeline_mod.Pipeline._upload_thumbnail("https://x/video.mp4", 100.0)
    assert out is not None and out.startswith("data:image/jpeg;base64,")
    assert seen[0][seen[0].index("-ss") + 1] == "5.00"  # 10 % of 100 s, capped at 5 s


async def test_upload_thumbnail_failure_is_not_a_job_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    async def run(args: list[str], **kw: Any) -> proc.Result:
        raise proc.CommandError("ffmpeg", 1, "broken")

    monkeypatch.setattr(proc, "run", run)
    assert await pipeline_mod.Pipeline._upload_thumbnail("https://x/video.mp4", 100.0) is None
