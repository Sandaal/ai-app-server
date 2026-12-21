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
    /** code "interrupted": the text that came before the answer broke; pass it as `resume` for the rest. */
    partial: string;
    constructor(code: string, message: string, retryable?: boolean, partial?: string);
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
    xml?: {
        root?: string;
        required?: string[];
    } | true;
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
    /**
     * Sends many requests at once, answered within a day at the provider's batch price.
     * A request is a string (the user message) or `{ id?, user?, messages?, system?, temperature?, maxTokens?, effort? }`;
     * `o` gives the defaults. Returns at once (status "queued"); `then` names a job in ai-app.yaml that
     * runs when the batch ends, with payload `{ batch: ID }`. Read results with `app.batches.get(ID)`.
     * If the model's provider has no batch API, the server runs the requests itself at the normal price.
     */
    batch(requests: (string | BatchRequest)[], o?: {
        then?: string;
        system?: string;
        temperature?: number;
        maxTokens?: number;
        effort?: Effort;
        style?: boolean;
    }): Promise<Batch>;
    /** Asks for JSON matching schema (a JSON Schema object) and returns it parsed. */
    json<T = any>(user: string | undefined, o: ChatOptions & {
        schema: Record<string, unknown>;
        name?: string;
    }): Promise<T>;
    /**
     * Asks for a page (ADR 0118): charts, tables, forms and text from a fixed set of safe components,
     * built from data (any JSON). The core gives the model the components and the app's routes and
     * returns the page cleaned of anything unsafe. Return it with uiPage().
     */
    ui(user: string | undefined, o?: ChatOptions & {
        data?: unknown;
    }): Promise<Record<string, any>>;
    /**
     * Asks the same question n times (2 to 8) and answers with one of the answers: the one most agree on
     * (pick "vote"; voteOn is a regular expression whose first group is what counts), or the one the judge
     * model chooses against criteria (pick "judge"). maxTotalTokens caps all attempts together.
     */
    bestOf(user: string | undefined, o?: ChatOptions & {
        n?: number;
        pick?: "vote" | "judge";
        voteOn?: string;
        criteria?: string;
        judge?: string;
        maxTotalTokens?: number;
        schema?: Record<string, unknown>;
    }): Promise<BestOf>;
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
/** One memory (ADR 0107). `untrusted` lists why the work that wrote it was influenced by untrusted input. */
export interface MemoryItem {
    id: string;
    kind: "episode" | "fact" | "procedure";
    text: string;
    key: string;
    subject: string;
    untrusted: string[];
    route: string;
    invocationId: string;
    /** Milliseconds since 1970; expires is 0 when kept until deleted. */
    created: number;
    updated: number;
    expires: number;
    previous: string;
    score: number;
}
/**
 * Conversation memory (the last messages of each session) and, with `memory:` in ai-app.yaml,
 * long-term memory kept by the server (ADR 0107): episodes, facts and procedures. Episodes and
 * facts belong to the caller of the request being handled (or the subject you pass); the server
 * records each item's source and marks it when the work was influenced by untrusted input.
 */
export declare class Memory {
    private kv;
    static readonly namespace = "memory";
    static readonly maxMessages = 40;
    static readonly ttl: number;
    constructor(kv: KV);
    history(sessionId: string, last?: number): Promise<Message[]>;
    append(sessionId: string, user: string, assistant: string): Promise<void>;
    clear(sessionId: string): Promise<void>;
    /** Keep an episode (default), a fact or a procedure. A fact or procedure with an earlier one's key replaces it. */
    remember(text: string, o?: {
        kind?: "episode" | "fact" | "procedure";
        key?: string;
        subject?: string;
    }): Promise<MemoryItem>;
    /** The items that best match query (the most recent without one). Add "procedure" to kinds for the app's procedures. */
    recall(query?: string, o?: {
        kinds?: string[];
        limit?: number;
        subject?: string;
    }): Promise<MemoryItem[]>;
    /** Delete one item by id, or with all everything of the person (of one kind). Returns how many were deleted. */
    forget(id?: string, o?: {
        all?: boolean;
        kind?: string;
        subject?: string;
    }): Promise<number>;
}
/** The skill has no approved version that passes its tests (or no such skill): solve the task another way. */
export declare class SkillNotReady extends Error {
    constructor(message: string);
}
/** A tool call of the skill failed; the run stopped there. */
export declare class SkillStepFailed extends Error {
    skill: string;
    step: number;
    tool: string;
    error: string;
    constructor(skill: string, step: number, tool: string, error: string);
}
/** A version of a skill, made from a run (app.skills.propose). */
export interface SkillProposal {
    name: string;
    version: number;
    /** proposed until a person approves it */
    state: string;
    testsPassed: boolean;
    warnings: string[];
    /** values kept as they were in the run */
    fixed: string[];
    /** { tool, arguments } with {{placeholders}} */
    steps: {
        tool: string;
        arguments: unknown;
    }[];
    answer: string;
    /** an earlier version already does this */
    unchanged: boolean;
    untrusted: string[];
}
/** The skill a model chose for a request (app.skills.choose): `name` is "" when none fits. */
export interface SkillChoice {
    name: string;
    inputs: Record<string, unknown>;
    reason: string;
    version: number;
}
/**
 * Skills learned from solved work (`learned_skills:` in ai-app.yaml, ADR 0108). After a model
 * solved a task with tools, `propose` offers the run as a skill; a person approves a version
 * (Admin, or `aiapp skills approve`); then `run` makes the same tool calls for other inputs,
 * without a model.
 */
export declare class Skills {
    /** Offer a run that worked as a new version of skill `name`; `inputs` are the values it was for. Nothing runs until a person approves it. */
    propose(name: string, result: AgentResult, o: {
        inputs: Record<string, unknown>;
        description?: string;
        task?: string;
    }): Promise<SkillProposal>;
    /**
     * Have a model choose the skill that does what a free-form `request` asks, among the skills ready
     * to run (or only `skills`), and take its inputs from the request. `name` is "" when no skill fits
     * or the request lacks an input; nothing runs here (ADR 0135).
     */
    choose(request: string, o?: {
        skills?: string[];
        model?: string;
    }): Promise<SkillChoice>;
    /** Choose a skill for `request` and run it: its answer, or null when no skill fits, so the app can ask a model instead. */
    handle(request: string, o?: {
        tools?: Tool[];
        mcp?: boolean;
        skills?: string[];
        model?: string;
    }): Promise<AgentResult | null>;
    /**
     * Run the approved version of skill `name` for `inputs`: its tool calls, one by one (your tools,
     * or with mcp the app's MCP tools), then its answer. Throws SkillNotReady when no approved
     * version passes its tests, and SkillStepFailed when a call fails.
     */
    run(name: string, inputs?: Record<string, unknown>, o?: {
        tools?: Tool[];
        mcp?: boolean;
    }): Promise<AgentResult>;
}
export interface Hit {
    id: string;
    score: number;
    text: string;
    metadata: Record<string, string>;
    similarity: number;
    keyword: number;
    /** The re-ranking model's score (then also the score); 0 when not re-ranked. */
    rerank: number;
    /** True when a re-ranking model chose these hits. */
    reranked: boolean;
}
/** The app's private vector collections; ingested documents are in "sources". */
export declare class Vectors {
    /**
     * Best matches first. mode: "vector" (meaning), "keyword" (BM25) or "hybrid".
     * Re-ranking reads the question with each of the best `candidates` results
     * and keeps the best k. By default the app's `search: rerank:` applies;
     * `rerank: true` requires it, `rerank: "model"` names one of the app's
     * re-ranking models, and `rerank: false` turns it off. Needs a text query.
     */
    search(collection: string, query: string | number[], o?: {
        k?: number;
        filter?: Record<string, string>;
        mode?: "vector" | "keyword" | "hybrid";
        rerank?: string | boolean;
        candidates?: number;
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
    match: {
        id: string;
        score: number;
        fields: Record<string, number>;
        record?: Record<string, unknown>;
    } | null;
    changes: {
        field: string;
        from: unknown;
        to: unknown;
    }[];
    problems: {
        field: string;
        value?: unknown;
        problem: string;
    }[];
    lookups: {
        field: string;
        table: string;
        id?: string;
        score: number;
        status: string;
    }[];
    review: string | null;
    reasons: string[];
    dryRun: boolean;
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
    /**
     * Cleans a record into this table (tables: NAME: clean: in ai-app.yaml): normalizes its fields,
     * completes them from lookups, and stores it, unless it is already there or a person must decide.
     * dryRun: say what would happen, write nothing.
     */
    clean(record: Record<string, unknown>, o?: {
        id?: string;
        dryRun?: boolean;
    }): Promise<CleanResult>;
}
/** A prompt's text and the version it came from. */
export interface Prompt {
    text: string;
    version: number;
    sha: string;
}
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
export declare class Tokens {
    restore(text: string, o: {
        purpose: string;
    }): Promise<string>;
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
    results: {
        id: string;
        text: string;
        error: string;
    }[];
}
/** The app's model batches (`app.models.NAME.batch`). */
export declare class Batches {
    /** The batch, with up to `limit` results from `offset`, in request order. */
    get(id: string, o?: {
        offset?: number;
        limit?: number;
    }): Promise<Batch>;
}
/** The app's prompts, versioned apart from its deploys (files in prompts/, changed in Admin). The request's model calls record which version they used. */
export declare class Prompts {
    get(name: string, o?: {
        version?: number;
    }): Promise<Prompt>;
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
export declare class Metrics {
    list(): Promise<{
        name: string;
        description?: string;
        database: string;
        dimensions: string[];
        time: boolean;
        unit?: string;
    }[]>;
    private call;
    /** The SQL for a query, not run. */
    sql(q: MetricQuery): Promise<MetricResult>;
    /** Runs it. Metrics on the CSV files ("files") come back with ran false: the app queries those itself. */
    query(q: MetricQuery): Promise<MetricResult>;
}
/** An entity in the knowledge graph. */
export interface GraphEntity {
    id: string;
    name: string;
    type: string;
    aliases?: string[];
}
/** A relation, as a line of text, with the passage it was read in. */
export interface GraphFact {
    text: string;
    from: string;
    relation: string;
    to: string;
    quote?: string;
    source?: string;
    page?: string;
    link?: string;
    doc: string;
    chunk: number;
}
export interface GraphWalk {
    entities: GraphEntity[];
    edges: {
        from: string;
        relation: string;
        to: string;
        from_name: string;
        to_name: string;
        sources: {
            doc: string;
            chunk: number;
            quote?: string;
            meta?: Record<string, string>;
        }[];
    }[];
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
export declare class Graph {
    private ask;
    stats(): Promise<{
        entities: number;
        relations: number;
        documents: number;
    }>;
    /** The entities a text names, by name or alias. */
    find(text: string): Promise<GraphEntity[]>;
    /** One entity by name, alias or id. */
    lookup(name: string): Promise<GraphEntity | null>;
    /** Entities whose name contains q, the most named first. */
    search(q?: string, limit?: number): Promise<GraphEntity[]>;
    /** What an entity relates to, up to hops steps (at most 3). */
    neighbors(entity: string, o?: GraphOptions): Promise<GraphWalk>;
    /** The facts that help answer a question: around the entities it names and those in passages search found ("DOC#N"). */
    context(question: string, o?: GraphOptions & {
        passages?: string[];
    }): Promise<GraphWalk>;
}
/** One line of a loop's history. what: opened, handed, taken, said, noted, next, proof, chase, late, stuck, extended, retracted, closed, cancelled. */
export interface LoopEntry {
    id: number;
    at: string;
    by: string;
    role?: string;
    what: string;
    to?: string;
    re?: number;
    text?: string;
}
/** A promise: who has it, by when, what is next and what it waits for (ADR 0140). */
export interface Loop {
    id: string;
    kind: string;
    key?: string;
    title: string;
    about?: string;
    for?: string;
    data?: any;
    status: "open" | "closed" | "cancelled";
    owner: {
        role: string;
        person?: string;
    };
    due: string;
    first_due: string;
    next?: {
        text: string;
        at?: string;
    };
    told?: string;
    needs: string[];
    missing: string[];
    proof?: {
        proof: string;
        ref: string;
        note?: string;
        by: string;
        at: string;
        by_hand?: boolean;
        untrusted?: string[];
    }[];
    late?: boolean;
    stuck?: boolean;
    chases?: number;
    opened: string;
    ended?: string;
    why?: string;
    log: LoopEntry[];
    new?: boolean;
}
/** A loop, its id, or its kind and key. */
export type LoopRef = string | {
    id: string;
} | [kind: string, key: string];
/**
 * Promises the app and its people make, with loops: in ai-app.yaml (ADR 0140). Each has an
 * owner, a deadline and the proof that closes it; nobody can call one done. The kind's handler
 * gets {event, loop, kind}: event is chase, next, late, stuck or closed, loop is the id.
 * A time is a Date or text: "2027-01-18", or "5d" from now.
 */
export declare class Loops {
    private ask;
    private do;
    /** Makes a promise. With a key, the open one with that key is returned instead of a second (new says which). */
    open(kind: string, o?: {
        key?: string;
        title?: string;
        about?: string;
        for?: string;
        data?: unknown;
        to?: string;
        next?: string;
        at?: string | Date;
        due?: string | Date;
        tell?: string;
    }): Promise<Loop>;
    /** The loop as it is now, or null. [kind, key] finds an open one. */
    get(loop: LoopRef): Promise<Loop | null>;
    /** Loops by status: open (nearest deadline first), late, stuck, closed, cancelled (latest first) or all. */
    list(status?: string, o?: {
        kind?: string;
        key?: string;
        owner?: string;
        for?: string;
        limit?: number;
    }): Promise<Loop[]>;
    /** Says what happens next. Until at the loop isn't chased; then the handler gets "next". tell is what the person it's for sees. */
    next(loop: LoopRef, text: string, o?: {
        at?: string | Date;
        tell?: string;
    }): Promise<Loop>;
    /** Writes down what the app did. It doesn't count as a move, so chasing goes on. */
    note(loop: LoopRef, text: string): Promise<Loop>;
    /** Says something to the team, asks a role (to) or answers a message (re). */
    say(loop: LoopRef, text: string, o?: {
        to?: string;
        re?: number;
    }): Promise<Loop>;
    /** Gives it to another role of its team. */
    hand(loop: LoopRef, to: string, text?: string): Promise<Loop>;
    /** Records a proof that arrived; the same one twice counts once, and the last one it needs closes the loop. */
    prove(loop: LoopRef, proof: string, ref: string, note?: string): Promise<Loop>;
    /** Gives it more time, with a reason that is kept. */
    extend(loop: LoopRef, due: string | Date, why: string): Promise<Loop>;
    /** Ends it without its proof: it counts as cancelled, never as done. */
    cancel(loop: LoopRef, why: string): Promise<Loop>;
    /** Takes back a proof that was wrong; a closed loop opens again. */
    retract(loop: LoopRef, proof: string, why: string, ref?: string): Promise<Loop>;
}
/** An approved correction found for a question (ADR 0119). */
export interface RelevantCorrection {
    id: string;
    text: string;
    question?: string;
    approved_by: string;
    approved: string;
    score: number;
}
/**
 * What people corrected in the app's answers, with corrections: in ai-app.yaml (ADR 0119).
 * A correction is used only once someone with an approver role approves it; relevant()
 * counts each use with the answer being made, so a wrong one can be found and retired.
 */
export declare class Corrections {
    private ask;
    /** Keeps a correction for approval, as the person making the request. */
    propose(text: string, o?: {
        question?: string;
        answer?: string;
        invocationId?: string;
    }): Promise<{
        id: string;
        status: string;
        [k: string]: unknown;
    }>;
    /** The approved corrections closest to a question (at most corrections.use). */
    relevant(question: string, k?: number): Promise<RelevantCorrection[]>;
}
/**
 * Answers that went wrong, kept as test data, with failures: in ai-app.yaml (ADR 0121).
 * Personal data is taken out before it is kept; a person reviews it in Admin, and
 * approved ones become evaluation cases and training examples.
 */
export declare class Failures {
    /** Keeps a failure for review: input is what was asked, answer the answer that failed, expect
     * what a good answer must do, ideal a good answer. redacted counts what was taken out, by kind. */
    report(input: string, answer?: string, o?: {
        reason?: string;
        expect?: string;
        ideal?: string;
    }): Promise<{
        id: string;
        status: string;
        redacted?: Record<string, number>;
    }>;
}
/** Content marked as made by this server, with provenance: in ai-app.yaml (ADR 0122). */
export interface Marked {
    data: Buffer;
    record: string;
    c2pa: boolean;
    c2paError: string;
    watermark: boolean;
    watermarkError: string;
}
/**
 * Marks content the handler keeps or sends another way (the app's responses are marked on
 * their way out): pictures, audio and video get an embedded C2PA manifest, and everything a
 * signed record that POST /provenance/verify checks.
 */
export declare class Provenance {
    mark(data: Uint8Array | string, contentType: string, o?: {
        title?: string;
    }): Promise<Marked>;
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
    readonly skills: Skills;
    readonly vectors: Vectors;
    readonly files: Files;
    readonly ocr: OCR;
    readonly audit: Audit;
    readonly links: Links;
    table(name: string): Table;
    /** What became of a record clean held for review: status waiting, same, new or discarded; result is the record's id once decided. null: no such review. */
    cleanReview(review: string): Promise<{
        status: string;
        result?: string;
        by?: string;
        decided?: string;
        note?: string;
        table: string;
    } | null>;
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
    /**
     * Checks each sentence of an answer against the passages it was written from. Passages are strings, numbered
     * 1, 2, ... in order, or objects (or search hits) with text and, optionally, n (the number the answer cites) and source.
     * Sentences that state no fact are left out. Put the result in the end metadata with setMetadata("claims", check).
     */
    checkClaims(answer: string, passages: (string | {
        text: string;
        n?: number;
        source?: string;
        metadata?: Record<string, unknown>;
    })[], o?: {
        model?: string;
    }): Promise<ClaimCheck>;
    readonly tables: {
        transaction: (ops: TableOp[]) => Promise<TableDoc[]>;
    };
    readonly jobs: Jobs;
    readonly events: Events;
    readonly sql: SQL;
    readonly metrics: Metrics;
    readonly graph: Graph;
    readonly corrections: Corrections;
    readonly loops: Loops;
    readonly failures: Failures;
    readonly provenance: Provenance;
    readonly agents: Agents;
    readonly prompts: Prompts;
    readonly batches: Batches;
    readonly tokens: Tokens;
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
