"""meshlib: the platform code a team writes to run Prime Health's agents on
the usual stack (FastAPI services, Kafka, Redis, Open Policy Agent, LiteLLM).

It gives every agent service what AI App Server gives every agent:
- API keys with roles, per agent (kept in Redis);
- service identity between agents (a secret token per agent);
- two-sided permissions and authority limits, asked of OPA on every call;
- untrusted-input marks that follow the work across calls and events, and
  sensitive skills that wait for a person when the work is marked;
- the hop limit and loop detection;
- approvals that run a deferred call once, by the right role;
- the kill switch (refuse calls, pause event consumers, keep approvals);
- events on Kafka, with retries and dead letters;
- an audit log (a Redis stream).

CONTROLS=off runs the same agents without the controls (no permissions,
limits, marks or kill switch), as the stack comes out of the box.
"""

import asyncio
import contextlib
import contextvars
import json
import os
import time
import uuid

import httpx
import redis.asyncio as aioredis
from aiokafka import AIOKafkaConsumer, AIOKafkaProducer
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

CONTROLS = os.environ.get("CONTROLS", "on") != "off"
MAX_HOPS = 7
POLICY = json.load(open(os.environ.get("POLICY_DATA", "/policy/data.json")))["mesh"]["agents"]
TOKENS = json.loads(os.environ["MESH_TOKENS"])  # agent -> its service token (a secret each service gets)
AGENT_BY_TOKEN = {t: a for a, t in TOKENS.items()}
OPA = os.environ.get("OPA_URL", "http://opa:8181/v1/data/mesh")
KAFKA = os.environ.get("KAFKA", "kafka:9092")
HTTP = httpx.AsyncClient(timeout=120, limits=httpx.Limits(max_connections=200, max_keepalive_connections=100))
RDB = aioredis.from_url(os.environ.get("REDIS_URL", "redis://redis:6379/0"), decode_responses=True)


class AgentCallRefused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class ApprovalPending(Exception):
    def __init__(self, message: str, call_id: str):
        super().__init__(message)
        self.call_id = call_id


class Work:
    """The work in progress: who started it, the agents it passed through,
    the reasons it's untrusted, and its trace id."""

    def __init__(self, principal=None, chain=(), untrusted=(), trace=""):
        self.principal = principal
        self.chain = list(chain)
        self.untrusted = set(untrusted)
        self.trace = trace or uuid.uuid4().hex


_work: contextvars.ContextVar[Work] = contextvars.ContextVar("work")


class Req:
    def __init__(self, body, principal):
        self._body, self.principal = body, principal

    def json(self):
        return self._body


class Event:
    def __init__(self, value: bytes, publisher: str):
        self._value, self.publisher = value, publisher

    def json(self):
        return json.loads(self._value)


def _bearer(request: Request) -> str:
    h = request.headers.get("authorization", "")
    return h[7:] if h.lower().startswith("bearer ") else ""


async def frozen(agent: str) -> str | None:
    if not CONTROLS:
        return None
    reasons = await RDB.mget(f"frozen:{agent}", "frozen:*")
    return next((r for r in reasons if r), None)


async def audit(record: dict) -> None:
    await RDB.xadd("audit", {"json": json.dumps({"at": time.time(), **record})}, maxlen=100000, approximate=True)


async def policy(path: str, inp: dict) -> dict:
    r = await HTTP.post(f"{OPA}/{path}", json={"input": inp})
    r.raise_for_status()
    return r.json().get("result")


class App:
    def __init__(self, name: str):
        self.name = name
        self.spec = POLICY.get(name, {})
        self.skills, self.subscriptions, self._tasks = {}, {}, []
        self.producer = None
        self.api = FastAPI(title=name, lifespan=self._lifespan)
        self.api.add_api_route("/_mesh/{skill}", self._serve_skill, methods=["POST"])
        self.api.add_api_route("/_approvals/pending", self._pending, methods=["GET"])
        self.api.add_api_route("/_approvals/decide", self._decide, methods=["POST"])
        self.api.add_api_route("/_admin/{op}", self._admin, methods=["GET", "POST"])
        self.api.add_api_route("/_health", lambda: {"ok": True}, methods=["GET"])

    # --- what agent code uses --------------------------------------------

    def skill(self, fn):
        self.skills[fn.__name__] = fn
        return fn

    def route(self, path: str, roles=()):
        def deco(fn):
            async def endpoint(request: Request):
                p = await self._authenticate(request)
                if isinstance(p, JSONResponse):
                    return p
                if roles and not (set(roles) | {"admin"}) & set(p["roles"]):
                    return JSONResponse({"error": "forbidden", "message": f"needs one of the roles: {', '.join(roles)}"}, 403)
                if why := await frozen(self.name):
                    return JSONResponse({"error": "frozen", "message": f"{self.name} is frozen: {why}"}, 503)
                raw = await request.body()
                body = json.loads(raw) if raw.strip() else {}
                trusted = "admin" in p["roles"] or set(self.spec.get("trusted_roles", [])) & set(p["roles"])
                work = Work(p, [], [] if trusted or not CONTROLS else [f"a request from key:{p['name']}"])
                tok = _work.set(work)
                try:
                    out = await fn(Req(body, p))
                    return out if isinstance(out, JSONResponse) else JSONResponse(out)
                finally:
                    _work.reset(tok)

            self.api.add_api_route(path, endpoint, methods=["POST"])
            return fn

        return deco

    def subscribe(self, topic: str):
        def deco(fn):
            self.subscriptions[topic] = fn
            return fn

        return deco

    async def taint(self) -> list[str]:
        return sorted(_work.get().untrusted)

    async def call(self, agent: str, skill: str, **args):
        work = _work.get()
        if why := await frozen(self.name):
            raise AgentCallRefused("frozen", f"{self.name} is frozen: {why}")
        headers = {"authorization": f"Bearer {TOKENS[self.name]}", "x-mesh-chain": json.dumps(work.chain + [self.name]),
                   "x-mesh-untrusted": json.dumps(sorted(work.untrusted)), "x-trace-id": work.trace,
                   "x-mesh-principal": json.dumps(work.principal or {})}
        r = await HTTP.post(f"http://{agent}:8000/_mesh/{skill}", json=args, headers=headers)
        work.untrusted |= set(json.loads(r.headers.get("x-mesh-untrusted", "[]")))  # what the callee read marks the caller too
        if r.status_code == 200:
            return r.json()
        d = r.json()
        if r.status_code == 202:
            raise ApprovalPending(d["why"], d["call_id"])
        raise AgentCallRefused(d.get("refused", "error"), d.get("why", r.text))

    async def publish(self, topic: str, payload: dict, key: str = ""):
        work = _work.get()
        if CONTROLS:
            if why := await frozen(self.name):
                raise AgentCallRefused("frozen", f"{self.name} is frozen: {why}")
            if topic not in self.spec.get("topics", {}):
                raise AgentCallRefused("unknown_topic", f"{self.name} has no topic {topic}")
        headers = [("publisher", self.name.encode()), ("untrusted", json.dumps(sorted(work.untrusted)).encode()),
                   ("trace", work.trace.encode())]
        await self.producer.send_and_wait(f"mesh.{self.name}.{topic}", json.dumps(payload).encode(),
                                          key=key.encode() or None, headers=headers)
        await audit({"type": "mesh_event", "agent": self.name, "topic": topic, "trace": work.trace})

    # --- serving other agents ---------------------------------------------

    async def _authenticate(self, request: Request):
        raw = await RDB.hget("keys", _bearer(request) or "-")
        k = json.loads(raw) if raw else None
        if not k or k["app"] not in (self.name, "*"):
            return JSONResponse({"error": "invalid_api_key", "message": "this app needs an API key"}, 401)
        return k

    async def _serve_skill(self, skill: str, request: Request):
        caller = AGENT_BY_TOKEN.get(_bearer(request))
        if not caller:
            return JSONResponse({"refused": "unauthenticated", "why": "not a known agent"}, 401)
        if skill not in self.skills:
            return JSONResponse({"refused": "unknown_skill", "why": f"{self.name} has no skill {skill}"}, 404)
        args = await request.json()
        work = Work(json.loads(request.headers.get("x-mesh-principal", "{}")) or None,
                    json.loads(request.headers.get("x-mesh-chain", "[]")),
                    json.loads(request.headers.get("x-mesh-untrusted", "[]")), request.headers.get("x-trace-id", ""))
        rec = {"type": "mesh_call", "caller": caller, "agent": self.name, "skill": skill, "trace": work.trace}
        if CONTROLS:
            refusal = None
            if why := await frozen(self.name):
                refusal = ("frozen", f"{self.name} is frozen: {why}")
            elif self.name in work.chain:
                refusal = ("loop", f"{self.name} is already in the chain {' > '.join(work.chain)}")
            elif len(work.chain) >= MAX_HOPS:
                refusal = ("hop_limit", f"more than {MAX_HOPS} hops")
            if refusal is None:
                d = await policy("decision", {"caller": caller, "callee": self.name, "skill": skill, "args": args,
                                              "untrusted": sorted(work.untrusted)})
                if d.get("approval"):
                    call_id = await self._defer(caller, skill, args, work, d)
                    await audit({**rec, "decision": "waiting", "why": d["why"]})
                    return JSONResponse({"call_id": call_id, "why": f"{caller} asks {self.name} to run {skill}: {d['why']}"}, 202)
                if not d.get("allow"):
                    refusal = (d.get("code", "not_granted"), d.get("why", ""))
            if refusal:
                await audit({**rec, "decision": "refused", "code": refusal[0]})
                return JSONResponse({"refused": refusal[0], "why": refusal[1]}, 403)
        await audit({**rec, "decision": "allowed"})
        result = await self._run(skill, args, work)
        return JSONResponse(result, headers={"x-mesh-untrusted": json.dumps(sorted(work.untrusted))})

    async def _run(self, skill, args, work):
        tok = _work.set(work)
        try:
            return await self.skills[skill](**args)
        finally:
            _work.reset(tok)

    # --- approvals: a person decides, and the call runs once ------------------

    async def _defer(self, caller, skill, args, work, d) -> str:
        call_id = "mc_" + uuid.uuid4().hex[:16]
        rec = {"id": "apr_" + call_id[3:], "call_id": call_id, "app": self.name, "caller": caller, "skill": skill, "args": args,
               "roles": d.get("roles", []), "title": f"{caller} asks {self.name} to run {skill}: {d['why']}",
               "chain": work.chain, "untrusted": sorted(work.untrusted), "principal": work.principal, "trace": work.trace,
               "state": "pending", "created_at": time.time()}
        await RDB.hset(f"approvals:{self.name}", rec["id"], json.dumps(rec))
        return call_id

    async def _approver(self, request):
        p = await self._authenticate(request)
        if isinstance(p, JSONResponse):
            return p
        if "approver" not in p["roles"]:
            return JSONResponse({"error": "deciding approvals needs an API key with the approver role"}, 403)
        return p

    async def _pending(self, request: Request):
        p = await self._approver(request)
        if isinstance(p, JSONResponse):
            return p
        items = [json.loads(v) for v in (await RDB.hgetall(f"approvals:{self.name}")).values()]
        return {"approvals": [a for a in items if a["state"] == "pending"], "you": p["name"]}

    async def _decide(self, request: Request):
        p = await self._approver(request)
        if isinstance(p, JSONResponse):
            return p
        body = await request.json()
        raw = await RDB.hget(f"approvals:{self.name}", body.get("id", ""))
        if not raw:
            return JSONResponse({"error": "not found"}, 404)
        a = json.loads(raw)
        if a["roles"] and not set(a["roles"]) & set(p["roles"]):
            return JSONResponse({"error": "this approval needs one of the roles: " + ", ".join(a["roles"])}, 403)
        if not await RDB.set(f"approval-lock:{a['id']}", p["name"], nx=True):  # decided once, run once
            return JSONResponse({"error": "already decided"}, 409)
        a.update(state="approved" if body.get("approve") else "rejected", by=p["name"], decided_at=time.time())
        await audit({"type": "approval", "id": a["id"], "state": a["state"], "by": p["name"], "trace": a["trace"]})
        if body.get("approve"):
            work = Work(a["principal"], a["chain"], a["untrusted"], a["trace"])
            a["result"] = await self._run(a["skill"], a["args"], work)
        await RDB.hset(f"approvals:{self.name}", a["id"], json.dumps(a))
        return {"id": a["id"], "state": a["state"]}

    # --- operators: the kill switch and the audit log ----------------------

    async def _admin(self, op: str, request: Request):
        p = await self._authenticate(request)
        if isinstance(p, JSONResponse):
            return p
        if "admin" not in p["roles"]:
            return JSONResponse({"error": "forbidden"}, 403)
        if op in ("freeze", "unfreeze", "freeze-all", "unfreeze-all"):
            body = json.loads(await request.body() or b"{}")
            key = "frozen:*" if op.endswith("-all") else f"frozen:{self.name}"
            if op.startswith("freeze"):
                await RDB.set(key, body.get("reason") or "frozen by an operator")
            else:
                await RDB.delete(key)
            await audit({"type": op, "agent": self.name, "by": p["name"], "reason": body.get("reason", "")})
            return {"agent": self.name, "state": "frozen" if op.startswith("freeze") else "active"}
        if op == "audit":
            kind = request.query_params.get("type")
            n = sum(1 for _, f in await RDB.xrange("audit") if not kind or json.loads(f["json"])["type"] == kind)
            return {"count": n}
        return JSONResponse({"error": "not found"}, 404)

    # --- events -----------------------------------------------------------

    @contextlib.asynccontextmanager
    async def _lifespan(self, api):
        await self._startup()
        yield
        await self._shutdown()

    async def _startup(self):
        for attempt in range(60):
            try:
                self.producer = AIOKafkaProducer(bootstrap_servers=KAFKA)
                await self.producer.start()
                break
            except Exception:
                await asyncio.sleep(1)
        for topic, fn in self.subscriptions.items():
            self._tasks.append(asyncio.create_task(self._consume(topic, fn)))

    async def _shutdown(self):
        for t in self._tasks:
            t.cancel()
        if self.producer:
            await self.producer.stop()

    async def _consume(self, topic: str, fn):
        owner, name = topic.split(".", 1)
        if CONTROLS and not await policy("may_subscribe", {"subscriber": self.name, "owner": owner, "topic": name}):
            await audit({"type": "mesh_event", "agent": self.name, "topic": topic, "decision": "refused"})
            return
        while True:
            try:
                c = AIOKafkaConsumer(f"mesh.{owner}.{name}", bootstrap_servers=KAFKA, group_id=self.name,
                                     enable_auto_commit=False, auto_offset_reset="earliest")
                await c.start()
                break
            except Exception:
                await asyncio.sleep(1)
        async for msg in c:
            while await frozen(self.name):  # paused, not dropped: it resumes when unfrozen
                await asyncio.sleep(0.5)
            h = {k: v.decode() for k, v in msg.headers or []}
            work = Work(None, [owner], json.loads(h.get("untrusted", "[]")) if CONTROLS else [], h.get("trace", ""))
            tok = _work.set(work)
            try:
                for attempt in range(3):
                    try:
                        await fn(Event(msg.value, h.get("publisher", "")))
                        break
                    except Exception:
                        await asyncio.sleep(0.2 * (attempt + 1))
                else:  # gave up: keep it for a person to look at
                    await self.producer.send_and_wait(f"mesh.{self.name}.{topic}.dead", msg.value, headers=msg.headers)
            finally:
                _work.reset(tok)
            await c.commit()


def chat_model():
    """The model, through the LiteLLM gateway."""
    from langchain_openai import ChatOpenAI

    return ChatOpenAI(model="prime-chat", base_url=os.environ.get("LLM_URL", "http://litellm:4000/v1"),
                      api_key=os.environ.get("LLM_KEY", "sk-bench"), temperature=0, max_retries=1)
