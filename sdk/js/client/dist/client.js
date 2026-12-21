// AIAppClient calls one AI App Server app from a browser or Node 18+.
import { RealtimeConnection } from "./realtime.js";
/** An error answer from the server, with its code (invalid_api_key, rate_limited, blocked_by_guardrail...). */
export class AIAppError extends Error {
    constructor(status, code, message, invocationId = "", guardrail, retryAfter) {
        super(message || code || `HTTP ${status}`);
        this.name = "AIAppError";
        this.status = status;
        this.code = code;
        this.invocationId = invocationId;
        this.guardrail = guardrail;
        this.retryAfter = retryAfter;
    }
}
function defaultBase() {
    const loc = globalThis.location;
    return loc && loc.origin && loc.origin !== "null" ? loc.origin : "http://127.0.0.1:8080";
}
export class AIAppClient {
    constructor(opts) {
        /** Workflow approvals for people with the approver role. */
        this.approvals = {
            pending: async () => (await readBody(await this.request("GET", "/_approvals/pending"))),
            decide: async (id, approve, comment = "") => (await readBody(await this.request("POST", "/_approvals/decide", JSON.stringify({ id, approve, comment }), { headers: { "Content-Type": "application/json" } }))),
        };
        /**
         * Saved generated pages, for apps with pages: in ai-app.yaml (ADR 0118). Shared pages are
         * seen by everyone who may call the app; update sends the version you read and fails with
         * a 409 AIAppError when someone saved in between (get the page again and retry). edit
         * changes blocks instead (ADR 0132), so people editing different blocks don't collide.
         */
        this.pages = {
            list: async () => (await readBody(await this.request("GET", "/_pages"))),
            get: async (id) => (await readBody(await this.request("GET", "/_pages/" + encodeURIComponent(id), null, { headers: { Accept: "application/json" } }))),
            create: async (p) => (await readBody(await this.request("POST", "/_pages", JSON.stringify(p), { headers: { "Content-Type": "application/json" } }))),
            update: async (id, p) => (await readBody(await this.request("PUT", "/_pages/" + encodeURIComponent(id), JSON.stringify(p), { headers: { "Content-Type": "application/json" } }))),
            delete: async (id) => { await this.request("DELETE", "/_pages/" + encodeURIComponent(id)); },
            /**
             * Changes a page block by block, from the version you read. Each change lands unless it
             * touches a block (or the title) someone changed after that version: those come back in
             * conflicts, with the block as it is now. Resolves with the page either way; throws only
             * for other errors (403, 400).
             */
            edit: async (id, e) => {
                const headers = { "Content-Type": "application/json" };
                const auth = await this.authHeader();
                if (auth)
                    headers["Authorization"] = auth;
                const resp = await this.fetchImpl(this.url("/_pages/" + encodeURIComponent(id)), { method: "PATCH", headers, body: JSON.stringify(e) });
                if (resp.status === 409) {
                    const b = (await resp.json());
                    return { ...b, applied: 0 };
                }
                if (!resp.ok)
                    throw await errorFrom(resp);
                return (await resp.json());
            },
            /** Says you have the page open, and which block you are changing; others see it in watch's onPresence. Repeat within 30 seconds. */
            here: async (id, at = {}) => (await readBody(await this.request("POST", "/_pages/" + encodeURIComponent(id) + "/presence", JSON.stringify(at), { headers: { "Content-Type": "application/json" } }))),
            /** Says you have left the page. */
            leave: async (id) => { await this.request("DELETE", "/_pages/" + encodeURIComponent(id) + "/presence"); },
            /**
             * Calls onPage with each new version until the signal aborts; resolves when the page is
             * deleted. onHello says who you are and whether you may change the page; onPresence who is on it.
             */
            watch: async (id, onPage, opts = {}) => {
                for (;;) {
                    const resp = await this.request("GET", "/_pages/" + encodeURIComponent(id) + "/events", null, { signal: opts.signal, headers: { Accept: "text/event-stream" } });
                    if (!resp.body)
                        return;
                    for await (const ev of sseEvents(resp.body)) {
                        if (ev.event === "deleted")
                            return;
                        if (ev.event === "page")
                            onPage(JSON.parse(ev.data));
                        if (ev.event === "hello")
                            opts.onHello?.(JSON.parse(ev.data));
                        if (ev.event === "presence")
                            opts.onPresence?.(JSON.parse(ev.data).here || []);
                    }
                    if (opts.signal?.aborted)
                        return;
                }
            },
        };
        /**
         * Promises, for apps with loops: in ai-app.yaml (ADR 0140). The team of a loop sees and works on it;
         * the person it was promised to sees where it stands; can says what the signed-in person may do.
         */
        this.loops = {
            /** status: open, late, stuck, asked (a question waits for you), mine, closed, cancelled or all. */
            list: async (q = {}) => (await readBody(await this.request("GET", "/_loops", null, { query: loopQuery(q) }))),
            get: async (id) => (await readBody(await this.request("GET", "/_loops/" + encodeURIComponent(id)))).loop,
            open: async (l) => (await readBody(await this.request("POST", "/_loops", JSON.stringify(l), { headers: { "Content-Type": "application/json" } }))).loop,
            /** Says something to the team, asks a role (to) or answers a message (re). */
            say: (id, text, o = {}) => this.loopDo(id, "say", { text, ...o }),
            next: (id, text, o = {}) => this.loopDo(id, "next", { text, ...o }),
            /** Gives it to another role of its team. */
            hand: (id, to, text = "") => this.loopDo(id, "hand", { to, text }),
            /** Takes it yourself, for your role. */
            take: (id) => this.loopDo(id, "take", {}),
            /** Supplies a proof by hand, where by_hand: lets your role. */
            prove: (id, proof, ref, text = "") => this.loopDo(id, "prove", { proof, ref, text }),
            extend: (id, due, why) => this.loopDo(id, "extend", { due, why }),
            cancel: (id, why) => this.loopDo(id, "cancel", { why }),
            retract: (id, proof, why) => this.loopDo(id, "retract", { proof, why }),
            /** Calls onChange with the list now and whenever any loop changes, until the signal aborts. */
            watch: async (onChange, o = {}) => {
                const { signal, ...q } = o;
                for (let rev = "", failed = 0; !signal?.aborted;) {
                    try {
                        const l = (await readBody(await this.request("GET", "/_loops", null, { signal, query: { ...loopQuery(q), ...(rev ? { since: rev, wait: "25" } : {}) } })));
                        failed = 0;
                        rev = l.rev;
                        if (!l.unchanged)
                            onChange(l);
                    }
                    catch (e) {
                        if (signal?.aborted)
                            return;
                        if (e instanceof AIAppError && e.status >= 400 && e.status < 500)
                            throw e;
                        await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** failed++, 27000)));
                    }
                }
            },
        };
        /**
         * Corrections to answers, for apps with corrections: in ai-app.yaml (ADR 0119). Anyone signed
         * in proposes one and sees their own; approvers see all and approve, reject or retire them.
         * An approved correction joins later answers it is relevant to; nobody approves their own.
         */
        this.corrections = {
            propose: async (c) => (await readBody(await this.request("POST", "/_corrections", JSON.stringify({ text: c.text, question: c.question, answer: c.answer,
                invocation_id: c.invocationId }), { headers: { "Content-Type": "application/json" } }))),
            list: async (status = "") => (await readBody(await this.request("GET", "/_corrections", null, { query: status ? { status } : undefined }))),
            get: async (id) => (await readBody(await this.request("GET", "/_corrections/" + encodeURIComponent(id)))),
            approve: (id, note = "") => this.decideCorrection(id, "approve", note),
            reject: (id, note = "") => this.decideCorrection(id, "reject", note),
            /** Takes an approved correction out of every later answer. */
            retire: (id, note = "") => this.decideCorrection(id, "retire", note),
        };
        /**
         * Content provenance (ADR 0122): apps with provenance: mark what they send. verify asks the
         * server whether content was made here: by the signed record sent with it (the
         * X-AIApp-Provenance header, as record), the record kept for its hash, or an embedded C2PA
         * manifest. Pass the bytes exactly as they arrived.
         */
        this.provenance = {
            verify: async (content, o = {}) => {
                const headers = { "Content-Type": o.contentType || (content instanceof Blob && content.type) || "application/octet-stream" };
                if (o.record)
                    headers["X-AIApp-Provenance"] = o.record;
                const resp = await this.fetchImpl(this.baseUrl + "/provenance/verify", { method: "POST", headers, body: content });
                if (!resp.ok)
                    throw await errorFrom(resp);
                return (await resp.json());
            },
            /** The certificate marks are signed with. */
            signer: async () => {
                const resp = await this.fetchImpl(this.baseUrl + "/.well-known/aiapp-provenance", { method: "GET" });
                if (!resp.ok)
                    throw await errorFrom(resp);
                return (await resp.json());
            },
        };
        /** Concern reporting, for apps with feedback: in ai-app.yaml (ISO/IEC 42001 A.8.3). */
        this.concerns = {
            /** The categories a form should offer. */
            categories: async () => (await readBody(await this.request("GET", "/_concerns"))),
            /** Reports what went wrong; invocationId links it to the answer (X-Invocation-Id). */
            report: async (concern) => (await readBody(await this.request("POST", "/_concerns", JSON.stringify({ category: concern.category, message: concern.message,
                invocation_id: concern.invocationId, contact: concern.contact }), { headers: { "Content-Type": "application/json" } }))),
        };
        if (!opts || !opts.app)
            throw new Error("AIAppClient needs an app name");
        this.app = opts.app;
        this.baseUrl = (opts.baseUrl || defaultBase()).replace(/\/+$/, "");
        this.apiKey = opts.apiKey;
        this.token = opts.token;
        this.sessionId = opts.sessionId;
        const f = opts.fetch || globalThis.fetch;
        if (!f)
            throw new Error("no fetch available; pass one in ClientOptions.fetch");
        this.fetchImpl = (input, init) => f(input, init); // keep `this` unbound for window.fetch
    }
    /** The app's URL for route (e.g. "/chat"). */
    url(route, query) {
        const path = route.startsWith("/") ? route : "/" + route;
        let u = `${this.baseUrl}/apps/${encodeURIComponent(this.app)}${path}`;
        if (query) {
            const q = new URLSearchParams();
            for (const [k, v] of Object.entries(query))
                q.set(k, String(v));
            const s = q.toString();
            if (s)
                u += (u.includes("?") ? "&" : "?") + s;
        }
        return u;
    }
    /** Base URL for OpenAI SDKs: new OpenAI({baseURL: client.openAIBaseURL(), apiKey}). */
    openAIBaseURL() {
        return `${this.baseUrl}/apps/${encodeURIComponent(this.app)}/v1`;
    }
    async authHeader() {
        const t = typeof this.token === "function" ? await this.token() : this.token;
        if (t)
            return "Bearer " + t;
        if (this.apiKey)
            return "Bearer " + this.apiKey;
        return undefined;
    }
    /** Sends a request and returns the response, throwing AIAppError for 4xx/5xx. */
    async request(method, route, body, opts = {}) {
        const headers = { ...(opts.headers || {}) };
        const auth = await this.authHeader();
        if (auth)
            headers["Authorization"] = auth;
        const session = opts.sessionId ?? this.sessionId;
        if (session)
            headers["X-Session-Id"] = session;
        const resp = await this.fetchImpl(this.url(route, opts.query), { method, headers, body: body ?? undefined, signal: opts.signal });
        if (!resp.ok)
            throw await errorFrom(resp);
        return resp;
    }
    /**
     * Fetches the original of an indexed document from a citation's or a
     * search hit's link (/apps/APP/_sources/HASH#page=3 or #t=95), with the
     * client's key or token. Returns the file and where to open it:
     * show it with URL.createObjectURL(file) + fragment, so a PDF opens at
     * the page and an audio or video element starts at the second.
     */
    async source(link, opts = {}) {
        const [path, frag = ""] = link.split("#", 2);
        const prefix = `/apps/${encodeURIComponent(this.app)}/`;
        const at = path.indexOf(prefix);
        if (at < 0 || !path.slice(at + prefix.length).startsWith("_sources/"))
            throw new Error("not a source link of app " + this.app + ": " + link);
        const resp = await this.request("GET", "/" + path.slice(at + prefix.length), null, opts);
        return { file: await resp.blob(), fragment: frag ? "#" + frag : "", contentType: resp.headers.get("Content-Type") || "" };
    }
    /** POSTs JSON (or nothing) to a route and returns the parsed reply (text if it isn't JSON). */
    async call(route, body, opts = {}) {
        const init = body === undefined ? null : JSON.stringify(body);
        const headers = { ...(opts.headers || {}) };
        if (init !== null)
            headers["Content-Type"] = "application/json";
        const resp = await this.request("POST", route, init, { ...opts, headers });
        return (await readBody(resp));
    }
    /**
     * A dry run of a route (ADR 0124), for apps with dry_run: in ai-app.yaml: it runs against a
     * copy of the app's data, and of the agents it calls, and nothing changes. The result is the
     * handler's reply and the plan: the values that would change and what would happen.
     */
    async dryRun(route, body, opts = {}) {
        return this.call(route, body, { ...opts, headers: { ...(opts.headers || {}), "X-AIApp-Dry-Run": "true" } });
    }
    /** GETs a route and returns the parsed reply. */
    async get(route, opts = {}) {
        return (await readBody(await this.request("GET", route, null, opts)));
    }
    /**
     * Uploads a large file into the app's files (uploads: in ai-app.yaml), in
     * chunks that resume after a dropped connection: pass the same uploadId
     * (from onProgress or a failed call) to continue where it stopped.
     */
    async uploadFile(file, opts = {}) {
        const size = file.size;
        const chunk = Math.min(opts.chunkSize ?? 8 << 20, 32 << 20);
        let id = opts.uploadId;
        let received = 0;
        if (id) {
            received = (await this.get(`/_uploads/${id}`, { signal: opts.signal })).received;
        }
        else {
            const name = opts.name ?? file.name ?? "upload";
            const r = await this.call("/_uploads", { name, size, content_type: opts.contentType ?? file.type ?? "" }, { signal: opts.signal });
            id = r.id;
        }
        for (;;) {
            const end = Math.min(received + chunk, size);
            const resp = await this.request("PUT", `/_uploads/${id}`, file.slice(received, end), {
                headers: { "Upload-Offset": String(received), "Content-Type": "application/octet-stream" }, signal: opts.signal
            });
            const r = (await readBody(resp));
            received = r.received;
            opts.onProgress?.({ uploadId: id, received, size });
            if (r.done && r.file)
                return { ...r.file, job: r.job };
        }
    }
    /** POSTs JSON to a streaming route and yields its events. */
    async *stream(route, body, opts = {}) {
        const resp = await this.request("POST", route, JSON.stringify(body), {
            ...opts, headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(opts.headers || {}) },
        });
        const id = resp.headers.get("X-Invocation-Id") || "";
        if (!resp.body)
            throw new AIAppError(502, "no_body", "the response has no body", id);
        for await (const ev of sseEvents(resp.body)) {
            switch (ev.event) {
                case "message":
                    yield { type: "text", text: ev.data };
                    break;
                case "replace":
                    yield { type: "replace", text: ev.data };
                    break;
                case "end": {
                    let metadata = {};
                    try {
                        metadata = JSON.parse(ev.data || "{}");
                    }
                    catch { /* keep empty */ }
                    yield { type: "end", metadata };
                    return;
                }
                case "error": {
                    let code = "stream_error";
                    try {
                        code = JSON.parse(ev.data).error || code;
                    }
                    catch { /* keep default */ }
                    throw new AIAppError(502, code, "the answer was cut off (" + code + ")", id);
                }
            }
        }
    }
    /**
     * Asks a chat route (knowledge-chat, customer-support, code-assistant...)
     * and resolves with the whole answer; onText sees the text as it grows.
     */
    async chat(message, opts = {}) {
        const route = opts.route || "/chat";
        const resp = await this.request("POST", route, JSON.stringify({ message }), {
            ...opts, headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(opts.headers || {}) },
        });
        const result = { text: "", citations: [], metadata: {}, invocationId: resp.headers.get("X-Invocation-Id") || "",
            traceId: resp.headers.get("X-Trace-Id") || "" };
        const ctype = resp.headers.get("Content-Type") || "";
        if (!ctype.includes("text/event-stream") || !resp.body) { // a non-streaming route
            const b = await readBody(resp);
            result.text = typeof b === "string" ? b : String(b?.answer ?? JSON.stringify(b));
            opts.onText?.(result.text);
            return result;
        }
        for await (const ev of sseEvents(resp.body)) {
            if (ev.event === "message")
                result.text += ev.data;
            else if (ev.event === "replace")
                result.text = ev.data;
            else if (ev.event === "end") {
                try {
                    result.metadata = JSON.parse(ev.data || "{}");
                }
                catch { /* keep empty */ }
                result.citations = Array.isArray(result.metadata.citations) ? result.metadata.citations : [];
                break;
            }
            else if (ev.event === "error") {
                let code = "stream_error";
                try {
                    code = JSON.parse(ev.data).error || code;
                }
                catch { /* keep default */ }
                throw new AIAppError(502, code, "the answer was cut off (" + code + ")", result.invocationId);
            }
            opts.onText?.(result.text);
        }
        opts.onText?.(result.text);
        return result;
    }
    /** Uploads a file's bytes to a route (document-extraction, summarization, meeting-notes...). */
    async upload(route, file, opts = {}) {
        const name = opts.filename || (typeof File !== "undefined" && file instanceof File ? file.name : "upload.bin");
        const type = opts.contentType || (typeof Blob !== "undefined" && file instanceof Blob && file.type) || "application/octet-stream";
        const body = file instanceof Uint8Array ? new Blob([file]) : file;
        const resp = await this.request("POST", route, body, {
            ...opts, headers: { "Content-Type": type, "X-Filename": name, ...(opts.headers || {}) },
        });
        return (await readBody(resp));
    }
    /**
     * Opens a realtime connection (the app needs realtime: in ai-app.yaml):
     * one WebSocket, or WebRTC data channel, for many calls at once, that
     * resumes by itself after a network drop. Use its call() and stream().
     */
    async realtime(opts = {}) {
        return new RealtimeConnection({ url: this.url("/_realtime"), auth: () => this.authHeader(), fetch: this.fetchImpl }, opts).open();
    }
    async loopDo(id, verb, body) {
        return (await readBody(await this.request("POST", "/_loops/" + encodeURIComponent(id) + "/" + verb, JSON.stringify(body), { headers: { "Content-Type": "application/json" } }))).loop;
    }
    async decideCorrection(id, verb, note) {
        return (await readBody(await this.request("POST", "/_corrections/" + encodeURIComponent(id) + "/" + verb, JSON.stringify({ note }), { headers: { "Content-Type": "application/json" } })));
    }
}
const loopQuery = (q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
async function readBody(resp) {
    const text = await resp.text();
    if ((resp.headers.get("Content-Type") || "").includes("json") || /^[[{]/.test(text.trim())) {
        try {
            return JSON.parse(text);
        }
        catch { /* not JSON after all */ }
    }
    return text;
}
async function errorFrom(resp) {
    let code = "http_" + resp.status, message = "", guardrail;
    try {
        const b = await resp.json();
        const e = b.error;
        if (e && typeof e === "object") {
            code = e.type || code;
            message = e.message || "";
        } // OpenAI shape
        else {
            code = e || code;
            message = b.message || "";
            guardrail = b.guardrail;
        }
    }
    catch { /* not JSON */ }
    const ra = Number(resp.headers.get("Retry-After"));
    return new AIAppError(resp.status, code, message || defaultMessage(resp.status, code), resp.headers.get("X-Invocation-Id") || "", guardrail, Number.isFinite(ra) && ra > 0 ? ra : undefined);
}
function defaultMessage(status, code) {
    if (status === 401)
        return "This app needs an API key or sign-in.";
    if (status === 403)
        return "You don't have access to this.";
    if (status === 429)
        return "Too many requests. Wait a moment and try again.";
    return code;
}
/** Parses a Server-Sent Events body into {event, data} pairs. */
export async function* sseEvents(body) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (value)
                buf += decoder.decode(value, { stream: true });
            let m;
            while ((m = /\r?\n\r?\n/.exec(buf))) {
                const block = buf.slice(0, m.index);
                buf = buf.slice(m.index + m[0].length);
                let event = "message";
                const data = [];
                for (const line of block.split(/\r?\n/)) {
                    if (line.startsWith("event:"))
                        event = line.slice(6).trim();
                    else if (line.startsWith("data:"))
                        data.push(line.slice(line.startsWith("data: ") ? 6 : 5));
                }
                if (data.length || event !== "message")
                    yield { event, data: data.join("\n") };
            }
            if (done)
                return;
        }
    }
    finally {
        reader.releaseLock();
    }
}
