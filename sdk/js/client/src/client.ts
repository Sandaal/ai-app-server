// AIAppClient calls one AI App Server app from a browser or Node 18+.

import { RealtimeConnection } from "./realtime.js";
import type { RealtimeOptions } from "./realtime.js";

export interface ClientOptions {
  /** App name, as in ai-app.yaml. */
  app: string;
  /** Server URL, e.g. https://ai.contoso.com. Default: the page's origin. */
  baseUrl?: string;
  /** An API key (aiapp key create). Avoid on public pages: anyone can read it. */
  apiKey?: string;
  /** A sign-in (OIDC) access token, or a function that returns a fresh one. */
  token?: string | (() => string | undefined | Promise<string | undefined>);
  /** Conversation id sent as X-Session-Id (chat memory). */
  sessionId?: string;
  /** fetch to use (default: globalThis.fetch). */
  fetch?: typeof fetch;
}

export interface Citation {
  n: number;
  source: string;
  page?: string | number | null;
  score?: number;
  /** Where the original opens at this page or second (media: in ai-app.yaml): pass it to source(). */
  link?: string;
  /** The time in a recording, as m:ss. */
  at?: string;
  [key: string]: unknown;
}

/** One event of a streamed answer. */
export type StreamEvent =
  | { type: "text"; text: string }
  /** A guardrail changed or withheld the answer: show this text instead. */
  | { type: "replace"; text: string }
  | { type: "end"; metadata: Record<string, unknown> };

export interface ChatResult {
  text: string;
  citations: Citation[];
  metadata: Record<string, unknown>;
  invocationId: string;
  traceId: string;
}

export interface RequestOptions {
  sessionId?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Query string parameters, e.g. {wait: 60}. */
  query?: Record<string, string | number | boolean>;
}

export interface Approval {
  id: string;
  app: string;
  job: string;
  key: string;
  title: string;
  details?: unknown;
  state: string;
  by?: string;
  comment?: string;
  created_at: string;
  expires_at: string;
}

/** An error answer from the server, with its code (invalid_api_key, rate_limited, blocked_by_guardrail...). */
export class AIAppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly invocationId: string;
  readonly guardrail?: string;
  readonly retryAfter?: number;
  constructor(status: number, code: string, message: string, invocationId = "", guardrail?: string, retryAfter?: number) {
    super(message || code || `HTTP ${status}`);
    this.name = "AIAppError";
    this.status = status;
    this.code = code;
    this.invocationId = invocationId;
    this.guardrail = guardrail;
    this.retryAfter = retryAfter;
  }
}

function defaultBase(): string {
  const loc = (globalThis as { location?: Location }).location;
  return loc && loc.origin && loc.origin !== "null" ? loc.origin : "http://127.0.0.1:8080";
}

export class AIAppClient {
  readonly app: string;
  readonly baseUrl: string;
  sessionId?: string;
  private apiKey?: string;
  private token?: ClientOptions["token"];
  private fetchImpl: typeof fetch;

  constructor(opts: ClientOptions) {
    if (!opts || !opts.app) throw new Error("AIAppClient needs an app name");
    this.app = opts.app;
    this.baseUrl = (opts.baseUrl || defaultBase()).replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.token = opts.token;
    this.sessionId = opts.sessionId;
    const f = opts.fetch || (globalThis.fetch as typeof fetch | undefined);
    if (!f) throw new Error("no fetch available; pass one in ClientOptions.fetch");
    this.fetchImpl = (input, init) => f(input, init); // keep `this` unbound for window.fetch
  }

  /** The app's URL for route (e.g. "/chat"). */
  url(route: string, query?: RequestOptions["query"]): string {
    const path = route.startsWith("/") ? route : "/" + route;
    let u = `${this.baseUrl}/apps/${encodeURIComponent(this.app)}${path}`;
    if (query) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) q.set(k, String(v));
      const s = q.toString();
      if (s) u += (u.includes("?") ? "&" : "?") + s;
    }
    return u;
  }

  /** Base URL for OpenAI SDKs: new OpenAI({baseURL: client.openAIBaseURL(), apiKey}). */
  openAIBaseURL(): string {
    return `${this.baseUrl}/apps/${encodeURIComponent(this.app)}/v1`;
  }

  private async authHeader(): Promise<string | undefined> {
    const t = typeof this.token === "function" ? await this.token() : this.token;
    if (t) return "Bearer " + t;
    if (this.apiKey) return "Bearer " + this.apiKey;
    return undefined;
  }

  /** Sends a request and returns the response, throwing AIAppError for 4xx/5xx. */
  async request(method: string, route: string, body?: BodyInit | null, opts: RequestOptions = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(opts.headers || {}) };
    const auth = await this.authHeader();
    if (auth) headers["Authorization"] = auth;
    const session = opts.sessionId ?? this.sessionId;
    if (session) headers["X-Session-Id"] = session;
    const resp = await this.fetchImpl(this.url(route, opts.query), { method, headers, body: body ?? undefined, signal: opts.signal });
    if (!resp.ok) throw await errorFrom(resp);
    return resp;
  }

  /**
   * Fetches the original of an indexed document from a citation's or a
   * search hit's link (/apps/APP/_sources/HASH#page=3 or #t=95), with the
   * client's key or token. Returns the file and where to open it:
   * show it with URL.createObjectURL(file) + fragment, so a PDF opens at
   * the page and an audio or video element starts at the second.
   */
  async source(link: string, opts: RequestOptions = {}): Promise<{ file: Blob; fragment: string; contentType: string }> {
    const [path, frag = ""] = link.split("#", 2);
    const prefix = `/apps/${encodeURIComponent(this.app)}/`;
    const at = path.indexOf(prefix);
    if (at < 0 || !path.slice(at + prefix.length).startsWith("_sources/")) throw new Error("not a source link of app " + this.app + ": " + link);
    const resp = await this.request("GET", "/" + path.slice(at + prefix.length), null, opts);
    return { file: await resp.blob(), fragment: frag ? "#" + frag : "", contentType: resp.headers.get("Content-Type") || "" };
  }

  /** POSTs JSON (or nothing) to a route and returns the parsed reply (text if it isn't JSON). */
  async call<T = unknown>(route: string, body?: unknown, opts: RequestOptions = {}): Promise<T> {
    const init = body === undefined ? null : JSON.stringify(body);
    const headers = { ...(opts.headers || {}) };
    if (init !== null) headers["Content-Type"] = "application/json";
    const resp = await this.request("POST", route, init, { ...opts, headers });
    return (await readBody(resp)) as T;
  }

  /**
   * A dry run of a route (ADR 0124), for apps with dry_run: in ai-app.yaml: it runs against a
   * copy of the app's data, and of the agents it calls, and nothing changes. The result is the
   * handler's reply and the plan: the values that would change and what would happen.
   */
  async dryRun<T = unknown>(route: string, body?: unknown, opts: RequestOptions = {}): Promise<DryRunResult<T>> {
    return this.call<DryRunResult<T>>(route, body, { ...opts, headers: { ...(opts.headers || {}), "X-AIApp-Dry-Run": "true" } });
  }

  /** GETs a route and returns the parsed reply. */
  async get<T = unknown>(route: string, opts: RequestOptions = {}): Promise<T> {
    return (await readBody(await this.request("GET", route, null, opts))) as T;
  }

  /**
   * Uploads a large file into the app's files (uploads: in ai-app.yaml), in
   * chunks that resume after a dropped connection: pass the same uploadId
   * (from onProgress or a failed call) to continue where it stopped.
   */
  async uploadFile(file: Blob, opts: { name?: string; contentType?: string; chunkSize?: number; uploadId?: string;
    onProgress?: (p: { uploadId: string; received: number; size: number }) => void; signal?: AbortSignal } = {}):
    Promise<{ name: string; size: number; sha256: string; job?: string }> {
    const size = file.size;
    const chunk = Math.min(opts.chunkSize ?? 8 << 20, 32 << 20);
    let id = opts.uploadId;
    let received = 0;
    if (id) {
      received = (await this.get<{ received: number }>(`/_uploads/${id}`, { signal: opts.signal })).received;
    } else {
      const name = opts.name ?? (file as File).name ?? "upload";
      const r = await this.call<{ id: string; received: number }>("/_uploads", { name, size, content_type: opts.contentType ?? file.type ?? "" }, { signal: opts.signal });
      id = r.id;
    }
    for (;;) {
      const end = Math.min(received + chunk, size);
      const resp = await this.request("PUT", `/_uploads/${id}`, file.slice(received, end), {
        headers: { "Upload-Offset": String(received), "Content-Type": "application/octet-stream" }, signal: opts.signal });
      const r = (await readBody(resp)) as { received: number; done?: boolean; file?: { name: string; size: number; sha256: string }; job?: string };
      received = r.received;
      opts.onProgress?.({ uploadId: id, received, size });
      if (r.done && r.file) return { ...r.file, job: r.job };
    }
  }

  /** POSTs JSON to a streaming route and yields its events. */
  async *stream(route: string, body: unknown, opts: RequestOptions = {}): AsyncGenerator<StreamEvent, void, undefined> {
    const resp = await this.request("POST", route, JSON.stringify(body), {
      ...opts, headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(opts.headers || {}) },
    });
    const id = resp.headers.get("X-Invocation-Id") || "";
    if (!resp.body) throw new AIAppError(502, "no_body", "the response has no body", id);
    for await (const ev of sseEvents(resp.body)) {
      switch (ev.event) {
        case "message":
          yield { type: "text", text: ev.data };
          break;
        case "replace":
          yield { type: "replace", text: ev.data };
          break;
        case "end": {
          let metadata: Record<string, unknown> = {};
          try { metadata = JSON.parse(ev.data || "{}"); } catch { /* keep empty */ }
          yield { type: "end", metadata };
          return;
        }
        case "error": {
          let code = "stream_error";
          try { code = JSON.parse(ev.data).error || code; } catch { /* keep default */ }
          throw new AIAppError(502, code, "the answer was cut off (" + code + ")", id);
        }
      }
    }
  }

  /**
   * Asks a chat route (knowledge-chat, customer-support, code-assistant...)
   * and resolves with the whole answer; onText sees the text as it grows.
   */
  async chat(message: string, opts: RequestOptions & { route?: string; onText?: (text: string) => void } = {}): Promise<ChatResult> {
    const route = opts.route || "/chat";
    const resp = await this.request("POST", route, JSON.stringify({ message }), {
      ...opts, headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(opts.headers || {}) },
    });
    const result: ChatResult = { text: "", citations: [], metadata: {}, invocationId: resp.headers.get("X-Invocation-Id") || "",
      traceId: resp.headers.get("X-Trace-Id") || "" };
    const ctype = resp.headers.get("Content-Type") || "";
    if (!ctype.includes("text/event-stream") || !resp.body) { // a non-streaming route
      const b = await readBody(resp);
      result.text = typeof b === "string" ? b : String((b as { answer?: unknown })?.answer ?? JSON.stringify(b));
      opts.onText?.(result.text);
      return result;
    }
    for await (const ev of sseEvents(resp.body)) {
      if (ev.event === "message") result.text += ev.data;
      else if (ev.event === "replace") result.text = ev.data;
      else if (ev.event === "end") {
        try { result.metadata = JSON.parse(ev.data || "{}"); } catch { /* keep empty */ }
        result.citations = Array.isArray(result.metadata.citations) ? (result.metadata.citations as Citation[]) : [];
        break;
      } else if (ev.event === "error") {
        let code = "stream_error";
        try { code = JSON.parse(ev.data).error || code; } catch { /* keep default */ }
        throw new AIAppError(502, code, "the answer was cut off (" + code + ")", result.invocationId);
      }
      opts.onText?.(result.text);
    }
    opts.onText?.(result.text);
    return result;
  }

  /** Uploads a file's bytes to a route (document-extraction, summarization, meeting-notes...). */
  async upload<T = unknown>(route: string, file: Blob | ArrayBuffer | Uint8Array,
    opts: RequestOptions & { filename?: string; contentType?: string } = {}): Promise<T> {
    const name = opts.filename || (typeof File !== "undefined" && file instanceof File ? file.name : "upload.bin");
    const type = opts.contentType || (typeof Blob !== "undefined" && file instanceof Blob && file.type) || "application/octet-stream";
    const body = file instanceof Uint8Array ? new Blob([file as BlobPart]) : (file as BodyInit);
    const resp = await this.request("POST", route, body, {
      ...opts, headers: { "Content-Type": type, "X-Filename": name, ...(opts.headers || {}) },
    });
    return (await readBody(resp)) as T;
  }

  /**
   * Opens a realtime connection (the app needs realtime: in ai-app.yaml):
   * one WebSocket, or WebRTC data channel, for many calls at once, that
   * resumes by itself after a network drop. Use its call() and stream().
   */
  async realtime(opts: RealtimeOptions = {}): Promise<RealtimeConnection> {
    return new RealtimeConnection({ url: this.url("/_realtime"), auth: () => this.authHeader(), fetch: this.fetchImpl }, opts).open();
  }

  /** Workflow approvals for people with the approver role. */
  readonly approvals = {
    pending: async (): Promise<{ approvals: Approval[]; you: string }> =>
      (await readBody(await this.request("GET", "/_approvals/pending"))) as { approvals: Approval[]; you: string },
    decide: async (id: string, approve: boolean, comment = ""): Promise<Approval> =>
      (await readBody(await this.request("POST", "/_approvals/decide", JSON.stringify({ id, approve, comment }),
        { headers: { "Content-Type": "application/json" } }))) as Approval,
  };

  /**
   * Saved generated pages, for apps with pages: in ai-app.yaml (ADR 0118). Shared pages are
   * seen by everyone who may call the app; update sends the version you read and fails with
   * a 409 AIAppError when someone saved in between (get the page again and retry). edit
   * changes blocks instead (ADR 0132), so people editing different blocks don't collide.
   */
  readonly pages = {
    list: async (): Promise<{ pages: PageSummary[]; may_edit: boolean }> =>
      (await readBody(await this.request("GET", "/_pages"))) as { pages: PageSummary[]; may_edit: boolean },
    get: async (id: string): Promise<SavedPage> =>
      (await readBody(await this.request("GET", "/_pages/" + encodeURIComponent(id), null, { headers: { Accept: "application/json" } }))) as SavedPage,
    create: async (p: { title?: string; page: Page; shared?: boolean }): Promise<{ page: SavedPage; dropped: string[] | null }> =>
      (await readBody(await this.request("POST", "/_pages", JSON.stringify(p), { headers: { "Content-Type": "application/json" } }))) as { page: SavedPage; dropped: string[] | null },
    update: async (id: string, p: { version: number; title?: string; page?: Page; shared?: boolean }): Promise<{ page: SavedPage; dropped: string[] | null }> =>
      (await readBody(await this.request("PUT", "/_pages/" + encodeURIComponent(id), JSON.stringify(p), { headers: { "Content-Type": "application/json" } }))) as { page: SavedPage; dropped: string[] | null },
    delete: async (id: string): Promise<void> => { await this.request("DELETE", "/_pages/" + encodeURIComponent(id)); },
    /**
     * Changes a page block by block, from the version you read. Each change lands unless it
     * touches a block (or the title) someone changed after that version: those come back in
     * conflicts, with the block as it is now. Resolves with the page either way; throws only
     * for other errors (403, 400).
     */
    edit: async (id: string, e: { version: number; ops: PageOp[] }): Promise<PageEditResult> => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const auth = await this.authHeader();
      if (auth) headers["Authorization"] = auth;
      const resp = await this.fetchImpl(this.url("/_pages/" + encodeURIComponent(id)), { method: "PATCH", headers, body: JSON.stringify(e) });
      if (resp.status === 409) {
        const b = (await resp.json()) as PageEditResult;
        return { ...b, applied: 0 };
      }
      if (!resp.ok) throw await errorFrom(resp);
      return (await resp.json()) as PageEditResult;
    },
    /** Says you have the page open, and which block you are changing; others see it in watch's onPresence. Repeat within 30 seconds. */
    here: async (id: string, at: { block?: string; editing?: boolean } = {}): Promise<{ here: PagePresence[] }> =>
      (await readBody(await this.request("POST", "/_pages/" + encodeURIComponent(id) + "/presence", JSON.stringify(at), { headers: { "Content-Type": "application/json" } }))) as { here: PagePresence[] },
    /** Says you have left the page. */
    leave: async (id: string): Promise<void> => { await this.request("DELETE", "/_pages/" + encodeURIComponent(id) + "/presence"); },
    /**
     * Calls onPage with each new version until the signal aborts; resolves when the page is
     * deleted. onHello says who you are and whether you may change the page; onPresence who is on it.
     */
    watch: async (id: string, onPage: (p: SavedPage) => void, opts: {
      signal?: AbortSignal;
      onHello?: (h: { you: string; may_edit: boolean }) => void;
      onPresence?: (here: PagePresence[]) => void;
    } = {}): Promise<void> => {
      for (;;) {
        const resp = await this.request("GET", "/_pages/" + encodeURIComponent(id) + "/events", null, { signal: opts.signal, headers: { Accept: "text/event-stream" } });
        if (!resp.body) return;
        for await (const ev of sseEvents(resp.body)) {
          if (ev.event === "deleted") return;
          if (ev.event === "page") onPage(JSON.parse(ev.data) as SavedPage);
          if (ev.event === "hello") opts.onHello?.(JSON.parse(ev.data));
          if (ev.event === "presence") opts.onPresence?.((JSON.parse(ev.data) as { here: PagePresence[] }).here || []);
        }
        if (opts.signal?.aborted) return;
      }
    },
  };

  /**
   * Promises, for apps with loops: in ai-app.yaml (ADR 0140). The team of a loop sees and works on it;
   * the person it was promised to sees where it stands; can says what the signed-in person may do.
   */
  readonly loops = {
    /** status: open, late, stuck, asked (a question waits for you), mine, closed, cancelled or all. */
    list: async (q: { status?: string; kind?: string; owner?: string; limit?: number } = {}): Promise<LoopList> =>
      (await readBody(await this.request("GET", "/_loops", null, { query: loopQuery(q) }))) as LoopList,
    get: async (id: string): Promise<Loop> => ((await readBody(await this.request("GET", "/_loops/" + encodeURIComponent(id)))) as { loop: Loop }).loop,
    open: async (l: { kind: string; key?: string; title?: string; about?: string; for?: string; to?: string; text?: string; at?: string; due?: string; tell?: string }): Promise<Loop> =>
      ((await readBody(await this.request("POST", "/_loops", JSON.stringify(l), { headers: { "Content-Type": "application/json" } }))) as { loop: Loop }).loop,
    /** Says something to the team, asks a role (to) or answers a message (re). */
    say: (id: string, text: string, o: { to?: string; re?: number } = {}) => this.loopDo(id, "say", { text, ...o }),
    next: (id: string, text: string, o: { at?: string; tell?: string } = {}) => this.loopDo(id, "next", { text, ...o }),
    /** Gives it to another role of its team. */
    hand: (id: string, to: string, text = "") => this.loopDo(id, "hand", { to, text }),
    /** Takes it yourself, for your role. */
    take: (id: string) => this.loopDo(id, "take", {}),
    /** Supplies a proof by hand, where by_hand: lets your role. */
    prove: (id: string, proof: string, ref: string, text = "") => this.loopDo(id, "prove", { proof, ref, text }),
    extend: (id: string, due: string, why: string) => this.loopDo(id, "extend", { due, why }),
    cancel: (id: string, why: string) => this.loopDo(id, "cancel", { why }),
    retract: (id: string, proof: string, why: string) => this.loopDo(id, "retract", { proof, why }),
    /** Calls onChange with the list now and whenever any loop changes, until the signal aborts. */
    watch: async (onChange: (l: LoopList) => void, o: { status?: string; kind?: string; owner?: string; limit?: number; signal?: AbortSignal } = {}): Promise<void> => {
      const { signal, ...q } = o;
      for (let rev = "", failed = 0; !signal?.aborted;) {
        try {
          const l = (await readBody(await this.request("GET", "/_loops", null, { signal, query: { ...loopQuery(q), ...(rev ? { since: rev, wait: "25" } : {}) } }))) as LoopList & { unchanged?: boolean };
          failed = 0;
          rev = l.rev;
          if (!l.unchanged) onChange(l);
        } catch (e) {
          if (signal?.aborted) return;
          if (e instanceof AIAppError && e.status >= 400 && e.status < 500) throw e;
          await new Promise((r) => setTimeout(r, Math.min(1000 * 2 ** failed++, 27000)));
        }
      }
    },
  };

  private async loopDo(id: string, verb: string, body: Record<string, unknown>): Promise<Loop> {
    return ((await readBody(await this.request("POST", "/_loops/" + encodeURIComponent(id) + "/" + verb, JSON.stringify(body), { headers: { "Content-Type": "application/json" } }))) as { loop: Loop }).loop;
  }

  /**
   * Corrections to answers, for apps with corrections: in ai-app.yaml (ADR 0119). Anyone signed
   * in proposes one and sees their own; approvers see all and approve, reject or retire them.
   * An approved correction joins later answers it is relevant to; nobody approves their own.
   */
  readonly corrections = {
    propose: async (c: { text: string; question?: string; answer?: string; invocationId?: string }): Promise<Correction> =>
      (await readBody(await this.request("POST", "/_corrections", JSON.stringify({ text: c.text, question: c.question, answer: c.answer,
        invocation_id: c.invocationId }), { headers: { "Content-Type": "application/json" } }))) as Correction,
    list: async (status = ""): Promise<{ corrections: Correction[]; may_decide: boolean }> =>
      (await readBody(await this.request("GET", "/_corrections", null, { query: status ? { status } : undefined }))) as { corrections: Correction[]; may_decide: boolean },
    get: async (id: string): Promise<Correction> => (await readBody(await this.request("GET", "/_corrections/" + encodeURIComponent(id)))) as Correction,
    approve: (id: string, note = "") => this.decideCorrection(id, "approve", note),
    reject: (id: string, note = "") => this.decideCorrection(id, "reject", note),
    /** Takes an approved correction out of every later answer. */
    retire: (id: string, note = "") => this.decideCorrection(id, "retire", note),
  };

  private async decideCorrection(id: string, verb: string, note: string): Promise<Correction> {
    return (await readBody(await this.request("POST", "/_corrections/" + encodeURIComponent(id) + "/" + verb, JSON.stringify({ note }), { headers: { "Content-Type": "application/json" } }))) as Correction;
  }

  /**
   * Content provenance (ADR 0122): apps with provenance: mark what they send. verify asks the
   * server whether content was made here: by the signed record sent with it (the
   * X-AIApp-Provenance header, as record), the record kept for its hash, or an embedded C2PA
   * manifest. Pass the bytes exactly as they arrived.
   */
  readonly provenance = {
    verify: async (content: Blob | ArrayBuffer | Uint8Array | string, o: { contentType?: string; record?: string } = {}): Promise<ProvenanceCheck> => {
      const headers: Record<string, string> = { "Content-Type": o.contentType || (content instanceof Blob && content.type) || "application/octet-stream" };
      if (o.record) headers["X-AIApp-Provenance"] = o.record;
      const resp = await this.fetchImpl(this.baseUrl + "/provenance/verify", { method: "POST", headers, body: content as BodyInit });
      if (!resp.ok) throw await errorFrom(resp);
      return (await resp.json()) as ProvenanceCheck;
    },
    /** The certificate marks are signed with. */
    signer: async (): Promise<Record<string, any>> => {
      const resp = await this.fetchImpl(this.baseUrl + "/.well-known/aiapp-provenance", { method: "GET" });
      if (!resp.ok) throw await errorFrom(resp);
      return (await resp.json()) as Record<string, any>;
    },
  };

  /** Concern reporting, for apps with feedback: in ai-app.yaml (ISO/IEC 42001 A.8.3). */
  readonly concerns = {
    /** The categories a form should offer. */
    categories: async (): Promise<{ categories: string[]; max_message: number }> =>
      (await readBody(await this.request("GET", "/_concerns"))) as { categories: string[]; max_message: number },
    /** Reports what went wrong; invocationId links it to the answer (X-Invocation-Id). */
    report: async (concern: { category?: string; message: string; invocationId?: string; contact?: string }): Promise<{ id: string; message: string }> =>
      (await readBody(await this.request("POST", "/_concerns", JSON.stringify({ category: concern.category, message: concern.message,
        invocation_id: concern.invocationId, contact: concern.contact }), { headers: { "Content-Type": "application/json" } }))) as { id: string; message: string },
  };
}

/** What a dry run would do (ADR 0124). Nothing in it happened. */
export interface DryRunResult<T = unknown> {
  dry_run: true; invocation_id: string; status: number; response: T;
  plan: {
    app: string; route: string; by?: string; started: string; apps: string[]; needs_approval: boolean; files: string[];
    changes: Array<{ store: "kv" | "table"; app: string; table?: string; id?: string; namespace?: string; key?: string; op: "create" | "update" | "delete"; before?: unknown; after?: unknown }>;
    actions: Array<{ kind: string; app: string; what: string; detail?: Record<string, unknown>; done: boolean }>;
  };
}

/** A generated page (ADR 0118). Show it with renderPage() or <aiapp-view>. */
export interface Page { title?: string; blocks: Array<{ type: string; [k: string]: unknown }> }

const loopQuery = (q: { status?: string; kind?: string; owner?: string; limit?: number }): Record<string, string> =>
  Object.fromEntries(Object.entries(q).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));

/** One line of a loop's history; the conversation is the ones with what: "said". */
export interface LoopEntry { id: number; at: string; by: string; role?: string; what: string; to?: string; re?: number; text?: string }
/**
 * A promise (ADR 0140). The person it was promised to gets the short version: id, kind, title,
 * status, holder (the role that has it now), told, due, late, opened and ended.
 */
export interface Loop { id: string; kind: string; key?: string; title: string; about?: string; for?: string; data?: unknown; status: "open" | "closed" | "cancelled";
  owner?: { role: string; person?: string }; holder?: string; due: string; first_due?: string; next?: { text: string; at?: string }; told?: string;
  needs?: string[]; missing?: string[]; proof?: { proof: string; ref: string; note?: string; by: string; at: string; by_hand?: boolean; untrusted?: string[] }[];
  late?: boolean; stuck?: boolean; opened: string; ended?: string; why?: string; log?: LoopEntry[]; asks?: LoopEntry[]; asked?: boolean; mine?: boolean; can?: string[]; team?: string[] }
/** Loops, how many are open, late, stuck, asked and mine, and a mark that changes when any of them does. */
export interface LoopList { loops: Loop[]; counts: Record<string, number>; rev: string }

/** A correction to an answer and what became of it (ADR 0119). */
/** What POST /provenance/verify found (ADR 0122). made_here: the server signed a record for these exact bytes, their C2PA manifest is its own and intact, or (a picture) it carries the server's watermark (ADR 0138): made here, changed since. */
export interface ProvenanceCheck {
  sha256: string; made_here: boolean; from?: "token" | "kept"; token_problem?: string;
  record?: { app: string; route?: string; invocation_id?: string; time: string; content_type?: string; sha256: string; size: number; c2pa?: boolean; watermark?: boolean; ai_generated: boolean; generator: string; key: string };
  c2pa?: { found: boolean; state?: string; trusted?: boolean; codes?: string[]; title?: string; generator?: string; signer?: string; issuer?: string; ai_generated?: boolean; app?: string; invocation_id?: string; error?: string };
  /** Looked for in a picture when no record or intact manifest showed it was made here. score: about normal(0, 1) without the watermark; above 5, found. */
  watermark?: { score: number; found: boolean; error?: string };
}
export interface Correction { id: string; text: string; question?: string; answer?: string; invocation_id?: string; by: string;
  status: "proposed" | "approved" | "rejected" | "retired"; created: string; decided_by?: string; decided?: string; note?: string;
  uses: number; used_in?: string[]; last_used?: string }

export interface PageSummary { id: string; title: string; version: number; shared: boolean; owner: string; updated: string; updated_by: string; blocks: number }

export interface SavedPage { id: string; title: string; page: Page; version: number; shared: boolean; owner: string; created: string; updated: string; updated_by: string }
/** One change to a saved page (ADR 0132). Blocks are named by their id. */
export type PageOp =
  | { op: "set"; id: string; block: Page["blocks"][number] }
  | { op: "insert"; after?: string; block: Page["blocks"][number] }
  | { op: "remove"; id: string }
  | { op: "move"; id: string; after?: string }
  | { op: "title"; text: string };
/** What an edit did: the page now, how many changes landed, and the ones that didn't. */
export interface PageEditResult {
  page: SavedPage;
  applied: number;
  conflicts: Array<{ op: number; id?: string; reason: string; block?: Page["blocks"][number] }>;
  dropped?: string[] | null;
}
/** Someone with a page open, and the block they are changing. */
export interface PagePresence { who: string; name?: string; block?: string; editing?: boolean; at: string }

async function readBody(resp: Response): Promise<unknown> {
  const text = await resp.text();
  if ((resp.headers.get("Content-Type") || "").includes("json") || /^[[{]/.test(text.trim())) {
    try { return JSON.parse(text); } catch { /* not JSON after all */ }
  }
  return text;
}

async function errorFrom(resp: Response): Promise<AIAppError> {
  let code = "http_" + resp.status, message = "", guardrail: string | undefined;
  try {
    const b = await resp.json();
    const e = b.error;
    if (e && typeof e === "object") { code = e.type || code; message = e.message || ""; } // OpenAI shape
    else { code = e || code; message = b.message || ""; guardrail = b.guardrail; }
  } catch { /* not JSON */ }
  const ra = Number(resp.headers.get("Retry-After"));
  return new AIAppError(resp.status, code, message || defaultMessage(resp.status, code), resp.headers.get("X-Invocation-Id") || "",
    guardrail, Number.isFinite(ra) && ra > 0 ? ra : undefined);
}

function defaultMessage(status: number, code: string): string {
  if (status === 401) return "This app needs an API key or sign-in.";
  if (status === 403) return "You don't have access to this.";
  if (status === 429) return "Too many requests. Wait a moment and try again.";
  return code;
}

/** Parses a Server-Sent Events body into {event, data} pairs. */
export async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buf += decoder.decode(value, { stream: true });
      let m: RegExpExecArray | null;
      while ((m = /\r?\n\r?\n/.exec(buf))) {
        const block = buf.slice(0, m.index);
        buf = buf.slice(m.index + m[0].length);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(line.startsWith("data: ") ? 6 : 5));
        }
        if (data.length || event !== "message") yield { event, data: data.join("\n") };
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}
