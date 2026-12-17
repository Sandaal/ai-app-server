import { Event } from "./request.js";
export type Message = {
    role: string;
    content?: string;
    tool_call_id?: string;
    tool_calls?: ToolCall[];
    images?: ImageInput[];
};
export type ToolCall = {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
};
export type ImageInput = Buffer | Uint8Array | {
    data: Buffer | Uint8Array;
    mimeType?: string;
};
/** A provider call failed after the core's retries and fallback. */
export declare class ModelError extends Error {
    code: string;
    retryable: boolean;
    constructor(code: string, message: string, retryable?: boolean);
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
/** A tool the model may call: a function plus its description and JSON Schema parameters. */
export interface Tool {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
    fn: (args: any) => unknown;
}
/** Declares a tool: `app.tool({ name, description, parameters }, fn)`. */
export declare function tool(spec: {
    name: string;
    description: string;
    parameters?: Record<string, unknown>;
}, fn: (args: any) => unknown): Tool;
export interface AgentResult {
    text: string;
    steps: {
        tool: string;
        arguments: unknown;
        result: string | null;
        error: string | null;
    }[];
    messages: Message[];
}
/** A logical model from the manifest's `models:` section. */
export declare class Model {
    readonly name: string;
    constructor(name: string);
    /** Yields the answer as it streams. */
    stream(user?: string, o?: ChatOptions): AsyncGenerator<string>;
    /** Returns the whole answer as one string. */
    complete(user?: string, o?: ChatOptions): Promise<string>;
    /** Asks for JSON matching schema (a JSON Schema object) and returns it parsed. */
    json<T = any>(user: string | undefined, o: ChatOptions & {
        schema: Record<string, unknown>;
        name?: string;
    }): Promise<T>;
    /** One model turn with tools offered: { text, calls }. */
    turn(messages: Message[], o?: {
        tools?: {
            name: string;
            description?: string;
            parameters?: unknown;
        }[];
        system?: string;
        temperature?: number;
        effort?: Effort;
    }): Promise<{
        text: string;
        calls: ToolCall[];
    }>;
    /**
     * Lets the model use tools until it can answer. With mcp (default true),
     * the app's MCP servers' tools are offered too. A failing tool is reported
     * to the model as an error rather than thrown.
     */
    run(user: string | undefined, o?: {
        tools?: Tool[];
        mcp?: boolean;
        system?: string;
        history?: Message[];
        maxSteps?: number;
        temperature?: number;
        effort?: Effort;
    }): Promise<AgentResult>;
    /** Embeds texts with this (embedding) model. */
    embed(inputs: string[]): Promise<number[][]>;
    /** Turns a recording into text with this (speech-to-text) model. */
    transcribe(audio: Buffer, o?: {
        filename?: string;
        language?: string;
        prompt?: string;
    }): Promise<{
        text: string;
        language: string;
        durationSeconds: number;
    }>;
}
/** The app's private key-value store and data structures (values are Buffers; strings are UTF-8). */
export declare class KV {
    get(key: string, o?: {
        namespace?: string;
    }): Promise<Buffer | null>;
    /** Stores value; ttl (seconds) > 0 makes it expire. */
    put(key: string, value: Buffer | string, o?: {
        namespace?: string;
        ttl?: number;
    }): Promise<void>;
    delete(key: string, o?: {
        namespace?: string;
    }): Promise<void>;
    private op;
    /** Compare-and-set: write value only if the current value equals expected (null: only if absent). value null deletes. */
    cas(key: string, expected: Buffer | string | null, value: Buffer | string | null, o?: {
        namespace?: string;
        ttl?: number;
    }): Promise<boolean>;
    incr(key: string, by?: number, o?: {
        namespace?: string;
    }): Promise<number>;
    expire(key: string, ttl: number, o?: {
        namespace?: string;
    }): Promise<boolean>;
    hset(key: string, fields: Record<string, Buffer | string>, o?: {
        namespace?: string;
    }): Promise<number>;
    hget(key: string, field: string, o?: {
        namespace?: string;
    }): Promise<Buffer | null>;
    hgetall(key: string, o?: {
        namespace?: string;
    }): Promise<Record<string, Buffer>>;
    rpush(key: string, values: (Buffer | string)[], o?: {
        namespace?: string;
    }): Promise<number>;
    lpush(key: string, values: (Buffer | string)[], o?: {
        namespace?: string;
    }): Promise<number>;
    lrange(key: string, start?: number, stop?: number, o?: {
        namespace?: string;
    }): Promise<Buffer[]>;
    sadd(key: string, members: string[], o?: {
        namespace?: string;
    }): Promise<number>;
    smembers(key: string, o?: {
        namespace?: string;
    }): Promise<string[]>;
}
/** Conversation memory: the last messages of each session. */
export declare class Memory {
    private kv;
    static readonly namespace = "memory";
    static readonly maxMessages = 40;
    static readonly ttl: number;
    constructor(kv: KV);
    history(sessionId: string, last?: number): Promise<Message[]>;
    append(sessionId: string, user: string, assistant: string): Promise<void>;
    clear(sessionId: string): Promise<void>;
}
export interface Hit {
    id: string;
    score: number;
    text: string;
    metadata: Record<string, string>;
    similarity: number;
    keyword: number;
}
/** The app's private vector collections; ingested documents are in "sources". */
export declare class Vectors {
    /** Best matches first. mode: "vector" (meaning), "keyword" (BM25) or "hybrid". */
    search(collection: string, query: string | number[], o?: {
        k?: number;
        filter?: Record<string, string>;
        mode?: "vector" | "keyword" | "hybrid";
    }): Promise<Hit[]>;
    /** records: { id, text, vector?, metadata? }. Missing vectors are embedded. */
    upsert(collection: string, records: {
        id: string;
        text?: string;
        vector?: number[];
        metadata?: Record<string, unknown>;
    }[]): Promise<number>;
    /**
     * Removes records and returns how many. Give exactly one of: ids (missing
     * ids are ignored), filter (every record whose metadata matches, e.g.
     * { source: path } for all chunks of one ingested document), or all: true
     * to empty the collection.
     */
    delete(collection: string, o: {
        ids?: string[];
        filter?: Record<string, string>;
        all?: boolean;
    }): Promise<number>;
}
export interface FileInfo {
    name: string;
    size: number;
    contentType: string;
    metadata: Record<string, string>;
    sha256: string;
    createdMs: number;
    updatedMs: number;
    store: string;
}
export interface TableDoc {
    id: string;
    version: number;
    data: Record<string, unknown>;
    updatedMs: number;
}
export type TableOp = {
    op: "put" | "delete";
    table: string;
    id: string;
    data?: Record<string, unknown>;
    ifVersion?: number;
};
/** A write's ifVersion didn't match: someone changed (or created) the document first. */
export declare class TableConflict extends Error {
    constructor(message: string);
}
/** A table of JSON documents: app.table("claims"). Declare indexes under tables: in ai-app.yaml. A version conflict throws TableConflict. */
export declare class Table {
    readonly name: string;
    constructor(name: string);
    put(id: string, data: Record<string, unknown>, o?: {
        ifVersion?: number;
    }): Promise<TableDoc>;
    create(id: string, data: Record<string, unknown>): Promise<TableDoc>;
    get(id: string): Promise<TableDoc | null>;
    delete(id: string, o?: {
        ifVersion?: number;
    }): Promise<boolean>;
    find(where?: Record<string, unknown>, o?: {
        orderBy?: string;
        desc?: boolean;
        limit?: number;
        after?: string;
        range?: Record<string, unknown>;
    }): Promise<{
        docs: TableDoc[];
        next: string | null;
    }>;
}
/** Signed GET links to the app's own routes (for <a> and <img>); they act as the caller who created them. */
export declare class Links {
    url(path: string, o?: {
        query?: Record<string, string>;
        expires?: number;
    }): Promise<string>;
}
/** The app's own events in the server's audit log; the server adds who, the tenant and the time. */
export declare class Audit {
    /** action like "claim.approve"; outcome is success (default), failure or denied. */
    record(action: string, o?: {
        target?: string;
        outcome?: "success" | "failure" | "denied";
        details?: Record<string, string>;
    }): Promise<void>;
}
/** Text from scanned PDFs and images, with the app's ocr: engine. Boxes are [x0, y0, x1, y1] as fractions of the page. */
export declare class OCR {
    read(data: Uint8Array, o?: {
        contentType?: string;
    }): Promise<{
        engine: string;
        text: string;
        pages: {
            page: number;
            width: number;
            height: number;
            unit: string;
            lines: {
                text: string;
                box: number[];
                confidence: number;
            }[];
            words: {
                text: string;
                box: number[];
                confidence: number;
            }[];
        }[];
    }>;
}
/** The app's files (up to 25 MB each), in the caller's tenant's space. Names are relative paths. */
export declare class Files {
    put(name: string, data: Uint8Array | string, o?: {
        contentType?: string;
        metadata?: Record<string, string>;
    }): Promise<FileInfo>;
    get(name: string): Promise<Buffer | null>;
    info(name: string): Promise<FileInfo | null>;
    delete(name: string): Promise<boolean>;
    list(prefix?: string, o?: {
        limit?: number;
    }): Promise<FileInfo[]>;
    /** A download link anyone holding it can use until it expires (seconds; at most 7 days). */
    url(name: string, o?: {
        expires?: number;
    }): Promise<string>;
}
export interface Job {
    id: string;
    name: string;
    state: string;
    attempts: number;
    maxAttempts: number;
    lastError: string;
    result: unknown;
    queue: string;
    priority: number;
}
/** Durable background jobs declared under `jobs:`. */
export declare class Jobs {
    /**
     * Queues a job. With key, an unfinished job with the same key is returned
     * instead of a duplicate. priority (0-9, higher first) overrides the
     * priority of the job's queue for this one job.
     */
    enqueue(name: string, payload?: unknown, o?: {
        delay?: number;
        key?: string;
        priority?: number;
    }): Promise<Job>;
    get(id: string): Promise<Job>;
}
export interface EventBatch {
    records: Event[];
    nextOffset: number;
    partition: number;
    assigned: number[];
}
/** Event topics: publish, and read with consumer groups. */
export declare class Events {
    publish(topic: string, value: unknown, o?: {
        key?: string;
        headers?: Record<string, string>;
    }): Promise<number>;
    publishMany(topic: string, values: unknown[], o?: {
        key?: string;
        headers?: Record<string, string>;
    }): Promise<number>;
    /** Records after consumer's committed position; call ack(batch, consumer) once handled. */
    fetch(topic: string, consumer: string, o?: {
        member?: string;
        limit?: number;
        wait?: number;
    }): Promise<EventBatch>;
    ack(b: EventBatch, consumer: string): Promise<void>;
}
/** Read-only SQL over the databases under `insights:`. */
export declare class SQL {
    query(database: string, query: string): Promise<{
        columns: string[];
        rows: unknown[][];
        truncated: boolean;
    }>;
}
/** Finished spans of one invocation, sent to the core in batches. */
export declare class SpanBuffer {
    readonly invocation: string;
    spans: object[];
    closed: boolean;
    constructor(invocation: string);
    add(rec: object): void;
    flush(): Promise<void>;
}
/** A step in the request's trace; see app.span(). */
export declare class Span {
    readonly name: string;
    readonly attrs: Record<string, unknown>;
    error: string;
    traceId: string;
    spanId: string;
    parentId: string;
    private start;
    constructor(name: string, attrs?: Record<string, unknown>);
    set(key: string, value: unknown): this;
    fail(message: string): this;
    get traceparent(): string;
    /** Runs fn inside the span: calls made in it (models, storage, tools) become its children. */
    run<T>(fn: (span: Span) => T | Promise<T>): Promise<T>;
}
/** The server refused a call to another agent; `code` says why (not_granted, not_allowed, loop, ...). */
export declare class AgentCallRefused extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
/** The call is above the skill's limit: it runs once a person approves it; `callId` is for `app.agents.result`. */
export declare class ApprovalPending extends AgentCallRefused {
    readonly callId: string;
    constructor(callId: string, message: string);
}
/** A call that was above a limit, as `app.agents.result` returns it. */
export type MeshCallResult = {
    state: string;
    result: unknown;
    isError: boolean;
    decidedBy: string;
    comment: string;
    agent: string;
    skill: string;
};
/** The other agent's skill ran and reported a failure (or a guardrail blocked it). */
export declare class AgentSkillError extends Error {
    constructor(message: string);
}
/** A skill of another agent this agent may call. */
export type MeshSkill = {
    agent: string;
    skill: string;
    department: string;
    description: string;
    parameters: Record<string, unknown>;
};
/**
 * Calls to other agents in the agent mesh (`mesh:` in ai-app.yaml). The server
 * checks both sides on every call: this agent's `can_call` and the skill's
 * `callers`. The other agent sees the caller as `agent:NAME`.
 */
export declare class Agents {
    /** Skills of other agents this agent may call. */
    list(): Promise<MeshSkill[]>;
    /** Runs another agent's skill; returns its result (parsed JSON, or text). */
    call(agent: string, skill: string, args?: Record<string, unknown>): Promise<unknown>;
    /** A call that was above a limit: its state (waiting, done, rejected, ...) and its result once it ran. */
    result(callId: string): Promise<MeshCallResult>;
    /** Sends a message to another agent's route skill (default "ask") and returns its answer as text. */
    ask(agent: string, message: string, skill?: string): Promise<string>;
    /** The skills this agent may call, as tools for `app.models.NAME.run`; names are AGENT__SKILL. */
    tools(): Promise<Tool[]>;
    /**
     * Publishes to a mesh topic: `AGENT.TOPIC`, or `TOPIC` for one of this
     * agent's own (`mesh.topics`). The owner decides who may publish and
     * subscribe; subscribers see this agent as `req.event.publisher`.
     */
    publish(topic: string, value: unknown, o?: {
        key?: string;
        headers?: Record<string, string>;
    }): Promise<number>;
}
export declare class App {
    readonly models: Record<string, Model>;
    readonly kv: KV;
    readonly memory: Memory;
    readonly vectors: Vectors;
    readonly files: Files;
    readonly ocr: OCR;
    readonly audit: Audit;
    readonly links: Links;
    table(name: string): Table;
    /** PII and policies.documents patterns blacked out in a scan or image (needs ocr:). Excepted roles get the original. */
    redact(document: Uint8Array): Promise<{
        document: Buffer;
        contentType: string;
        unredacted: boolean;
        regions: {
            page: number;
            box: number[];
            label: string;
        }[];
    }>;
    /** Fields from a document, each grounded where its evidence was found (boxes with the app's ocr:). Missing values are null. */
    extract(o: {
        document?: Uint8Array;
        text?: string;
        schema: object;
        filename?: string;
        instructions?: string;
        model?: string;
    }): Promise<{
        data: Record<string, unknown>;
        fields: Record<string, {
            page: number | null;
            box: number[] | null;
            confidence: number | null;
            quote: string;
            grounded: boolean;
        }>;
        pages: number;
        truncated: boolean;
        reader: string;
    }>;
    readonly tables: {
        transaction: (ops: TableOp[]) => Promise<TableDoc[]>;
    };
    readonly jobs: Jobs;
    readonly events: Events;
    readonly sql: SQL;
    readonly agents: Agents;
    /** Declares a tool for app.models.X.run: `app.tool({ name, description, parameters }, fn)`. */
    tool: typeof tool;
    /** Runs fn as a step of the request's trace: `await app.span("rerank", { k: 8 }, async (s) => ...)`. */
    span<T>(name: string, attrs: Record<string, unknown>, fn: (span: Span) => T | Promise<T>): Promise<T>;
    /** `{ traceparent }` for the current request or span, to send to services you call. */
    traceHeaders(): Record<string, string>;
    /** The app's parsed ai-app.yaml, as the core loaded it. */
    get manifest(): Record<string, any>;
    /**
     * Marks this request's work as influenced by untrusted input (an email from
     * outside, a web page, a customer's file); returns all the reasons so far.
     * The mark follows calls to other agents, jobs and events; sensitive skills
     * then wait for a person.
     */
    untrusted(reason: string): Promise<string[]>;
    /** Why this request's work is untrusted ([] when it is trusted). */
    taint(): Promise<string[]>;
    /** The app's MCP tools: [{ name, description, parameters }]. */
    mcpTools(): Promise<{
        name: string;
        description: string;
        parameters: unknown;
    }[]>;
    /** Runs one MCP tool through the core: [text, isError]. */
    callMcpTool(name: string, args: Record<string, unknown>): Promise<[string, boolean]>;
}
export declare const app: App;
/** Adds JSON metadata to the current response's end event (e.g. citations). */
export declare function setMetadata(key: string, value: unknown): void;
