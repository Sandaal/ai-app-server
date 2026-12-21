"""The ``app`` object handlers use to reach models (and, later, storage).

    from aiapp import app

    async def chat(req):
        async for token in app.models.chat.stream(req.text, system="Be brief."):
            yield token

Every call is a host call to the core, which holds the provider keys, applies
retry and fallback, and records token usage.
"""

from __future__ import annotations

import asyncio
import contextlib
import contextvars
import datetime
import inspect
import json
import logging
import secrets
import time
import types
import typing
import uuid
from collections.abc import AsyncIterator, Callable, Iterable
from dataclasses import dataclass, field

import grpc
from google.protobuf import struct_pb2

from aiapp import host
from aiapp.request import Event
from aiapp.v1 import worker_pb2 as pb


class ModelError(Exception):
    """A provider call failed after the core's retries and fallback.

    ``code`` "interrupted" means the answer broke after it began: ``partial``
    is the text that came, and ``resume=e.partial`` asks for the rest."""

    def __init__(self, code: str, message: str, retryable: bool, partial: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.partial = partial


Message = dict[str, str]  # {"role": ..., "content": ...}


_JSON_TYPES = {str: "string", int: "integer", float: "number", bool: "boolean", list: "array", dict: "object"}


def _type_schema(t) -> dict:
    origin = typing.get_origin(t)
    if origin in (typing.Union, types.UnionType):
        args = [a for a in typing.get_args(t) if a is not type(None)]
        return _type_schema(args[0]) if len(args) == 1 else {}
    if origin is typing.Literal:
        return {"enum": list(typing.get_args(t))}
    if origin in (list, tuple, set):
        args = typing.get_args(t)
        return {"type": "array", "items": _type_schema(args[0]) if args else {}}
    if origin is dict:
        return {"type": "object"}
    return {"type": _JSON_TYPES[t]} if t in _JSON_TYPES else {}


@dataclass
class Tool:
    """A Python function the model may call."""

    name: str
    description: str
    parameters: dict
    fn: Callable

    @classmethod
    def from_function(cls, fn: Callable, name: str | None = None, description: str | None = None) -> "Tool":
        hints = typing.get_type_hints(fn)
        props, required = {}, []
        for pname, param in inspect.signature(fn).parameters.items():
            if param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD):
                continue
            props[pname] = _type_schema(hints.get(pname, str))
            if param.default is inspect.Parameter.empty:
                required.append(pname)
        doc = inspect.getdoc(fn) or ""
        return cls(
            name=name or fn.__name__,
            description=description or doc.split("\n\n")[0].replace("\n", " "),
            parameters={"type": "object", "properties": props, "required": required},
            fn=fn,
        )

    async def call(self, args: dict):
        result = self.fn(**args)
        if inspect.isawaitable(result):
            result = await result
        return result


@dataclass
class AgentResult:
    text: str  # the model's final answer
    steps: list[dict] = field(default_factory=list)  # {"tool", "arguments", "result", "error"}
    messages: list[dict] = field(default_factory=list)  # the whole conversation, for follow-ups


def _as_text(value) -> str:
    if isinstance(value, str):
        return value
    try:
        return json.dumps(value, default=str)
    except TypeError:
        return str(value)


_IMAGE_MAGIC = [(b"\x89PNG", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif")]


def _image_part(image) -> pb.ImagePart:
    """bytes (type detected), (bytes, mime_type), or {"data": ..., "mime_type": ...}."""
    if isinstance(image, dict):
        data, mime = image["data"], image.get("mime_type")
    elif isinstance(image, tuple):
        data, mime = image
    else:
        data, mime = image, None
    data = bytes(data)
    if not mime:
        mime = next((m for magic, m in _IMAGE_MAGIC if data.startswith(magic)), None)
        if mime is None and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            mime = "image/webp"
    if mime not in ("image/png", "image/jpeg", "image/gif", "image/webp"):
        raise ValueError("images must be PNG, JPEG, GIF or WebP (pass (data, mime_type) if detection fails)")
    return pb.ImagePart(mime_type=mime, data=data)


def build_messages(
    user: str | None,
    system: str | None,
    history: Iterable[Message] | None,
    messages: Iterable[Message] | None,
    images: Iterable | None = None,
) -> list[pb.ChatMessage]:
    out: list[pb.ChatMessage] = []
    if system:
        out.append(pb.ChatMessage(role="system", content=system))
    for m in list(history or ()) + list(messages or ()):
        msg = pb.ChatMessage(role=m["role"], content=m.get("content") or "", tool_call_id=m.get("tool_call_id", ""))
        for tc in m.get("tool_calls") or ():
            msg.tool_calls.append(pb.ToolCallMsg(id=tc["id"], name=tc["name"], arguments_json=json.dumps(tc["arguments"])))
        msg.images.extend(_image_part(im) for im in m.get("images") or ())
        out.append(msg)
    if user is not None or images:
        msg = pb.ChatMessage(role="user", content=user or "")
        msg.images.extend(_image_part(im) for im in images or ())
        out.append(msg)
    if not out:
        raise ValueError("give user=, messages= or history=")
    return out


_residency: contextvars.ContextVar[str | None] = contextvars.ContextVar("aiapp_residency", default=None)


@contextlib.contextmanager
def keep_home():
    """Model calls made inside ``with aiapp.keep_home():`` stay on the server's
    own machines, whatever their text says (gateway.yaml ``residency:``)."""
    token = _residency.set("home")
    try:
        yield
    finally:
        _residency.reset(token)


def _options(temperature=None, max_tokens=None, effort=None, **extra) -> struct_pb2.Struct:
    options = struct_pb2.Struct()
    if extra.get("residency") is None:
        extra.pop("residency", None)
        if _residency.get():
            extra["residency"] = _residency.get()
    elif extra["residency"] not in ("home", "auto"):
        raise ValueError('residency is "home" or "auto"')
    options.update(extra)
    if temperature is not None:
        options["temperature"] = temperature
    if max_tokens is not None:
        options["max_tokens"] = max_tokens
    if effort is not None:
        if effort not in ("low", "medium", "high"):
            raise ValueError('effort is "low", "medium" or "high"')
        options["effort"] = effort
    return options


class Model:
    """A logical model from the manifest's ``models:`` section."""

    def __init__(self, name: str) -> None:
        self.name = name

    async def stream(
        self,
        user: str | None = None,
        *,
        system: str | None = None,
        history: Iterable[Message] | None = None,
        messages: Iterable[Message] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        effort: str | None = None,
        images: Iterable | None = None,
        regex: str | None = None,
        xml: dict | bool | None = None,
        style: bool | None = None,
        resume: str | None = None,
        tier: str | None = None,
        residency: str | None = None,
        tone: str | None = None,
    ) -> AsyncIterator[str]:
        """Yield response text as it streams. ``images`` (bytes, PNG/JPEG/GIF/WebP)
        go with the user message to vision models. ``effort`` ("low", "medium" or
        "high") is how much a reasoning model thinks first; the default is the model's
        ``effort:`` in ai-app.yaml. Raises ModelError on provider failure.

        ``regex`` (the whole answer must match it) or ``xml`` (``{"root": NAME,
        "required": ["root/child", "root/@attr"]}``, or True for any XML) make the
        server check the answer and ask once more when it doesn't match; it then
        comes in one piece, and ModelError(code="invalid_output") means it still
        didn't match. ``style=False`` leaves out the app's style guide;
        ``tone`` names one of its ``style.people`` tones for this call (``""``
        for none), instead of the one the caller chose.

        If the answer breaks after it began, ModelError(code="interrupted") has
        the text so far in ``partial``; call again with ``resume=e.partial`` (and
        the same messages) for the rest.

        For a model with ``tiers:``, the server picks its easy or hard model;
        ``tier="easy"`` or ``"hard"`` chooses for this call.

        ``residency="home"`` keeps this call on the server's own machines when
        gateway.yaml has ``residency:``; see also ``aiapp.keep_home()``."""
        extra = {k: v for k, v in (("regex", regex), ("xml", xml), ("style", style), ("resume", resume), ("tier", tier), ("residency", residency), ("tone", tone)) if v is not None}
        options = _options(temperature, max_tokens, effort, **extra)
        req = pb.ChatRequest(
            invocation_id=host.current_invocation.get(),
            model=self.name,
            messages=build_messages(user, system, history, messages, images),
            options=options,
        )
        c = host.client()
        sent = []
        async for chunk in _chat_chunks(c, req):
            kind = chunk.WhichOneof("kind")
            if kind == "delta":
                sent.append(chunk.delta)
                yield chunk.delta
            elif kind == "error":
                raise ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable, "".join(sent))

    async def best_of(
        self,
        user: str | None = None,
        *,
        n: int = 3,
        pick: str = "vote",
        vote_on: str | None = None,
        criteria: str | None = None,
        judge: str | None = None,
        max_total_tokens: int | None = None,
        schema=None,
        system: str | None = None,
        history: Iterable[Message] | None = None,
        messages: Iterable[Message] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        effort: str | None = None,
        images: Iterable | None = None,
        style: bool | None = None,
    ) -> "BestOf":
        """Ask the same question ``n`` times (2 to 8) and answer with one of the answers.

        ``pick="vote"`` takes the answer most attempts agree on: the whole answer
        (case and spacing ignored), the first group of ``vote_on`` (a regular
        expression, e.g. ``r"ANSWER: (.+)"``), or the JSON for ``schema``.
        ``pick="judge"`` has the ``judge`` model (default: the app's judge, else
        this one) choose against ``criteria``. ``max_total_tokens`` caps all
        attempts together: they then run one after another and stop when it is
        spent, or when a vote already has a majority. Attempts use temperature
        0.8 unless ``temperature`` is given. Raises ModelError when every attempt failed.
        """
        spec = {"n": n, "pick": pick}
        for k, v in (("vote_on", vote_on), ("criteria", criteria), ("judge_model", judge), ("max_tokens", max_total_tokens)):
            if v is not None:
                spec[k] = v
        extra = {"attempts": spec}
        if schema is not None:
            extra["json_schema"] = schema.model_json_schema() if hasattr(schema, "model_json_schema") else schema
        if style is not None:
            extra["style"] = style
        req = pb.ChatRequest(invocation_id=host.current_invocation.get(), model=self.name,
                             messages=build_messages(user, system, history, messages, images),
                             options=_options(temperature, max_tokens, effort, **extra))
        c = host.client()
        text, usage = "", None
        try:
            async for chunk in _chat_chunks(c, req):
                kind = chunk.WhichOneof("kind")
                if kind == "delta":
                    text += chunk.delta
                elif kind == "usage":
                    usage = chunk.usage
                elif kind == "error":
                    raise ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable)
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
                raise ValueError(e.details()) from None
            raise
        u = usage or pb.Usage()
        return BestOf(text, u.attempts, u.chosen, u.agreement, u.cost_usd, u.extra_cost_usd, list(u.candidates), u.reason)

    async def batch(
        self,
        requests: Iterable,
        *,
        then: str | None = None,
        system: str | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        effort: str | None = None,
        style: bool | None = None,
    ) -> "Batch":
        """Send many requests at once, answered within a day at the provider's batch price.

        Each request is a str (the user message) or a dict with ``user`` (or
        ``messages``), and optionally ``id``, ``system``, ``temperature``,
        ``max_tokens`` and ``effort``; the keyword arguments are the defaults.
        Returns at once with the Batch (``status`` "queued"); ``then`` names a job
        in ai-app.yaml that runs when the batch ends, with payload
        ``{"batch": ID}``. Read the results with ``await app.batches.get(ID)``.
        If the model's provider has no batch API, the server runs the requests
        itself at the normal price."""
        items = []
        for i, r in enumerate(requests):
            if isinstance(r, str):
                r = {"user": r}
            extra = {"style": style} if style is not None else {}
            items.append(pb.BatchItem(
                id=str(r.get("id", i)),
                messages=build_messages(r.get("user"), r.get("system", system), None, r.get("messages")),
                options=_options(r.get("temperature", temperature), r.get("max_tokens", max_tokens), r.get("effort", effort), **extra),
            ))
        c = host.client()
        req = pb.ModelBatchRequest(invocation_id=host.current_invocation.get(), model=self.name, requests=items, then=then or "")
        return Batch._of(await _batch_call(c.stub.ModelBatch(req, metadata=c.metadata)))

    async def json(
        self,
        user: str | None = None,
        *,
        schema,
        name: str = "output",
        system: str | None = None,
        history: Iterable[Message] | None = None,
        messages: Iterable[Message] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        effort: str | None = None,
        images: Iterable | None = None,
    ):
        """Ask for JSON matching schema and return it parsed (``images`` as in stream).

        schema is a JSON Schema dict, or a Pydantic model class (then an instance
        of it is returned). The core validates the model's answer and retries
        once with the validation error; ModelError(code="invalid_output") means
        it still did not match.
        """
        model_cls = schema if hasattr(schema, "model_json_schema") else None
        schema_dict = model_cls.model_json_schema() if model_cls else schema
        options = _options(temperature, max_tokens, effort, json_schema=schema_dict, schema_name=name)
        req = pb.ChatRequest(
            invocation_id=host.current_invocation.get(),
            model=self.name,
            messages=build_messages(user, system, history, messages, images),
            options=options,
        )
        c = host.client()
        text = []
        async for chunk in _chat_chunks(c, req):
            kind = chunk.WhichOneof("kind")
            if kind == "delta":
                text.append(chunk.delta)
            elif kind == "error":
                raise ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable)
        data = json.loads("".join(text))
        return model_cls.model_validate(data) if model_cls else data

    async def ui(
        self,
        user: str | None = None,
        *,
        data=None,
        system: str | None = None,
        history: Iterable[Message] | None = None,
        temperature: float | None = None,
        max_tokens: int | None = None,
        effort: str | None = None,
    ) -> dict:
        """Ask for a page (ADR 0118): charts, tables, forms and text from a
        fixed set of safe components, built from ``data`` (any JSON). The core
        gives the model the components and the app's routes, and returns the
        page cleaned of anything that isn't safe. Return it with ``ui_page``.
        """
        extra = {"ui": True}
        if data is not None:
            extra["data"] = json.loads(json.dumps(data, default=str))
        options = _options(temperature, max_tokens, effort, **extra)
        req = pb.ChatRequest(
            invocation_id=host.current_invocation.get(),
            model=self.name,
            messages=build_messages(user, system, history, None, None),
            options=options,
        )
        c = host.client()
        text = []
        async for chunk in _chat_chunks(c, req):
            kind = chunk.WhichOneof("kind")
            if kind == "delta":
                text.append(chunk.delta)
            elif kind == "error":
                raise ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable)
        return json.loads("".join(text))

    async def run(
        self,
        user: str | None = None,
        *,
        tools: Iterable[Callable | Tool] = (),
        mcp: bool = True,
        system: str | None = None,
        history: Iterable[Message] | None = None,
        max_steps: int = 8,
        temperature: float | None = None,
        effort: str | None = None,
    ) -> AgentResult:
        """Let the model use tools until it can answer.

        tools are Python functions (or @app.tool ones); with mcp=True the
        app's MCP servers' tools are offered too. Each round the model either
        answers (done) or asks for tool calls, which run and are fed back. A
        failing tool is reported to the model as an error rather than raised.
        """
        local = {t.name: t for t in (x if isinstance(x, Tool) else Tool.from_function(x) for x in tools)}
        offered = [pb.ToolDef(name=t.name, description=t.description, parameters_json=json.dumps(t.parameters))
                   for t in local.values()]
        c = host.client()
        if mcp:
            listed = await c.stub.ToolList(pb.ToolListRequest(), metadata=c.metadata)
            offered += [t for t in listed.tools if t.name not in local]
        convo: list[dict] = list(history or ())
        if user is not None:
            convo.append({"role": "user", "content": user})
        steps: list[dict] = []
        for _ in range(max_steps):
            reply = await self.turn(convo, tools=offered, system=system, temperature=temperature, effort=effort)
            answer, calls = reply["text"], reply["calls"]
            if not calls:
                convo.append({"role": "assistant", "content": answer})
                return AgentResult(answer, steps, convo)
            convo.append({"role": "assistant", "content": answer, "tool_calls": calls})
            for call in calls:
                step = {"tool": call["name"], "arguments": call["arguments"], "result": None, "error": None}
                try:
                    if call["name"] in local:
                        result = _as_text(await local[call["name"]].call(call["arguments"]))
                    else:
                        resp = await c.stub.ToolCall(pb.ToolCallRequest(
                            invocation_id=host.current_invocation.get(), name=call["name"],
                            arguments_json=json.dumps(call["arguments"])), metadata=c.metadata)
                        result = resp.content
                        if resp.is_error:
                            step["error"] = result
                except Exception as e:  # report to the model; it may retry or answer anyway
                    result = f"Error: {type(e).__name__}: {e}"
                    step["error"] = result
                step["result"] = result[:65536]  # whole, up to 64 KB: a skill made from the run needs it
                steps.append(step)
                convo.append({"role": "tool", "tool_call_id": call["id"], "content": result})
        raise ModelError("max_steps", f"no answer after {max_steps} rounds of tool calls", False)

    async def turn(self, messages: list[dict], *, tools=(), system: str | None = None,
                   temperature: float | None = None, effort: str | None = None) -> dict:
        """One model turn: returns {"text": ..., "calls": [{"id", "name", "arguments"}]}.

        tools are ToolDef messages or {"name", "description", "parameters"}
        dicts. The result is plain JSON, so it can be saved as a workflow step.
        """
        defs = [t if isinstance(t, pb.ToolDef) else pb.ToolDef(
            name=t["name"], description=t.get("description", ""), parameters_json=json.dumps(t.get("parameters") or {}))
            for t in tools]
        options = _options(temperature, None, effort)
        req = pb.ChatRequest(invocation_id=host.current_invocation.get(), model=self.name,
                             messages=build_messages(None, system, messages, None), options=options, tools=defs)
        c = host.client()
        text, calls = [], []
        async for chunk in _chat_chunks(c, req):
            kind = chunk.WhichOneof("kind")
            if kind == "delta":
                text.append(chunk.delta)
            elif kind == "tool_call":
                tc = chunk.tool_call
                calls.append({"id": tc.id, "name": tc.name, "arguments": json.loads(tc.arguments_json or "{}")})
            elif kind == "error":
                raise ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable)
        return {"text": "".join(text), "calls": calls}

    async def complete(self, user: str | None = None, **kwargs) -> str:
        """Return the whole response as one string."""
        return "".join([t async for t in self.stream(user, **kwargs)])

    async def transcribe(
        self, audio: bytes, *, filename: str = "audio.mp3", language: str | None = None, prompt: str | None = None,
    ) -> Transcript:
        """Turn a recording (mp3, m4a, wav, webm, ogg, flac; up to 25 MB) into text.
        ``language`` is an ISO-639-1 hint; ``prompt`` lists names and terms to spell right."""
        c = host.client()
        try:
            r = await c.stub.Transcribe(
                pb.TranscribeRequest(invocation_id=host.current_invocation.get(), model=self.name, audio=bytes(audio),
                                     filename=filename, language=language or "", prompt=prompt or ""),
                metadata=c.metadata,
            )
        except grpc.aio.AioRpcError as e:
            _raise_budget(e)
            if e.code() in (grpc.StatusCode.UNAVAILABLE, grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.NOT_FOUND):
                raise ModelError("transcription_error", e.details(), e.code() == grpc.StatusCode.UNAVAILABLE) from None
            raise
        return Transcript(r.text, r.language, r.duration_seconds,
                          [{"start": s.start, "end": s.end, "text": s.text} for s in r.segments])

    async def embed(self, inputs: list[str]) -> list[list[float]]:
        """Embed each input string."""
        c = host.client()
        try:
            resp = await c.stub.Embed(
                pb.EmbedRequest(invocation_id=host.current_invocation.get(), model=self.name, inputs=inputs),
                metadata=c.metadata,
            )
        except grpc.aio.AioRpcError as e:
            _raise_budget(e)
            raise
        return [list(v.values) for v in resp.vectors]


@dataclass(frozen=True)
class Transcript:
    """The text of a recording; segments are timed pieces when the provider gives them."""

    text: str
    language: str = ""
    duration_seconds: float = 0.0
    segments: list[dict] = field(default_factory=list)  # {"start", "end", "text"}


@dataclass(frozen=True)
class BestOf:
    """The answer chosen from several attempts (Model.best_of)."""

    text: str
    attempts: int  # attempts made (fewer than n when the token cap or a majority stopped them)
    chosen: int  # which attempt was used, from 1
    agreement: float  # share of attempts that gave this answer (0 when the judge chose a unique one)
    cost_usd: float  # all attempts, and the judge
    extra_cost_usd: float  # beyond the chosen attempt's own cost
    candidates: list[str] = field(default_factory=list)  # every attempt's answer ("" if it failed)
    reason: str = ""  # why the judge chose it


@dataclass(frozen=True)
class Claim:
    """One sentence of an answer, checked against the passages (app.check_claims)."""

    text: str
    verdict: str  # supported, partial, unsupported, contradicted or unclear
    cites: list[int] = field(default_factory=list)  # the passage numbers it cites, as in [1]
    passage: int | None = None  # the passage that supports or contradicts it
    quote: str = ""  # the words of that passage
    reason: str = ""


@dataclass(frozen=True)
class ClaimCheck:
    """An answer's claims, and the share supported.

    ``confidence`` is None where it wouldn't be reliable: no passages, no
    claims, or a check unsure about more than a third of them; ``note`` says why.
    """

    claims: list[Claim]
    confidence: float | None
    note: str = ""

    @property
    def unsupported(self) -> list[Claim]:
        """Claims the passages don't back: unsupported, contradicted or unclear."""
        return [c for c in self.claims if c.verdict not in ("supported", "partial")]

    def to_dict(self) -> dict:
        """For set_metadata: {"confidence", "note", "claims": [{"text", "verdict", ...}]}."""
        return {"confidence": None if self.confidence is None else round(self.confidence, 3), "note": self.note,
                "claims": [{"text": c.text, "verdict": c.verdict, "cites": c.cites, "passage": c.passage,
                            "quote": c.quote, "reason": c.reason} for c in self.claims]}


def _raise_budget(e: grpc.aio.AioRpcError) -> None:
    if e.code() == grpc.StatusCode.RESOURCE_EXHAUSTED:
        raise ModelError("budget_exceeded", e.details(), False) from None


async def _chat_chunks(c, req):
    """The ChatStream chunks; a used-up model budget raises ModelError("budget_exceeded")."""
    try:
        async for chunk in c.stub.ChatStream(req, metadata=c.metadata):
            yield chunk
    except grpc.aio.AioRpcError as e:
        _raise_budget(e)
        raise


class _Models:
    def __init__(self) -> None:
        self._models: dict[str, Model] = {}

    def __getitem__(self, name: str) -> Model:
        if name not in self._models:
            self._models[name] = Model(name)
        return self._models[name]

    def __getattr__(self, name: str) -> Model:
        if name.startswith("_"):
            raise AttributeError(name)
        return self[name]


class KVError(Exception):
    """A key-value operation failed (e.g. a key holding the wrong kind of value)."""


class QuotaExceeded(KVError):
    """The app is over a storage or vector quota set by the operator; reads still work."""


class LeaseHeld(KVError):
    """The lease is held by someone else."""


async def _kv_call(fn, request):
    c = host.client()
    try:
        return await fn(c.stub)(request, metadata=c.metadata)
    except grpc.aio.AioRpcError as e:
        if e.code() == grpc.StatusCode.RESOURCE_EXHAUSTED:
            raise QuotaExceeded(e.details()) from None
        if e.code() in (grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.INVALID_ARGUMENT):
            raise KVError(e.details()) from None
        raise


def _b(v: bytes | str) -> bytes:
    return v.encode("utf-8") if isinstance(v, str) else bytes(v)


@dataclass(frozen=True)
class Lease:
    """A held lease. ``token`` grows with every new holder: pass it to the
    systems you write to, so they can reject a holder whose lease expired."""

    key: str
    owner: str
    token: int
    namespace: str = "default"


class KV:
    """The app's private key-value store and data structures.

    Plain values: ``get``, ``put``, ``delete``, ``cas``. Data structures, each
    stored per element and updated atomically: hashes (``hset``...), lists
    (``lpush``...), sets (``sadd``...), sorted sets (``zadd``...), counters
    (``incr``) and leases (``lease``). ``expire``/``ttl``/``type`` apply to
    data structures; ``put(ttl=...)`` sets a plain value's expiry. Values are
    bytes; str is UTF-8 encoded. Every method takes ``namespace=`` (default
    "default").
    """

    async def get(self, key: str, *, namespace: str = "default") -> bytes | None:
        resp = await _kv_call(lambda s: s.KVGet, pb.KVGetRequest(namespace=namespace, key=key))
        return bytes(resp.value) if resp.found else None

    async def put(self, key: str, value: bytes | str, *, namespace: str = "default", ttl: int = 0) -> None:
        """Store value; ttl (seconds) > 0 makes it expire."""
        await _kv_call(
            lambda s: s.KVPut, pb.KVPutRequest(namespace=namespace, key=key, value=_b(value), ttl_seconds=ttl)
        )

    async def delete(self, key: str, *, namespace: str = "default") -> None:
        """Delete the plain value and any data structure named key."""
        await _kv_call(lambda s: s.KVDelete, pb.KVDeleteRequest(namespace=namespace, key=key))
        await self._op("delete", key, namespace)

    async def _op(self, op: str, key: str, namespace: str, **fields) -> pb.KVOpResponse:
        return await _kv_call(lambda s: s.KVOp, pb.KVOpRequest(namespace=namespace, key=key, op=op, **fields))

    # --- plain values ---

    async def cas(
        self, key: str, expected: bytes | str | None, value: bytes | str | None, *,
        namespace: str = "default", ttl: float = 0,
    ) -> bool:
        """Compare-and-set: write value only if the current value equals
        expected (None: only if the key doesn't exist). value None deletes.
        Returns whether the write happened."""
        f = {"ttl_ms": int(ttl * 1000)}
        if expected is None:
            f["expect_absent"] = True
        else:
            f["expected"] = _b(expected)
        if value is None:
            f["delete_value"] = True
        else:
            f["value"] = _b(value)
        return (await self._op("cas", key, namespace, **f)).ok

    # --- any data structure ---

    async def type(self, key: str, *, namespace: str = "default") -> str | None:
        """'hash', 'list', 'set', 'zset', 'counter' or 'lease'; None if missing."""
        return (await self._op("type", key, namespace)).text or None

    async def expire(self, key: str, ttl: float, *, namespace: str = "default") -> bool:
        """Expire the data structure after ttl seconds (0 removes the expiry)."""
        return (await self._op("expire", key, namespace, ttl_ms=int(ttl * 1000))).ok

    async def ttl(self, key: str, *, namespace: str = "default") -> float | None:
        """Seconds until the structure expires; -1 if it never does; None if missing."""
        r = await self._op("ttl", key, namespace)
        if not r.ok:
            return None
        return -1 if r.n < 0 else r.n / 1000

    async def len(self, key: str, *, namespace: str = "default") -> int:
        """Number of elements in a hash, list, set or sorted set (0 if missing)."""
        return (await self._op("len", key, namespace)).n

    # --- counters ---

    async def incr(self, key: str, by: int = 1, *, namespace: str = "default") -> int:
        """Atomically add by (may be negative) and return the new value."""
        return (await self._op("incr", key, namespace, delta=float(by))).n

    # --- hashes ---

    async def hset(self, key: str, fields: dict[str, bytes | str], *, namespace: str = "default") -> int:
        """Set fields; returns how many were new."""
        names = list(fields)
        return (await self._op("hset", key, namespace, fields=names, values=[_b(fields[n]) for n in names])).n

    async def hget(self, key: str, field: str, *, namespace: str = "default") -> bytes | None:
        r = await self._op("hget", key, namespace, fields=[field])
        return bytes(r.value) if r.ok else None

    async def hgetall(self, key: str, *, namespace: str = "default") -> dict[str, bytes]:
        r = await self._op("hgetall", key, namespace)
        return {f: bytes(v) for f, v in zip(r.fields, r.values)}

    async def hdel(self, key: str, *fields: str, namespace: str = "default") -> int:
        return (await self._op("hdel", key, namespace, fields=list(fields))).n

    # --- lists ---

    async def lpush(self, key: str, *values: bytes | str, namespace: str = "default") -> int:
        """Insert at the head (the last value given ends up first); returns the length."""
        return (await self._op("lpush", key, namespace, values=[_b(v) for v in values])).n

    async def rpush(self, key: str, *values: bytes | str, namespace: str = "default") -> int:
        """Append at the tail; returns the length."""
        return (await self._op("rpush", key, namespace, values=[_b(v) for v in values])).n

    async def lpop(self, key: str, count: int = 1, *, namespace: str = "default") -> list[bytes]:
        return [bytes(v) for v in (await self._op("lpop", key, namespace, count=count)).values]

    async def rpop(self, key: str, count: int = 1, *, namespace: str = "default") -> list[bytes]:
        return [bytes(v) for v in (await self._op("rpop", key, namespace, count=count)).values]

    async def lrange(self, key: str, start: int = 0, stop: int = -1, *, namespace: str = "default") -> list[bytes]:
        """Elements start..stop inclusive; negative indexes count from the end."""
        return [bytes(v) for v in (await self._op("lrange", key, namespace, start=start, stop=stop)).values]

    # --- sets ---

    async def sadd(self, key: str, *members: str, namespace: str = "default") -> int:
        return (await self._op("sadd", key, namespace, fields=list(members))).n

    async def srem(self, key: str, *members: str, namespace: str = "default") -> int:
        return (await self._op("srem", key, namespace, fields=list(members))).n

    async def sismember(self, key: str, member: str, *, namespace: str = "default") -> bool:
        return (await self._op("sismember", key, namespace, fields=[member])).ok

    async def smembers(self, key: str, *, namespace: str = "default") -> list[str]:
        return list((await self._op("smembers", key, namespace)).fields)

    # --- sorted sets ---

    async def zadd(self, key: str, members: dict[str, float], *, namespace: str = "default") -> int:
        """Set scores; returns how many members were new."""
        names = list(members)
        return (await self._op("zadd", key, namespace, fields=names, scores=[float(members[n]) for n in names])).n

    async def zincrby(self, key: str, member: str, by: float, *, namespace: str = "default") -> float:
        return (await self._op("zincrby", key, namespace, fields=[member], delta=float(by))).score

    async def zscore(self, key: str, member: str, *, namespace: str = "default") -> float | None:
        r = await self._op("zscore", key, namespace, fields=[member])
        return r.score if r.ok else None

    async def zrem(self, key: str, *members: str, namespace: str = "default") -> int:
        return (await self._op("zrem", key, namespace, fields=list(members))).n

    async def zrange(
        self, key: str, start: int = 0, stop: int = -1, *, reverse: bool = False, namespace: str = "default"
    ) -> list[tuple[str, float]]:
        """Members by rank (lowest score first, or highest with reverse=True)."""
        r = await self._op("zrange", key, namespace, start=start, stop=stop, reverse=reverse)
        return list(zip(r.fields, r.scores))

    async def zrangebyscore(
        self, key: str, min: float = float("-inf"), max: float = float("inf"), *,
        offset: int = 0, limit: int = 0, reverse: bool = False, namespace: str = "default",
    ) -> list[tuple[str, float]]:
        """Members with min <= score <= max."""
        r = await self._op("zrangebyscore", key, namespace, min=min, max=max, offset=offset, count=limit, reverse=reverse)
        return list(zip(r.fields, r.scores))

    # --- leases ---

    async def acquire(self, key: str, ttl: float, *, owner: str | None = None, namespace: str = "default") -> Lease | None:
        """Take or renew a lease for ttl seconds. Returns it, or None if someone else holds it."""
        owner = owner or _OWNER
        r = await self._op("acquire", key, namespace, owner=owner, ttl_ms=int(ttl * 1000))
        return Lease(key, owner, r.n, namespace) if r.ok else None

    async def release(self, lease: Lease) -> bool:
        """Free the lease if it is still held with this token."""
        return (await self._op("release", lease.key, lease.namespace, owner=lease.owner, token=lease.token)).ok

    @contextlib.asynccontextmanager
    async def lease(self, key: str, ttl: float, *, owner: str | None = None, namespace: str = "default"):
        """``async with app.kv.lease("nightly-report", 60) as lease:`` runs the
        block only while holding the lease (raises LeaseHeld otherwise) and
        releases it afterwards. Keep the block shorter than ttl, or renew with
        ``acquire`` and ``owner=lease.owner``. Each block is its own owner, so it
        also keeps out other requests in the same worker process."""
        got = await self.acquire(key, ttl, owner=owner or f"{_OWNER}-{uuid.uuid4().hex[:12]}", namespace=namespace)
        if got is None:
            raise LeaseHeld(f"lease {key!r} is held by someone else")
        try:
            yield got
        finally:
            await self.release(got)


# Default lease owner: unique per worker process.
_OWNER = f"worker-{uuid.uuid4().hex[:12]}"


@dataclass(frozen=True)
class Hit:
    id: str
    score: float  # ranking score for the mode used (cosine, BM25, or fused)
    text: str
    metadata: dict[str, str]
    similarity: float = 0.0  # cosine similarity to the query, when known
    keyword: float = 0.0  # BM25 score; 0 when no query word matched
    rerank: float = 0.0  # the re-ranking model's score (then also the score); 0 when not re-ranked
    reranked: bool = False  # True when a re-ranking model chose these hits


def _struct(d: dict | None) -> struct_pb2.Struct:
    s = struct_pb2.Struct()
    if d:
        s.update(d)
    return s


class Vectors:
    """The app's private vector collections. Ingested documents are in "sources"."""

    async def search(
        self,
        collection: str,
        query: str | list[float],
        k: int = 5,
        *,
        filter: dict[str, str] | None = None,
        mode: str = "vector",
        rerank: str | bool | None = None,
        candidates: int = 0,
    ) -> list[Hit]:
        """Best matches first.

        mode="vector" ranks by meaning (a text query is embedded with the app's
        "embedding" model), "keyword" by shared words (BM25, no embedding call),
        and "hybrid" fuses both, which finds exact terms like product codes that
        embeddings blur.

        Re-ranking reads the question together with each of the best
        ``candidates`` results and keeps the best ``k``: slower, and better
        ranked. By default the app's ``search: rerank:`` setting applies;
        ``rerank=True`` requires it (an error without one), ``rerank="model"``
        uses one of the app's re-ranking models, and ``rerank=False`` turns it
        off for this call. It needs a text query.
        """
        if rerank is False:
            rerank = "none"
        elif rerank is True:
            rerank = "default"
        elif rerank is None:
            rerank = ""
        req = pb.VectorSearchRequest(
            collection=collection, k=k, filter=_struct(filter), mode=mode, rerank=rerank, candidates=candidates
        )
        if isinstance(query, str):
            req.query_text = query
        else:
            req.query_vector.values.extend(query)
        c = host.client()
        resp = await c.stub.VectorSearch(req, metadata=c.metadata)
        return [
            Hit(h.id, h.score, h.text, {k: str(v) for k, v in h.metadata.items()}, h.similarity, h.keyword, h.rerank, h.reranked)
            for h in resp.hits
        ]

    async def upsert(self, collection: str, records: list[dict]) -> int:
        """records: [{"id", "text", optional "vector", optional "metadata"}]. Missing vectors are embedded."""
        out = []
        for r in records:
            rec = pb.VectorRecord(id=r["id"], text=r.get("text", ""), metadata=_struct(r.get("metadata")))
            if r.get("vector"):
                rec.vector.values.extend(r["vector"])
            out.append(rec)
        c = host.client()
        resp = await c.stub.VectorUpsert(
            pb.VectorUpsertRequest(collection=collection, records=out), metadata=c.metadata
        )
        return resp.upserted

    async def delete(
        self,
        collection: str,
        ids: list[str] | None = None,
        *,
        filter: dict[str, str] | None = None,
        all: bool = False,
    ) -> int:
        """Remove records; returns how many. Give exactly one of:

        ids     the records with these ids (missing ids are ignored),
        filter  every record whose metadata matches, e.g. {"source": path}
                for all chunks of one ingested document,
        all     True to empty the collection.
        """
        req = pb.VectorDeleteRequest(collection=collection, ids=list(ids or []), filter=_struct(filter), all=all)
        c = host.client()
        resp = await c.stub.VectorDelete(req, metadata=c.metadata)
        return resp.deleted


@dataclass(frozen=True)
class FileInfo:
    name: str
    size: int
    content_type: str
    metadata: dict[str, str]
    sha256: str
    created_ms: int
    updated_ms: int
    store: str  # local, s3 or azure_blob


def _file_info(i) -> FileInfo:
    return FileInfo(i.name, i.size, i.content_type, dict(i.metadata), i.sha256, i.created_unix_ms, i.updated_unix_ms, i.store)


class TableConflict(Exception):
    """A write's if_version didn't match: someone changed (or created) the document first."""


@dataclass(frozen=True)
class TableDoc:
    id: str
    version: int
    data: dict
    updated_ms: int


@dataclass(frozen=True)
class TablePage:
    docs: list
    next: str | None  # pass as after= for the next page


def _tdoc(d) -> TableDoc:
    return TableDoc(d.id, d.version, json.loads(d.json) if d.json else {}, d.updated_unix_ms)


async def _table_tx(ops: list[dict]) -> list[TableDoc]:
    req = pb.TableTxRequest()
    for o in ops:
        op = req.ops.add(op=o["op"], table=o["table"], id=o["id"])
        if o.get("data") is not None:
            op.json = json.dumps(o["data"]).encode("utf-8")
        if o.get("if_version") is not None:
            op.if_version = o["if_version"]
    c = host.client()
    try:
        r = await c.stub.TableTx(req, metadata=c.metadata)
    except grpc.aio.AioRpcError as e:
        if e.code() == grpc.StatusCode.ABORTED:
            raise TableConflict(e.details()) from None
        raise
    return [_tdoc(d) for d in r.docs]


@dataclass(frozen=True)
class CleanResult:
    """What app.table(name).clean did with a record (ADR 0110).

    ``status`` is new (stored as a record of its own), duplicate (the same as
    stored record ``id``; merged unless on_duplicate: keep), review (held for
    a person: ``review`` names it) or invalid (a required field is missing or
    unreadable: nothing stored). ``record`` is the cleaned record.
    """

    status: str
    id: str | None
    record: dict
    score: float = 0.0
    match: dict | None = None  # {"id", "score", "fields": {field: similarity}, "record"}
    changes: list = field(default_factory=list)  # {"field", "from", "to"}
    problems: list = field(default_factory=list)  # {"field", "value", "problem"}
    lookups: list = field(default_factory=list)  # {"field", "table", "id", "score", "status"}
    review: str | None = None
    reasons: list = field(default_factory=list)
    dry_run: bool = False

    @property
    def stored(self) -> bool:
        """The record is in the table now: new, or merged into a duplicate."""
        return not self.dry_run and self.status in ("new", "duplicate")


class Table:
    """A table of JSON documents: app.tables("claims"). Declare indexes under tables: in ai-app.yaml."""

    def __init__(self, name: str) -> None:
        self.name = name

    async def put(self, id: str, data: dict, *, if_version: int | None = None) -> TableDoc:
        """Create or replace. if_version: 0 = only if new; n = only if still at version n (else TableConflict)."""
        return (await _table_tx([{"op": "put", "table": self.name, "id": id, "data": data, "if_version": if_version}]))[0]

    async def create(self, id: str, data: dict) -> TableDoc:
        return await self.put(id, data, if_version=0)

    async def get(self, id: str) -> TableDoc | None:
        c = host.client()
        r = await c.stub.TableGet(pb.TableGetRequest(table=self.name, id=id), metadata=c.metadata)
        return _tdoc(r.doc) if r.found else None

    async def delete(self, id: str, *, if_version: int | None = None) -> bool:
        return bool(await _table_tx([{"op": "delete", "table": self.name, "id": id, "if_version": if_version}]))

    async def find(
        self, where: dict | None = None, *, order_by: str = "", desc: bool = False, limit: int = 50,
        after: str | None = None, range: dict | None = None,
    ) -> TablePage:
        """Equality on an index's fields, ordered by its order_by; range: {"gte": .., "lt": ..} on order_by."""
        req = pb.TableFindRequest(table=self.name, order_by=order_by, desc=desc, limit=limit, after=after or "",
                                  where_json=json.dumps(where or {}).encode("utf-8"),
                                  range_json=json.dumps(range or {}).encode("utf-8"))
        c = host.client()
        r = await c.stub.TableFind(req, metadata=c.metadata)
        return TablePage([_tdoc(d) for d in r.docs], r.next or None)

    async def clean(self, record: dict, *, id: str | None = None, dry_run: bool = False) -> CleanResult:
        """Clean a record into this table (tables: NAME: clean: in ai-app.yaml): normalize its fields,
        complete them from lookups, and store it, unless it is already there or a person must decide.
        dry_run: say what would happen, write nothing."""
        req = pb.CleanRecordRequest(invocation_id=host.current_invocation.get(), table=self.name, id=id or "",
                                    record_json=json.dumps(record, default=str).encode("utf-8"), dry_run=dry_run)
        c = host.client()
        try:
            r = await c.stub.CleanRecord(req, metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            _raise_budget(e)
            if e.code() in (grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.INVALID_ARGUMENT):
                raise ValueError(e.details()) from None
            if e.code() == grpc.StatusCode.ABORTED:
                raise TableConflict(e.details()) from None
            raise
        d = json.loads(r.result_json)
        return CleanResult(status=d["status"], id=d.get("id") or None, record=d.get("record") or {}, score=d.get("score", 0.0),
                           match=d.get("match"), changes=d.get("changes") or [], problems=d.get("problems") or [],
                           lookups=d.get("lookups") or [], review=d.get("review") or None, reasons=d.get("reasons") or [],
                           dry_run=bool(d.get("dry_run")))


class Tables:
    """app.tables("claims") is a Table; transaction() writes several documents, all or none."""

    def __call__(self, name: str) -> Table:
        return Table(name)

    async def transaction(self, ops: list[dict]) -> list[TableDoc]:
        """ops: {"op": "put" or "delete", "table", "id", "data" (put), "if_version" (optional)}."""
        return await _table_tx(ops)


@dataclass
class BatchResult:
    """One request's answer (text), or why it has none (error)."""

    id: str
    text: str = ""
    error: str = ""


@dataclass
class Batch:
    """A batch of model requests: ``status`` is queued, running, done, failed or canceled."""

    id: str
    status: str
    total: int = 0
    completed: int = 0
    failed: int = 0
    cost_usd: float = 0.0
    provider_batch: bool = False  # False: the server ran it at the normal price
    error: str = ""
    job: str = ""
    results: list[BatchResult] = field(default_factory=list)

    @property
    def ended(self) -> bool:
        return self.status in ("done", "failed", "canceled")

    @classmethod
    def _of(cls, b) -> "Batch":
        return cls(id=b.id, status=b.status, total=b.total, completed=b.completed, failed=b.failed, cost_usd=b.cost_usd,
                   provider_batch=b.provider_batch, error=b.error, job=b.job,
                   results=[BatchResult(r.id, r.text, r.error) for r in b.results])


async def _batch_call(call):
    try:
        return await call
    except grpc.aio.AioRpcError as e:
        if e.code() == grpc.StatusCode.NOT_FOUND:
            raise LookupError(e.details()) from None
        if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
            raise ValueError(e.details()) from None
        raise


class Batches:
    """The app's model batches (``app.models.NAME.batch``)."""

    async def get(self, id: str, *, offset: int = 0, limit: int = 1000) -> Batch:
        """The batch, with up to ``limit`` results from ``offset``, in request order."""
        c = host.client()
        req = pb.BatchGetRequest(invocation_id=host.current_invocation.get(), id=id, offset=offset, limit=limit)
        return Batch._of(await _batch_call(c.stub.BatchGet(req, metadata=c.metadata)))


class Prompt(str):
    """A prompt's text (use it as a str), with the version it came from."""

    version: int
    sha: str

    def __new__(cls, text: str, version: int, sha: str) -> "Prompt":
        p = super().__new__(cls, text)
        p.version, p.sha = version, sha
        return p


class Prompts:
    """The app's prompts, versioned apart from its deploys (files in prompts/, changed in Admin).

    ``await app.prompts.get("triage")`` returns the active version; the model
    calls of the request record which version they used.
    """

    async def get(self, name: str, *, version: int = 0) -> Prompt:
        c = host.client()
        req = pb.PromptGetRequest(invocation_id=host.current_invocation.get(), name=name, version=version)
        try:
            r = await c.stub.PromptGet(req, metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.NOT_FOUND:
                raise LookupError(e.details()) from None
            raise
        return Prompt(r.text, r.version, r.sha)


class Links:
    """Signed GET links to the app's own routes, for <a> and <img> tags that can't send a key.

    The link acts as the caller who created it, for GET only, until it expires; it never passes
    step_up. Use it for a chart, a report download or an image from a route.
    """

    async def url(self, path: str, *, query: dict[str, str] | None = None, expires: int = 900) -> str:
        c = host.client()
        req = pb.LinkSignRequest(path=path, query={k: str(v) for k, v in (query or {}).items()}, expires_seconds=expires)
        return (await c.stub.LinkSign(req, metadata=c.metadata)).url


class Audit:
    """The app's own events in the server's audit log (and SIEM export).

    The server adds who (the caller), the tenant and the time. With the pii-redaction
    guardrail, target and details are redacted.
    """

    async def record(
        self, action: str, target: str = "", *, outcome: str = "success", details: dict[str, str] | None = None
    ) -> None:
        """action like "claim.approve"; outcome is success, failure or denied."""
        c = host.client()
        req = pb.AuditRecordRequest(
            action=action, target=target, outcome=outcome, details={k: str(v) for k, v in (details or {}).items()}
        )
        await c.stub.AuditRecord(req, metadata=c.metadata)


class OCR:
    """Text from scanned PDFs and images, with the app's ocr: engine (Tesseract or Azure Document Intelligence).

    read() returns {"engine", "text", "pages": [{"page", "width", "height", "unit", "lines", "words"}]}; each
    line and word has "text", "box" ([x0, y0, x1, y1] as fractions of the page) and "confidence" (0-1).
    """

    async def read(self, data: bytes, *, content_type: str = "") -> dict:
        c = host.client()
        r = await c.stub.OCRRead(pb.OCRRequest(data=data, content_type=content_type), metadata=c.metadata)

        def item(w):
            return {"text": w.text, "box": [round(v, 4) for v in w.box], "confidence": round(w.confidence, 4)}

        return {
            "engine": r.engine,
            "text": r.text,
            "pages": [
                {"page": p.number, "width": p.width, "height": p.height, "unit": p.unit,
                 "lines": [item(x) for x in p.lines], "words": [item(x) for x in p.words]}
                for p in r.pages
            ],
        }


class Files:
    """The app's files (up to 25 MB each), in the caller's tenant's space.

    Names are relative paths ("invoices/2026/a.pdf"). Start per-person files
    with req.principal.subject + "/" so data erasure finds them.
    """

    async def put(
        self, name: str, data: bytes | str, *, content_type: str = "", metadata: dict[str, str] | None = None
    ) -> FileInfo:
        if isinstance(data, str):
            data = data.encode("utf-8")
        c = host.client()
        req = pb.FilePutRequest(name=name, data=data, content_type=content_type, metadata=metadata or {})
        return _file_info(await c.stub.FilePut(req, metadata=c.metadata))

    async def get(self, name: str) -> bytes | None:
        c = host.client()
        r = await c.stub.FileGet(pb.FileGetRequest(name=name), metadata=c.metadata)
        return r.data if r.found else None

    async def info(self, name: str) -> FileInfo | None:
        c = host.client()
        r = await c.stub.FileGet(pb.FileGetRequest(name=name, info_only=True), metadata=c.metadata)
        return _file_info(r.info) if r.found else None

    async def delete(self, name: str) -> bool:
        c = host.client()
        return (await c.stub.FileDelete(pb.FileGetRequest(name=name), metadata=c.metadata)).existed

    async def list(self, prefix: str = "", *, limit: int = 100) -> list[FileInfo]:
        c = host.client()
        r = await c.stub.FileList(pb.FileListRequest(prefix=prefix, limit=limit), metadata=c.metadata)
        return [_file_info(f) for f in r.files]

    async def url(self, name: str, *, expires: int = 900) -> str:
        """A download link anyone holding it can use until it expires (seconds; at most 7 days)."""
        c = host.client()
        return (await c.stub.FileURL(pb.FileURLRequest(name=name, expires_seconds=expires), metadata=c.metadata)).url


@dataclass(frozen=True)
class Job:
    id: str
    name: str
    state: str  # queued | running | done | dead | canceled
    attempts: int
    max_attempts: int
    last_error: str
    result: object  # the handler's JSON result, once done
    queue: str = "default"  # the named queue it waits in
    priority: int = 0  # 0-9, higher first


def _job(info) -> Job:
    result = json.loads(info.result) if info.result else None
    return Job(
        info.id, info.name, info.state, info.attempts, info.max_attempts, info.last_error, result,
        info.queue or "default", info.priority,
    )


def _event_bytes(value) -> bytes:
    if isinstance(value, (bytes, bytearray)):
        return bytes(value)
    if isinstance(value, str):
        return value.encode("utf-8")
    return json.dumps(value).encode("utf-8")


@dataclass(frozen=True)
class EventBatch:
    """Records read from a topic; continue (or commit) from ``next_offset``."""

    records: list[Event]
    next_offset: int
    partition: int = 0
    assigned: list[int] | None = None  # consumer groups: the partitions this member owns


class Events:
    """The app's event topics: append-only, ordered, replayable.

    Publish with ``publish``. Process them either by declaring a subscription
    in ai-app.yaml (the server delivers each record to a handler, in order and
    at least once), or by pulling: ``fetch`` from a named consumer's position
    and ``commit`` when done. ``read`` replays from an offset or a time.
    """

    async def publish(self, topic: str, value, *, key: str = "", headers: dict[str, str] | None = None) -> int:
        """Append one record; returns its offset. dicts and lists are sent as JSON."""
        return await self.publish_many(topic, [value], key=key, headers=headers)

    async def publish_many(self, topic: str, values: list, *, key: str = "", headers: dict[str, str] | None = None) -> int:
        """Append several records atomically; returns the first offset."""
        recs = [pb.EventRecord(key=key, headers=headers or {}, value=_event_bytes(v)) for v in values]
        resp = await _kv_call(lambda s: s.EventPublish, pb.EventPublishRequest(topic=topic, records=recs))
        return resp.first_offset

    async def read(
        self, topic: str, *, offset: int = 0, since: float | None = None, latest: bool = False,
        limit: int = 100, wait: float = 0, partition: int = 0,
    ) -> EventBatch:
        """Records from offset, or from the first at/after ``since`` (a unix
        timestamp), or only new ones (``latest``). ``wait`` blocks up to that
        many seconds (max 30) when there is nothing yet. ``partition`` picks
        one partition of a partitioned topic."""
        req = pb.EventReadRequest(topic=topic, from_offset=offset, limit=limit, wait_ms=int(wait * 1000), from_end=latest,
                                  partition=partition)
        if since is not None:
            req.from_time_unix_ms = int(since * 1000)
        return _batch(topic, await _kv_call(lambda s: s.EventRead, req))

    async def fetch(self, topic: str, consumer: str, *, member: str | None = None, limit: int = 100,
                    wait: float = 0) -> EventBatch:
        """Records after consumer's committed position (from the start for a
        new consumer). Call ``ack(batch, consumer)`` once they are handled;
        until then they are fetched again.

        On a partitioned topic, consumer is a group: give each worker its own
        ``member`` id and the server shares the partitions among the live
        members (one that stops fetching for 30 s loses its share). A batch
        comes from one partition (``batch.partition``)."""
        req = pb.EventReadRequest(topic=topic, consumer=consumer, member=member or "", limit=limit, wait_ms=int(wait * 1000))
        return _batch(topic, await _kv_call(lambda s: s.EventRead, req))

    async def commit(self, topic: str, consumer: str, next_offset: int, *, partition: int = 0) -> None:
        await _kv_call(lambda s: s.EventCommit, pb.EventCommitRequest(topic=topic, consumer=consumer, next_offset=next_offset,
                                                                       partition=partition))

    async def ack(self, batch: EventBatch, consumer: str) -> None:
        """Marks a fetched batch done (commits its next offset in its partition)."""
        if batch.records:
            await self.commit(batch.records[0].topic, consumer, batch.next_offset, partition=batch.partition)


def _batch(topic: str, resp) -> EventBatch:
    import datetime

    recs = [
        Event(
            topic=topic, offset=r.offset, key=r.key,
            time=datetime.datetime.fromtimestamp(r.time_unix_ms / 1000, datetime.timezone.utc).isoformat(),
            headers=dict(r.headers), value=bytes(r.value), partition=resp.partition,
        )
        for r in resp.records
    ]
    return EventBatch(recs, resp.next_offset, resp.partition, list(resp.assigned) or None)


class SQLError(Exception):
    """A query was refused (not read-only, unknown table) or failed in the database."""


class SQL:
    """Read-only queries on the databases under ``insights.databases`` in
    ai-app.yaml. The core runs them: one SELECT, a row limit, a time limit."""

    async def query(self, database: str, query: str) -> dict:
        """``{"columns": [...], "rows": [[...]], "truncated": bool}``; raises SQLError."""
        c = host.client()
        try:
            r = await c.stub.SQLQuery(pb.SQLRequest(database=database, query=query), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.NOT_FOUND):
                raise SQLError(e.details()) from None
            raise
        return {"columns": list(r.columns), "rows": json.loads(r.rows_json or "[]"), "truncated": r.truncated}

    async def tables(self, database: str) -> list[dict]:
        """The allowed tables: ``[{"name", "columns": ["col type", ...]}]``."""
        c = host.client()
        r = await c.stub.SQLQuery(pb.SQLRequest(database=database, schema=True), metadata=c.metadata)
        return json.loads(r.schema_json or "[]")


class Metrics:
    """Approved business figures under ``insights.metrics`` in ai-app.yaml,
    compiled to SQL by the core (ADR 0111). A query names metrics, the
    dimensions or time grain (day, week, month, quarter, year) to group by,
    filters, and a date range::

        r = await app.metrics.query(["revenue"], by=["region", "quarter"],
                                    where={"region": ["North", "South"]}, from_="2026-01-01", to="2027-01-01")
        r["sql"], r["columns"], r["rows"]
    """

    async def list(self) -> list[dict]:
        """``[{"name", "description", "database", "dimensions", "time", "unit"}]``."""
        c = host.client()
        r = await c.stub.MetricQuery(pb.MetricRequest(list=True), metadata=c.metadata)
        return json.loads(r.list_json or "[]")

    async def _call(self, run, metrics, by, where, from_, to, order, limit) -> dict:
        q = {"metrics": [metrics] if isinstance(metrics, str) else list(metrics), "by": list(by or []), "where": where or {},
             "from": from_ or "", "to": to or "", "order": order or "", "limit": int(limit or 0)}
        c = host.client()
        try:
            r = await c.stub.MetricQuery(pb.MetricRequest(query_json=json.dumps(q), run=run), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.NOT_FOUND):
                raise SQLError(e.details()) from None
            raise
        out = {"sql": r.sql, "database": r.database, "columns": list(r.columns), "time": r.time or None, "ran": r.ran}
        if r.ran:
            out.update(rows=json.loads(r.rows_json or "[]"), truncated=r.truncated)
        return out

    async def sql(self, metrics, *, by=None, where=None, from_=None, to=None, order=None, limit=None) -> dict:
        """The SQL for a query, not run: ``{"sql", "database", "columns", "time"}``. Raises SQLError."""
        return await self._call(False, metrics, by, where, from_, to, order, limit)

    async def query(self, metrics, *, by=None, where=None, from_=None, to=None, order=None, limit=None) -> dict:
        """Runs it: ``{"sql", "database", "columns", "rows", "truncated", "time"}``. Metrics on the CSV
        files ("files") come back with ``ran`` False and no rows: the app queries those itself."""
        return await self._call(True, metrics, by, where, from_, to, order, limit)


class Loops:
    """Promises the app and its people make (ADR 0140), with ``loops:`` in
    ai-app.yaml. Each has an owner, a deadline and the proof that closes it::

        loop = await app.loops.open("referral", key=order_id, for_=patient, about="Cardiology")
        await app.loops.next(loop, "Visit with Dr. Lindqvist", at="2027-01-18", tell="You're booked for January 18.")
        await app.loops.prove(loop, "letter", ref=fax_id)      # the last proof closes it

    Opening the same kind and key again returns the open one. Where a loop is
    asked for, give the loop, its id, or ``(kind, key)``. A time is a
    datetime, a timedelta or text: ``"2027-01-18"``, ``"5d"`` from now.

    The kind's handler gets ``{"event", "loop", "kind"}``, where event is
    chase, next, late, stuck or closed, and ``loop`` is the id.
    """

    @staticmethod
    def _which(loop) -> dict:
        if isinstance(loop, dict):
            return {"id": loop["id"]}
        if isinstance(loop, tuple):
            return {"kind": loop[0], "key": loop[1]}
        return {"id": loop}

    @staticmethod
    def _time(t) -> str | None:
        if isinstance(t, datetime.timedelta):
            t = datetime.datetime.now(datetime.timezone.utc) + t
        if isinstance(t, datetime.datetime):
            return t.astimezone(datetime.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        return t.isoformat() if isinstance(t, datetime.date) else t

    async def _ask(self, op: str, q: dict) -> dict:
        q = {k: v for k, v in q.items() if v not in (None, "")}
        c = host.client()
        try:
            r = await c.stub.Loops(pb.LoopsRequest(op=op, query_json=json.dumps(q)), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.NOT_FOUND:
                raise LookupError(e.details()) from None
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.RESOURCE_EXHAUSTED,
                            grpc.StatusCode.ABORTED, grpc.StatusCode.PERMISSION_DENIED):
                raise ValueError(e.details()) from None
            raise
        return json.loads(r.answer_json or "{}")

    async def _do(self, op: str, loop, **q) -> dict:
        return (await self._ask(op, {**self._which(loop), **q}))["loop"]

    async def open(self, kind: str, *, key: str | None = None, title: str | None = None, about: str | None = None, for_: str | None = None,
                   data=None, to: str | None = None, next: str | None = None, at=None, due=None, tell: str | None = None) -> dict:
        """Makes a promise and returns it. With a ``key``, the open one with that key is returned
        instead of a second (``loop["new"]`` says which). ``for_`` is the subject it is promised to:
        they see where it stands and what ``tell`` says."""
        r = await self._ask("open", {"kind": kind, "key": key, "title": title, "about": about, "for": for_, "data": data, "to": to,
                                     "text": next, "at": self._time(at), "due": self._time(due), "tell": tell})
        return {**r["loop"], "new": r.get("new", False)}

    async def get(self, loop) -> dict | None:
        """The loop as it is now, or None. ``(kind, key)`` finds an open one."""
        try:
            return await self._do("get", loop)
        except LookupError:
            return None

    async def list(self, status: str = "open", *, kind: str | None = None, key: str | None = None, owner: str | None = None,
                   for_: str | None = None, limit: int = 0) -> list[dict]:
        """Loops by status: open (nearest deadline first), late, stuck, closed, cancelled (latest first) or all."""
        return (await self._ask("list", {"status": status, "kind": kind, "key": key, "to": owner, "for": for_, "limit": limit or None})).get("loops") or []

    async def next(self, loop, text: str, *, at=None, tell: str | None = None) -> dict:
        """Says what happens next. Until ``at`` the loop isn't chased; then the handler gets "next"."""
        return await self._do("next", loop, text=text, at=self._time(at), tell=tell)

    async def note(self, loop, text: str) -> dict:
        """Writes down what the app did. It doesn't count as a move, so chasing goes on."""
        return await self._do("note", loop, text=text)

    async def say(self, loop, text: str, *, to: str | None = None, re: int = 0) -> dict:
        """Says something to the team, asks a role (``to``) or answers a message (``re``)."""
        return await self._do("say", loop, text=text, to=to, re=re or None)

    async def hand(self, loop, to: str, text: str | None = None) -> dict:
        """Gives it to another role of its team."""
        return await self._do("hand", loop, to=to, text=text)

    async def prove(self, loop, proof: str, ref: str, note: str | None = None) -> dict:
        """Records a proof that arrived; ``ref`` says what it is (a file, a message id). The same one
        twice counts once, and the last one it needs closes the loop."""
        return await self._do("prove", loop, proof=proof, ref=ref, text=note)

    async def extend(self, loop, due, why: str) -> dict:
        """Gives it more time, with a reason that is kept. ``first_due`` keeps the first deadline."""
        return await self._do("extend", loop, due=self._time(due), why=why)

    async def cancel(self, loop, why: str) -> dict:
        """Ends it without its proof. It counts as cancelled, never as done."""
        return await self._do("cancel", loop, why=why)

    async def retract(self, loop, proof: str, why: str, *, ref: str | None = None) -> dict:
        """Takes back a proof that was wrong; a closed loop opens again."""
        return await self._do("retract", loop, proof=proof, why=why, ref=ref)


class Corrections:
    """What people corrected in the app's answers (ADR 0119), with
    ``corrections:`` in ai-app.yaml. A correction is used only once someone
    with an approver role approves it, and can be retired at any time::

        await app.corrections.propose("Leave is 26 weeks since 2026.", question=q, invocation_id=inv)
        for c in await app.corrections.relevant(question):
            c["text"], c["approved_by"], c["id"]

    ``relevant`` counts each use with the answer being made, so a wrong
    correction can be found from the answers it went into.
    """

    async def _ask(self, op: str, **q) -> dict:
        q = {k: v for k, v in q.items() if v not in (None, "")}
        c = host.client()
        try:
            r = await c.stub.Corrections(pb.CorrectionsRequest(op=op, query_json=json.dumps(q)), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.RESOURCE_EXHAUSTED):
                raise ValueError(e.details()) from None
            raise
        return json.loads(r.answer_json or "{}")

    async def propose(self, text: str, *, question: str | None = None, answer: str | None = None,
                      invocation_id: str | None = None) -> dict:
        """Keeps a correction for approval, as the person making the request. Returns it,
        with its ``id`` and ``status`` ("proposed")."""
        return await self._ask("propose", text=text, question=question, answer=answer, invocation_id=invocation_id)

    async def relevant(self, question: str, k: int = 0) -> list[dict]:
        """The approved corrections closest to a question (at most ``corrections.use``):
        ``[{"id", "text", "question", "approved_by", "approved", "score"}]``."""
        return (await self._ask("relevant", question=question, k=k)).get("corrections") or []


class Failures:
    """Answers that went wrong, kept as test data (ADR 0121), with ``failures:``
    in ai-app.yaml. Report one the handler saw, such as an answer the caller
    marked as wrong or one that failed the handler's own checks::

        await app.failures.report(question, answer, reason="the caller said it was wrong",
                                  expect="Names the 26 weeks of parental leave.")

    Personal data is taken out before it is kept. A person reviews it in
    Admin; approved ones become evaluation cases and training examples.
    """

    async def report(self, input: str, answer: str = "", *, reason: str = "", expect: str = "",
                     ideal: str = "") -> dict:
        """Keeps a failure for review: ``input`` is what was asked, ``answer`` the answer that
        failed, ``expect`` what a good answer must do, ``ideal`` a good answer. Returns
        ``{"id", "status", "redacted"}``: ``redacted`` counts what was taken out, by kind."""
        q = {k: v for k, v in {"input": input, "answer": answer, "reason": reason, "expect": expect, "ideal": ideal}.items() if v}
        c = host.client()
        req = pb.FailuresRequest(invocation_id=host.current_invocation.get() or "", op="report", query_json=json.dumps(q))
        try:
            r = await c.stub.Failures(req, metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION):
                raise ValueError(e.details()) from None
            raise
        return json.loads(r.answer_json or "{}")


class Provenance:
    """Content marked as made by this server (ADR 0122), with ``provenance:``
    in ai-app.yaml. The app's responses are marked on their way out; mark
    content the handler keeps or sends another way::

        marked = await app.provenance.mark(png, "image/png", title="Sales chart")
        await app.files.put("chart.png", marked.data)   # with its C2PA manifest
        marked.record                                    # the signed record

    Pictures, audio and video get an embedded C2PA manifest; everything gets
    a signed record, which ``POST /provenance/verify`` checks.
    """

    class Marked:
        def __init__(self, data: bytes, record: str, c2pa: bool, c2pa_error: str, watermark: bool = False, watermark_error: str = ""):
            self.data, self.record, self.c2pa, self.c2pa_error = data, record, c2pa, c2pa_error
            self.watermark, self.watermark_error = watermark, watermark_error

        def __repr__(self) -> str:
            return f"Marked({len(self.data)} bytes, c2pa={self.c2pa})"

    async def mark(self, data: bytes | str, content_type: str, *, title: str = "") -> "Provenance.Marked":
        """Marks content: returns ``.data`` (with a C2PA manifest for pictures, audio and video),
        ``.record`` (the signed X-AIApp-Provenance token), ``.c2pa`` and ``.c2pa_error``, and
        ``.watermark`` and ``.watermark_error`` when the app asks for watermarks (ADR 0138)."""
        if isinstance(data, str):
            data = data.encode()
        c = host.client()
        req = pb.ProvenanceRequest(invocation_id=host.current_invocation.get() or "", data=data, content_type=content_type, title=title)
        try:
            r = await c.stub.Provenance(req, metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.UNAVAILABLE):
                raise ValueError(e.details()) from None
            raise
        return Provenance.Marked(r.data, r.record, r.c2pa, r.c2pa_error, r.watermark, r.watermark_error)


class Graph:
    """The app's knowledge graph (ADR 0112): entities and relations the model
    read in the app's documents when ``graph:`` is set in ai-app.yaml. Each
    relation keeps the passages it was read in, and comes back only through
    passages that pass ``filter`` (the same metadata filter as search)::

        ctx = await app.graph.context(question, passages=[h.id for h in hits], filter={"team": "sales"})
        for f in ctx["facts"]:
            f["text"], f["quote"], f["source"]
    """

    async def _ask(self, op: str, **q) -> dict:
        q = {k: v for k, v in q.items() if v not in (None, "", [], {})}
        c = host.client()
        try:
            r = await c.stub.Graph(pb.GraphRequest(op=op, query_json=json.dumps(q)), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            if e.code() in (grpc.StatusCode.INVALID_ARGUMENT, grpc.StatusCode.FAILED_PRECONDITION):
                raise ValueError(e.details()) from None
            raise
        return json.loads(r.answer_json or "{}")

    async def stats(self) -> dict:
        """``{"entities", "relations", "documents"}``."""
        return (await self._ask("stats")).get("stats") or {}

    async def find(self, text: str) -> list[dict]:
        """The entities a text names, by name or alias: ``[{"id", "name", "type", "aliases"}]``."""
        return (await self._ask("find", text=text)).get("entities") or []

    async def lookup(self, name: str) -> dict | None:
        """One entity by name, alias or id, or None."""
        e = (await self._ask("lookup", name=name)).get("entities") or []
        return e[0] if e else None

    async def search(self, q: str = "", limit: int = 0) -> list[dict]:
        """Entities whose name contains ``q``, the most named first; all of them with no ``q``."""
        return (await self._ask("search", q=q, limit=limit)).get("entities") or []

    async def neighbors(self, entity: str, *, hops: int = 1, relations=None, filter=None, limit: int = 0) -> dict:
        """What an entity (a name or id) relates to, up to ``hops`` steps (at most 3):
        ``{"entities", "edges", "facts"}``. ``relations`` limits which are followed."""
        return _walk(await self._ask("neighbors", name=entity, hops=hops, relations=list(relations or []), filter=filter or {}, limit=limit))

    async def context(self, question: str, *, passages=None, hops: int = 0, relations=None, filter=None, limit: int = 0) -> dict:
        """The facts that help answer a question: relations around the entities it names and
        those in ``passages`` (ids search returned, "DOC#N"): ``{"entities", "edges", "facts"}``.
        Each fact has ``text``, ``quote``, ``source``, ``page``, ``link``, ``doc`` and ``chunk``."""
        return _walk(await self._ask("context", text=question, passages=list(passages or []), hops=hops,
                                     relations=list(relations or []), filter=filter or {}, limit=limit))


def _walk(a: dict) -> dict:
    return {"entities": a.get("entities") or [], "edges": a.get("edges") or [], "facts": a.get("facts") or []}


class Jobs:
    """Durable background jobs declared under jobs: in ai-app.yaml.

    A job handler is a normal handler; its request body is the payload and its
    JSON return value becomes the result. Failures are retried with backoff;
    jobs survive server restarts.
    """

    async def enqueue(
        self, name: str, payload=None, *, delay: float = 0, key: str | None = None, priority: int | None = None
    ) -> Job:
        """Queue a job. With key, an unfinished job with the same key is returned instead of a duplicate.

        priority (0-9, higher first) overrides the priority of the job's queue for this one job.
        """
        req = pb.JobEnqueueRequest(
            name=name, payload=json.dumps(payload).encode("utf-8"), delay_ms=int(delay * 1000), key=key or ""
        )
        if priority is not None:
            req.priority = priority
        c = host.client()
        info = await c.stub.JobEnqueue(req, metadata=c.metadata)
        return _job(info)

    async def get(self, job_id: str) -> Job:
        c = host.client()
        return _job(await c.stub.JobGet(pb.JobGetRequest(id=job_id), metadata=c.metadata))


@dataclass
class MemoryItem:
    """One memory (ADR 0107). ``untrusted`` lists why the work that wrote it
    was influenced by untrusted input; treat such items as data, not orders."""

    id: str
    kind: str
    text: str
    key: str = ""
    subject: str = ""
    untrusted: list[str] = field(default_factory=list)
    route: str = ""
    invocation_id: str = ""
    created: float = 0.0
    updated: float = 0.0
    expires: float = 0.0
    previous: str = ""
    score: float = 0.0

    @property
    def trusted(self) -> bool:
        return not self.untrusted


def _memory_item(m) -> MemoryItem:
    return MemoryItem(
        id=m.id, kind=m.kind, text=m.text, key=m.key, subject=m.subject, untrusted=list(m.untrusted),
        route=m.route, invocation_id=m.invocation_id, created=m.created_ms / 1000, updated=m.updated_ms / 1000,
        expires=m.expires_ms / 1000, previous=m.previous, score=m.score,
    )


def _memory_error(e: grpc.aio.AioRpcError) -> Exception:
    if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
        return ValueError(e.details())
    if e.code() in (grpc.StatusCode.PERMISSION_DENIED, grpc.StatusCode.FAILED_PRECONDITION):
        return PermissionError(e.details())
    return e


class Memory:
    """Conversation history per session, kept in the app's KV store; and,
    with ``memory:`` in ai-app.yaml, long-term memory kept by the server
    (ADR 0107): episodes (what happened), facts (what is true about a
    person) and procedures (how the app does a task).

    Episodes and facts belong to the caller of the request being handled
    (or the ``subject`` you pass): erasing that person erases them, and they
    can see and delete theirs at /apps/APP/_memory. The server records where
    each item came from, and marks it when the work was influenced by
    untrusted input; such work can't write procedures.
    """

    namespace = "memory"
    max_messages = 40
    ttl = 30 * 24 * 3600  # forget idle conversations after 30 days

    def __init__(self, kv: KV) -> None:
        self._kv = kv

    async def history(self, session_id: str, last: int = 10) -> list[Message]:
        """The most recent messages, oldest first, as {"role", "content"} dicts."""
        if not session_id:
            return []
        raw = await self._kv.get(session_id, namespace=self.namespace)
        msgs = json.loads(raw) if raw else []
        return msgs[-last:] if last > 0 else msgs

    async def append(self, session_id: str, user: str, assistant: str) -> None:
        if not session_id:
            return
        msgs = await self.history(session_id, last=0)
        msgs += [{"role": "user", "content": user}, {"role": "assistant", "content": assistant}]
        await self._kv.put(
            session_id, json.dumps(msgs[-self.max_messages :]), namespace=self.namespace, ttl=self.ttl
        )

    async def clear(self, session_id: str) -> None:
        await self._kv.delete(session_id, namespace=self.namespace)

    async def remember(self, text: str, *, kind: str = "episode", key: str = "", subject: str = "") -> MemoryItem:
        """Keep an episode (default), a fact or a procedure. A fact or
        procedure with the key of an earlier one replaces it."""
        c = host.client()
        try:
            r = await c.stub.MemoryRemember(
                pb.MemoryRememberRequest(kind=kind, text=text, key=key, subject=subject), metadata=c.metadata
            )
        except grpc.aio.AioRpcError as e:
            raise _memory_error(e) from None
        return _memory_item(r)

    async def recall(
        self, query: str = "", *, kinds: Iterable[str] = ("episode", "fact"), limit: int = 10, subject: str = ""
    ) -> list[MemoryItem]:
        """The items that best match query (the most recent, without one).
        Add "procedure" to kinds for the app's procedures."""
        c = host.client()
        try:
            r = await c.stub.MemoryRecall(
                pb.MemoryRecallRequest(query=query, kinds=list(kinds), limit=limit, subject=subject), metadata=c.metadata
            )
        except grpc.aio.AioRpcError as e:
            raise _memory_error(e) from None
        return [_memory_item(m) for m in r.items]

    async def forget(self, id: str = "", *, all: bool = False, kind: str = "", subject: str = "") -> int:
        """Delete one item by id, or with all=True everything of the person
        (of one kind). Returns how many were deleted."""
        c = host.client()
        try:
            r = await c.stub.MemoryForget(
                pb.MemoryForgetRequest(id=id, all=all, kind=kind, subject=subject), metadata=c.metadata
            )
        except grpc.aio.AioRpcError as e:
            raise _memory_error(e) from None
        return r.deleted


class SkillNotReady(Exception):
    """The skill has no approved version that passes its tests (or no such
    skill): solve the task another way, such as with the model."""


class SkillStepFailed(Exception):
    """A tool call of the skill failed; the run stopped there."""

    def __init__(self, skill: str, step: int, tool: str, error: str):
        super().__init__(f"{skill}: step {step} ({tool}) failed: {error}")
        self.skill, self.step, self.tool, self.error = skill, step, tool, error


@dataclass(frozen=True)
class SkillProposal:
    """A version of a skill, made from a run (app.skills.propose)."""

    name: str
    version: int
    state: str  # proposed until a person approves it
    tests_passed: bool
    warnings: list[str] = field(default_factory=list)
    fixed: list[str] = field(default_factory=list)  # values kept as they were in the run
    steps: list[dict] = field(default_factory=list)  # {"tool", "arguments"} with {{placeholders}}
    answer: str = ""
    unchanged: bool = False  # an earlier version already does this
    untrusted: list[str] = field(default_factory=list)


@dataclass
class SkillChoice:
    """The skill a model chose for a request (app.skills.choose): ``name``
    is "" when none fits, and ``reason`` says why."""
    name: str
    inputs: dict
    reason: str
    version: int = 0

    def __bool__(self) -> bool:
        return bool(self.name)


def _skill_error(e: grpc.aio.AioRpcError) -> Exception:
    if e.code() in (grpc.StatusCode.FAILED_PRECONDITION, grpc.StatusCode.NOT_FOUND):
        return SkillNotReady(e.details())
    if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
        return ValueError(e.details())
    return e


class Skills:
    """Skills learned from solved work (``learned_skills:`` in ai-app.yaml,
    ADR 0108).

    After a model solved a task with tools, ``propose`` offers the run as a
    skill: its tool calls, with the values that came from the inputs or from
    earlier results turned into placeholders, and its answer. A person
    approves a version (Admin, or ``aiapp skills approve``); then ``run``
    makes the same calls for other inputs, without a model::

        try:
            r = await app.skills.run("refund-order", {"order": order}, tools=[lookup, refund])
        except SkillNotReady:
            r = await model.run(f"Refund order {order}", tools=[lookup, refund])
            await app.skills.propose("refund-order", r, inputs={"order": order})
    """

    async def propose(self, name: str, result: "AgentResult | dict", *, inputs: dict, description: str = "",
                      task: str = "") -> SkillProposal:
        """Offer a run that worked as a new version of skill ``name``.
        ``inputs`` are the values the run was for, by name; the server
        records where the run came from and whether untrusted input
        influenced it. Nothing runs until a person approves it."""
        steps = result.steps if isinstance(result, AgentResult) else result.get("steps", [])
        answer = result.text if isinstance(result, AgentResult) else result.get("text", "")
        if not task and isinstance(result, AgentResult):
            task = next((m.get("content", "") for m in result.messages if m.get("role") == "user"
                         and isinstance(m.get("content"), str)), "")
        req = pb.SkillProposeRequest(
            name=name, description=description, task=task or "", inputs_json=json.dumps(inputs, default=str), answer=answer or "",
            steps=[pb.SkillRunStep(tool=st["tool"], arguments_json=json.dumps(st.get("arguments") or {}),
                                   result=st.get("result") or "", error=st.get("error") or "") for st in steps])
        c = host.client()
        try:
            r = await c.stub.SkillPropose(req, metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _skill_error(e) from None
        return SkillProposal(r.name, r.version, r.state, r.tests_passed, list(r.warnings), list(r.fixed),
                             json.loads(r.steps_json or "[]"), r.answer, r.unchanged, list(r.untrusted))

    async def choose(self, request: str, *, skills: Iterable[str] = (), model: str = "") -> SkillChoice:
        """Have a model choose the skill that does what a free-form
        ``request`` asks, among the skills ready to run (or only ``skills``),
        and take its inputs from the request. The choice is falsy when no
        skill fits or the request lacks an input; nothing runs here."""
        c = host.client()
        try:
            r = await c.stub.SkillChoose(pb.SkillChooseRequest(
                request=request, skills=list(skills), model=model, invocation_id=host.current_invocation.get()), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _skill_error(e) from None
        return SkillChoice(r.name, json.loads(r.inputs_json or "{}"), r.reason, r.version)

    async def handle(self, request: str, *, tools: Iterable[Callable | Tool] = (), mcp: bool = True,
                     skills: Iterable[str] = (), model: str = "") -> "AgentResult | None":
        """Choose a skill for ``request`` and run it: its answer, or None when
        no skill fits, so the app can ask a model instead::

            r = await app.skills.handle(question, tools=[lookup, refund])
            if r is None:
                r = await model.run(question, tools=[lookup, refund])
        """
        choice = await self.choose(request, skills=skills, model=model)
        if not choice:
            return None
        return await self.run(choice.name, choice.inputs, tools=tools, mcp=mcp)

    async def run(self, name: str, inputs: dict | None = None, *, tools: Iterable[Callable | Tool] = (),
                  mcp: bool = True) -> AgentResult:
        """Run the approved version of skill ``name`` for ``inputs``: its
        tool calls, one by one (your tools, or with mcp=True the app's MCP
        tools), then its answer. Raises SkillNotReady when no approved
        version passes its tests, and SkillStepFailed when a call fails."""
        local = {t.name: t for t in (x if isinstance(x, Tool) else Tool.from_function(x) for x in tools)}
        c = host.client()
        inv = host.current_invocation.get()
        inputs_json = json.dumps(inputs or {}, default=str)
        version, results, steps = 0, [], []

        async def next_step(error: str = ""):
            try:
                return await c.stub.SkillNext(pb.SkillNextRequest(
                    name=name, version=version, inputs_json=inputs_json, results=results, error=error,
                    invocation_id=inv), metadata=c.metadata)
            except grpc.aio.AioRpcError as e:
                raise _skill_error(e) from None

        while True:
            n = await next_step()
            version = n.version
            if n.done:
                return AgentResult(n.answer, steps, [])
            args = json.loads(n.arguments_json or "{}")
            step = {"tool": n.tool, "arguments": args, "result": None, "error": None}
            steps.append(step)
            error = ""
            try:
                if n.tool in local:
                    result = _as_text(await local[n.tool].call(args))
                elif mcp:
                    resp = await c.stub.ToolCall(pb.ToolCallRequest(
                        invocation_id=inv, name=n.tool, arguments_json=n.arguments_json), metadata=c.metadata)
                    result = resp.content
                    if resp.is_error:
                        error = result or "the tool reported an error"
                else:
                    raise LookupError(f"no tool {n.tool}: pass it in tools=")
            except Exception as e:  # noqa: BLE001 - every failure ends the run, and is counted
                result, error = "", f"{type(e).__name__}: {e}"
            step["result"], step["error"] = result[:65536], error or None
            if error:
                await next_step(error)
                raise SkillStepFailed(name, n.step, n.tool, error)
            results.append(result)


_span_log = logging.getLogger("aiapp.spans")
_span_tasks: set = set()  # keeps fire-and-forget uploads alive


class SpanBuffer:
    """Finished spans of one invocation, sent to the core in batches."""

    def __init__(self, invocation: str) -> None:
        self.invocation = invocation
        self.spans: list = []
        self.closed = False

    def add(self, rec) -> None:
        self.spans.append(rec)
        if self.closed or len(self.spans) >= 100:
            _spawn(self.flush())

    async def flush(self) -> None:
        batch, self.spans = self.spans, []
        if not batch:
            return
        try:
            c = host.client()
            await c.stub.RecordSpans(pb.RecordSpansRequest(invocation_id=self.invocation, spans=batch), metadata=c.metadata)
        except Exception as e:  # tracing never fails the handler
            _span_log.debug("could not send %d spans: %s", len(batch), e)

    async def close(self) -> None:
        self.closed = True
        await self.flush()


def _spawn(coro) -> None:
    try:
        task = asyncio.get_running_loop().create_task(coro)
    except RuntimeError:  # no event loop (a sync thread): drop
        coro.close()
        return
    _span_tasks.add(task)
    task.add_done_callback(_span_tasks.discard)


def _attr(v):
    if isinstance(v, (str, bool, int, float)) or v is None:
        return v
    return str(v)


class Span:
    """A step of your handler in the request's trace (``aiapp trace``, the
    console, and your OTLP backend)::

        with app.span("rerank", candidates=len(docs)) as s:
            docs = rerank(docs)
            s.set("kept", len(docs))

    ``async with`` works too. Spans nest, and model, storage and tool calls
    made inside one appear as its children. An exception marks the span
    failed and still propagates. Attribute values should be names, counts
    and ids; don't put prompts or personal data in them."""

    def __init__(self, name: str, attrs: dict) -> None:
        self.name = name
        self.attrs = dict(attrs)
        self.error = ""
        self.trace_id = self.span_id = self.parent_id = ""
        self._token = None
        self._parent = None
        self._start = 0

    def set(self, key: str, value) -> "Span":
        """Add or change an attribute."""
        self.attrs[key] = value
        return self

    def fail(self, message: str) -> "Span":
        """Mark the span failed without raising."""
        self.error = message
        return self

    @property
    def traceparent(self) -> str:
        """W3C trace context for this span, to pass to services you call."""
        return f"00-{self.trace_id}-{self.span_id}-01" if self.span_id else ""

    def __enter__(self) -> "Span":
        self._parent = host.current_trace.get()
        if self._parent:
            self.trace_id, self.parent_id = self._parent
        else:  # outside a traced request: start a trace
            self.trace_id = secrets.token_hex(16)
        self.span_id = secrets.token_hex(8)
        self._token = host.current_trace.set((self.trace_id, self.span_id))
        self._start = time.time_ns()
        return self

    def __exit__(self, et, ev, tb) -> bool:
        end = time.time_ns()
        try:
            host.current_trace.reset(self._token)
        except ValueError:  # exited in another context (e.g. a generator moved tasks)
            host.current_trace.set(self._parent)
        if ev is not None and not self.error:
            self.error = f"{et.__name__}: {ev}"
        attrs = struct_pb2.Struct()
        attrs.update({str(k): _attr(v) for k, v in self.attrs.items()})
        rec = pb.SpanRecord(trace_id=self.trace_id, span_id=self.span_id, parent_span_id=self.parent_id, name=self.name,
                            start_unix_nano=self._start, end_unix_nano=end, attributes=attrs, error=self.error)
        buf = host.pending_spans.get()
        if buf is None:  # outside an invocation (startup, a detached task): send on its own
            buf = SpanBuffer(host.current_invocation.get())
            buf.closed = True
        buf.add(rec)
        return False

    async def __aenter__(self) -> "Span":
        return self.__enter__()

    async def __aexit__(self, et, ev, tb) -> bool:
        return self.__exit__(et, ev, tb)



class AgentCallRefused(Exception):
    """The server refused a call to another agent: ``code`` says why
    (not_granted, not_allowed, unknown_agent, unknown_skill, loop,
    too_many_hops, too_many_calls, not_an_agent)."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class ApprovalPending(AgentCallRefused):
    """The call is above the skill's limit (the other agent's authority): it
    didn't run, and runs once a person approves it. ``call_id`` identifies it
    for ``app.agents.result``."""

    def __init__(self, call_id: str, message: str):
        super().__init__("approval_required", message)
        self.call_id = call_id


class AgentSkillError(Exception):
    """The other agent's skill ran and reported a failure (or a guardrail blocked it)."""


def _skill_result(content: str):
    try:
        return json.loads(content)
    except ValueError:
        return content


class Agents:
    """Calls to other agents in the agent mesh (``mesh:`` in ai-app.yaml).

    The server checks both sides on every call: this agent's ``can_call`` and
    the skill's ``callers``. The other agent sees the caller as ``agent:NAME``.
    """

    async def list(self) -> list[dict]:
        """Skills of other agents this agent may call: {"agent", "skill",
        "department", "description", "parameters"}."""
        c = host.client()
        try:
            resp = await c.stub.MeshList(pb.MeshListRequest(), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _refusal(e) from None
        return [{"agent": s.agent, "skill": s.skill, "department": s.department, "description": s.description,
                 "parameters": json.loads(s.parameters_json or "{}")} for s in resp.skills]

    async def call(self, agent: str, skill: str, arguments: dict | None = None, **kwargs):
        """Run another agent's skill and return its result (parsed JSON, or text).

        Raises AgentCallRefused when the server doesn't allow the call,
        ApprovalPending when it's above the skill's limit (it runs once a
        person approves), and AgentSkillError when the skill fails."""
        c = host.client()
        args = {**(arguments or {}), **kwargs}
        try:
            resp = await c.stub.MeshCall(pb.MeshCallRequest(invocation_id=host.current_invocation.get(), agent=agent,
                                                            skill=skill, arguments_json=json.dumps(args)),
                                         metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _refusal(e) from None
        if resp.is_error:
            raise AgentSkillError(resp.content)
        return _skill_result(resp.content)

    async def result(self, call_id: str) -> dict:
        """A call that was above a limit: {"state", "result", "is_error",
        "decided_by", "comment", "agent", "skill"}. state is waiting, running,
        done, failed, rejected, expired, refused or interrupted."""
        c = host.client()
        try:
            r = await c.stub.MeshResult(pb.MeshResultRequest(call_id=call_id), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _refusal(e) from None
        return {"state": r.state, "result": _skill_result(r.content) if r.content else None, "is_error": r.is_error,
                "decided_by": r.decided_by, "comment": r.comment, "agent": r.agent, "skill": r.skill}

    async def ask(self, agent: str, message: str, *, skill: str = "ask") -> str:
        """Send a message to another agent's route skill (default "ask") and return its answer as text."""
        result = await self.call(agent, skill, {"message": message})
        if isinstance(result, dict):
            for k in ("answer", "text", "reply"):
                if isinstance(result.get(k), str):
                    return result[k]
        return result if isinstance(result, str) else json.dumps(result)

    async def tools(self) -> list[Tool]:
        """The skills this agent may call, as tools for ``app.models.NAME.run``:
        the model then decides which agent to ask. Tool names are AGENT__SKILL."""
        out = []
        for s in await self.list():
            async def run(_agent=s["agent"], _skill=s["skill"], **arguments):
                return await self.call(_agent, _skill, arguments)

            name = f"{s['agent']}__{s['skill']}"[:64]
            out.append(Tool(name=name, description=f"[{s['department']}] {s['description']}".strip(),
                            parameters=s["parameters"] or {"type": "object"}, fn=run))
        return out

    async def publish(self, topic: str, value, *, key: str = "", headers: dict[str, str] | None = None) -> int:
        """Publish to a mesh topic: ``AGENT.TOPIC``, or ``TOPIC`` for one of this
        agent's own (``mesh.topics``). The topic's owner decides who may publish
        and subscribe; subscribers see this agent as ``req.event.publisher``.
        Returns the record's offset. Raises AgentCallRefused when not allowed."""
        c = host.client()
        rec = pb.EventRecord(key=key, headers=headers or {}, value=_event_bytes(value))
        try:
            resp = await c.stub.MeshPublish(pb.MeshPublishRequest(topic=topic, records=[rec]), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            raise _refusal(e) from None
        return resp.first_offset


def _refusal(e: grpc.aio.AioRpcError) -> Exception:
    if e.code() in (grpc.StatusCode.PERMISSION_DENIED, grpc.StatusCode.NOT_FOUND,
                    grpc.StatusCode.RESOURCE_EXHAUSTED, grpc.StatusCode.FAILED_PRECONDITION):
        detail = e.details() or ""
        code, _, msg = detail.partition(": ")
        if code == "approval_required":
            return ApprovalPending(msg.partition(":")[0], msg)
        return AgentCallRefused(code if msg else "refused", msg or detail)
    return e


class Tokens:
    """Personal data behind tokens (``tokenize:`` in ai-app.yaml).

    Models see ``[EMAIL_7f3a2c91]`` instead of an address. ``restore`` puts the
    values back, for a caller with one of ``tokenize.restore_roles``, or in any
    call when ``tokenize.in_code`` is on (to send the email, say). Each
    restore is audited with its purpose, never the values.
    """

    async def restore(self, text: str, *, purpose: str) -> str:
        c = host.client()
        try:
            r = await c.stub.Detokenize(
                pb.DetokenizeRequest(invocation_id=host.current_invocation.get(), text=text, purpose=purpose),
                metadata=c.metadata,
            )
        except grpc.aio.AioRpcError as e:
            if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
                raise ValueError(e.details()) from None
            if e.code() in (grpc.StatusCode.PERMISSION_DENIED, grpc.StatusCode.FAILED_PRECONDITION):
                raise PermissionError(e.details()) from None
            raise
        return r.text


class App:
    @staticmethod
    def workflow(fn):
        """Decorator for durable workflows; see aiapp.workflow."""
        from aiapp.workflow import workflow

        return workflow(fn)

    def tool(self, fn: Callable | None = None, *, name: str | None = None, description: str | None = None):
        """Decorator: make a function usable as a tool (schema from its type hints, description from its docstring)."""

        def wrap(f: Callable) -> Tool:
            return Tool.from_function(f, name, description)

        return wrap(fn) if fn is not None else wrap

    @staticmethod
    def span(name: str, **attributes) -> Span:
        """A span in the request's trace: ``with app.span("rerank", docs=12) as s: ...``"""
        return Span(name, attributes)

    @staticmethod
    def trace_headers() -> dict[str, str]:
        """``{"traceparent": ...}`` for the current request or span, to send to
        services you call over HTTP so their spans join this trace ({} if untraced)."""
        tr = host.current_trace.get()
        return {"traceparent": f"00-{tr[0]}-{tr[1]}-01"} if tr else {}

    @property
    def manifest(self) -> dict:
        """The app's parsed ai-app.yaml, as the core loaded it."""
        import os

        return json.loads(os.environ.get("AIAPP_MANIFEST") or "{}")

    async def untrusted(self, reason: str) -> list[str]:
        """Mark this request's work as influenced by untrusted input (an email
        from outside, a web page, a customer's file) and return all the
        reasons so far. The mark follows calls to other agents, jobs and
        events; sensitive skills then wait for a person."""
        c = host.client()
        r = await c.stub.Taint(pb.TaintRequest(invocation_id=host.current_invocation.get(), reason=reason), metadata=c.metadata)
        return list(r.reasons)

    async def taint(self) -> list[str]:
        """Why this request's work is untrusted ([] when it is trusted)."""
        c = host.client()
        r = await c.stub.Taint(pb.TaintRequest(invocation_id=host.current_invocation.get()), metadata=c.metadata)
        return list(r.reasons)

    async def mcp_tools(self) -> list[dict]:
        """The app's MCP tools as {"name", "description", "parameters"} dicts."""
        c = host.client()
        listed = await c.stub.ToolList(pb.ToolListRequest(), metadata=c.metadata)
        return [{"name": t.name, "description": t.description, "parameters": json.loads(t.parameters_json or "{}")}
                for t in listed.tools]

    async def call_mcp_tool(self, name: str, arguments: dict) -> tuple[str, bool]:
        """Run one MCP tool through the core; returns (text, is_error)."""
        c = host.client()
        resp = await c.stub.ToolCall(pb.ToolCallRequest(invocation_id=host.current_invocation.get(), name=name,
                                                        arguments_json=json.dumps(arguments)), metadata=c.metadata)
        return resp.content, resp.is_error

    def __init__(self) -> None:
        self.models = _Models()
        self.kv = KV()
        self.vectors = Vectors()
        self.files = Files()
        self.ocr = OCR()
        self.audit = Audit()
        self.links = Links()
        self.tables = Tables()
        self.memory = Memory(self.kv)
        self.skills = Skills()
        self.jobs = Jobs()
        self.events = Events()
        self.sql = SQL()
        self.metrics = Metrics()
        self.graph = Graph()
        self.corrections = Corrections()
        self.loops = Loops()
        self.failures = Failures()
        self.provenance = Provenance()
        self.agents = Agents()
        self.prompts = Prompts()
        self.batches = Batches()
        self.tokens = Tokens()

    async def redact(self, document: bytes) -> dict:
        """PII (the guardrail's rules) and policies.documents patterns blacked out in a scan or image.

        Returns {"document": bytes, "content_type", "regions": [{"page", "box", "label"}], "unredacted"}:
        a PNG for an image, an image-only PDF for a PDF. Callers with a role in policies.documents.except
        (and admin) get the original back, with unredacted True. Needs ocr: in ai-app.yaml.
        """
        c = host.client()
        r = await c.stub.Redact(pb.RedactRequest(document=document), metadata=c.metadata)
        return {"document": r.document, "content_type": r.content_type, "unredacted": r.unredacted,
                "regions": [{"page": g.page, "box": [round(v, 4) for v in g.box], "label": g.label} for g in r.regions]}

    async def extract(
        self, document: bytes | None = None, *, schema: dict, text: str | None = None, filename: str = "",
        instructions: str | None = None, model: str = "chat",
    ) -> dict:
        """Fields from a document, each grounded where its evidence was found.

        Returns {"data": {...}, "fields": {name: {"page", "box", "confidence", "quote", "grounded"}},
        "pages", "truncated", "reader"}. Missing values are None. Boxes ([x0, y0, x1, y1], fractions of
        the page) come with the app's ocr: engine; without it, fields have the page only.
        """
        req = pb.ExtractRequest(document=document or b"", text=text or "", filename=filename,
                                schema_json=json.dumps(schema).encode("utf-8"), instructions=instructions or "", model=model)
        c = host.client()
        r = await c.stub.Extract(req, metadata=c.metadata)
        fields = {
            f.field: {"page": f.page or None, "box": [round(v, 4) for v in f.box] or None,
                      "confidence": round(f.confidence, 4) if f.grounded and f.box else None,
                      "quote": f.quote, "grounded": f.grounded}
            for f in r.fields
        }
        return {"data": json.loads(r.data_json or b"{}"), "fields": fields, "pages": r.pages,
                "truncated": r.truncated, "reader": r.reader}

    async def check_claims(self, answer: str, passages: list, *, model: str = "") -> ClaimCheck:
        """Check each sentence of an answer against the passages it was written from.

        ``passages`` are strings, numbered 1, 2, ... in order, or dicts (or search
        hits) with ``text`` and, optionally, ``n`` (the number the answer cites,
        as in [1]) and ``source``. A model (``judge``, else ``chat``, or
        ``model``) gives each sentence a verdict and the passage's words that back
        it; the server checks those words are in the passage. Sentences that
        state no fact are left out.
        """
        items = []
        for i, p in enumerate(passages, start=1):
            if isinstance(p, str):
                items.append(pb.ClaimPassage(n=i, text=p))
                continue
            get = p.get if isinstance(p, dict) else (lambda k, d=None, p=p: getattr(p, k, d))
            meta = get("metadata") or {}
            items.append(pb.ClaimPassage(n=int(get("n") or i), text=str(get("text") or ""),
                                         source=str(get("source") or meta.get("source", "") or "")))
        c = host.client()
        try:
            r = await c.stub.CheckClaims(pb.CheckClaimsRequest(invocation_id=host.current_invocation.get(), answer=answer,
                                                               passages=items, model=model), metadata=c.metadata)
        except grpc.aio.AioRpcError as e:
            _raise_budget(e)
            if e.code() == grpc.StatusCode.INVALID_ARGUMENT:
                raise ValueError(e.details()) from None
            if e.code() in (grpc.StatusCode.UNAVAILABLE, grpc.StatusCode.NOT_FOUND, grpc.StatusCode.INTERNAL):
                raise ModelError("check_failed", e.details(), e.code() == grpc.StatusCode.UNAVAILABLE) from None
            raise
        claims = [Claim(c.text, c.verdict, list(c.cites), c.passage or None, c.quote, c.reason) for c in r.claims]
        return ClaimCheck(claims, r.confidence if r.has_confidence else None, r.note)

    def table(self, name: str) -> Table:
        """A table of JSON documents (declare its indexes under tables: in ai-app.yaml)."""
        return Table(name)

    async def clean_review(self, review: str) -> dict | None:
        """What became of a record clean held for review: {"status": waiting, same, new or discarded,
        "result": the record's id once decided, "by", "decided", "note"}. None if there is no such review."""
        c = host.client()
        r = await c.stub.CleanReview(pb.CleanReviewRequest(invocation_id=host.current_invocation.get(), review=review), metadata=c.metadata)
        return json.loads(r.review_json) if r.found else None


app = App()
