// The app object handlers use: models, storage, search, jobs, events, tools,
// spans. It mirrors the Python SDK (aiapp.app), in JavaScript style.
import { randomBytes } from "node:crypto";
import { call, current, fromStruct, stream, toBytes, toStruct } from "./host.js";
import { Event } from "./request.js";
/** A provider call failed after the core's retries and fallback. */
export class ModelError extends Error {
    code;
    retryable;
    /** code "interrupted": the text that came before the answer broke; pass it as `resume` for the rest. */
    partial;
    constructor(code, message, retryable = false, partial = "") {
        super(message);
        this.name = "ModelError";
        this.code = code;
        this.retryable = retryable;
        this.partial = partial;
    }
}
function invocationId() { return current.getStore()?.id ?? ""; }
function imagePart(im) {
    let data, mime;
    if (Buffer.isBuffer(im) || im instanceof Uint8Array)
        data = Buffer.from(im);
    else {
        data = Buffer.from(im.data);
        mime = im.mimeType;
    }
    if (!mime) {
        if (data.subarray(0, 4).toString("hex") === "89504e47")
            mime = "image/png";
        else if (data.subarray(0, 3).toString("hex") === "ffd8ff")
            mime = "image/jpeg";
        else if (data.subarray(0, 4).toString() === "GIF8")
            mime = "image/gif";
        else if (data.subarray(0, 4).toString() === "RIFF" && data.subarray(8, 12).toString() === "WEBP")
            mime = "image/webp";
    }
    if (!mime || !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(mime)) {
        throw new Error("images must be PNG, JPEG, GIF or WebP (pass { data, mimeType } if detection fails)");
    }
    return { mime_type: mime, data };
}
function buildMessages(user, o) {
    const out = [];
    if (o.system)
        out.push({ role: "system", content: o.system });
    for (const m of [...(o.history ?? []), ...(o.messages ?? [])]) {
        out.push({
            role: m.role, content: m.content ?? "", tool_call_id: m.tool_call_id ?? "",
            tool_calls: (m.tool_calls ?? []).map((t) => ({ id: t.id, name: t.name, arguments_json: JSON.stringify(t.arguments) })),
            images: (m.images ?? []).map(imagePart),
        });
    }
    if (user !== undefined || o.images?.length)
        out.push({ role: "user", content: user ?? "", images: (o.images ?? []).map(imagePart) });
    if (!out.length)
        throw new Error("give a user message, messages or history");
    return out;
}
function options(o, extra = {}) {
    const opts = { ...extra };
    if (o.residency !== undefined) {
        if (!["home", "auto"].includes(o.residency))
            throw new Error('residency is "home" or "auto"');
        opts.residency = o.residency;
    }
    if (o.tier !== undefined)
        opts.tier = o.tier;
    if (o.temperature !== undefined)
        opts.temperature = o.temperature;
    if (o.maxTokens !== undefined)
        opts.max_tokens = o.maxTokens;
    if (o.effort !== undefined) {
        if (!["low", "medium", "high"].includes(o.effort))
            throw new Error('effort is "low", "medium" or "high"');
        opts.effort = o.effort;
    }
    return toStruct(opts);
}
/** Declares a tool: `app.tool({ name, description, parameters }, fn)`. */
export function tool(spec, fn) {
    return { name: spec.name, description: spec.description, parameters: spec.parameters ?? { type: "object", properties: {} }, fn };
}
/** A logical model from the manifest's `models:` section. */
export class Model {
    name;
    constructor(name) {
        this.name = name;
    }
    /** Yields the answer as it streams. */
    async *stream(user, o = {}) {
        const extra = {};
        if (o.regex !== undefined)
            extra.regex = o.regex;
        if (o.xml !== undefined)
            extra.xml = o.xml;
        if (o.style !== undefined)
            extra.style = o.style;
        if (o.tone !== undefined)
            extra.tone = o.tone;
        if (o.resume !== undefined)
            extra.resume = o.resume;
        const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
        let sent = "";
        for await (const chunk of stream("ChatStream", req)) {
            if (chunk.kind === "delta") {
                sent += chunk.delta;
                yield chunk.delta;
            }
            else if (chunk.kind === "error")
                throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable, sent);
        }
    }
    /** Returns the whole answer as one string. */
    async complete(user, o = {}) {
        let text = "";
        for await (const t of this.stream(user, o))
            text += t;
        return text;
    }
    /**
     * Sends many requests at once, answered within a day at the provider's batch price.
     * A request is a string (the user message) or `{ id?, user?, messages?, system?, temperature?, maxTokens?, effort? }`;
     * `o` gives the defaults. Returns at once (status "queued"); `then` names a job in ai-app.yaml that
     * runs when the batch ends, with payload `{ batch: ID }`. Read results with `app.batches.get(ID)`.
     * If the model's provider has no batch API, the server runs the requests itself at the normal price.
     */
    async batch(requests, o = {}) {
        const items = requests.map((r, i) => {
            const q = typeof r === "string" ? { user: r } : r;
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
    async json(user, o) {
        const req = {
            invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o),
            options: options(o, { json_schema: o.schema, schema_name: o.name ?? "output" }),
        };
        let text = "";
        for await (const chunk of stream("ChatStream", req)) {
            if (chunk.kind === "delta")
                text += chunk.delta;
            else if (chunk.kind === "error")
                throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
        }
        return JSON.parse(text);
    }
    /**
     * Asks for a page (ADR 0118): charts, tables, forms and text from a fixed set of safe components,
     * built from data (any JSON). The core gives the model the components and the app's routes and
     * returns the page cleaned of anything unsafe. Return it with uiPage().
     */
    async ui(user, o = {}) {
        const extra = { ui: true };
        if (o.data !== undefined)
            extra.data = JSON.parse(JSON.stringify(o.data));
        const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
        let text = "";
        for await (const chunk of stream("ChatStream", req)) {
            if (chunk.kind === "delta")
                text += chunk.delta;
            else if (chunk.kind === "error")
                throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
        }
        return JSON.parse(text);
    }
    /**
     * Asks the same question n times (2 to 8) and answers with one of the answers: the one most agree on
     * (pick "vote"; voteOn is a regular expression whose first group is what counts), or the one the judge
     * model chooses against criteria (pick "judge"). maxTotalTokens caps all attempts together.
     */
    async bestOf(user, o = {}) {
        const spec = { n: o.n ?? 3, pick: o.pick ?? "vote" };
        if (o.voteOn !== undefined)
            spec.vote_on = o.voteOn;
        if (o.criteria !== undefined)
            spec.criteria = o.criteria;
        if (o.judge !== undefined)
            spec.judge_model = o.judge;
        if (o.maxTotalTokens !== undefined)
            spec.max_tokens = o.maxTotalTokens;
        const extra = { attempts: spec };
        if (o.schema)
            extra.json_schema = o.schema;
        if (o.style !== undefined)
            extra.style = o.style;
        const req = { invocation_id: invocationId(), model: this.name, messages: buildMessages(user, o), options: options(o, extra) };
        let text = "";
        let u = {};
        for await (const chunk of stream("ChatStream", req)) {
            if (chunk.kind === "delta")
                text += chunk.delta;
            else if (chunk.kind === "usage")
                u = chunk.usage;
            else if (chunk.kind === "error")
                throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
        }
        return { text, attempts: u.attempts ?? 0, chosen: u.chosen ?? 0, agreement: u.agreement ?? 0, costUsd: u.cost_usd ?? 0,
            extraCostUsd: u.extra_cost_usd ?? 0, candidates: u.candidates ?? [], reason: u.reason ?? "" };
    }
    /** One model turn with tools offered: { text, calls }. */
    async turn(messages, o = {}) {
        const req = {
            invocation_id: invocationId(), model: this.name, messages: buildMessages(undefined, { system: o.system, history: messages }),
            options: options(o), tools: (o.tools ?? []).map((t) => ({ name: t.name, description: t.description ?? "", parameters_json: JSON.stringify(t.parameters ?? {}) })),
        };
        let text = "";
        const calls = [];
        for await (const chunk of stream("ChatStream", req)) {
            if (chunk.kind === "delta")
                text += chunk.delta;
            else if (chunk.kind === "tool_call")
                calls.push({ id: chunk.tool_call.id, name: chunk.tool_call.name, arguments: JSON.parse(chunk.tool_call.arguments_json || "{}") });
            else if (chunk.kind === "error")
                throw new ModelError(chunk.error.code, chunk.error.message, chunk.error.retryable);
        }
        return { text, calls };
    }
    /**
     * Lets the model use tools until it can answer. With mcp (default true),
     * the app's MCP servers' tools are offered too. A failing tool is reported
     * to the model as an error rather than thrown.
     */
    async run(user, o = {}) {
        const local = new Map((o.tools ?? []).map((t) => [t.name, t]));
        let offered = [...local.values()].map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
        if (o.mcp ?? true) {
            const listed = await call("ToolList", {});
            offered = offered.concat((listed.tools ?? []).filter((t) => !local.has(t.name))
                .map((t) => ({ name: t.name, description: t.description, parameters: JSON.parse(t.parameters_json || "{}") })));
        }
        const convo = [...(o.history ?? [])];
        if (user !== undefined)
            convo.push({ role: "user", content: user });
        const steps = [];
        for (let i = 0; i < (o.maxSteps ?? 8); i++) {
            const reply = await this.turn(convo, { tools: offered, system: o.system, temperature: o.temperature, effort: o.effort });
            if (!reply.calls.length) {
                convo.push({ role: "assistant", content: reply.text });
                return { text: reply.text, steps, messages: convo };
            }
            convo.push({ role: "assistant", content: reply.text, tool_calls: reply.calls });
            for (const c of reply.calls) {
                const step = { tool: c.name, arguments: c.arguments, result: null, error: null };
                let result;
                try {
                    const t = local.get(c.name);
                    if (t) {
                        const v = await t.fn(c.arguments);
                        result = typeof v === "string" ? v : JSON.stringify(v);
                    }
                    else {
                        const r = await call("ToolCall", { invocation_id: invocationId(), name: c.name, arguments_json: JSON.stringify(c.arguments) });
                        result = r.content;
                        if (r.is_error)
                            step.error = result;
                    }
                }
                catch (e) {
                    result = `Error: ${e.name}: ${e.message}`;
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
    async embed(inputs) {
        const r = await call("Embed", { invocation_id: invocationId(), model: this.name, inputs });
        return (r.vectors ?? []).map((v) => v.values);
    }
    /** Turns a recording into text with this (speech-to-text) model. */
    async transcribe(audio, o = {}) {
        const r = await call("Transcribe", { invocation_id: invocationId(), model: this.name, audio, filename: o.filename ?? "audio.mp3", language: o.language ?? "", prompt: o.prompt ?? "" });
        return { text: r.text, language: r.language, durationSeconds: r.duration_seconds };
    }
}
/** The app's private key-value store and data structures (values are Buffers; strings are UTF-8). */
export class KV {
    async get(key, o = {}) {
        const r = await call("KVGet", { namespace: o.namespace ?? "default", key });
        return r.found ? Buffer.from(r.value) : null;
    }
    /** Stores value; ttl (seconds) > 0 makes it expire. */
    async put(key, value, o = {}) {
        await call("KVPut", { namespace: o.namespace ?? "default", key, value: toBytes(value), ttl_seconds: String(o.ttl ?? 0) });
    }
    async delete(key, o = {}) {
        await call("KVDelete", { namespace: o.namespace ?? "default", key });
        await this.op("delete", key, o.namespace);
    }
    op(op, key, namespace = "default", fields = {}) {
        return call("KVOp", { namespace, key, op, ...fields });
    }
    /** Compare-and-set: write value only if the current value equals expected (null: only if absent). value null deletes. */
    async cas(key, expected, value, o = {}) {
        const f = { ttl_ms: String(Math.round((o.ttl ?? 0) * 1000)) };
        if (expected === null)
            f.expect_absent = true;
        else
            f.expected = toBytes(expected);
        if (value === null)
            f.delete_value = true;
        else
            f.value = toBytes(value);
        return (await this.op("cas", key, o.namespace, f)).ok;
    }
    async incr(key, by = 1, o = {}) {
        return Number((await this.op("incr", key, o.namespace, { delta: by })).n);
    }
    async expire(key, ttl, o = {}) {
        return (await this.op("expire", key, o.namespace, { ttl_ms: String(Math.round(ttl * 1000)) })).ok;
    }
    async hset(key, fields, o = {}) {
        const names = Object.keys(fields);
        return Number((await this.op("hset", key, o.namespace, { fields: names, values: names.map((n) => toBytes(fields[n])) })).n);
    }
    async hget(key, field, o = {}) {
        const r = await this.op("hget", key, o.namespace, { fields: [field] });
        return r.ok ? Buffer.from(r.value) : null;
    }
    async hgetall(key, o = {}) {
        const r = await this.op("hgetall", key, o.namespace);
        return Object.fromEntries(r.fields.map((f, i) => [f, Buffer.from(r.values[i])]));
    }
    async rpush(key, values, o = {}) {
        return Number((await this.op("rpush", key, o.namespace, { values: values.map(toBytes) })).n);
    }
    async lpush(key, values, o = {}) {
        return Number((await this.op("lpush", key, o.namespace, { values: values.map(toBytes) })).n);
    }
    async lrange(key, start = 0, stop = -1, o = {}) {
        return (await this.op("lrange", key, o.namespace, { start: String(start), stop: String(stop) })).values.map((v) => Buffer.from(v));
    }
    async sadd(key, members, o = {}) {
        return Number((await this.op("sadd", key, o.namespace, { fields: members })).n);
    }
    async smembers(key, o = {}) {
        return (await this.op("smembers", key, o.namespace)).fields;
    }
}
function memoryItem(m) {
    return { id: m.id, kind: m.kind, text: m.text, key: m.key ?? "", subject: m.subject ?? "", untrusted: m.untrusted ?? [], route: m.route ?? "",
        invocationId: m.invocation_id ?? "", created: Number(m.created_ms ?? 0), updated: Number(m.updated_ms ?? 0), expires: Number(m.expires_ms ?? 0),
        previous: m.previous ?? "", score: m.score ?? 0 };
}
async function memoryCall(method, req) {
    try {
        return await call(method, req);
    }
    catch (e) {
        if (e?.code === "PERMISSION_DENIED" || e?.code === "FAILED_PRECONDITION") {
            const err = new Error(e.message);
            err.name = "PermissionError";
            throw err;
        }
        if (e?.code === "INVALID_ARGUMENT")
            throw new TypeError(e.message);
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
    kv;
    static namespace = "memory";
    static maxMessages = 40;
    static ttl = 30 * 24 * 3600;
    constructor(kv) {
        this.kv = kv;
    }
    async history(sessionId, last = 10) {
        if (!sessionId)
            return [];
        const raw = await this.kv.get(sessionId, { namespace: Memory.namespace });
        const msgs = raw ? JSON.parse(raw.toString("utf8")) : [];
        return last > 0 ? msgs.slice(-last) : msgs;
    }
    async append(sessionId, user, assistant) {
        if (!sessionId)
            return;
        let msgs = await this.history(sessionId, 0);
        msgs = msgs.concat([{ role: "user", content: user }, { role: "assistant", content: assistant }]).slice(-Memory.maxMessages);
        await this.kv.put(sessionId, JSON.stringify(msgs), { namespace: Memory.namespace, ttl: Memory.ttl });
    }
    async clear(sessionId) { await this.kv.delete(sessionId, { namespace: Memory.namespace }); }
    /** Keep an episode (default), a fact or a procedure. A fact or procedure with an earlier one's key replaces it. */
    async remember(text, o = {}) {
        return memoryItem(await memoryCall("MemoryRemember", { text, kind: o.kind ?? "episode", key: o.key ?? "", subject: o.subject ?? "" }));
    }
    /** The items that best match query (the most recent without one). Add "procedure" to kinds for the app's procedures. */
    async recall(query = "", o = {}) {
        const r = await memoryCall("MemoryRecall", { query, kinds: o.kinds ?? ["episode", "fact"], limit: o.limit ?? 10, subject: o.subject ?? "" });
        return (r.items ?? []).map(memoryItem);
    }
    /** Delete one item by id, or with all everything of the person (of one kind). Returns how many were deleted. */
    async forget(id = "", o = {}) {
        const r = await memoryCall("MemoryForget", { id, all: o.all ?? false, kind: o.kind ?? "", subject: o.subject ?? "" });
        return r.deleted ?? 0;
    }
}
/** The skill has no approved version that passes its tests (or no such skill): solve the task another way. */
export class SkillNotReady extends Error {
    constructor(message) { super(message); this.name = "SkillNotReady"; }
}
/** A tool call of the skill failed; the run stopped there. */
export class SkillStepFailed extends Error {
    skill;
    step;
    tool;
    error;
    constructor(skill, step, tool, error) {
        super(`${skill}: step ${step} (${tool}) failed: ${error}`);
        this.skill = skill;
        this.step = step;
        this.tool = tool;
        this.error = error;
        this.name = "SkillStepFailed";
    }
}
async function skillCall(method, req) {
    try {
        return await call(method, req);
    }
    catch (e) {
        if (e?.code === "FAILED_PRECONDITION" || e?.code === "NOT_FOUND")
            throw new SkillNotReady(e.message);
        if (e?.code === "INVALID_ARGUMENT")
            throw new TypeError(e.message);
        throw e;
    }
}
/**
 * Skills learned from solved work (`learned_skills:` in ai-app.yaml, ADR 0108). After a model
 * solved a task with tools, `propose` offers the run as a skill; a person approves a version
 * (Admin, or `aiapp skills approve`); then `run` makes the same tool calls for other inputs,
 * without a model.
 */
export class Skills {
    /** Offer a run that worked as a new version of skill `name`; `inputs` are the values it was for. Nothing runs until a person approves it. */
    async propose(name, result, o) {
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
    async choose(request, o = {}) {
        const r = await skillCall("SkillChoose", { request, skills: o.skills ?? [], model: o.model ?? "", invocation_id: invocationId() });
        return { name: r.name ?? "", inputs: JSON.parse(r.inputs_json || "{}"), reason: r.reason ?? "", version: r.version ?? 0 };
    }
    /** Choose a skill for `request` and run it: its answer, or null when no skill fits, so the app can ask a model instead. */
    async handle(request, o = {}) {
        const c = await this.choose(request, o);
        return c.name ? this.run(c.name, c.inputs, o) : null;
    }
    /**
     * Run the approved version of skill `name` for `inputs`: its tool calls, one by one (your tools,
     * or with mcp the app's MCP tools), then its answer. Throws SkillNotReady when no approved
     * version passes its tests, and SkillStepFailed when a call fails.
     */
    async run(name, inputs = {}, o = {}) {
        const local = new Map((o.tools ?? []).map((t) => [t.name, t]));
        const inv = invocationId();
        const inputsJson = JSON.stringify(inputs);
        let version = 0;
        const results = [];
        const steps = [];
        const next = (error = "") => skillCall("SkillNext", { name, version, inputs_json: inputsJson, results, error, invocation_id: inv });
        for (;;) {
            const n = await next();
            version = n.version ?? 0;
            if (n.done)
                return { text: n.answer ?? "", steps, messages: [] };
            const args = JSON.parse(n.arguments_json || "{}");
            const step = { tool: n.tool, arguments: args, result: null, error: null };
            steps.push(step);
            let result = "";
            let error = "";
            try {
                const t = local.get(n.tool);
                if (t) {
                    const v = await t.fn(args);
                    result = typeof v === "string" ? v : JSON.stringify(v);
                }
                else if (o.mcp ?? true) {
                    const r = await call("ToolCall", { invocation_id: inv, name: n.tool, arguments_json: n.arguments_json });
                    result = r.content ?? "";
                    if (r.is_error)
                        error = result || "the tool reported an error";
                }
                else {
                    throw new Error(`no tool ${n.tool}: pass it in tools`);
                }
            }
            catch (e) {
                error = `${e.name}: ${e.message}`;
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
/** The app's private vector collections; ingested documents are in "sources". */
export class Vectors {
    /**
     * Best matches first. mode: "vector" (meaning), "keyword" (BM25) or "hybrid".
     * Re-ranking reads the question with each of the best `candidates` results
     * and keeps the best k. By default the app's `search: rerank:` applies;
     * `rerank: true` requires it, `rerank: "model"` names one of the app's
     * re-ranking models, and `rerank: false` turns it off. Needs a text query.
     */
    async search(collection, query, o = {}) {
        const rerank = o.rerank === false ? "none" : o.rerank === true ? "default" : o.rerank ?? "";
        const req = { collection, k: o.k ?? 5, filter: toStruct(o.filter), mode: o.mode ?? "vector", rerank, candidates: o.candidates ?? 0 };
        if (typeof query === "string")
            req.query_text = query;
        else
            req.query_vector = { values: query };
        const r = await call("VectorSearch", req);
        return (r.hits ?? []).map((h) => ({
            id: h.id, score: h.score, text: h.text, similarity: h.similarity, keyword: h.keyword, rerank: h.rerank ?? 0, reranked: !!h.reranked,
            metadata: Object.fromEntries(Object.entries(fromStruct(h.metadata)).map(([k, v]) => [k, String(v)])),
        }));
    }
    /** records: { id, text, vector?, metadata? }. Missing vectors are embedded. */
    async upsert(collection, records) {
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
    async delete(collection, o) {
        const r = await call("VectorDelete", { collection, ids: o.ids ?? [], filter: toStruct(o.filter), all: o.all ?? false });
        return r.deleted ?? 0;
    }
}
function fileInfo(i) {
    return { name: i.name, size: Number(i.size ?? 0), contentType: i.content_type ?? "", metadata: i.metadata ?? {}, sha256: i.sha256 ?? "",
        createdMs: Number(i.created_unix_ms ?? 0), updatedMs: Number(i.updated_unix_ms ?? 0), store: i.store ?? "" };
}
function tdoc(d) {
    const raw = d.json?.length ? Buffer.from(d.json).toString("utf8") : "{}";
    return { id: d.id, version: Number(d.version ?? 0), data: JSON.parse(raw), updatedMs: Number(d.updated_unix_ms ?? 0) };
}
/** A write's ifVersion didn't match: someone changed (or created) the document first. */
export class TableConflict extends Error {
    constructor(message) { super(message); this.name = "TableConflict"; }
}
async function tableTx(ops) {
    const r = await call("TableTx", { ops: ops.map((o) => ({ op: o.op, table: o.table, id: o.id,
            ...(o.data !== undefined ? { json: Buffer.from(JSON.stringify(o.data)) } : {}),
            ...(o.ifVersion !== undefined ? { if_version: String(o.ifVersion) } : {}) })) }).catch((e) => {
        throw e?.code === "ABORTED" ? new TableConflict(e.message) : e;
    });
    return (r.docs ?? []).map(tdoc);
}
/** A table of JSON documents: app.table("claims"). Declare indexes under tables: in ai-app.yaml. A version conflict throws TableConflict. */
export class Table {
    name;
    constructor(name) {
        this.name = name;
    }
    async put(id, data, o = {}) {
        return (await tableTx([{ op: "put", table: this.name, id, data, ifVersion: o.ifVersion }]))[0];
    }
    async create(id, data) { return this.put(id, data, { ifVersion: 0 }); }
    async get(id) {
        const r = await call("TableGet", { table: this.name, id });
        return r.found ? tdoc(r.doc) : null;
    }
    async delete(id, o = {}) {
        return (await tableTx([{ op: "delete", table: this.name, id, ifVersion: o.ifVersion }])).length > 0;
    }
    async find(where = {}, o = {}) {
        const r = await call("TableFind", { table: this.name, where_json: Buffer.from(JSON.stringify(where)), order_by: o.orderBy ?? "", desc: o.desc ?? false,
            limit: o.limit ?? 50, after: o.after ?? "", range_json: Buffer.from(JSON.stringify(o.range ?? {})) });
        return { docs: (r.docs ?? []).map(tdoc), next: r.next || null };
    }
    /**
     * Cleans a record into this table (tables: NAME: clean: in ai-app.yaml): normalizes its fields,
     * completes them from lookups, and stores it, unless it is already there or a person must decide.
     * dryRun: say what would happen, write nothing.
     */
    async clean(record, o = {}) {
        const r = await call("CleanRecord", { invocation_id: invocationId(), table: this.name, id: o.id ?? "",
            record_json: Buffer.from(JSON.stringify(record)), dry_run: o.dryRun ?? false }).catch((e) => {
            throw e?.code === "ABORTED" ? new TableConflict(e.message) : e;
        });
        const d = JSON.parse(Buffer.from(r.result_json ?? []).toString("utf8") || "{}");
        return { status: d.status, id: d.id || null, record: d.record ?? {}, score: d.score ?? 0, match: d.match ?? null,
            changes: d.changes ?? [], problems: d.problems ?? [], lookups: d.lookups ?? [], review: d.review || null,
            reasons: d.reasons ?? [], dryRun: !!d.dry_run };
    }
}
/**
 * Personal data behind tokens (tokenize: in ai-app.yaml). Models see [EMAIL_7f3a2c91] instead of an address.
 * restore puts the values back, for a caller with one of tokenize.restore_roles, or in any call when
 * tokenize.in_code is on. Each restore is audited with its purpose, never the values.
 */
export class Tokens {
    async restore(text, o) {
        try {
            const r = await call("Detokenize", { invocation_id: invocationId(), text, purpose: o.purpose ?? "" });
            return r.text ?? "";
        }
        catch (e) {
            if (e?.code === "PERMISSION_DENIED" || e?.code === "FAILED_PRECONDITION") {
                const err = new Error(e.message);
                err.name = "PermissionError";
                throw err;
            }
            throw e;
        }
    }
}
function toBatch(b) {
    const status = b.status ?? "";
    return {
        id: b.id ?? "", status, total: b.total ?? 0, completed: b.completed ?? 0, failed: b.failed ?? 0, costUsd: b.cost_usd ?? 0,
        providerBatch: !!b.provider_batch, error: b.error ?? "", job: b.job ?? "", ended: ["done", "failed", "canceled"].includes(status),
        results: (b.results ?? []).map((r) => ({ id: r.id ?? "", text: r.text ?? "", error: r.error ?? "" })),
    };
}
/** The app's model batches (`app.models.NAME.batch`). */
export class Batches {
    /** The batch, with up to `limit` results from `offset`, in request order. */
    async get(id, o = {}) {
        return toBatch(await call("BatchGet", { invocation_id: invocationId(), id, offset: o.offset ?? 0, limit: o.limit ?? 1000 }));
    }
}
/** The app's prompts, versioned apart from its deploys (files in prompts/, changed in Admin). The request's model calls record which version they used. */
export class Prompts {
    async get(name, o = {}) {
        const r = await call("PromptGet", { invocation_id: invocationId(), name, version: o.version ?? 0 });
        return { text: r.text ?? "", version: r.version ?? 0, sha: r.sha ?? "" };
    }
}
/** Signed GET links to the app's own routes (for <a> and <img>); they act as the caller who created them. */
export class Links {
    async url(path, o = {}) {
        return (await call("LinkSign", { path, query: o.query ?? {}, expires_seconds: String(o.expires ?? 900) })).url;
    }
}
/** The app's own events in the server's audit log; the server adds who, the tenant and the time. */
export class Audit {
    /** action like "claim.approve"; outcome is success (default), failure or denied. */
    async record(action, o = {}) {
        await call("AuditRecord", { action, target: o.target ?? "", outcome: o.outcome ?? "success", details: o.details ?? {} });
    }
}
/** Text from scanned PDFs and images, with the app's ocr: engine. Boxes are [x0, y0, x1, y1] as fractions of the page. */
export class OCR {
    async read(data, o = {}) {
        const r = await call("OCRRead", { data: Buffer.from(data), content_type: o.contentType ?? "" });
        const item = (w) => ({ text: w.text, box: (w.box ?? []).map((v) => Math.round(v * 10000) / 10000), confidence: Math.round((w.confidence ?? 0) * 10000) / 10000 });
        return { engine: r.engine, text: r.text, pages: (r.pages ?? []).map((p) => ({ page: p.number, width: p.width, height: p.height, unit: p.unit,
                lines: (p.lines ?? []).map(item), words: (p.words ?? []).map(item) })) };
    }
}
/** The app's files (up to 25 MB each), in the caller's tenant's space. Names are relative paths. */
export class Files {
    async put(name, data, o = {}) {
        const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
        return fileInfo(await call("FilePut", { name, data: bytes, content_type: o.contentType ?? "", metadata: o.metadata ?? {} }));
    }
    async get(name) {
        const r = await call("FileGet", { name });
        return r.found ? Buffer.from(r.data ?? []) : null;
    }
    async info(name) {
        const r = await call("FileGet", { name, info_only: true });
        return r.found ? fileInfo(r.info) : null;
    }
    async delete(name) { return Boolean((await call("FileDelete", { name })).existed); }
    async list(prefix = "", o = {}) {
        return ((await call("FileList", { prefix, limit: o.limit ?? 100 })).files ?? []).map(fileInfo);
    }
    /** A download link anyone holding it can use until it expires (seconds; at most 7 days). */
    async url(name, o = {}) {
        return (await call("FileURL", { name, expires_seconds: String(o.expires ?? 900) })).url;
    }
}
function job(info) {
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
    async enqueue(name, payload = null, o = {}) {
        const req = { name, payload: Buffer.from(JSON.stringify(payload)), delay_ms: String(Math.round((o.delay ?? 0) * 1000)), key: o.key ?? "" };
        if (o.priority !== undefined)
            req.priority = o.priority;
        return job(await call("JobEnqueue", req));
    }
    async get(id) { return job(await call("JobGet", { id })); }
}
function batch(topic, r) {
    const records = (r.records ?? []).map((x) => new Event(topic, Number(x.offset), x.key, new Date(Number(x.time_unix_ms)).toISOString(), x.headers ?? {}, Buffer.from(x.value ?? []), 1, Number(r.partition ?? 0)));
    return { records, nextOffset: Number(r.next_offset ?? 0), partition: Number(r.partition ?? 0), assigned: (r.assigned ?? []).map(Number) };
}
/** Event topics: publish, and read with consumer groups. */
export class Events {
    async publish(topic, value, o = {}) {
        const r = await call("EventPublish", { topic, records: [{ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(value) }] });
        return Number(r.first_offset);
    }
    async publishMany(topic, values, o = {}) {
        const r = await call("EventPublish", { topic, records: values.map((v) => ({ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(v) })) });
        return Number(r.first_offset);
    }
    /** Records after consumer's committed position; call ack(batch, consumer) once handled. */
    async fetch(topic, consumer, o = {}) {
        const r = await call("EventRead", { topic, consumer, member: o.member ?? "", limit: o.limit ?? 100, wait_ms: String(Math.round((o.wait ?? 0) * 1000)) });
        return batch(topic, r);
    }
    async ack(b, consumer) {
        if (!b.records.length)
            return;
        await call("EventCommit", { topic: b.records[0].topic, consumer, next_offset: String(b.nextOffset), partition: b.partition });
    }
}
/** Read-only SQL over the databases under `insights:`. */
export class SQL {
    async query(database, query) {
        const r = await call("SQLQuery", { database, query });
        return { columns: r.columns, rows: JSON.parse(r.rows_json || "[]"), truncated: r.truncated };
    }
}
/** Approved business figures under `insights.metrics`, compiled to SQL by the core (ADR 0111). */
export class Metrics {
    async list() {
        const r = await call("MetricQuery", { list: true });
        return JSON.parse(r.list_json || "[]");
    }
    async call(run, q) {
        const body = { ...q, metrics: typeof q.metrics === "string" ? [q.metrics] : q.metrics };
        const r = await call("MetricQuery", { query_json: JSON.stringify(body), run });
        const out = { sql: r.sql, database: r.database, columns: r.columns || [], time: r.time || null, ran: !!r.ran };
        if (r.ran) {
            out.rows = JSON.parse(r.rows_json || "[]");
            out.truncated = !!r.truncated;
        }
        return out;
    }
    /** The SQL for a query, not run. */
    sql(q) { return this.call(false, q); }
    /** Runs it. Metrics on the CSV files ("files") come back with ran false: the app queries those itself. */
    query(q) { return this.call(true, q); }
}
/** The app's knowledge graph (`graph:` in ai-app.yaml, ADR 0112). */
export class Graph {
    async ask(op, q) {
        const r = await call("Graph", { op, query_json: JSON.stringify(q) });
        return JSON.parse(r.answer_json || "{}");
    }
    async stats() { return (await this.ask("stats", {})).stats ?? { entities: 0, relations: 0, documents: 0 }; }
    /** The entities a text names, by name or alias. */
    async find(text) { return (await this.ask("find", { text })).entities ?? []; }
    /** One entity by name, alias or id. */
    async lookup(name) { return (await this.ask("lookup", { name })).entities?.[0] ?? null; }
    /** Entities whose name contains q, the most named first. */
    async search(q = "", limit = 0) { return (await this.ask("search", { q, limit })).entities ?? []; }
    /** What an entity relates to, up to hops steps (at most 3). */
    async neighbors(entity, o = {}) { return walk(await this.ask("neighbors", { name: entity, ...o })); }
    /** The facts that help answer a question: around the entities it names and those in passages search found ("DOC#N"). */
    async context(question, o = {}) { return walk(await this.ask("context", { text: question, ...o })); }
}
const loopTime = (t) => (t instanceof Date ? t.toISOString() : t);
const loopRef = (l) => (typeof l === "string" ? { id: l } : Array.isArray(l) ? { kind: l[0], key: l[1] } : { id: l.id });
/**
 * Promises the app and its people make, with loops: in ai-app.yaml (ADR 0140). Each has an
 * owner, a deadline and the proof that closes it; nobody can call one done. The kind's handler
 * gets {event, loop, kind}: event is chase, next, late, stuck or closed, loop is the id.
 * A time is a Date or text: "2027-01-18", or "5d" from now.
 */
export class Loops {
    async ask(op, q) {
        const r = await call("Loops", { op, query_json: JSON.stringify(q) });
        return JSON.parse(r.answer_json || "{}");
    }
    async do(op, loop, q = {}) { return (await this.ask(op, { ...loopRef(loop), ...q })).loop; }
    /** Makes a promise. With a key, the open one with that key is returned instead of a second (new says which). */
    async open(kind, o = {}) {
        const { next, at, due, ...rest } = o;
        const r = await this.ask("open", { kind, ...rest, text: next, at: loopTime(at), due: loopTime(due) });
        return { ...r.loop, new: !!r.new };
    }
    /** The loop as it is now, or null. [kind, key] finds an open one. */
    async get(loop) {
        try {
            return await this.do("get", loop);
        }
        catch (e) {
            if (e?.code === "NOT_FOUND")
                return null;
            throw e;
        }
    }
    /** Loops by status: open (nearest deadline first), late, stuck, closed, cancelled (latest first) or all. */
    async list(status = "open", o = {}) {
        const { owner, ...rest } = o;
        return (await this.ask("list", { status, ...rest, to: owner })).loops ?? [];
    }
    /** Says what happens next. Until at the loop isn't chased; then the handler gets "next". tell is what the person it's for sees. */
    next(loop, text, o = {}) { return this.do("next", loop, { text, at: loopTime(o.at), tell: o.tell }); }
    /** Writes down what the app did. It doesn't count as a move, so chasing goes on. */
    note(loop, text) { return this.do("note", loop, { text }); }
    /** Says something to the team, asks a role (to) or answers a message (re). */
    say(loop, text, o = {}) { return this.do("say", loop, { text, ...o }); }
    /** Gives it to another role of its team. */
    hand(loop, to, text) { return this.do("hand", loop, { to, text }); }
    /** Records a proof that arrived; the same one twice counts once, and the last one it needs closes the loop. */
    prove(loop, proof, ref, note) { return this.do("prove", loop, { proof, ref, text: note }); }
    /** Gives it more time, with a reason that is kept. */
    extend(loop, due, why) { return this.do("extend", loop, { due: loopTime(due), why }); }
    /** Ends it without its proof: it counts as cancelled, never as done. */
    cancel(loop, why) { return this.do("cancel", loop, { why }); }
    /** Takes back a proof that was wrong; a closed loop opens again. */
    retract(loop, proof, why, ref) { return this.do("retract", loop, { proof, why, ref }); }
}
/**
 * What people corrected in the app's answers, with corrections: in ai-app.yaml (ADR 0119).
 * A correction is used only once someone with an approver role approves it; relevant()
 * counts each use with the answer being made, so a wrong one can be found and retired.
 */
export class Corrections {
    async ask(op, q) {
        const r = await call("Corrections", { op, query_json: JSON.stringify(q) });
        return JSON.parse(r.answer_json || "{}");
    }
    /** Keeps a correction for approval, as the person making the request. */
    async propose(text, o = {}) {
        return this.ask("propose", { text, question: o.question, answer: o.answer, invocation_id: o.invocationId });
    }
    /** The approved corrections closest to a question (at most corrections.use). */
    async relevant(question, k = 0) { return (await this.ask("relevant", { question, k })).corrections ?? []; }
}
/**
 * Answers that went wrong, kept as test data, with failures: in ai-app.yaml (ADR 0121).
 * Personal data is taken out before it is kept; a person reviews it in Admin, and
 * approved ones become evaluation cases and training examples.
 */
export class Failures {
    /** Keeps a failure for review: input is what was asked, answer the answer that failed, expect
     * what a good answer must do, ideal a good answer. redacted counts what was taken out, by kind. */
    async report(input, answer = "", o = {}) {
        const q = Object.fromEntries(Object.entries({ input, answer, ...o }).filter(([, v]) => v));
        const r = await call("Failures", { invocation_id: invocationId(), op: "report", query_json: JSON.stringify(q) });
        return JSON.parse(r.answer_json || "{}");
    }
}
/**
 * Marks content the handler keeps or sends another way (the app's responses are marked on
 * their way out): pictures, audio and video get an embedded C2PA manifest, and everything a
 * signed record that POST /provenance/verify checks.
 */
export class Provenance {
    async mark(data, contentType, o = {}) {
        const bytes = typeof data === "string" ? Buffer.from(data) : Buffer.from(data);
        const r = await call("Provenance", { invocation_id: invocationId(), data: bytes, content_type: contentType, title: o.title ?? "" });
        return { data: Buffer.from(r.data ?? []), record: r.record ?? "", c2pa: !!r.c2pa, c2paError: r.c2pa_error ?? "",
            watermark: !!r.watermark, watermarkError: r.watermark_error ?? "" };
    }
}
function walk(a) { return { entities: a.entities ?? [], edges: a.edges ?? [], facts: a.facts ?? [] }; }
// --- spans -----------------------------------------------------------------
/** Finished spans of one invocation, sent to the core in batches. */
export class SpanBuffer {
    invocation;
    spans = [];
    closed = false;
    constructor(invocation) {
        this.invocation = invocation;
    }
    add(rec) {
        this.spans.push(rec);
        if (this.closed || this.spans.length >= 100)
            void this.flush();
    }
    async flush() {
        const spans = this.spans;
        this.spans = [];
        if (!spans.length)
            return;
        try {
            await call("RecordSpans", { invocation_id: this.invocation, spans });
        }
        catch { /* tracing never fails a handler */ }
    }
}
function nowNs() { return BigInt(Date.now()) * 1000000n + process.hrtime.bigint() % 1000000n; }
/** A step in the request's trace; see app.span(). */
export class Span {
    name;
    attrs;
    error = "";
    traceId = "";
    spanId = "";
    parentId = "";
    start = 0n;
    constructor(name, attrs = {}) {
        this.name = name;
        this.attrs = { ...attrs };
    }
    set(key, value) { this.attrs[key] = value; return this; }
    fail(message) { this.error = message; return this; }
    get traceparent() { return this.spanId ? `00-${this.traceId}-${this.spanId}-01` : ""; }
    /** Runs fn inside the span: calls made in it (models, storage, tools) become its children. */
    async run(fn) {
        const parent = current.getStore();
        if (parent?.trace)
            [this.traceId, this.parentId] = parent.trace;
        else
            this.traceId = randomBytes(16).toString("hex");
        this.spanId = randomBytes(8).toString("hex");
        this.start = nowNs();
        const inner = { id: parent?.id ?? "", metadata: parent?.metadata ?? {}, trace: [this.traceId, this.spanId], spans: parent?.spans };
        try {
            return await current.run(inner, () => fn(this));
        }
        catch (e) {
            if (!this.error)
                this.error = `${e.name}: ${e.message}`;
            throw e;
        }
        finally {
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
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = "AgentCallRefused";
    }
}
/** The call is above the skill's limit: it runs once a person approves it; `callId` is for `app.agents.result`. */
export class ApprovalPending extends AgentCallRefused {
    callId;
    constructor(callId, message) {
        super("approval_required", message);
        this.callId = callId;
        this.name = "ApprovalPending";
    }
}
/** The other agent's skill ran and reported a failure (or a guardrail blocked it). */
export class AgentSkillError extends Error {
    constructor(message) { super(message); this.name = "AgentSkillError"; }
}
function meshError(err) {
    const msg = err?.message ?? "";
    const i = msg.indexOf(": ");
    const code = i > 0 ? msg.slice(0, i) : "";
    if (code === "approval_required") {
        const rest = msg.slice(i + 2);
        return new ApprovalPending(rest.split(":")[0], rest);
    }
    return MESH_REFUSALS.includes(code) ? new AgentCallRefused(code, msg.slice(i + 2)) : err;
}
/**
 * Calls to other agents in the agent mesh (`mesh:` in ai-app.yaml). The server
 * checks both sides on every call: this agent's `can_call` and the skill's
 * `callers`. The other agent sees the caller as `agent:NAME`.
 */
export class Agents {
    /** Skills of other agents this agent may call. */
    async list() {
        let r;
        try {
            r = await call("MeshList", {});
        }
        catch (e) {
            throw meshError(e);
        }
        return (r.skills ?? []).map((s) => ({ agent: s.agent, skill: s.skill, department: s.department, description: s.description,
            parameters: JSON.parse(s.parameters_json || "{}") }));
    }
    /** Runs another agent's skill; returns its result (parsed JSON, or text). */
    async call(agent, skill, args = {}) {
        let r;
        try {
            r = await call("MeshCall", { invocation_id: invocationId(), agent, skill, arguments_json: JSON.stringify(args) });
        }
        catch (e) {
            throw meshError(e);
        }
        if (r.is_error)
            throw new AgentSkillError(r.content);
        try {
            return JSON.parse(r.content);
        }
        catch {
            return r.content;
        }
    }
    /** A call that was above a limit: its state (waiting, done, rejected, ...) and its result once it ran. */
    async result(callId) {
        let r;
        try {
            r = await call("MeshResult", { call_id: callId });
        }
        catch (e) {
            throw meshError(e);
        }
        let result = null;
        if (r.content) {
            try {
                result = JSON.parse(r.content);
            }
            catch {
                result = r.content;
            }
        }
        return { state: r.state, result, isError: r.is_error, decidedBy: r.decided_by, comment: r.comment, agent: r.agent, skill: r.skill };
    }
    /** Sends a message to another agent's route skill (default "ask") and returns its answer as text. */
    async ask(agent, message, skill = "ask") {
        const r = await this.call(agent, skill, { message });
        if (r && typeof r === "object")
            for (const k of ["answer", "text", "reply"])
                if (typeof r[k] === "string")
                    return r[k];
        return typeof r === "string" ? r : JSON.stringify(r);
    }
    /** The skills this agent may call, as tools for `app.models.NAME.run`; names are AGENT__SKILL. */
    async tools() {
        return (await this.list()).map((s) => ({
            name: `${s.agent}__${s.skill}`.slice(0, 64),
            description: `[${s.department}] ${s.description}`.trim(),
            parameters: Object.keys(s.parameters).length ? s.parameters : { type: "object" },
            fn: (args) => this.call(s.agent, s.skill, args),
        }));
    }
    /**
     * Publishes to a mesh topic: `AGENT.TOPIC`, or `TOPIC` for one of this
     * agent's own (`mesh.topics`). The owner decides who may publish and
     * subscribe; subscribers see this agent as `req.event.publisher`.
     */
    async publish(topic, value, o = {}) {
        let r;
        try {
            r = await call("MeshPublish", { topic, records: [{ key: o.key ?? "", headers: o.headers ?? {}, value: toBytes(value) }] });
        }
        catch (e) {
            throw meshError(e);
        }
        return Number(r.first_offset);
    }
}
export class App {
    models = new Proxy({}, {
        get: (cache, name) => {
            if (typeof name !== "string")
                return undefined;
            return (cache[name] ??= new Model(name));
        },
    });
    kv = new KV();
    memory = new Memory(this.kv);
    skills = new Skills();
    vectors = new Vectors();
    files = new Files();
    ocr = new OCR();
    audit = new Audit();
    links = new Links();
    table(name) { return new Table(name); }
    /** What became of a record clean held for review: status waiting, same, new or discarded; result is the record's id once decided. null: no such review. */
    async cleanReview(review) {
        const r = await call("CleanReview", { invocation_id: invocationId(), review });
        return r.found ? JSON.parse(Buffer.from(r.review_json ?? []).toString("utf8")) : null;
    }
    /** PII and policies.documents patterns blacked out in a scan or image (needs ocr:). Excepted roles get the original. */
    async redact(document) {
        const r = await call("Redact", { document: Buffer.from(document) });
        return { document: Buffer.from(r.document ?? []), contentType: r.content_type, unredacted: !!r.unredacted,
            regions: (r.regions ?? []).map((g) => ({ page: g.page, box: (g.box ?? []).map((v) => Math.round(v * 10000) / 10000), label: g.label })) };
    }
    /** Fields from a document, each grounded where its evidence was found (boxes with the app's ocr:). Missing values are null. */
    async extract(o) {
        const r = await call("Extract", { document: Buffer.from(o.document ?? []), text: o.text ?? "", filename: o.filename ?? "",
            schema_json: Buffer.from(JSON.stringify(o.schema)), instructions: o.instructions ?? "", model: o.model ?? "chat" });
        const fields = {};
        for (const f of r.fields ?? []) {
            const box = (f.box ?? []).map((v) => Math.round(v * 10000) / 10000);
            fields[f.field] = { page: f.page || null, box: box.length ? box : null, confidence: f.grounded && box.length ? Math.round(f.confidence * 10000) / 10000 : null, quote: f.quote, grounded: !!f.grounded };
        }
        return { data: JSON.parse(r.data_json?.length ? Buffer.from(r.data_json).toString("utf8") : "{}"), fields, pages: r.pages ?? 0, truncated: !!r.truncated, reader: r.reader ?? "" };
    }
    /**
     * Checks each sentence of an answer against the passages it was written from. Passages are strings, numbered
     * 1, 2, ... in order, or objects (or search hits) with text and, optionally, n (the number the answer cites) and source.
     * Sentences that state no fact are left out. Put the result in the end metadata with setMetadata("claims", check).
     */
    async checkClaims(answer, passages, o = {}) {
        const items = passages.map((p, i) => typeof p === "string" ? { n: i + 1, text: p, source: "" }
            : { n: p.n ?? i + 1, text: p.text ?? "", source: String(p.source ?? p.metadata?.source ?? "") });
        let r;
        try {
            r = await call("CheckClaims", { invocation_id: invocationId(), answer, passages: items, model: o.model ?? "" });
        }
        catch (e) {
            if (e?.name === "QuotaExceeded")
                throw new ModelError("budget_exceeded", e.message, false);
            if (["UNAVAILABLE", "NOT_FOUND", "INTERNAL"].includes(e?.code))
                throw new ModelError("check_failed", e.message, e.code === "UNAVAILABLE");
            throw e;
        }
        return {
            claims: (r.claims ?? []).map((c) => ({ text: c.text, verdict: c.verdict, cites: c.cites ?? [], passage: c.passage || null, quote: c.quote ?? "", reason: c.reason ?? "" })),
            confidence: r.has_confidence ? r.confidence : null, note: r.note ?? "",
        };
    }
    tables = { /** Writes several documents, all or none. */ transaction: (ops) => tableTx(ops) };
    jobs = new Jobs();
    events = new Events();
    sql = new SQL();
    metrics = new Metrics();
    graph = new Graph();
    corrections = new Corrections();
    loops = new Loops();
    failures = new Failures();
    provenance = new Provenance();
    agents = new Agents();
    prompts = new Prompts();
    batches = new Batches();
    tokens = new Tokens();
    /** Declares a tool for app.models.X.run: `app.tool({ name, description, parameters }, fn)`. */
    tool = tool;
    /** Runs fn as a step of the request's trace: `await app.span("rerank", { k: 8 }, async (s) => ...)`. */
    span(name, attrs, fn) {
        return new Span(name, attrs).run(fn);
    }
    /** `{ traceparent }` for the current request or span, to send to services you call. */
    traceHeaders() {
        const t = current.getStore()?.trace;
        return t ? { traceparent: `00-${t[0]}-${t[1]}-01` } : {};
    }
    /** The app's parsed ai-app.yaml, as the core loaded it. */
    get manifest() { return JSON.parse(process.env.AIAPP_MANIFEST || "{}"); }
    /**
     * Marks this request's work as influenced by untrusted input (an email from
     * outside, a web page, a customer's file); returns all the reasons so far.
     * The mark follows calls to other agents, jobs and events; sensitive skills
     * then wait for a person.
     */
    async untrusted(reason) {
        const r = await call("Taint", { invocation_id: invocationId(), reason });
        return r.reasons ?? [];
    }
    /** Why this request's work is untrusted ([] when it is trusted). */
    async taint() {
        const r = await call("Taint", { invocation_id: invocationId() });
        return r.reasons ?? [];
    }
    /** The app's MCP tools: [{ name, description, parameters }]. */
    async mcpTools() {
        const r = await call("ToolList", {});
        return (r.tools ?? []).map((t) => ({ name: t.name, description: t.description, parameters: JSON.parse(t.parameters_json || "{}") }));
    }
    /** Runs one MCP tool through the core: [text, isError]. */
    async callMcpTool(name, args) {
        const r = await call("ToolCall", { invocation_id: invocationId(), name, arguments_json: JSON.stringify(args) });
        return [r.content, r.is_error];
    }
}
export const app = (globalThis[Symbol.for("aiapp.server.app")] ??= new App());
/** Adds JSON metadata to the current response's end event (e.g. citations). */
export function setMetadata(key, value) {
    const inv = current.getStore();
    if (!inv)
        throw new Error("setMetadata is only available inside a handler");
    inv.metadata[key] = value;
}
