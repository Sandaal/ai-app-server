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
  constructor(code: string, message: string, retryable = false) {
    super(message); this.name = "ModelError"; this.code = code; this.retryable = retryable;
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

function options(o: { temperature?: number; maxTokens?: number; effort?: Effort }, extra: Record<string, unknown> = {}): object {
  const opts: Record<string, unknown> = { ...extra };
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
    const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o) };
    for await (const chunk of stream("ChatStream", req)) {
      if (chunk.kind === "delta") yield chunk.delta;
      else if (chunk.kind === "error") throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
    }
  }

  /** Returns the whole answer as one string. */
  async complete(user?: string, o: ChatOptions = {}): Promise<string> {
    let text = "";
    for await (const t of this.stream(user, o)) text += t;
    return text;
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
        step.result = result.slice(0, 2000);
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

/** Conversation memory: the last messages of each session. */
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
}

export interface Hit { id: string; score: number; text: string; metadata: Record<string, string>; similarity: number; keyword: number }

/** The app's private vector collections; ingested documents are in "sources". */
export class Vectors {
  /** Best matches first. mode: "vector" (meaning), "keyword" (BM25) or "hybrid". */
  async search(collection: string, query: string | number[], o: { k?: number; filter?: Record<string, string>; mode?: "vector" | "keyword" | "hybrid" } = {}): Promise<Hit[]> {
    const req: Record<string, unknown> = { collection, k: o.k ?? 5, filter: toStruct(o.filter), mode: o.mode ?? "vector" };
    if (typeof query === "string") req.query_text = query; else req.query_vector = { values: query };
    const r = await call("VectorSearch", req);
    return (r.hits ?? []).map((h: any) => ({
      id: h.id, score: h.score, text: h.text, similarity: h.similarity, keyword: h.keyword,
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
  readonly vectors = new Vectors();
  readonly files = new Files();
  readonly ocr = new OCR();
  readonly audit = new Audit();
  readonly links = new Links();
  table(name: string): Table { return new Table(name); }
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
  readonly tables = { /** Writes several documents, all or none. */ transaction: (ops: TableOp[]): Promise<TableDoc[]> => tableTx(ops) };
  readonly jobs = new Jobs();
  readonly events = new Events();
  readonly sql = new SQL();
  readonly agents = new Agents();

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
