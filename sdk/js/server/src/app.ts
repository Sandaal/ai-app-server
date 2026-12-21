// The app object handlers use: models, storage, search, jobs, events, tools,
// spans. It mirrors the Python SDK (aiapp.app), in JavaScript style.

import { randomBytes } from "node:crypto";
import { call, current, fromStruct, stream, toBytes, toStruct, type Invocation } from "./host.js";
import { Event } from "./request.js";

export type Message = { role: string; content?: string; tool_call_id?: string; tool_calls?: ToolCall[]; images?: ImageInput[] };
export type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };
export type ImageInput = Buffer | Uint8Array | { data: Buffer | Uint8Array; mimeType?: string };

/** A provider call failed after the core's retries and fallback. */
export class ModelError extends Error {
  code: string;
  retryable: boolean;
  /** code "interrupted": the text that came before the answer broke; pass it as `resume` for the rest. */
  partial: string;
  constructor(code: string, message: string, retryable = false, partial = "") {
    super(message); this.name = "ModelError"; this.code = code; this.retryable = retryable; this.partial = partial;
  }
}

/** How much a reasoning model thinks before it answers. */
export type Effort = "low" | "medium" | "high";

export interface ChatOptions {
  system?: string;
  history?: Message[];
  messages?: Message[];
  temperature?: number;
  maxTokens?: number;
  /** How much a reasoning model thinks first. Default: the model's `effort:` in ai-app.yaml. */
  effort?: Effort;
  images?: ImageInput[];
  /** The whole answer must match this regular expression (RE2); checked by the server, asked once more if not. */
  regex?: string;
  /** The answer is XML with this root and these paths ("invoice/total", "invoice/@id"), or `true` for any XML. */
  xml?: { root?: string; required?: string[] } | true;
  /** `false` leaves out the app's style guide for this call. */
  style?: boolean;
  /** One of the app's `style.people` tones for this call (`""` for none), instead of the one the caller chose. */
  tone?: string;
  /** The `partial` of an interrupted answer: the model goes on from where it stopped. */
  resume?: string;
  /** For a model with `tiers:`: use its easy or hard model for this call, instead of the server's choice. */
  tier?: "easy" | "hard";
  /** `"home"` keeps this call on the server's own machines when gateway.yaml has `residency:` (default `"auto"`: the server classifies it). */
  residency?: "home" | "auto";
}

function invocationId(): string { return current.getStore()?.id ?? ""; }

function imagePart(im: ImageInput): object {
  let data: Buffer, mime: string | undefined;
  if (Buffer.isBuffer(im) || im instanceof Uint8Array) data = Buffer.from(im);
  else { data = Buffer.from(im.data); mime = im.mimeType; }
  if (!mime) {
    if (data.subarray(0, 4).toString("hex") === "89504e47") mime = "image/png";
    else if (data.subarray(0, 3).toString("hex") === "ffd8ff") mime = "image/jpeg";
    else if (data.subarray(0, 4).toString() === "GIF8") mime = "image/gif";
    else if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP") mime = "image/webp";
  }
  if (!mime || !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mime)) {
    throw new Error("images must be PNG, JPEG, GIF or WebP (pass { data, mimeType } if detection fails)");
  }
  return { mime_type: mime, data };
}

function buildMessages(user: string | undefined, o: ChatOptions): object[] {
  const out: object[] = [];
  if (o.system) out.push({ role: "system", content: o.system });
  for (const m of [...(o.history ?? []), ...(o.messages ?? [])]) {
    out.push({
      role: m.role, content: m.content ?? "", tool_call_id: m.tool_call_id ?? "",
      tool_calls: (m.tool_calls ?? []).map((t) => ({ id: t.id, name: t.name, arguments_json: JSON.stringify(t.arguments) })),
      images: (m.images ?? []).map(imagePart),
    });
  }
  if (user !== undefined || o.images?.length) out.push({ role: "user", content: user ?? "", images: (o.images ?? []).map(imagePart) });
  if (!out.length) throw new Error("give a user message, messages or history");
  return out;
}

function options(o: { temperature?: number; maxTokens?: number; effort?: Effort; tier?: string; residency?: string }, extra: Record<string, unknown> = {}): object {
  const opts: Record<string, unknown> = { ...extra };
  if (o.residency !== undefined) {
    if (!["home", "auto"].includes(o.residency)) throw new Error('residency is "home" or "auto"');
    opts.residency = o.residency;
  }
  if (o.tier !== undefined) opts.tier = o.tier;
  if (o.temperature !== undefined) opts.temperature = o.temperature;
  if (o.maxTokens !== undefined) opts.max_tokens = o.maxTokens;
  if (o.effort !== undefined) {
    if (!["low", "medium", "high"].includes(o.effort)) throw new Error('effort is "low", "medium" or "high"');
    opts.effort = o.effort;
  }
  return toStruct(opts);
}

/** A tool the model may call: a function plus its description and JSON Schema parameters. */
export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  fn: (args: any) => unknown;
}

/** Declares a tool: `app.tool({ name, description, parameters }, fn)`. */
export function tool(spec: { name: string; description: string; parameters?: Record<string, unknown> }, fn: (args: any) => unknown): Tool {
  return { name: spec.name, description: spec.description, parameters: spec.parameters ?? { type: "object", properties: {} }, fn };
}

export interface AgentResult {
  text: string;
  steps: { tool: string; arguments: unknown; result: string | null; error: string | null }[];
  messages: Message[];
}

/** A logical model from the manifest's `models:` section. */
export class Model {
  constructor(readonly name: string) {}

  /** Yields the answer as it streams. */
  async *stream(user?: string, o: ChatOptions = {}): AsyncGenerator<string> {
    const extra: Record<string, unknown> = {};
    if (o.regex !== undefined) extra.regex = o.regex;
    if (o.xml !== undefined) extra.xml = o.xml;
    if (o.style !== undefined) extra.style = o.style;
    if (o.tone !== undefined) extra.tone = o.tone;
    if (o.resume !== undefined) extra.resume = o.resume;
    const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
    let sent = "";
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") { sent += chunk.delta; yield chunk.delta; }
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable, sent);
    }
  }

  /** Returns the whole answer as one string. */
  async complete(user?: string, o: ChatOptions = {}): Promise<string> {
    let text = "";
    for await (const t of this.stream(user, o)) text += t;
    return text;
  }

  /**
   * Sends many requests at once, answered within a day at the provider's batch price.
   * A request is a string (the user message) or `{ id?, user?, messages?, system?, temperature?, maxTokens?, effort? }`;
   * `o` gives the defaults. Returns at once (status "queued"); `then` names a job in ai-app.yaml that
   * runs when the batch ends, with payload `{ batch: ID }`. Read results with `app.batches.get(ID)`.
   * If the model's provider has no batch API, the server runs the requests itself at the normal price.
   */
  async batch(requests: (string | BatchRequest)[], o: { then?: string; system?: string; temperature?: number; maxTokens?: number; effort?: Effort; style?: boolean } = {}): Promise<Batch> {
    const items = requests.map((r, i) => {
      const q: BatchRequest = typeof r === "string" ? { user: r } : r;
      const merged = { system: q.system ?? o.system, temperature: q.temperature ?? o.temperature, maxTokens: q.maxTokens ?? o.maxTokens, effort: q.effort ?? o.effort };
      return {
        id: q.id ?? String(i),
        messages: buildMessages(q.user, { system: merged.system, messages: q.messages }),
        options: options(merged, o.style !== undefined ? { style: o.style } : {}),
      };
    });
    return toBatch(await call("ModelBatch", { invocation_id: invocationId(), model: this.name, requests: items, then: o.then ?? "" }));
  }

  /** Asks for JSON matching schema (a JSON Schema object) and returns it parsed. */
  async json<T = any>(user: string | undefined, o: ChatOptions & { schema: Record<string, unknown>; name?: string }): Promise<T> {
    const req = {
      invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o),
      options: options(o, { json_schema: o.schema, schema_name: o.name ?? "output" }),
    };
    let text = "";
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") text += chunk.delta;
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
    }
    return JSON.parse(text) as T;
  }

  /**
   * Asks for a page (ADR 0118): charts, tables, forms and text from a fixed set of safe components,
   * built from data (any JSON). The core gives the model the components and the app's routes and
   * returns the page cleaned of anything unsafe. Return it with uiPage().
   */
  async ui(user: string | undefined, o: ChatOptions & { data?: unknown } = {}): Promise<Record<string, any>> {
    const extra: Record<string, unknown> = { ui: true };
    if (o.data !== undefined) extra.data = JSON.parse(JSON.stringify(o.data));
    const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
    let text = "";
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") text += chunk.delta;
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
    }
    return JSON.parse(text);
  }

  /**
   * Asks the same question n times (2 to 8) and answers with one of the answers: the one most agree on
   * (pick "vote"; voteOn is a regular expression whose first group is what counts), or the one the judge
   * model chooses against criteria (pick "judge"). maxTotalTokens caps all attempts together.
   */
  async bestOf(user: string | undefined, o: ChatOptions & { n?: number; pick?: "vote" | "judge"; voteOn?: string; criteria?: string; judge?: string; maxTotalTokens?: number; schema?: Record<string, unknown> } = {}): Promise<BestOf> {
    const spec: Record<string, unknown> = { n: o.n ?? 3, pick: o.pick ?? "vote" };
    if (o.voteOn !== undefined) spec.vote_on = o.voteOn;
    if (o.criteria !== undefined) spec.criteria = o.criteria;
    if (o.judge !== undefined) spec.judge_model = o.judge;
    if (o.maxTotalTokens !== undefined) spec.max_tokens = o.maxTotalTokens;
    const extra: Record<string, unknown> = { attempts: spec };
    if (o.schema) extra.json_schema = o.schema;
    if (o.style !== undefined) extra.style = o.style;
    const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
    let text = "";
    let u: any = {};
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") text += chunk.delta;
      else if (chunk.kind === "usage") u = chunk.usage;
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
    }
    return { text, attempts: u.attempts ?? 0, chosen: u.chosen ?? 0, agreement: u.agreement ?? 0, costUsd: u.cost_usd ?? 0,
      extraCostUsd: u.extra_cost_usd ?? 0, candidates: u.candidates ?? [], reason: u.reason ?? "" };
  }

  /** One model turn with tools offered: { text, calls }. */
  async turn(messages: Message[], o: { tools?: { name: string; description?: string; parameters?: unknown }[]; system?: string; temperature?: number; effort?: Effort } = {}) {
    const req = {
      invocation_id: invocationId(), model: this.name, messages: buildMessages(undefined, { system: o.system, history: messages }),
      options: options(o), tools: (o.tools ?? []).map((t) => ({ name: t.name, description: t.description ?? "", parameters_json: JSON.stringify(t.parameters ?? {}) })),
    };
    let text = "";
    const calls: ToolCall[] = [];
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") text += chunk.delta;
      else if (chunk.kind === "tool_call") calls.push({ id: chunk.tool_call.id, name: chunk.tool_call.name, arguments: JSON.parse(chunk.tool_call.arguments_json || "{}") });
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
    }
    return { text, calls };
  }

  /**
   * Lets the model use tools until it can answer. With mcp (default true),
   * the app's MCP servers' tools are offered too. A failing tool is reported
   * to the model as an error rather than thrown.
   */
  async run(user: string | undefined, o: { tools?: Tool[]; mcp?: boolean; system?: string; history?: Message[]; maxSteps?: number; temperature?: number; effort?: Effort } = {}): Promise<AgentResult> {
    const local = new Map((o.tools ?? []).map((t) => [t.name, t]));
    let offered: { name: string; description: string; parameters: unknown }[] = [...local.values()].map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
    if (o.mcp ?? true) {
      const listed = await call("ToolList", {});
      offered = offered.concat((listed.tools ?? []).filter((t: any) => !local.has(t.name))
        .map((t: any) => ({ name: t.name, description: t.description, parameters: JSON.parse(t.parameters_json || "{}") })));
    }
    const convo: Message[] = [...(o.history ?? [])];
    if (user !== undefined) convo.push({ role: "user", content: user });
    const steps: AgentResult["steps"] = [];
    for (let i = 0; i < (o.maxSteps ?? 8); i++) {
      const reply = await this.turn(convo, { tools: offered, system: o.system, temperature: o.temperature, effort: o.effort });
      if (!reply.calls.length) {
        convo.push({ role: "assistant", content: reply.text });
        return { text: reply.text, steps, messages: convo };
      }
      convo.push({ role: "assistant", content: reply.text, tool_calls: reply.calls });
      for (const c of reply.calls) {
        const step = { tool: c.name, arguments: c.arguments, result: null as string | null, error: null as string | null };
        let result: string;
        try {
          const t = local.get(c.name);
          if (t) {
            const v = await t.fn(c.arguments);
            result = typeof v === "string" ? v : JSON.stringify(v);
          } else {
            const r = await call("ToolCall", { invocation_id: invocationId(), name: c.name, arguments_json: JSON.stringify(c.arguments) });
            result = r.content;
            if (r.is_error) step.error = result;
          }
        } catch (e) {
          result = `Error: ${(e as Error).name}: ${(e as Error).message}`;
          step.error = result;
        }
        step.result = result.slice(0, 65536); // whole, up to 64 KB: a skill made from the run needs it
        steps.push(step);
        convo.push({ role: "tool", tool_call_id: c.id, content: result });
      }
    }
    throw new ModelError("max_steps", `no answer after ${o.maxSteps ?? 8} rounds of tool calls`, false);
  }

  /** Embeds texts with this (embedding) model. */
  async embed(inputs: string[]): Promise<number[][]> {
    const r = await call("Embed", { invocation_id: invocationId(), model: this.name, inputs });
    return (r.vectors ?? []).map((v: any) => v.values);
  }

  /** Turns a recording into text with this (speech-to-text) model. */
  async transcribe(audio: Buffer, o: { filename?: string; language?: string; prompt?: string } = {}): Promise<{ text: string; language: string; durationSeconds: number }> {
    const r = await call("Transcribe", { invocation_id: invocationId(), model: this.name, audio, filename: o.filename ?? "audio.mp3", language: o.language ?? "", prompt: o.prompt ?? "" });
    return { text: r.text, language: r.language, durationSeconds: r.duration_seconds };
  }
}

/** The app's private key-value store and data structures (values are Buffers; strings are UTF-8). */
export class KV {
  async get(key: string, o: { namespace?: string } = {}): Promise<Buffer | null> {
    const r = await call("KVGet", { namespace: o.namespace ?? "default", key });
    return r.found ? Buffer.from(r.value) : null;
  }
  /** Stores value; ttl (seconds) > 0 makes it expire. */
  async put(key: string, value: Buffer | string, o: { namespace?: string; ttl?: number } = {}): Promise<void> {
    await call("KVPut", { namespace: o.namespace ?? "default", key, value: toBytes(value), ttl_seconds: String(o.ttl ?? 0) });
  }
  async delete(key: string, o: { namespace?: string } = {}): Promise<void> {
    await call("KVDelete", { namespace: o.namespace ?? "default", key });
    await this.op("delete", key, o.namespace);
  }
  private op(op: string, key: string, namespace = "default", fields: Record<string, unknown> = {}): Promise<any> {
    return call("KVOp", { namespace, key, op, ...fields });
  }
  /** Compare-and-set: write value only if the current value equals expected (null: only if absent). value null deletes. */
  async cas(key: string, expected: Buffer | string | null, value: Buffer | string | null, o: { namespace?: string; ttl?: number } = {}): Promise<boolean> {
    const f: Record<string, unknown> = { ttl_ms: String(Math.round((o.ttl ?? 0) * 1000)) };
    if (expected === null) f.expect_absent = true; else f.expected = toBytes(expected);
    if (value === null) f.delete_value = true; else f.value = toBytes(value);
    return (await this.op("cas", key, o.namespace, f)).ok;
  }
  async incr(key: string, by = 1, o: { namespace?: string } = {}): Promise<number> {
    return Number((await this.op("incr", key, o.namespace, { delta: by })).n);
  }
  async expire(key: string, ttl: number, o: { namespace?: string } = {}): Promise<boolean> {
    return (await this.op("expire", key, o.namespace, { ttl_ms: String(Math.round(ttl * 1000)) })).ok;
  }
  async hset(key: string, fields: Record<string, Buffer | string>, o: { namespace?: string } = {}): Promise<number> {
    const names = Object.keys(fields);
    return Number((await this.op("hset", key, o.namespace, { fields: names, values: names.map((n) => toBytes(fields[n])) })).n);
  }
  async hget(key: string, field: string, o: { namespace?: string } = {}): Promise<Buffer | null> {
    const r = await this.op("hget", key, o.namespace, { fields: [field] });
    return r.ok ? Buffer.from(r.value) : null;
  }
  async hgetall(key: string, o: { namespace?: string } = {}): Promise<Record<string, Buffer>> {
    const r = await this.op("hgetall", key, o.namespace);
    return Object.fromEntries((r.fields as string[]).map((f, i) => [f, Buffer.from(r.values[i])]));
  }
  async rpush(key: string, values: (Buffer | string)[], o: { namespace?: string } = {}): Promise<number> {
    return Number((await this.op("rpush", key, o.namespace, { values: values.map(toBytes) })).n);
  }
  async lpush(key: string, values: (Buffer | string)[], o: { namespace?: string } = {}): Promise<number> {
    return Number((await this.op("lpush", key, o.namespace, { values: values.map(toBytes) })).n);
  }
  async lrange(key: string, start = 0, stop = -1, o: { namespace?: string } = {}): Promise<Buffer[]> {
    return ((await this.op("lrange", key, o.namespace, { start: String(start), stop: String(stop) })).values as Buffer[]).map((v) => Buffer.from(v));
  }
  async sadd(key: string, members: string[], o: { namespace?: string } = {}): Promise<number> {
    return Number((await this.op("sadd", key, o.namespace, { fields: members })).n);
  }
  async smembers(key: string, o: { namespace?: string } = {}): Promise<string[]> {
    return (await this.op("smembers", key, o.namespace)).fields;
  }
}

/** One memory (ADR 0107). `untrusted` lists why the work that wrote it was influenced by untrusted input. */
export interface MemoryItem {
  id: string; kind: "episode" | "fact" | "procedure"; text: string; key: string; subject: string;
  untrusted: string[]; route: string; invocationId: string;
  /** Milliseconds since 1970; expires is 0 when kept until deleted. */
  created: number; updated: number; expires: number;
  previous: string; score: number;
}

function memoryItem(m: any): MemoryItem {
  return { id: m.id, kind: m.kind, text: m.text, key: m.key ?? "", subject: m.subject ?? "", untrusted: m.untrusted ?? [], route: m.route ?? "",
    invocationId: m.invocation_id ?? "", created: Number(m.created_ms ?? 0), updated: Number(m.updated_ms ?? 0), expires: Number(m.expires_ms ?? 0),
    previous: m.previous ?? "", score: m.score ?? 0 };
}

async function memoryCall(method: string, req: Record<string, unknown>): Promise<any> {
  try {
    return await call(method, req);
  } catch (e: any) {
    if (e?.code === "PERMISSION_DENIED" || e?.code === "FAILED_PRECONDITION") {
      const err = new Error(e.message);
      err.name = "PermissionError";
      throw err;
    }
    if (e?.code === "INVALID_ARGUMENT") throw new TypeError(e.message);
    throw e;
  }
}

/**
 * Conversation memory (the last messages of each session) and, with `memory:` in ai-app.yaml,
 * long-term memory kept by the server (ADR 0107): episodes, facts and procedures. Episodes and
 * facts belong to the caller of the request being handled (or the subject you pass); the server
 * records each item's source and marks it when the work was influenced by untrusted input.
 */
export class Memory {
  static readonly namespace = "memory";
  static readonly maxMessages = 40;
  static readonly ttl = 30 * 24 * 3600;
  constructor(private kv: KV) {}
  async history(sessionId: string, last = 10): Promise<Message[]> {
    if (!sessionId) return [];
    const raw = await this.kv.get(sessionId, { namespace: Memory.namespace });
    const msgs: Message[] = raw ? JSON.parse(raw.toString("utf8")) : [];
    return last > 0 ? msgs.slice(-last) : msgs;
  }
  async append(sessionId: string, user: string, assistant: string): Promise<void> {
    if (!sessionId) return;
    let msgs = await this.history(sessionId, 0);
    msgs = msgs.concat([{ role: "user", content: user }, { role: "assistant", content: assistant }]).slice(-Memory.maxMessages);
    await this.kv.put(sessionId, JSON.stringify(msgs), { namespace: Memory.namespace, ttl: Memory.ttl });
  }
  async clear(sessionId: string): Promise<void> { await this.kv.delete(sessionId, { namespace: Memory.namespace }); }

  /** Keep an episode (default), a fact or a procedure. A fact or procedure with an earlier one's key replaces it. */
  async remember(text: string, o: { kind?: "episode" | "fact" | "procedure"; key?: string; subject?: string } = {}): Promise<MemoryItem> {
    return memoryItem(await memoryCall("MemoryRemember", { text, kind: o.kind ?? "episode", key: o.key ?? "", subject: o.subject ?? "" }));
  }
  /** The items that best match query (the most recent without one). Add "procedure" to kinds for the app's procedures. */
  async recall(query = "", o: { kinds?: string[]; limit?: number; subject?: string } = {}): Promise<MemoryItem[]> {
    const r = await memoryCall("MemoryRecall", { query, kinds: o.kinds ?? ["episode", "fact"], limit: o.limit ?? 10, subject: o.subject ?? "" });
    return (r.items ?? []).map(memoryItem);
  }
  /** Delete one item by id, or with all everything of the person (of one kind). Returns how many were deleted. */
  async forget(id = "", o: { all?: boolean; kind?: string; subject?: string } = {}): Promise<number> {
    const r = await memoryCall("MemoryForget", { id, all: o.all ?? false, kind: o.kind ?? "", subject: o.subject ?? "" });
    return r.deleted ?? 0;
  }
}

/** The skill has no approved version that passes its tests (or no such skill): solve the task another way. */
export class SkillNotReady extends Error {
  constructor(message: string) { super(message); this.name = "SkillNotReady"; }
}

/** A tool call of the skill failed; the run stopped there. */
export class SkillStepFailed extends Error {
  constructor(public skill: string, public step: number, public tool: string, public error: string) {
    super(`${skill}: step ${step} (${tool}) failed: ${error}`);
    this.name = "SkillStepFailed";
  }
}

/** A version of a skill, made from a run (app.skills.propose). */
export interface SkillProposal {
  name: string; version: number;
  /** proposed until a person approves it */
  state: string;
  testsPassed: boolean; warnings: string[];
  /** values kept as they were in the run */
  fixed: string[];
  /** { tool, arguments } with {{placeholders}} */
  steps: { tool: string; arguments: unknown }[];
  answer: string;
  /** an earlier version already does this */
  unchanged: boolean;
  untrusted: string[];
}

async function skillCall(method: string, req: Record<string, unknown>): Promise<any> {
  try {
    return await call(method, req);
  } catch (e: any) {
    if (e?.code === "FAILED_PRECONDITION" || e?.code === "NOT_FOUND") throw new SkillNotReady(e.message);
    if (e?.code === "INVALID_ARGUMENT") throw new TypeError(e.message);
    throw e;
  }
}

/** The skill a model chose for a request (app.skills.choose): `name` is "" when none fits. */
export interface SkillChoice { name: string; inputs: Record<string, unknown>; reason: string; version: number }

/**
 * Skills learned from solved work (`learned_skills:` in ai-app.yaml, ADR 0108). After a model
 * solved a task with tools, `propose` offers the run as a skill; a person approves a version
 * (Admin, or `aiapp skills approve`); then `run` makes the same tool calls for other inputs,
 * without a model.
 */
export class Skills {
  /** Offer a run that worked as a new version of skill `name`; `inputs` are the values it was for. Nothing runs until a person approves it. */
  async propose(name: string, result: AgentResult, o: { inputs: Record<string, unknown>; description?: string; task?: string }): Promise<SkillProposal> {
    const task = o.task ?? (result.messages ?? []).find((m) => m.role === "user" && typeof m.content === "string")?.content ?? "";
    const r = await skillCall("SkillPropose", {
      name, description: o.description ?? "", task, inputs_json: JSON.stringify(o.inputs ?? {}), answer: result.text ?? "",
      steps: result.steps.map((st) => ({ tool: st.tool, arguments_json: JSON.stringify(st.arguments ?? {}), result: st.result ?? "", error: st.error ?? "" })),
    });
    return { name: r.name, version: r.version, state: r.state, testsPassed: !!r.tests_passed, warnings: r.warnings ?? [], fixed: r.fixed ?? [],
      steps: JSON.parse(r.steps_json || "[]"), answer: r.answer ?? "", unchanged: !!r.unchanged, untrusted: r.untrusted ?? [] };
  }

  /**
   * Have a model choose the skill that does what a free-form `request` asks, among the skills ready
   * to run (or only `skills`), and take its inputs from the request. `name` is "" when no skill fits
   * or the request lacks an input; nothing runs here (ADR 0135).
   */
  async choose(request: string, o: { skills?: string[]; model?: string } = {}): Promise<SkillChoice> {
    const r = await skillCall("SkillChoose", { request, skills: o.skills ?? [], model: o.model ?? "", invocation_id: invocationId() });
    return { name: r.name ?? "", inputs: JSON.parse(r.inputs_json || "{}"), reason: r.reason ?? "", version: r.version ?? 0 };
  }

  /** Choose a skill for `request` and run it: its answer, or null when no skill fits, so the app can ask a model instead. */
  async handle(request: string, o: { tools?: Tool[]; mcp?: boolean; skills?: string[]; model?: string } = {}): Promise<AgentResult | null> {
    const c = await this.choose(request, o);
    return c.name ? this.run(c.name, c.inputs, o) : null;
  }

  /**
   * Run the approved version of skill `name` for `inputs`: its tool calls, one by one (your tools,
   * or with mcp the app's MCP tools), then its answer. Throws SkillNotReady when no approved
   * version passes its tests, and SkillStepFailed when a call fails.
   */
  async run(name: string, inputs: Record<string, unknown> = {}, o: { tools?: Tool[]; mcp?: boolean } = {}): Promise<AgentResult> {
    const local = new Map((o.tools ?? []).map((t) => [t.name, t]));
    const inv = invocationId();
    const inputsJson = JSON.stringify(inputs);
    let version = 0;
    const results: string[] = [];
    const steps: AgentResult["steps"] = [];
    const next = (error = "") => skillCall("SkillNext", { name, version, inputs_json: inputsJson, results, error, invocation_id: inv });
    for (;;) {
      const n = await next();
      version = n.version ?? 0;
      if (n.done) return { text: n.answer ?? "", steps, messages: [] };
      const args = JSON.parse(n.arguments_json || "{}");
      const step = { tool: n.tool as string, arguments: args, result: null as string | null, error: null as string | null };
      steps.push(step);
      let result = "";
      let error = "";
      try {
        const t = local.get(n.tool);
        if (t) {
          const v = await t.fn(args);
          result = typeof v === "string" ? v : JSON.stringify(v);
        } else if (o.mcp ?? true) {
          const r = await call("ToolCall", { invocation_id: inv, name: n.tool, arguments_json: n.arguments_json });
          result = r.content ?? "";
          if (r.is_error) error = result || "the tool reported an error";
        } else {
          throw new Error(`no tool ${n.tool}: pass it in tools`);
        }
      } catch (e) {
        error = `${(e as Error).name}: ${(e as Error).message}`;
      }
      step.result = result.slice(0, 65536);
      step.error = error || null;
      if (error) {
        await next(error);
        throw new SkillStepFailed(name, n.step ?? 0, n.tool, error);
      }
      results.push(result);
    }
  }
}

export interface Hit {
  id: string; score: number; text: string; metadata: Record<string, string>; similarity: number; keyword: number;
  /** The re-ranking model's score (then also the score); 0 when not re-ranked. */
  rerank: number;
  /** True when a re-ranking model chose these hits. */
  reranked: boolean;
}

/** The app's private vector collections; ingested documents are in "sources". */
export class Vectors {
  /**
   * Best matches first. mode: "vector" (meaning), "keyword" (BM25) or "hybrid".
   * Re-ranking reads the question with each of the best `candidates` results
   * and keeps the best k. By default the app's `search: rerank:` applies;
   * `rerank: true` requires it, `rerank: "model"` names one of the app's
   * re-ranking models, and `rerank: false` turns it off. Needs a text query.
   */
  async search(collection: string, query: string | number[], o: { k?: number; filter?: Record<string, string>; mode?: "vector" | "keyword" | "hybrid"; rerank?: string | boolean; candidates?: number } = {}): Promise<Hit[]> {
    const rerank = o.rerank === false ? "none" : o.rerank === true ? "default" : o.rerank ?? "";
    const req: Record<string, unknown> = { collection, k: o.k ?? 5, filter: toStruct(o.filter), mode: o.mode ?? "vector", rerank, candidates: o.candidates ?? 0 };
    if (typeof query === "string") req.query_text = query; else req.query_vector = { values: query };
    const r = await call("VectorSearch", req);
    return (r.hits ?? []).map((h: any) => ({
      id: h.id, score: h.score, text: h.text, similarity: h.similarity, keyword: h.keyword, rerank: h.rerank ?? 0, reranked: !!h.reranked,
      metadata: Object.fromEntries(Object.entries(fromStruct(h.metadata)).map(([k, v]) => [k, String(v)])),
    }));
  }
  /** records: { id, text, vector?, metadata? }. Missing vectors are embedded. */
  async upsert(collection: string, records: { id: string; text?: string; vector?: number[]; metadata?: Record<string, unknown> }[]): Promise<number> {
    const r = await call("VectorUpsert", {
      collection,
      records: records.map((x) => ({ id: x.id, text: x.text ?? "", metadata: toStruct(x.metadata), ...(x.vector ? { vector: { values: x.vector } } : {}) })),
    });
    return r.upserted;
  }
  /**
   * Removes records and returns how many. Give exactly one of: ids (missing
   * ids are ignored), filter (every record whose metadata matches, e.g.
   * { source: path } for all chunks of one ingested document), or all: true
   * to empty the collection.
   */
  async delete(collection: string, o: { ids?: string[]; filter?: Record<string, string>; all?: boolean }): Promise<number> {
    const r = await call("VectorDelete", { collection, ids: o.ids ?? [], filter: toStruct(o.filter), all: o.all ?? false });
    return r.deleted ?? 0;
  }
}

export interface FileInfo { name: string; size: number; contentType: string; metadata: Record<string, string>; sha256: string; createdMs: number; updatedMs: number; store: string }

function fileInfo(i: any): FileInfo {
  return { name: i.name, size: Number(i.size ?? 0), contentType: i.content_type ?? "", metadata: i.metadata ?? {}, sha256: i.sha256 ?? "",
    createdMs: Number(i.created_unix_ms ?? 0), updatedMs: Number(i.updated_unix_ms ?? 0), store: i.store ?? "" };
}

export interface TableDoc { id: string; version: number; data: Record<string, unknown>; updatedMs: number }

function tdoc(d: any): TableDoc {
  const raw = d.json?.length ? Buffer.from(d.json).toString("utf8") : "{}";
  return { id: d.id, version: Number(d.version ?? 0), data: JSON.parse(raw), updatedMs: Number(d.updated_unix_ms ?? 0) };
}

export type TableOp = { op: "put" | "delete"; table: string; id: string; data?: Record<string, unknown>; ifVersion?: number };

/** A write's ifVersion didn't match: someone changed (or created) the document first. */
export class TableConflict extends Error {
  constructor(message: string) { super(message); this.name = "TableConflict"; }
}

async function tableTx(ops: TableOp[]): Promise<TableDoc[]> {
  const r = await call("TableTx", { ops: ops.map((o) => ({ op: o.op, table: o.table, id: o.id,
    ...(o.data !== undefined ? { json: Buffer.from(JSON.stringify(o.data)) } : {}),
    ...(o.ifVersion !== undefined ? { if_version: String(o.ifVersion) } : {}) })) }).catch((e: any) => {
    throw e?.code === "ABORTED" ? new TableConflict(e.message) : e;
  });
  return (r.docs ?? []).map(tdoc);
}

/**
 * What table.clean did with a record (ADR 0110). status: new (stored as its
 * own record), duplicate (the same as stored record id), review (held for a
 * person: review names it) or invalid (a required field is missing or
 * unreadable: nothing stored).
 */
export interface CleanResult {
  status: "new" | "duplicate" | "review" | "invalid";
  id: string | null;
  record: Record<string, unknown>;
  score: number;
  match: { id: string; score: number; fields: Record<string, number>; record?: Record<string, unknown> } | null;
  changes: { field: string; from: unknown; to: unknown }[];
  problems: { field: string; value?: unknown; problem: string }[];
  lookups: { field: string; table: string; id?: string; score: number; status: string }[];
  review: string | null;
  reasons: string[];
  dryRun: boolean;
}

/** A table of JSON documents: app.table("claims"). Declare indexes under tables: in ai-app.yaml. A version conflict throws TableConflict. */
export class Table {
  constructor(readonly name: string) {}
  async put(id: string, data: Record<string, unknown>, o: { ifVersion?: number } = {}): Promise<TableDoc> {
    return (await tableTx([{ op: "put", table: this.name, id, data, ifVersion: o.ifVersion }]))[0];
  }
  async create(id: string, data: Record<string, unknown>): Promise<TableDoc> { return this.put(id, data, { ifVersion: 0 }); }
  async get(id: string): Promise<TableDoc | null> {
    const r = await call("TableGet", { table: this.name, id });
    return r.found ? tdoc(r.doc) : null;
  }
  async delete(id: string, o: { ifVersion?: number } = {}): Promise<boolean> {
    return (await tableTx([{ op: "delete", table: this.name, id, ifVersion: o.ifVersion }])).length > 0;
  }
  async find(where: Record<string, unknown> = {}, o: { orderBy?: string; desc?: boolean; limit?: number; after?: string; range?: Record<string, unknown> } = {}): Promise<{ docs: TableDoc[]; next: string | null }> {
    const r = await call("TableFind", { table: this.name, where_json: Buffer.from(JSON.stringify(where)), order_by: o.orderBy ?? "", desc: o.desc ?? false,
      limit: o.limit ?? 50, after: o.after ?? "", range_json: Buffer.from(JSON.stringify(o.range ?? {})) });
    return { docs: (r.docs ?? []).map(tdoc), next: r.next || null };
  }
  /**
   * Cleans a record into this table (tables: NAME: clean: in ai-app.yaml): normalizes its fields,
   * completes them from lookups, and stores it, unless it is already there or a person must decide.
   * dryRun: say what would happen, write nothing.
   */
  async clean(record: Record<string, unknown>, o: { id?: string; dryRun?: boolean } = {}): Promise<CleanResult> {
    const r = await call("CleanRecord", { invocation_id: invocationId(), table: this.name, id: o.id ?? "",
      record_json: Buffer.from(JSON.stringify(record)), dry_run: o.dryRun ?? false }).catch((e: any) => {
      throw e?.code === "ABORTED" ? new TableConflict(e.message) : e;
    });
    const d = JSON.parse(Buffer.from(r.result_json ?? []).toString("utf8") || "{}");
    return { status: d.status, id: d.id || null, record: d.record ?? {}, score: d.score ?? 0, match: d.match ?? null,
      changes: d.changes ?? [], problems: d.problems ?? [], lookups: d.lookups ?? [], review: d.review || null,
      reasons: d.reasons ?? [], dryRun: !!d.dry_run };
  }
}

/** A prompt's text and the version it came from. */
export interface Prompt { text: string; version: number; sha: string }

/** One request of a batch. */
export interface BatchRequest {
  id?: string;
  user?: string;
  messages?: Message[];
  system?: string;
  temperature?: number;
  maxTokens?: number;
  effort?: Effort;
}

/** A batch of model requests; `status` is queued, running, done, failed or canceled. */
/** The answer chosen from several attempts (Model.bestOf). */
export interface BestOf {
  text: string;
  /** Attempts made (fewer than n when the token cap or a majority stopped them). */
  attempts: number;
  /** Which attempt was used, from 1. */
  chosen: number;
  /** Share of attempts that gave this answer. */
  agreement: number;
  /** All attempts, and the judge. */
  costUsd: number;
  /** Beyond the chosen attempt's own cost. */
  extraCostUsd: number;
  /** Every attempt's answer ("" if it failed). */
  candidates: string[];
  /** Why the judge chose it. */
  reason: string;
}

/**
 * Personal data behind tokens (tokenize: in ai-app.yaml). Models see [EMAIL_7f3a2c91] instead of an address.
 * restore puts the values back, for a caller with one of tokenize.restore_roles, or in any call when
 * tokenize.in_code is on. Each restore is audited with its purpose, never the values.
 */
export class Tokens {
  async restore(text: string, o: { purpose: string }): Promise<string> {
    try {
      const r: any = await call("Detokenize", { invocation_id: invocationId(), text, purpose: o.purpose ?? "" });
      return r.text ?? "";
    } catch (e: any) {
      if (e?.code === "PERMISSION_DENIED" || e?.code === "FAILED_PRECONDITION") {
        const err = new Error(e.message);
        err.name = "PermissionError";
        throw err;
      }
      throw e;
    }
  }
}

/** One sentence of an answer, checked against the passages (app.checkClaims). */
export interface Claim {
  text: string;
  /** supported, partial, unsupported, contradicted or unclear */
  verdict: string;
  /** The passage numbers it cites, as in [1]. */
  cites: number[];
  /** The passage that supports or contradicts it. */
  passage: number | null;
  /** The words of that passage. */
  quote: string;
  reason: string;
}

/** An answer's claims; confidence is null where it wouldn't be reliable (note says why). */
export interface ClaimCheck {
  claims: Claim[];
  confidence: number | null;
  note: string;
}

export interface Batch {
  id: string;
  status: string;
  total: number;
  completed: number;
  failed: number;
  costUsd: number;
  /** false: the server ran it at the normal price (the provider has no batch API). */
  providerBatch: boolean;
  error: string;
  job: string;
  ended: boolean;
  results: { id: string; text: string; error: string }[];
}

function toBatch(b: any): Batch {
  const status = b.status ?? "";
  return {
    id: b.id ?? "", status, total: b.total ?? 0, completed: b.completed ?? 0, failed: b.failed ?? 0, costUsd: b.cost_usd ?? 0,
    providerBatch: !!b.provider_batch, error: b.error ?? "", job: b.job ?? "", ended: ["done", "failed", "canceled"].includes(status),
    results: (b.results ?? []).map((r: any) => ({ id: r.id ?? "", text: r.text ?? "", error: r.error ?? "" })),
  };
}

/** The app's model batches (`app.models.NAME.batch`). */
export class Batches {
  /** The batch, with up to `limit` results from `offset`, in request order. */
  async get(id: string, o: { offset?: number; limit?: number } = {}): Promise<Batch> {
    return toBatch(await call("BatchGet", { invocation_id: invocationId(), id, offset: o.offset ?? 0, limit: o.limit ?? 1000 }));
  }
}

/** The app's prompts, versioned apart from its deploys (files in prompts/, changed in Admin). The request's model calls record which version they used. */
export class Prompts {
  async get(name: string, o: { version?: number } = {}): Promise<Prompt> {
    const r = await call("PromptGet", { invocation_id: invocationId(), name, version: o.version ?? 0 });
    return { text: r.text ?? "", version: r.version ?? 0, sha: r.sha ?? "" };
  }
}

/** Signed GET links to the app's own routes (for <a> and <img>); they act as the caller who created them. */
export class Links {
  async url(path: string, o: { query?: Record<string, string>; expires?: number } = {}): Promise<string> {
    return (await call("LinkSign", { path, query: o.query ?? {}, expires_seconds: String(o.expires ?? 900) })).url;
  }
}

/** The app's own events in the server's audit log; the server adds who, the tenant and the time. */
export class Audit {
  /** action like "claim.approve"; outcome is success (default), failure or denied. */
  async record(action: string, o: { target?: string; outcome?: "success" | "failure" | "denied"; details?: Record<string, string> } = {}): Promise<void> {
    await call("AuditRecord", { action, target: o.target ?? "", outcome: o.outcome ?? "success", details: o.details ?? {} });
  }
}

/** Text from scanned PDFs and images, with the app's ocr: engine. Boxes are [x0, y0, x1, y1] as fractions of the page. */
export class OCR {
  async read(data: Uint8Array, o: { contentType?: string } = {}): Promise<{ engine: string; text: string; pages: { page: number; width: number; height: number; unit: string; lines: { text: string; box: number[]; confidence: number }[]; words: { text: string; box: number[]; confidence: number }[] }[] }> {
    const r = await call("OCRRead", { data: Buffer.from(data), content_type: o.contentType ?? "" });
    const item = (w: any) => ({ text: w.text, box: (w.box ?? []).map((v: number) => Math.round(v * 10000) / 10000), confidence: Math.round((w.confidence ?? 0) * 10000) / 10000 });
    return { engine: r.engine, text: r.text, pages: (r.pages ?? []).map((p: any) => ({ page: p.number, width: p.width, height: p.height, unit: p.unit,
      lines: (p.lines ?? []).map(item), words: (p.words ?? []).map(item) })) };
  }
}

/** The app's files (up to 25 MB each), in the caller's tenant's space. Names are relative paths. */
export class Files {
  async put(name: string, data: Uint8Array | string, o: { contentType?: string; metadata?: Record<string, string> } = {}): Promise<FileInfo> {
    const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
    return fileInfo(await call("FilePut", { name, data: bytes, content_type: o.contentType ?? "", metadata: o.metadata ?? {} }));
  }
  async get(name: string): Promise<Buffer | null> {
    const r = await call("FileGet", { name });
    return r.found ? Buffer.from(r.data ?? []) : null;
  }
  async info(name: string): Promise<FileInfo | null> {
    const r = await call("FileGet", { name, info_only: true });
    return r.found ? fileInfo(r.info) : null;
  }
  async delete(name: string): Promise<boolean> { return Boolean((await call("FileDelete", { name })).existed); }
  async list(prefix = "", o: { limit?: number } = {}): Promise<FileInfo[]> {
    return ((await call("FileList", { prefix, limit: o.limit ?? 100 })).files ?? []).map(fileInfo);
  }
  /** A download link anyone holding it can use until it expires (seconds; at most 7 days). */
  async url(name: string, o: { expires?: number } = {}): Promise<string> {
    return (await call("FileURL", { name, expires_seconds: String(o.expires ?? 900) })).url;
  }
}

export interface Job { id: string; name: string; state: string; attempts: number; maxAttempts: number; lastError: string; result: unknown; queue: string; priority: number }

function job(info: any): Job {
  const result = info.result?.length ? JSON.parse(Buffer.from(info.result).toString("utf8")) : null;
  return { id: info.id, name: info.name, state: info.state, attempts: info.attempts, maxAttempts: info.max_attempts, lastError: info.last_error, result, queue: info.queue || "default", priority: info.priority ?? 0 };
}

/** Durable background jobs declared under `jobs:`. */
export class Jobs {
  /**
   * Queues a job. With key, an unfinished job with the same key is returned
   * instead of a duplicate. priority (0-9, higher first) overrides the
   * priority of the job's queue for this one job.
   */
  async enqueue(name: string, payload: unknown = null, o: { delay?: number; key?: string; priority?: number } = {}): Promise<Job> {
    const req: Record<string, unknown> = { name, payload: Buffer.from(JSON.stringify(payload)), delay_ms: String(Math.round((o.delay ?? 0) * 1000)), key: o.key ?? "" };
    if (o.priority !== undefined) req.priority = o.priority;
    return job(await call("JobEnqueue", req));
  }
  async get(id: string): Promise<Job> { return job(await call("JobGet", { id })); }
}

export interface EventBatch { records: Event[]; nextOffset: number; partition: number; assigned: number[] }

function batch(topic: string, r: any): EventBatch {
  const records = (r.records ?? []).map((x: any) => new Event(topic, Number(x.offset), x.key, new Date(Number(x.time_unix_ms)).toISOString(),
    x.headers ?? {}, Buffer.from(x.value ?? []), 1, Number(r.partition ?? 0)));
  return { records, nextOffset: Number(r.next_offset ?? 0), partition: Number(r.partition ?? 0), assigned: (r.assigned ?? []).map(Number) };
}

/** Event topics: publish, and read with consumer groups. */
export class Events {
  async publish(topic: string, value: unknown, o: { key?: string; headers?: Record<string, string> } = {}): Promise<number> {
    const r = await call("EventPublish", { topic, records: [{ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(value) }] });
    return Number(r.first_offset);
  }
  async publishMany(topic: string, values: unknown[], o: { key?: string; headers?: Record<string, string> } = {}): Promise<number> {
    const r = await call("EventPublish", { topic, records: values.map((v) => ({ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(v) })) });
    return Number(r.first_offset);
  }
  /** Records after consumer's committed position; call ack(batch, consumer) once handled. */
  async fetch(topic: string, consumer: string, o: { member?: string; limit?: number; wait?: number } = {}): Promise<EventBatch> {
    const r = await call("EventRead", { topic, consumer, member: o.member ?? "", limit: o.limit ?? 100, wait_ms: String(Math.round((o.wait ?? 0) * 1000)) });
    return batch(topic, r);
  }
  async ack(b: EventBatch, consumer: string): Promise<void> {
    if (!b.records.length) return;
    await call("EventCommit", { topic: b.records[0].topic, consumer, next_offset: String(b.nextOffset), partition: b.partition });
  }
}

/** Read-only SQL over the databases under `insights:`. */
export class SQL {
  async query(database: string, query: string): Promise<{ columns: string[]; rows: unknown[][]; truncated: boolean }> {
    const r = await call("SQLQuery", { database, query });
    return { columns: r.columns, rows: JSON.parse(r.rows_json || "[]"), truncated: r.truncated };
  }
}

/** A query on approved metrics (insights.metrics). */
export interface MetricQuery {
  metrics: string | string[];
  /** Dimensions, and at most one time grain: day, week, month, quarter, year. */
  by?: string[];
  where?: Record<string, string | number | (string | number)[]>;
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  /** YYYY-MM-DD, exclusive. */
  to?: string;
  order?: "asc" | "desc";
  limit?: number;
}

export interface MetricResult {
  sql: string;
  database: string;
  columns: string[];
  time: string | null;
  ran: boolean;
  rows?: string[][];
  truncated?: boolean;
}

/** Approved business figures under `insights.metrics`, compiled to SQL by the core (ADR 0111). */
export class Metrics {
  async list(): Promise<{ name: string; description?: string; database: string; dimensions: string[]; time: boolean; unit?: string }[]> {
    const r = await call("MetricQuery", { list: true });
    return JSON.parse(r.list_json || "[]");
  }
  private async call(run: boolean, q: MetricQuery): Promise<MetricResult> {
    const body = { ...q, metrics: typeof q.metrics === "string" ? [q.metrics] : q.metrics };
    const r = await call("MetricQuery", { query_json: JSON.stringify(body), run });
    const out: MetricResult = { sql: r.sql, database: r.database, columns: r.columns || [], time: r.time || null, ran: !!r.ran };
    if (r.ran) { out.rows = JSON.parse(r.rows_json || "[]"); out.truncated = !!r.truncated; }
    return out;
  }
  /** The SQL for a query, not run. */
  sql(q: MetricQuery): Promise<MetricResult> { return this.call(false, q); }
  /** Runs it. Metrics on the CSV files ("files") come back with ran false: the app queries those itself. */
  query(q: MetricQuery): Promise<MetricResult> { return this.call(true, q); }
}

/** An entity in the knowledge graph. */
export interface GraphEntity { id: string; name: string; type: string; aliases?: string[] }

/** A relation, as a line of text, with the passage it was read in. */
export interface GraphFact {
  text: string; from: string; relation: string; to: string;
  quote?: string; source?: string; page?: string; link?: string; doc: string; chunk: number;
}

export interface GraphWalk {
  entities: GraphEntity[];
  edges: { from: string; relation: string; to: string; from_name: string; to_name: string; sources: { doc: string; chunk: number; quote?: string; meta?: Record<string, string> }[] }[];
  facts: GraphFact[];
}

export interface GraphOptions {
  hops?: number;
  relations?: string[];
  /** Only relations read in passages with this metadata, as search's filter. */
  filter?: Record<string, string>;
  limit?: number;
}

/** The app's knowledge graph (`graph:` in ai-app.yaml, ADR 0112). */
export class Graph {
  private async ask(op: string, q: Record<string, unknown>): Promise<any> {
    const r = await call("Graph", { op, query_json: JSON.stringify(q) });
    return JSON.parse(r.answer_json || "{}");
  }
  async stats(): Promise<{ entities: number; relations: number; documents: number }> { return (await this.ask("stats", {})).stats ?? { entities: 0, relations: 0, documents: 0 }; }
  /** The entities a text names, by name or alias. */
  async find(text: string): Promise<GraphEntity[]> { return (await this.ask("find", { text })).entities ?? []; }
  /** One entity by name, alias or id. */
  async lookup(name: string): Promise<GraphEntity | null> { return (await this.ask("lookup", { name })).entities?.[0] ?? null; }
  /** Entities whose name contains q, the most named first. */
  async search(q = "", limit = 0): Promise<GraphEntity[]> { return (await this.ask("search", { q, limit })).entities ?? []; }
  /** What an entity relates to, up to hops steps (at most 3). */
  async neighbors(entity: string, o: GraphOptions = {}): Promise<GraphWalk> { return walk(await this.ask("neighbors", { name: entity, ...o })); }
  /** The facts that help answer a question: around the entities it names and those in passages search found ("DOC#N"). */
  async context(question: string, o: GraphOptions & { passages?: string[] } = {}): Promise<GraphWalk> { return walk(await this.ask("context", { text: question, ...o })); }
}

/** One line of a loop's history. what: opened, handed, taken, said, noted, next, proof, chase, late, stuck, extended, retracted, closed, cancelled. */
export interface LoopEntry { id: number; at: string; by: string; role?: string; what: string; to?: string; re?: number; text?: string }
/** A promise: who has it, by when, what is next and what it waits for (ADR 0140). */
export interface Loop {
  id: string; kind: string; key?: string; title: string; about?: string; for?: string; data?: any; status: "open" | "closed" | "cancelled";
  owner: { role: string; person?: string }; due: string; first_due: string; next?: { text: string; at?: string }; told?: string;
  needs: string[]; missing: string[]; proof?: { proof: string; ref: string; note?: string; by: string; at: string; by_hand?: boolean; untrusted?: string[] }[];
  late?: boolean; stuck?: boolean; chases?: number; opened: string; ended?: string; why?: string; log: LoopEntry[]; new?: boolean;
}
/** A loop, its id, or its kind and key. */
export type LoopRef = string | { id: string } | [kind: string, key: string];

const loopTime = (t?: string | Date) => (t instanceof Date ? t.toISOString() : t);
const loopRef = (l: LoopRef) => (typeof l === "string" ? { id: l } : Array.isArray(l) ? { kind: l[0], key: l[1] } : { id: l.id });

/**
 * Promises the app and its people make, with loops: in ai-app.yaml (ADR 0140). Each has an
 * owner, a deadline and the proof that closes it; nobody can call one done. The kind's handler
 * gets {event, loop, kind}: event is chase, next, late, stuck or closed, loop is the id.
 * A time is a Date or text: "2027-01-18", or "5d" from now.
 */
export class Loops {
  private async ask(op: string, q: Record<string, unknown>): Promise<any> {
    const r = await call("Loops", { op, query_json: JSON.stringify(q) });
    return JSON.parse(r.answer_json || "{}");
  }
  private async do(op: string, loop: LoopRef, q: Record<string, unknown> = {}): Promise<Loop> { return (await this.ask(op, { ...loopRef(loop), ...q })).loop; }
  /** Makes a promise. With a key, the open one with that key is returned instead of a second (new says which). */
  async open(kind: string, o: { key?: string; title?: string; about?: string; for?: string; data?: unknown; to?: string; next?: string; at?: string | Date; due?: string | Date; tell?: string } = {}): Promise<Loop> {
    const { next, at, due, ...rest } = o;
    const r = await this.ask("open", { kind, ...rest, text: next, at: loopTime(at), due: loopTime(due) });
    return { ...r.loop, new: !!r.new };
  }
  /** The loop as it is now, or null. [kind, key] finds an open one. */
  async get(loop: LoopRef): Promise<Loop | null> {
    try { return await this.do("get", loop); } catch (e: any) { if (e?.code === "NOT_FOUND") return null; throw e; }
  }
  /** Loops by status: open (nearest deadline first), late, stuck, closed, cancelled (latest first) or all. */
  async list(status = "open", o: { kind?: string; key?: string; owner?: string; for?: string; limit?: number } = {}): Promise<Loop[]> {
    const { owner, ...rest } = o;
    return (await this.ask("list", { status, ...rest, to: owner })).loops ?? [];
  }
  /** Says what happens next. Until at the loop isn't chased; then the handler gets "next". tell is what the person it's for sees. */
  next(loop: LoopRef, text: string, o: { at?: string | Date; tell?: string } = {}) { return this.do("next", loop, { text, at: loopTime(o.at), tell: o.tell }); }
  /** Writes down what the app did. It doesn't count as a move, so chasing goes on. */
  note(loop: LoopRef, text: string) { return this.do("note", loop, { text }); }
  /** Says something to the team, asks a role (to) or answers a message (re). */
  say(loop: LoopRef, text: string, o: { to?: string; re?: number } = {}) { return this.do("say", loop, { text, ...o }); }
  /** Gives it to another role of its team. */
  hand(loop: LoopRef, to: string, text?: string) { return this.do("hand", loop, { to, text }); }
  /** Records a proof that arrived; the same one twice counts once, and the last one it needs closes the loop. */
  prove(loop: LoopRef, proof: string, ref: string, note?: string) { return this.do("prove", loop, { proof, ref, text: note }); }
  /** Gives it more time, with a reason that is kept. */
  extend(loop: LoopRef, due: string | Date, why: string) { return this.do("extend", loop, { due: loopTime(due), why }); }
  /** Ends it without its proof: it counts as cancelled, never as done. */
  cancel(loop: LoopRef, why: string) { return this.do("cancel", loop, { why }); }
  /** Takes back a proof that was wrong; a closed loop opens again. */
  retract(loop: LoopRef, proof: string, why: string, ref?: string) { return this.do("retract", loop, { proof, why, ref }); }
}

/** An approved correction found for a question (ADR 0119). */
export interface RelevantCorrection { id: string; text: string; question?: string; approved_by: string; approved: string; score: number }

/**
 * What people corrected in the app's answers, with corrections: in ai-app.yaml (ADR 0119).
 * A correction is used only once someone with an approver role approves it; relevant()
 * counts each use with the answer being made, so a wrong one can be found and retired.
 */
export class Corrections {
  private async ask(op: string, q: Record<string, unknown>): Promise<any> {
    const r = await call("Corrections", { op, query_json: JSON.stringify(q) });
    return JSON.parse(r.answer_json || "{}");
  }
  /** Keeps a correction for approval, as the person making the request. */
  async propose(text: string, o: { question?: string; answer?: string; invocationId?: string } = {}): Promise<{ id: string; status: string; [k: string]: unknown }> {
    return this.ask("propose", { text, question: o.question, answer: o.answer, invocation_id: o.invocationId });
  }
  /** The approved corrections closest to a question (at most corrections.use). */
  async relevant(question: string, k = 0): Promise<RelevantCorrection[]> { return (await this.ask("relevant", { question, k })).corrections ?? []; }
}

/**
 * Answers that went wrong, kept as test data, with failures: in ai-app.yaml (ADR 0121).
 * Personal data is taken out before it is kept; a person reviews it in Admin, and
 * approved ones become evaluation cases and training examples.
 */
export class Failures {
  /** Keeps a failure for review: input is what was asked, answer the answer that failed, expect
   * what a good answer must do, ideal a good answer. redacted counts what was taken out, by kind. */
  async report(input: string, answer = "", o: { reason?: string; expect?: string; ideal?: string } = {}): Promise<{ id: string; status: string; redacted?: Record<string, number> }> {
    const q = Object.fromEntries(Object.entries({ input, answer, ...o }).filter(([, v]) => v));
    const r = await call("Failures", { invocation_id: invocationId(), op: "report", query_json: JSON.stringify(q) });
    return JSON.parse(r.answer_json || "{}");
  }
}

/** Content marked as made by this server, with provenance: in ai-app.yaml (ADR 0122). */
export interface Marked { data: Buffer; record: string; c2pa: boolean; c2paError: string; watermark: boolean; watermarkError: string }

/**
 * Marks content the handler keeps or sends another way (the app's responses are marked on
 * their way out): pictures, audio and video get an embedded C2PA manifest, and everything a
 * signed record that POST /provenance/verify checks.
 */
export class Provenance {
  async mark(data: Uint8Array | string, contentType: string, o: { title?: string } = {}): Promise<Marked> {
    const bytes = typeof data === "string" ? Buffer.from(data) : Buffer.from(data);
    const r = await call("Provenance", { invocation_id: invocationId(), data: bytes, content_type: contentType, title: o.title ?? "" });
    return { data: Buffer.from(r.data ?? []), record: r.record ?? "", c2pa: !!r.c2pa, c2paError: r.c2pa_error ?? "",
      watermark: !!r.watermark, watermarkError: r.watermark_error ?? "" };
  }
}

function walk(a: any): GraphWalk { return { entities: a.entities ?? [], edges: a.edges ?? [], facts: a.facts ?? [] }; }

// --- spans -----------------------------------------------------------------

/** Finished spans of one invocation, sent to the core in batches. */
export class SpanBuffer {
  spans: object[] = [];
  closed = false;
  constructor(readonly invocation: string) {}
  add(rec: object): void {
    this.spans.push(rec);
    if (this.closed || this.spans.length >= 100) void this.flush();
  }
  async flush(): Promise<void> {
    const spans = this.spans;
    this.spans = [];
    if (!spans.length) return;
    try { await call("RecordSpans", { invocation_id: this.invocation, spans }); } catch { /* tracing never fails a handler */ }
  }
}

function nowNs(): bigint { return BigInt(Date.now()) * 1_000_000n + process.hrtime.bigint() % 1_000_000n; }

/** A step in the request's trace; see app.span(). */
export class Span {
  readonly attrs: Record<string, unknown>;
  error = "";
  traceId = ""; spanId = ""; parentId = "";
  private start = 0n;
  constructor(readonly name: string, attrs: Record<string, unknown> = {}) { this.attrs = { ...attrs }; }
  set(key: string, value: unknown): this { this.attrs[key] = value; return this; }
  fail(message: string): this { this.error = message; return this; }
  get traceparent(): string { return this.spanId ? `00-${this.traceId}-${this.spanId}-01` : ""; }

  /** Runs fn inside the span: calls made in it (models, storage, tools) become its children. */
  async run<T>(fn: (span: Span) => T | Promise<T>): Promise<T> {
    const parent = current.getStore();
    if (parent?.trace) [this.traceId, this.parentId] = parent.trace;
    else this.traceId = randomBytes(16).toString("hex");
    this.spanId = randomBytes(8).toString("hex");
    this.start = nowNs();
    const inner: Invocation = { id: parent?.id ?? "", metadata: parent?.metadata ?? {}, trace: [this.traceId, this.spanId], spans: parent?.spans };
    try {
      return await current.run(inner, () => fn(this));
    } catch (e) {
      if (!this.error) this.error = `${(e as Error).name}: ${(e as Error).message}`;
      throw e;
    } finally {
      const rec = {
        trace_id: this.traceId, span_id: this.spanId, parent_span_id: this.parentId, name: this.name,
        start_unix_nano: this.start.toString(), end_unix_nano: nowNs().toString(),
        attributes: toStruct(Object.fromEntries(Object.entries(this.attrs).map(([k, v]) => [k, typeof v === "object" && v !== null ? JSON.stringify(v) : v]))),
        error: this.error,
      };
      const sink = parent?.spans ?? Object.assign(new SpanBuffer(parent?.id ?? ""), { closed: true });
      sink.add(rec);
    }
  }
}

// --- the app ---------------------------------------------------------------

const MESH_REFUSALS = ["not_an_agent", "unknown_agent", "unknown_skill", "not_granted", "not_allowed", "loop", "too_many_hops", "too_many_calls", "approval_required", "unknown_call"];

/** The server refused a call to another agent; `code` says why (not_granted, not_allowed, loop, ...). */
export class AgentCallRefused extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "AgentCallRefused"; }
}

/** The call is above the skill's limit: it runs once a person approves it; `callId` is for `app.agents.result`. */
export class ApprovalPending extends AgentCallRefused {
  constructor(readonly callId: string, message: string) { super("approval_required", message); this.name = "ApprovalPending"; }
}

/** A call that was above a limit, as `app.agents.result` returns it. */
export type MeshCallResult = { state: string; result: unknown; isError: boolean; decidedBy: string; comment: string; agent: string; skill: string };

/** The other agent's skill ran and reported a failure (or a guardrail blocked it). */
export class AgentSkillError extends Error {
  constructor(message: string) { super(message); this.name = "AgentSkillError"; }
}

function meshError(err: unknown): unknown {
  const msg = (err as Error)?.message ?? "";
  const i = msg.indexOf(": ");
  const code = i > 0 ? msg.slice(0, i) : "";
  if (code === "approval_required") { const rest = msg.slice(i + 2); return new ApprovalPending(rest.split(":")[0], rest); }
  return MESH_REFUSALS.includes(code) ? new AgentCallRefused(code, msg.slice(i + 2)) : err;
}

/** A skill of another agent this agent may call. */
export type MeshSkill = { agent: string; skill: string; department: string; description: string; parameters: Record<string, unknown> };

/**
 * Calls to other agents in the agent mesh (`mesh:` in ai-app.yaml). The server
 * checks both sides on every call: this agent's `can_call` and the skill's
 * `callers`. The other agent sees the caller as `agent:NAME`.
 */
export class Agents {
  /** Skills of other agents this agent may call. */
  async list(): Promise<MeshSkill[]> {
    let r: any;
    try { r = await call("MeshList", {}); } catch (e) { throw meshError(e); }
    return (r.skills ?? []).map((s: any) => ({ agent: s.agent, skill: s.skill, department: s.department, description: s.description,
      parameters: JSON.parse(s.parameters_json || "{}") }));
  }

  /** Runs another agent's skill; returns its result (parsed JSON, or text). */
  async call(agent: string, skill: string, args: Record<string, unknown> = {}): Promise<unknown> {
    let r: any;
    try {
      r = await call("MeshCall", { invocation_id: invocationId(), agent, skill, arguments_json: JSON.stringify(args) });
    } catch (e) { throw meshError(e); }
    if (r.is_error) throw new AgentSkillError(r.content);
    try { return JSON.parse(r.content); } catch { return r.content; }
  }

  /** A call that was above a limit: its state (waiting, done, rejected, ...) and its result once it ran. */
  async result(callId: string): Promise<MeshCallResult> {
    let r: any;
    try { r = await call("MeshResult", { call_id: callId }); } catch (e) { throw meshError(e); }
    let result: unknown = null;
    if (r.content) { try { result = JSON.parse(r.content); } catch { result = r.content; } }
    return { state: r.state, result, isError: r.is_error, decidedBy: r.decided_by, comment: r.comment, agent: r.agent, skill: r.skill };
  }

  /** Sends a message to another agent's route skill (default "ask") and returns its answer as text. */
  async ask(agent: string, message: string, skill = "ask"): Promise<string> {
    const r: any = await this.call(agent, skill, { message });
    if (r && typeof r === "object") for (const k of ["answer", "text", "reply"]) if (typeof r[k] === "string") return r[k];
    return typeof r === "string" ? r : JSON.stringify(r);
  }

  /** The skills this agent may call, as tools for `app.models.NAME.run`; names are AGENT__SKILL. */
  async tools(): Promise<Tool[]> {
    return (await this.list()).map((s) => ({
      name: `${s.agent}__${s.skill}`.slice(0, 64),
      description: `[${s.department}] ${s.description}`.trim(),
      parameters: Object.keys(s.parameters).length ? s.parameters : { type: "object" },
      fn: (args: Record<string, unknown>) => this.call(s.agent, s.skill, args),
    }));
  }

  /**
   * Publishes to a mesh topic: `AGENT.TOPIC`, or `TOPIC` for one of this
   * agent's own (`mesh.topics`). The owner decides who may publish and
   * subscribe; subscribers see this agent as `req.event.publisher`.
   */
  async publish(topic: string, value: unknown, o: { key?: string; headers?: Record<string, string> } = {}): Promise<number> {
    let r: any;
    try {
      r = await call("MeshPublish", { topic, records: [{ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(value) }] });
    } catch (e) { throw meshError(e); }
    return Number(r.first_offset);
  }
}

export class App {
  readonly models: Record<string, Model> = new Proxy({} as Record<string, Model>, {
    get: (cache, name: string | symbol) => {
      if (typeof name !== "string") return undefined;
      return (cache[name] ??= new Model(name));
    },
  });
  readonly kv = new KV();
  readonly memory = new Memory(this.kv);
  readonly skills = new Skills();
  readonly vectors = new Vectors();
  readonly files = new Files();
  readonly ocr = new OCR();
  readonly audit = new Audit();
  readonly links = new Links();
  table(name: string): Table { return new Table(name); }
  /** What became of a record clean held for review: status waiting, same, new or discarded; result is the record's id once decided. null: no such review. */
  async cleanReview(review: string): Promise<{ status: string; result?: string; by?: string; decided?: string; note?: string; table: string } | null> {
    const r = await call("CleanReview", { invocation_id: invocationId(), review });
    return r.found ? JSON.parse(Buffer.from(r.review_json ?? []).toString("utf8")) : null;
  }
  /** PII and policies.documents patterns blacked out in a scan or image (needs ocr:). Excepted roles get the original. */
  async redact(document: Uint8Array): Promise<{ document: Buffer; contentType: string; unredacted: boolean; regions: { page: number; box: number[]; label: string }[] }> {
    const r = await call("Redact", { document: Buffer.from(document) });
    return { document: Buffer.from(r.document ?? []), contentType: r.content_type, unredacted: !!r.unredacted,
      regions: (r.regions ?? []).map((g: any) => ({ page: g.page, box: (g.box ?? []).map((v: number) => Math.round(v * 10000) / 10000), label: g.label })) };
  }
  /** Fields from a document, each grounded where its evidence was found (boxes with the app's ocr:). Missing values are null. */
  async extract(o: { document?: Uint8Array; text?: string; schema: object; filename?: string; instructions?: string; model?: string }): Promise<{ data: Record<string, unknown>; fields: Record<string, { page: number | null; box: number[] | null; confidence: number | null; quote: string; grounded: boolean }>; pages: number; truncated: boolean; reader: string }> {
    const r = await call("Extract", { document: Buffer.from(o.document ?? []), text: o.text ?? "", filename: o.filename ?? "",
      schema_json: Buffer.from(JSON.stringify(o.schema)), instructions: o.instructions ?? "", model: o.model ?? "chat" });
    const fields: Record<string, any> = {};
    for (const f of r.fields ?? []) {
      const box = (f.box ?? []).map((v: number) => Math.round(v * 10000) / 10000);
      fields[f.field] = { page: f.page || null, box: box.length ? box : null, confidence: f.grounded && box.length ? Math.round(f.confidence * 10000) / 10000 : null, quote: f.quote, grounded: !!f.grounded };
    }
    return { data: JSON.parse(r.data_json?.length ? Buffer.from(r.data_json).toString("utf8") : "{}"), fields, pages: r.pages ?? 0, truncated: !!r.truncated, reader: r.reader ?? "" };
  }
  /**
   * Checks each sentence of an answer against the passages it was written from. Passages are strings, numbered
   * 1, 2, ... in order, or objects (or search hits) with text and, optionally, n (the number the answer cites) and source.
   * Sentences that state no fact are left out. Put the result in the end metadata with setMetadata("claims", check).
   */
  async checkClaims(answer: string, passages: (string | { text: string; n?: number; source?: string; metadata?: Record<string, unknown> })[], o: { model?: string } = {}): Promise<ClaimCheck> {
    const items = passages.map((p, i) => typeof p === "string" ? { n: i + 1, text: p, source: "" }
      : { n: p.n ?? i + 1, text: p.text ?? "", source: String(p.source ?? p.metadata?.source ?? "") });
    let r: any;
    try {
      r = await call("CheckClaims", { invocation_id: invocationId(), answer, passages: items, model: o.model ?? "" });
    } catch (e: any) {
      if (e?.name === "QuotaExceeded") throw new ModelError("budget_exceeded", e.message, false);
      if (["UNAVAILABLE", "NOT_FOUND", "INTERNAL"].includes(e?.code)) throw new ModelError("check_failed", e.message, e.code === "UNAVAILABLE");
      throw e;
    }
    return {
      claims: (r.claims ?? []).map((c: any) => ({ text: c.text, verdict: c.verdict, cites: c.cites ?? [], passage: c.passage || null, quote: c.quote ?? "", reason: c.reason ?? "" })),
      confidence: r.has_confidence ? r.confidence : null, note: r.note ?? "",
    };
  }
  readonly tables = { /** Writes several documents, all or none. */ transaction: (ops: TableOp[]): Promise<TableDoc[]> => tableTx(ops) };
  readonly jobs = new Jobs();
  readonly events = new Events();
  readonly sql = new SQL();
  readonly metrics = new Metrics();
  readonly graph = new Graph();
  readonly corrections = new Corrections();
  readonly loops = new Loops();
  readonly failures = new Failures();
  readonly provenance = new Provenance();
  readonly agents = new Agents();
  readonly prompts = new Prompts();
  readonly batches = new Batches();
  readonly tokens = new Tokens();

  /** Declares a tool for app.models.X.run: `app.tool({ name, description, parameters }, fn)`. */
  tool = tool;

  /** Runs fn as a step of the request's trace: `await app.span("rerank", { k: 8 }, async (s) => ...)`. */
  span<T>(name: string, attrs: Record<string, unknown>, fn: (span: Span) => T | Promise<T>): Promise<T> {
    return new Span(name, attrs).run(fn);
  }

  /** `{ traceparent }` for the current request or span, to send to services you call. */
  traceHeaders(): Record<string, string> {
    const t = current.getStore()?.trace;
    return t ? { traceparent: `00-${t[0]}-${t[1]}-01` } : {};
  }

  /** The app's parsed ai-app.yaml, as the core loaded it. */
  get manifest(): Record<string, any> { return JSON.parse(process.env.AIAPP_MANIFEST || "{}"); }

  /**
   * Marks this request's work as influenced by untrusted input (an email from
   * outside, a web page, a customer's file); returns all the reasons so far.
   * The mark follows calls to other agents, jobs and events; sensitive skills
   * then wait for a person.
   */
  async untrusted(reason: string): Promise<string[]> {
    const r = await call("Taint", { invocation_id: invocationId(), reason });
    return r.reasons ?? [];
  }

  /** Why this request's work is untrusted ([] when it is trusted). */
  async taint(): Promise<string[]> {
    const r = await call("Taint", { invocation_id: invocationId() });
    return r.reasons ?? [];
  }

  /** The app's MCP tools: [{ name, description, parameters }]. */
  async mcpTools(): Promise<{ name: string; description: string; parameters: unknown }[]> {
    const r = await call("ToolList", {});
    return (r.tools ?? []).map((t: any) => ({ name: t.name, description: t.description, parameters: JSON.parse(t.parameters_json || "{}") }));
  }

  /** Runs one MCP tool through the core: [text, isError]. */
  async callMcpTool(name: string, args: Record<string, unknown>): Promise<[string, boolean]> {
    const r = await call("ToolCall", { invocation_id: invocationId(), name, arguments_json: JSON.stringify(args) });
    return [r.content, r.is_error];
  }
}

export const app: App = ((globalThis as any)[Symbol.for("aiapp.server.app")] ??= new App());

/** Adds JSON metadata to the current response's end event (e.g. citations). */
export function setMetadata(key: string, value: unknown): void {
  const inv = current.getStore();
  if (!inv) throw new Error("setMetadata is only available inside a handler");
  inv.metadata[key] = value;
}
