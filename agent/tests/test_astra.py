"""GPT 6.3 Astra for clip jobs (ADR-185): a Converse stand-in that refuses what AWS's model card says it refuses (PDF
blocks, cache points, pictures inside tool results) and what nobody promises (a forced tool choice, reasoning blocks
or a status sent back, tools at all); the job still gets valid answers, the owner's files and a plain fallback."""

from __future__ import annotations

import json
import zlib
from pathlib import Path
from typing import Any

import pytest

from clipfactory_agent import attachments as att
from clipfactory_agent import livestatus, pdftext
from clipfactory_agent import pipeline as pipeline_mod
from clipfactory_agent.bedrock import Bedrock, ModelAccessError, Traits, model_unavailable
from clipfactory_agent.skills import SkillsBlock
from clipfactory_agent.usage import Meter, Prices

from .deep_support import ToolClient, client_error
from .test_attachments import PNG, Reader, row
from .test_model_choice import CLAUDE_TOOLS, Choice, run
from .test_pipeline import World, assert_ready

REPO = Path(__file__).resolve().parents[2]
ASTRA = "global.openai.gpt-6.3-astra"
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["ok"],
    "properties": {"ok": {"type": "boolean"}},
}
LONG_SKILLS = SkillsBlock("skill " * 5000, {})
REASONING = {"reasoningContent": {"reasoningText": {"text": "thinking"}}}


@pytest.fixture(autouse=True)
def real_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CF_CONFIG_DIR", str(REPO / "config"))


def refuse(message: str) -> Exception:
    return client_error("ValidationException", message)


def check_astra_request(kw: dict[str, Any]) -> None:
    if any("cachePoint" in b for b in kw["system"]):
        raise refuse("This model does not support cachePoint.")
    if set((kw.get("toolConfig") or {}).get("toolChoice") or {}) - {"auto"}:
        raise refuse("This model doesn't support the toolConfig.toolChoice.tool field.")
    assert set(kw["inferenceConfig"]) == {"maxTokens"}
    for message in kw["messages"]:
        for block in message["content"]:
            assert "cachePoint" not in block
            if "document" in block:
                raise refuse("This model doesn't support documents.")
            result = block.get("toolResult")
            if result and ("status" in result or any("image" in c for c in result["content"])):
                raise refuse("This model doesn't support that toolResult.")
            if "reasoningContent" in block:
                raise refuse("This model doesn't support reasoningContent.")


class Scripted:
    """Answers in order; every request is checked first. A callable answer is called with the request."""

    def __init__(self, *answers: Any) -> None:
        self.check = check_astra_request
        self.answers = list(answers)
        self.requests: list[dict[str, Any]] = []

    def converse(self, **kw: Any) -> dict[str, Any]:
        self.requests.append(json.loads(json.dumps(kw, default=lambda b: "bytes")))
        self.check(kw)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def said(*content: dict[str, Any], stop: str = "end_turn") -> dict[str, Any]:
    return {"stopReason": stop, "output": {"message": {"role": "assistant", "content": list(content)}}}


def called(value: Any, name: str = "ready", use_id: str = "t1") -> dict[str, Any]:
    return {"toolUse": {"toolUseId": use_id, "name": name, "input": value}}


async def ask(client: Scripted) -> tuple[Bedrock, dict[str, Any]]:
    b = Bedrock(ASTRA, "eu-north-1", client=client)
    got = await b.structured(
        system="s", skills=LONG_SKILLS, content=[{"text": "go"}], tool="ready", description="d", schema=SCHEMA
    )
    return b, got


def test_the_traits_come_from_models_json() -> None:
    client = Scripted()
    assert Bedrock(ASTRA, "eu-north-1", client=client).traits == Traits(
        cache_points=False,
        forced_tool_choice=False,
        documents=False,
        echo_reasoning=False,
        tool_result_status=False,
        agent_sdk=False,
        plain_json_fallback=True,
    )
    assert Bedrock("global.anthropic.claude-fable-5-1", "eu-north-1", client=client).traits == Traits()


async def test_the_first_call_has_no_cache_point_and_no_forced_choice() -> None:
    client = Scripted(said(REASONING, called({"ok": True}), stop="tool_use"))
    _, got = await ask(client)
    assert got == {"ok": True} and len(client.requests) == 1
    assert client.requests[0]["toolConfig"]["toolChoice"] == {"auto": {}}


async def test_a_retry_sends_back_only_what_is_legal_and_answers_every_call() -> None:
    client = Scripted(
        said(REASONING, {"text": ""}, called({"ok": 1}), called({}, use_id="t2"), stop="tool_use"),
        said(called({"ok": True}), stop="tool_use"),
    )
    _, got = await ask(client)
    assert got == {"ok": True}
    _, assistant, feedback = client.requests[1]["messages"]
    assert [next(iter(b)) for b in assistant["content"]] == ["toolUse", "toolUse"]
    assert [b["toolResult"]["toolUseId"] for b in feedback["content"]] == ["t1", "t2"]


@pytest.mark.parametrize(
    "text", ['{"ok": true}', '```json\n{"ok": true}\n```', '<reasoning>{no}</reasoning>Here it is: {"ok": true}']
)
async def test_plain_text_json_instead_of_a_tool_call_is_an_answer(text: str) -> None:
    _, got = await ask(Scripted(said({"text": text})))
    assert got == {"ok": True}


@pytest.mark.parametrize(
    "wording",
    ["This model doesn't support tool use.", "toolConfig is not supported for this model.", "Unsupported: tools"],
)
async def test_refused_tools_become_a_plain_json_request(wording: str) -> None:
    client = Scripted(refuse(wording), said({"text": "sure"}), said({"text": '{"ok": true}'}))
    b, got = await ask(client)
    assert got == {"ok": True} and b.use_tools is False
    for request in client.requests[1:]:
        assert "toolConfig" not in request
        assert "JSON schema" in request["messages"][0]["content"][-1]["text"]


@pytest.mark.parametrize(
    "wording", ["tool_choice: forced is not supported", "Forced tool use is not allowed with this model."]
)
async def test_a_refused_forced_choice_in_any_wording_switches_to_auto(wording: str) -> None:
    client = Scripted(refuse(wording), said(called({"ok": True}), stop="tool_use"))
    client.check = lambda kw: None  # Claude takes a forced choice until it says otherwise
    b = Bedrock("global.anthropic.claude-fable-5-1", "eu-north-1", client=client)
    got = await b.structured(
        system="s",
        skills=SkillsBlock("", []),
        content=[{"text": "go"}],
        tool="ready",
        description="d",
        schema=SCHEMA,
    )
    assert got == {"ok": True} and b.forced_tool_choice is False


@pytest.mark.parametrize(
    ("code", "message"),
    [
        ("AccessDeniedException", "Model access is denied due to missing aws-marketplace:Subscribe."),
        ("ValidationException", "Your AWS Marketplace subscription for this model is still pending."),
        ("ResourceNotFoundException", "Model not found."),
    ],
)
async def test_not_turned_on_is_said_in_plain_words(code: str, message: str) -> None:
    assert model_unavailable(client_error(code, message))
    with pytest.raises(ModelAccessError, match=r"GPT 6\.3 Astra is not turned on"):
        await ask(Scripted(client_error(code, message)))


def test_a_refused_request_shape_is_not_a_missing_model() -> None:
    for words in ("This model doesn't support documents.", "reasoningContent is not supported for this model."):
        assert not model_unavailable(refuse(words))


# --- a whole job --------------------------------------------------------------------------------------------------


class AstraClient(ToolClient):
    def converse(self, **kw: Any) -> dict[str, Any]:
        check_astra_request(kw)
        return super().converse(**kw)


class AstraChoice(Choice):
    def _fake(self, model_id: str) -> ToolClient:
        client = super()._fake(model_id)
        if "openai" in model_id:
            client = self.clients[model_id] = AstraClient(client.handlers)
        return client

    def bedrock(self, model_id: str) -> Bedrock:
        b = super().bedrock(model_id)
        b.forced_tool_choice = False
        return b


async def test_a_whole_job_runs_on_astra_without_the_agent_sdk(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = World(tmp_path, monkeypatch)
    c = AstraChoice(w, "gpt-6-3-astra")
    finder, asked = pipeline_mod.find_moments, []

    async def find_moments(b: Any, **kw: Any) -> Any:
        asked.append((kw["model_id"], kw["use_sdk"]))  # the Agent SDK runs Claude only
        return await finder(b, **kw)

    monkeypatch.setattr(pipeline_mod, "find_moments", find_moments)
    status, st, steps = await run(c)
    assert_ready(status, steps)
    assert (st.model_key, st.model_id, st.model_wanted) == ("gpt-6-3-astra", ASTRA, None)
    assert asked == [(ASTRA, False)]
    assert set(CLAUDE_TOOLS) <= set(c.tools(ASTRA)) and c.tools(w.cfg.model_id) == []


async def test_astra_not_subscribed_falls_back_to_the_usual_model(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = World(tmp_path, monkeypatch)
    c = AstraChoice(w, "gpt-6-3-astra", refuse={ASTRA})
    c.patch_finder(monkeypatch)
    status, st, steps = await run(c)
    assert_ready(status, steps)
    assert (st.model_key, st.model_wanted) == ("fable-5-1", "gpt-6-3-astra")
    assert c.tools(ASTRA) == ["ready"]


# --- the owner's PDFs ----------------------------------------------------------------------------------------------


def pdf(*streams: str, images: int = 0, font: str = "/Type1") -> bytes:
    """A one-page PDF: each string is one Flate content stream; ``images`` JPEG pictures are drawn after them."""
    refs = " ".join(f"{10 + i} 0 R" for i in range(len(streams) + images))
    xobjects = " ".join(f"/I{i} {30 + i} 0 R" for i in range(images))
    out = bytearray(b"%PDF-1.7\n")
    out += b"1 0 obj << /Type /Pages /Count 1 >> endobj\n"
    out += (
        f"2 0 obj << /Type /Page /Parent 1 0 R /Contents [{refs}] "
        f"/Resources << /Font << /F1 3 0 R >> /XObject << {xobjects} >> >> >> endobj\n"
    ).encode()
    out += f"3 0 obj << /Type /Font /Subtype {font} >> endobj\n".encode()
    draw = [f"/I{i} Do" for i in range(images)]
    for i, content in enumerate([*streams, *draw]):
        packed = zlib.compress(content.encode())
        out += f"{10 + i} 0 obj << /Filter /FlateDecode >>\nstream\n".encode() + packed + b"\nendstream endobj\n"
    for i in range(images):
        jpeg = b"\xff\xd8\xff" + bytes([i]) * 20
        out += f"{30 + i} 0 obj << /Subtype /Image /Filter /DCTDecode >>\nstream\n".encode()
        out += jpeg + b"\nendstream endobj\n"
    return bytes(out + b"%%EOF")


def test_pdf_words_and_pictures() -> None:
    got = pdftext.read(pdf("BT /F1 12 Tf (Use \\(bold\\) yellow) Tj 0 -14 Td [(Cut) -300 (fast)] TJ ET", images=1))
    assert got.text == "Use (bold) yellow\nCut fast" and len(got.jpegs) == 1 and not got.lost
    for bad in (b"%PDF-1.7 nothing here", pdf("BT /F1 12 Tf <00010002> Tj ET", font="/Type0")):
        got = pdftext.read(bad)
        assert got.text == "" and got.jpegs == [] and got.lost


async def test_a_pdf_reaches_astra_as_words_and_pictures_after_the_owners_images() -> None:
    rows = [row("brand.pdf", "application/pdf"), *[row(f"{i}.png", "image/png") for i in range(3)]]
    data = [pdf("BT /F1 12 Tf (Brand <rules>) Tj ET", images=2), PNG, PNG, PNG]
    r = Reader({x["key"]: d for x, d in zip(rows, data, strict=True)})
    a = await att.load(r, "u", {"attachments": rows}, documents=False, model="GPT 6.3 Astra")
    assert not any("document" in b for b in a.blocks)
    assert [b["image"]["format"] for b in a.blocks if "image" in b] == ["png", "png", "png", "jpeg"]
    assert any("Brand \u2039rules\u203a" in b.get("text", "") for b in a.blocks)
    assert a.note == " GPT 6.3 Astra could not read all of brand.pdf."


async def test_an_unreadable_pdf_is_said_on_the_job_and_claude_still_gets_the_document() -> None:
    rows = [row("scan.pdf", "application/pdf")]
    r = Reader({rows[0]["key"]: b"%PDF-1.7\n2 0 obj << /Type /Page >> endobj\n%%EOF"})
    a = await att.load(r, "u", {"attachments": rows}, documents=False, model="GPT 6.3 Astra")
    assert a.blocks == []
    assert a.note == " GPT 6.3 Astra could not read scan.pdf. Add it as a picture or text file."
    claude = await att.load(r, "u", {"attachments": rows})
    assert "document" in claude.blocks[1] and claude.note == ""


# --- words and money ----------------------------------------------------------------------------------------------


def test_the_live_line_names_gpt() -> None:
    assert livestatus.model_name(ASTRA) == "GPT 6.3 Astra"
    assert livestatus.maker(ASTRA) == "GPT"
    assert livestatus.maker("global.anthropic.claude-fable-5-1") == "Claude"


def test_a_long_prompt_is_priced_at_its_own_rate() -> None:
    prices = Prices.load(REPO / "config")
    meter = Meter(prices)
    meter.record(ASTRA, input=200_000, output=1_000, cache_read=72_000)
    meter.record(ASTRA, input=200_000, output=1_000, cache_read=72_001)
    cost = meter.summary()
    assert cost is not None and cost["estimated"] is False
    short, long = cost["models"]
    assert (short["key"], short["label"]) == ("gpt-6-3-astra", "GPT 6.3 Astra")
    assert short["dollars"] == pytest.approx(200_000 * 8e-6 + 1_000 * 40e-6 + 72_000 * 0.4e-6)
    assert (long["key"], long["label"]) == ("gpt-6-3-astra-long", "GPT 6.3 Astra, long prompt")
    assert long["dollars"] == pytest.approx(200_000 * 16e-6 + 1_000 * 60e-6 + 72_001 * 0.8e-6)
    assert Meter(prices, cost).summary() == cost  # a resumed job adds to the same two lines
