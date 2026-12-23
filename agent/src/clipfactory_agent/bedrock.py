"""Direct Bedrock Converse calls: structured output through a single tool, and vision on one frame.

Claude Fable 5.1 rejects a forced ``toolChoice`` (it always thinks), so the first refusal of a forced choice switches
this client to ``auto`` with the tool named in the prompt; the answer is then validated and, if it is wrong, sent back
once with the exact problems.

Every call gets the owner's skills block first in its ``system`` (docs/CONTRACTS.md §18.6): ``structured`` takes it
as a required keyword, and ``_converse`` is the only place in this package that calls ``converse``. A cache point
follows a long block; if Bedrock refuses cache points, they are switched off for this client and the call is sent
again without one.

Model calls run in their own small thread pool, not asyncio's default one: the deep analysis keeps a dozen long
calls in flight, and on two CPUs the default pool (six threads) would queue the job's heartbeat writes behind them.
Every answer's token counts are logged as ``bedrock.usage``, so what a job really costs can be read from the logs.

A model that is not Claude says how it takes a request in config/models.json (``requestShape``, ``Traits``): GPT 6.3
Astra gets no cache points or forced tool choice, no reasoning block or toolResult status back, and, if it refuses
tools, is asked for the same answer as plain JSON (ADR-185).

No request sets ``thinking``, ``temperature``, ``top_p`` or ``top_k`` (docs/DECISIONS.md ADR-42): every model the
owner may pick (Fable 5.2 and 5.1, Opus 5.5, Sonnet 5.5, Haiku 5.5) refuses a thinking budget, ``thinking: disabled``
or non-default sampling, and runs adaptive thinking when ``thinking`` is left out. ``probe`` makes one small call
first, so a model the account cannot call is found before a job depends on it."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from . import livestatus
from . import usage as usage_mod
from .attachments import OwnerFiles
from .retry import retry
from .schema import check
from .skills import SkillsBlock, compose_system
from .util import TransientError, UserFacingError, log

MODEL_THREADS = 16
# The longest one Converse try may take: far above a slow answer (a long structured answer with adaptive thinking
# takes a few minutes). botocore makes one attempt (the retries are ours) and gives up READ_MARGIN seconds earlier, so
# its pool thread is free before ``wait_for`` gives up and the retry tries again.
CALL_SECONDS = 12 * 60
READ_MARGIN = 30
_POOL = ThreadPoolExecutor(MODEL_THREADS, thread_name_prefix="cf-model")


class ModelError(Exception):
    """The model did not produce a usable answer."""


class OutOfRoom(TransientError):
    """The model reached ``maxTokens`` before its answer was complete."""


# Bedrock's answers when a model or inference profile cannot be called from this account: no model access, a model
# or profile not offered here, or not offered on demand. Throttling and outages are not among them (retry.py).
_UNAVAILABLE_CODES = frozenset({"AccessDeniedException", "ResourceNotFoundException"})
_UNAVAILABLE_WORDS = (
    "not available",
    "isn't available",
    "unavailable",
    "not enabled",
    "isn't enabled",
    "access denied",
    "access to the model",
    "don't have access",
    "do not have access",
    "not authorized",
    "model identifier is invalid",
    "invalid model",
    "model id",
    "inference profile",
    "on-demand throughput",
    "not supported",
    "isn't supported",
    "end of its life",
)


# The model the owner picked, named the way the app names it, for a refusal whose model is not known.
CHOSEN_MODEL = "the Claude model chosen in Settings, Clip making, AI model"
_REGION_NAMES = {"eu-north-1": "Stockholm"}


def model_access_message(label: str = CHOSEN_MODEL, region: str | None = None) -> str:
    """What the owner reads when Bedrock refuses the model because it is not turned on for the account (Bedrock
    model access, not the video's fault): the exact model and place to turn it on, then Try again."""
    where = f" in {_REGION_NAMES[region]} ({region})" if region in _REGION_NAMES else f" in {region}" if region else ""
    who = "Claude" if label.startswith(("Claude", "the Claude")) else label
    return (
        f"{who} is not turned on for your AWS account yet. In AWS, open Amazon Bedrock{where}, go to Model catalog, "
        f"open {label}, and turn on access. Then tap Try again."
    )


class ModelAccessError(Exception):
    """Bedrock refused the model as not turned on for this account; the message names the model and the region and
    is what the owner reads (jobs.failure_message). Not a UserFacingError: the steps that skip one clip on those must
    end the job on this one."""


_MODEL_OPERATIONS = frozenset({"Converse", "ConverseStream", "InvokeModel", "InvokeModelWithResponseStream"})


_REASONING = re.compile(r"<reasoning>.*?</reasoning>", re.DOTALL)


def json_answer(blocks: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The JSON object a model wrote as text instead of calling its tool (fenced or with words around it), or None."""
    text = _REASONING.sub("", "".join(b["text"] for b in blocks if isinstance(b.get("text"), str)))
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        return None
    try:
        value = json.loads(text[start : end + 1])
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


@dataclass(frozen=True)
class Traits:
    """How one model takes a Converse request: config/models.json ``requestShape``. The defaults are Claude's."""

    cache_points: bool = True
    forced_tool_choice: bool = True
    documents: bool = True
    echo_reasoning: bool = True
    tool_result_status: bool = True
    agent_sdk: bool = True
    plain_json_fallback: bool = False
    min_output_tokens: int = 0  # the least ``maxTokens`` a call asks for (0: each call's own)


def _prices() -> usage_mod.Prices:
    """config/models.json as the running job read it, else from the image."""
    meter = usage_mod.current()
    return meter.prices if meter else usage_mod.Prices.load(Path(os.environ.get("CF_CONFIG_DIR", "/app/config")))


def traits_of(model_id: str) -> Traits:
    prices = _prices()
    entry = prices.models.get(prices.resolve(model_id)[0]) or {}
    raw = entry.get("requestShape") or {}
    camel = {name: re.sub(r"_(\w)", lambda m: m.group(1).upper(), name) for name in Traits.__dataclass_fields__}
    defaults = asdict(Traits())
    return Traits(**{name: type(defaults[name])(raw[key]) for name, key in camel.items() if key in raw})


def model_unavailable(e: BaseException) -> bool:
    """True when Bedrock refused a call because the model cannot be used here (access, existence or offer), not
    because the request or the moment was wrong (docs/DECISIONS.md ADR-42)."""
    if isinstance(e, ModelAccessError):
        return True
    response = getattr(e, "response", None)
    if not isinstance(response, dict):
        return False
    op = getattr(e, "operation_name", None)
    if op and op not in _MODEL_OPERATIONS:
        return False  # DynamoDB, Secrets Manager, KMS, S3 ...: an access problem there is not the model's
    err = response.get("Error") or {}
    code = str(err.get("Code") or "")
    if code in _UNAVAILABLE_CODES:
        return True
    msg = f"{err.get('Message') or ''} {e}".lower()
    if "marketplace" in msg and code != "ThrottlingException":
        return True  # a third-party model whose AWS Marketplace subscription is missing or still being made
    if code != "ValidationException":
        return False
    if any(w in msg for w in ("tool", "cache", "image", "token", "document", "reasoning")):
        return False  # a request setting the model does not take (structured switches those off itself)
    return ("model" in msg or "profile" in msg) and any(w in msg for w in _UNAVAILABLE_WORDS)


@dataclass
class Facecam:
    x: float
    y: float
    w: float
    h: float


@dataclass
class FrameLayout:
    facecam: Facecam | None
    scene: str
    # The main speaker's eye line and the top of their head, as fractions of the frame's height (None: no face seen).
    # The renderer puts the eyes a third of the way down (§113).
    eyes: float | None = None
    head: float | None = None


LAYOUT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["has_facecam", "x", "y", "w", "h", "eyes_y", "head_y", "scene"],
    "properties": {
        "has_facecam": {
            "type": "boolean",
            "description": "A webcam box showing the streamer is overlaid on the frame.",
        },
        "x": {"type": "number", "description": "Left edge of the facecam box in pixels of this image."},
        "y": {"type": "number", "description": "Top edge in pixels."},
        "w": {"type": "number", "description": "Width in pixels."},
        "h": {"type": "number", "description": "Height in pixels."},
        "eyes_y": {
            "type": "number",
            "description": "Row in pixels of the main speaker's eyes (their eye line) in this image; 0 when no face is visible.",
        },
        "head_y": {
            "type": "number",
            "description": "Row in pixels of the top of that speaker's head (the hair line); 0 when no face is visible.",
        },
        "scene": {
            "type": "string",
            "enum": ["gameplay", "camera_only", "menu_or_loading", "other"],
            "description": "What fills most of the frame.",
        },
    },
}


PROBE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["ok"],
    "properties": {"ok": {"type": "boolean"}},
}


# A model that is not Claude is probed with what a job really sends, a nested schema and a picture, so a refusal of
# either shows before the job depends on it.
SHAPE_PROBE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["ok"],
    "properties": {
        "ok": {"type": "boolean"},
        "seen": {
            "type": "array",
            "maxItems": 2,
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["what"],
                "properties": {"what": {"type": "string"}},
            },
        },
    },
}
PROBE_JPEG = base64.b64decode(  # a 16x16 grey square
    "/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAg+Pkk+SVVVVVVVVWRdZGhoaGRkZGRoaGhwcHCDg4NwcHBoaHBwfHyDg4+Tj4eHg4eTk5ubm7q6"
    "srLZ2eD/////xABKAAEAAAAAAAAAAAAAAAAAAAAAAQEAAAAAAAAAAAAAAAAAAAAAEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAA"
    "AAAA/8AAEQgAEAAQAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AAA//2Q=="
)


def face_rows(r: dict[str, Any], height: int) -> tuple[float | None, float | None]:
    """The model's eye row and head-top row as fractions of the height, or (None, None) when it saw no face or the rows
    make no sense (eyes must be below the top of the head and inside the frame)."""
    if height <= 0:
        return None, None
    try:
        eyes, head = float(r.get("eyes_y") or 0) / height, float(r.get("head_y") or 0) / height
    except (TypeError, ValueError):
        return None, None
    if not 0.02 < eyes < 0.98 or not 0 <= head < eyes:
        return None, None
    return round(eyes, 4), round(head, 4)


def facecam_from_box(r: dict[str, Any], width: int, height: int) -> FrameLayout:
    """The model's pixel box as fractions of the frame, or no facecam when the box is implausible."""
    scene = str(r.get("scene") or "other")
    eyes, head = face_rows(r, height)
    if not r.get("has_facecam") or width <= 0 or height <= 0:
        return FrameLayout(None, scene, eyes, head)
    x, y, w, h = (float(r.get(k) or 0) for k in ("x", "y", "w", "h"))
    if w < 40 or h < 30:
        return FrameLayout(None, scene, eyes, head)
    f = Facecam(x / width, y / height, w / width, h / height)
    if f.x < 0 or f.y < 0 or f.x + f.w > 1.02 or f.y + f.h > 1.02 or f.w > 0.7 or f.h > 0.8:
        return FrameLayout(None, scene, eyes, head)
    f.w = min(f.w, 1 - f.x)
    f.h = min(f.h, 1 - f.y)
    return FrameLayout(f, scene, eyes, head)


class Bedrock:
    def __init__(self, model_id: str, region: str, client: Any = None, *, cache_points: bool = True) -> None:
        self.model_id = model_id
        self.region = region
        if client is None:
            import boto3
            from botocore.config import Config

            client = boto3.client(
                "bedrock-runtime",
                region_name=region,
                config=Config(
                    connect_timeout=10,
                    read_timeout=CALL_SECONDS - READ_MARGIN,
                    retries={"max_attempts": 1, "mode": "adaptive"},
                ),
            )
        self.client = client
        self.traits = traits_of(model_id)
        self.forced_tool_choice = self.traits.forced_tool_choice
        self.use_tools = True  # False once a ``plain_json_fallback`` model has refused them
        # False for a model that takes none, or whose prompt cache is smaller than the skills block
        self.cache_points = cache_points and self.traits.cache_points
        # The most images one request may carry, once the model has refused more (watch.learn_image_limit). None
        # until then: Bedrock's user guide sets no image count of its own, while the Converse API reference names 20
        # per message, so the first refusal teaches the real number and every later call is sized to it.
        self.image_limit: int | None = None
        self.reachable = False  # set once ``probe`` got an answer

    def _converse(self, kwargs: dict[str, Any]) -> dict[str, Any]:
        r: dict[str, Any] = self.client.converse(**kwargs)
        return r

    async def _call(self, kwargs: dict[str, Any]) -> dict[str, Any]:
        """One Converse answer, tried up to four times on throttling and outages; each try stops waiting after
        ``CALL_SECONDS`` (a TimeoutError, tried again), so a call that never answers can't hold a step forever. A
        model that is not turned on (``model_unavailable``) is not tried again."""
        loop = asyncio.get_running_loop()
        with livestatus.thinking(self.model_id):  # "Claude Opus 5.5 · thinking" on the live line (§31)
            try:
                return await retry(
                    lambda: asyncio.wait_for(loop.run_in_executor(_POOL, self._converse, kwargs), CALL_SECONDS),
                    what="bedrock.converse",
                    attempts=4,
                )
            except Exception as e:
                if model_unavailable(e) and not isinstance(e, ModelAccessError):
                    raise ModelAccessError(model_access_message(self.label(), self.region)) from e
                raise

    def label(self) -> str:
        """The model's name as Settings shows it (config/models.json), or CHOSEN_MODEL for an id it does not list."""
        _, label = _prices().resolve(self.model_id)
        return label if label != self.model_id else CHOSEN_MODEL

    def _log_usage(self, tool: str, r: dict[str, Any]) -> None:
        usage = r.get("usage") or {}
        if usage:
            usage_mod.record(
                self.model_id,
                input=usage.get("inputTokens") or 0,
                output=usage.get("outputTokens") or 0,
                cache_read=usage.get("cacheReadInputTokens") or 0,
                cache_write=usage.get("cacheWriteInputTokens") or 0,
            )
            log(
                "info",
                "bedrock.usage",
                model=self.model_id,
                tool=tool,
                inputTokens=int(usage.get("inputTokens") or 0),
                outputTokens=int(usage.get("outputTokens") or 0),
                cacheReadInputTokens=int(usage.get("cacheReadInputTokens") or 0),
                cacheWriteInputTokens=int(usage.get("cacheWriteInputTokens") or 0),
            )

    async def probe(self, *, skills: SkillsBlock) -> BaseException | None:
        """One small structured call to see whether this model can be called at all, with the owner's skills first
        like every call (it also writes them to the prompt cache for the calls that follow). Returns why the job
        should not use the model, else None. For Claude only an unavailable model is a reason
        (``model_unavailable``): busy, a timeout or a bad answer is not. A model that is not Claude
        (``plain_json_fallback``) is new to the account and its request shape unproven, so any failure is, and it is
        asked with a nested schema and a picture. A model that answered once is not asked again."""
        if self.reachable:
            return None
        unproven = self.traits.plain_json_fallback
        content: list[dict[str, Any]] = [{"text": "Set ok to true."}]
        if unproven:
            content.insert(0, {"image": {"format": "jpeg", "source": {"bytes": PROBE_JPEG}}})
        try:
            await self.structured(
                system="You confirm that you can answer.",
                skills=skills,
                content=content,
                tool="ready",
                description="Say that you are ready.",
                schema=SHAPE_PROBE_SCHEMA if unproven else PROBE_SCHEMA,
                max_tokens=2000,
            )
        except Exception as e:
            if unproven or model_unavailable(e):
                return e
            log("warn", "model.probe_failed", model=self.model_id, error=type(e).__name__, detail=str(e)[:300])
            return None
        self.reachable = True
        return None

    async def structured(
        self,
        *,
        system: str,
        skills: SkillsBlock,
        content: list[dict[str, Any]],
        tool: str,
        description: str,
        schema: dict[str, Any],
        max_tokens: int = 16000,
        files: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """The model's answer as a dict that fits ``schema``, delivered through the tool ``tool``. ``skills`` goes
        first in the system prompt, then ``system``. ``files`` are the owner's attached images and PDFs
        (attachments.py, §52): they follow ``content``, and when Bedrock refuses them the same request is sent once
        more without its pictures and documents (the words stay), then without any of them, so a file never fails the
        call; an ``OwnerFiles`` list records what was dropped."""
        from botocore.exceptions import ClientError

        use_tools = self.use_tools

        def nudge() -> str:
            if use_tools:
                return f"\n\nAnswer only by calling the {tool} tool once, with every required field."
            return f"\n\nAnswer with one JSON object only, no other words, that fits this JSON schema: {json.dumps(schema)}"

        def first() -> list[dict[str, Any]]:
            return [{"role": "user", "content": [*content, *extra, {"text": nudge().strip()}]}]

        extra = list(files or [])
        messages = first()
        max_tokens = max(max_tokens, self.traits.min_output_tokens)
        feedback_text = ""
        tool_config: dict[str, Any] = {
            "tools": [{"toolSpec": {"name": tool, "description": description, "inputSchema": {"json": schema}}}]
        }
        attempt = -1
        while attempt < 2:
            attempt += 1
            kwargs = {
                "modelId": self.model_id,
                "system": compose_system(skills, system, cache_point=self.cache_points),
                "messages": messages,
                "inferenceConfig": {"maxTokens": max_tokens},
            }
            if use_tools:
                tool_config["toolChoice"] = {"tool": {"name": tool}} if self.forced_tool_choice else {"auto": {}}
                kwargs["toolConfig"] = tool_config
            try:
                r = await self._call(kwargs)
            except ClientError as e:
                msg = str(e).lower()
                invalid = e.response.get("Error", {}).get("Code") == "ValidationException"
                # A configuration the model refuses is switched off and the same request sent again; it does not
                # use up one of the three answers.
                if (
                    invalid
                    and self.cache_points
                    and any(w in msg for w in ("cachepoint", "cache point", "cache_point"))
                ):
                    log("info", "bedrock.cache_point_off", model=self.model_id)
                    self.cache_points = False
                    attempt -= 1
                    continue
                if (
                    invalid
                    and self.forced_tool_choice
                    and ("tool_choice" in msg or "toolchoice" in msg or "tool choice" in msg)
                ):
                    log("info", "bedrock.forced_tool_choice_off", model=self.model_id)
                    self.forced_tool_choice = False
                    attempt -= 1
                    continue
                # At any turn: tools may be taken and only the retry's toolUse/toolResult history refused.
                if invalid and self.traits.plain_json_fallback and use_tools and "tool" in msg:
                    log("info", "bedrock.tools_off", model=self.model_id, detail=msg[:300])
                    use_tools = False
                    messages = first()
                    if feedback_text:
                        messages[0]["content"].append({"text": feedback_text})
                    attempt -= 1
                    continue
                if invalid and extra and attempt == 0:
                    log("warn", "bedrock.files_refused", model=self.model_id, files=len(extra), detail=msg[:300])
                    # First only the pictures and documents go: a PDF's words are text blocks and stay. The first
                    # text block is the files' lead-in, so one alone says nothing.
                    words = [b for b in extra if "text" in b]
                    kept = words if 1 < len(words) < len(extra) else []
                    if isinstance(files, OwnerFiles):
                        files.refused = "pictures" if kept else "files"
                    extra = kept
                    messages = first()
                    attempt -= 1
                    continue
                raise
            self.use_tools = use_tools  # only an answered request shows that tools are what was refused
            self._log_usage(tool, r)
            stop = r.get("stopReason")
            if stop in ("guardrail_intervened", "content_filtered") or stop == "refusal":
                raise ModelError("The model declined this request.")
            blocks = ((r.get("output") or {}).get("message") or {}).get("content") or []
            use = next((b["toolUse"] for b in blocks if "toolUse" in b and b["toolUse"].get("name") == tool), None)
            if use is None:
                # Claude is held to its tool call, as before; a model that may have no tools can answer in text.
                value = json_answer(blocks) if self.traits.plain_json_fallback else None
                if value is None:
                    problems = [f"You did not call {tool}." if use_tools else "The answer was not a JSON object."]
                else:
                    problems = check(schema, value)
            else:
                value = use.get("input")
                if isinstance(value, str):
                    try:
                        value = json.loads(value)
                    except ValueError:
                        value = None
                problems = check(schema, value) if isinstance(value, dict) else ["The tool input is not an object."]
            if not problems:
                assert isinstance(value, dict)
                return value
            if attempt == 2:
                break
            # Show the model its own answer and what is wrong with it.
            echo = blocks
            if not self.traits.echo_reasoning:
                echo = [b for b in blocks if "reasoningContent" not in b and b.get("text") != ""]
            messages.append({"role": "assistant", "content": echo or [{"text": "(no answer)"}]})
            feedback_text = "Problems with your last answer: " + "; ".join(problems[:20])
            feedback = "Problems: " + "; ".join(problems[:20]) + nudge()
            # Every tool call in the answer needs its result, or the next request is refused.
            status = {"status": "error"} if self.traits.tool_result_status else {}
            results: list[dict[str, Any]] = [
                {"toolResult": {"toolUseId": b["toolUse"]["toolUseId"], "content": [{"text": feedback}], **status}}
                for b in blocks
                if "toolUse" in b
            ]
            if not results:
                results = [{"text": feedback}]
            messages.append({"role": "user", "content": results})
            if stop == "max_tokens":
                raise OutOfRoom("The model ran out of room for its answer.")
        raise ModelError(f"The model's answer did not fit the expected shape ({'; '.join(problems[:3])}).")

    async def detect_layout(self, jpeg: bytes, width: int, height: int, *, skills: SkillsBlock) -> FrameLayout:
        """Where the facecam is in a frame from a stream, if there is one."""
        r = await self.structured(
            system="You look at frames from livestreams and describe their layout precisely.",
            skills=skills,
            content=[
                {"image": {"format": "jpeg", "source": {"bytes": jpeg}}},
                {
                    "text": f"This is a {width}x{height} frame from a livestream. If a webcam/facecam box showing a "
                    "person is overlaid on the gameplay, give its tight bounding box in pixels of this image "
                    "(x, y = top-left). If the whole frame is a camera shot, or there is no facecam, set "
                    "has_facecam=false and the box to 0. Also say what fills most of the frame. Finally give the row of the main "
                    "speaker's eyes (eyes_y) and of the top of their head (head_y) in pixels of this image, whether the "
                    "face is in a facecam box or fills the frame; 0 for both when no face is visible."
                },
            ],
            tool="report_layout",
            description="Report the frame's layout.",
            schema=LAYOUT_SCHEMA,
            max_tokens=4000,
        )
        return facecam_from_box(r, width, height)


def model_failure(e: Exception) -> UserFacingError:
    """The model's own error goes to the log; the owner gets a plain sentence with the next step."""
    log("warn", "model.failed", error=type(e).__name__, detail=str(e)[:500])
    return UserFacingError("Claude could not finish this step. Tap Try again.")
