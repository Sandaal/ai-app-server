export interface ConsoleOptions {
    /** The console's base URL, ending in "/" (default: relative to the page). */
    baseUrl?: string;
    fetch?: typeof fetch;
}
/** The signed-in person and what their console role allows. */
export interface ConsoleMe {
    subject: string;
    name?: string;
    roles: string[];
    local: boolean;
    can: {
        audit: boolean;
        act: boolean;
    };
    sign_out: boolean;
}
export interface AuditQuery {
    app?: string;
    /** Type prefix, e.g. "model_" or "console_". */
    type?: string;
    subject?: string;
    /** A duration ("24h") or an RFC 3339 time. */
    since?: string;
    limit?: number;
}
/** The header every console action must carry (CSRF). */
export declare const CONSOLE_ACTION_HEADER = "X-Aiapp-Console";
type Query = Record<string, string | number | undefined>;
export declare class ConsoleClient {
    readonly baseUrl: string;
    private readonly fetchImpl;
    constructor(opts?: ConsoleOptions);
    private url;
    private send;
    /** GETs an admin API path the console allows, e.g. "apps" or "apps/hr/jobs". */
    get<T = unknown>(path: string, query?: Query): Promise<T>;
    /** Downloads a model in the background: a catalog model by name, or one from a cloud bucket
     * (s3://BUCKET/KEY or azblob://ACCOUNT/CONTAINER/KEY; KEY/ for a folder) with its sha256,
     * optionally an adapter for a stored base model (needs AI App Server 4.5.0 for buckets). */
    downloadModel(name: string, from?: {
        url: string;
        sha256: string;
        base?: string;
        version?: string;
    }): Promise<Record<string, any>>;
    /** Sets or clears a stored model's base (it is an adapter for that model) and version label. */
    labelModel(name: string, base?: string, version?: string): Promise<Record<string, any>>;
    /** POSTs a console action, e.g. "apps/hr/cron/nightly/run"; some take a reason (a freeze needs one). */
    act<T = unknown>(path: string, reason?: string): Promise<T>;
    /** Who is signed in, and what they may do (401 when the session has ended). */
    me(): Promise<ConsoleMe>;
    /** Signs out of the hosted console; returns the provider's sign-out URL, if any. */
    signOut(): Promise<string>;
    apps(): Promise<{
        apps: Array<Record<string, any>>;
    }>;
    traces(app?: string, limit?: number): Promise<{
        traces: Array<Record<string, any>>;
    }>;
    trace(id: string): Promise<Record<string, any>>;
    gateway(): Promise<Record<string, any>>;
    /** The AI system register: each app's owner, purpose, risk, models, sources and versions. */
    register(): Promise<{
        systems: Array<Record<string, any>>;
    }>;
    quota(app: string): Promise<Record<string, any>>;
    /** Tokens and cost, grouped by person, team, model, route, app, tenant or day (operator role). */
    usage(q?: {
        by?: string;
        app?: string;
        days?: number;
        from?: string;
        to?: string;
    }): Promise<{
        from: string;
        to: string;
        by: string[];
        rows: Array<Record<string, any>>;
        total: Record<string, any>;
    }>;
    versions(app: string): Promise<Record<string, any>>;
    /** The app's workers: how many run (with scale:, between min and max), calls answered and waiting. */
    workers(app: string): Promise<Record<string, any>>;
    /** The app's rollout in progress, or how its last one ended (404: none since the server started). */
    rollout(app: string): Promise<Record<string, any>>;
    /** Roll out a version from the history beside the live one: shadow copies, then a growing share (ADR 0113). */
    startRollout(app: string, b: {
        to: string;
        shadow?: boolean;
        steps?: number[];
        every?: string;
        min_calls?: number;
        manual?: boolean;
    }): Promise<Record<string, any>>;
    /** Make the new version the live one now, skipping any steps left. */
    promoteRollout(app: string): Promise<Record<string, any>>;
    /** Stop the new version; the live one answers every call again. */
    withdrawRollout(app: string, reason?: string): Promise<Record<string, any>>;
    /** This server's part in a fleet (ADR 0115): hub (its sites) or site (its hub). */
    fleet(): Promise<Record<string, any>>;
    /** Hub: registers a site; the join token in the answer is shown once. */
    addFleetSite(name: string): Promise<{
        site: string;
        token: string;
        hub_key: string;
    }>;
    removeFleetSite(name: string): Promise<Record<string, any>>;
    /** Hub: sends an app it runs, to every site or to these, from the next publish (needs AI App Server 4.5.0). */
    sendFleetApp(app: string, sites?: string[]): Promise<Record<string, any>>;
    /** Hub: stops sending an app from the next publish; sites keep the version they run. */
    stopFleetApp(app: string): Promise<Record<string, any>>;
    /** Hub: signs the governance, the model registry and the apps it sends as the next revision. */
    publishFleet(note?: string): Promise<Record<string, any>>;
    /** Hub: the signed bundle, to carry to a site with no link. */
    fleetBundle(): Promise<Record<string, any>>;
    /** Site: joins a fleet; without hub, it takes bundles from files only. */
    joinFleet(token: string, hub?: string): Promise<Record<string, any>>;
    leaveFleet(): Promise<Record<string, any>>;
    syncFleet(): Promise<Record<string, any>>;
    /** Site: applies a signed bundle (the JSON of bundle.json). */
    importFleet(bundle: Record<string, any>): Promise<Record<string, any>>;
    /** Data residency (ADR 0116): where sensitive calls may go, each deployment's place, and counts by app. */
    residency(): Promise<Record<string, any>>;
    /** How a call with this text would be classified, and where it could go. Nothing is sent to a model. */
    checkResidency(app: string, model: string, text: string): Promise<Record<string, any>>;
    /** Realtime connections (ADR 0117): the apps that take them, the live sessions, and counts. */
    realtime(): Promise<Record<string, any>>;
    /** An app's promises, without what they are about or who they are for (Viewer). */
    loops(app: string, status?: string): Promise<Record<string, any>>;
    /** Hands a loop over, gives it more time, cancels it or takes back a wrong proof (Operator). */
    loopDo(app: string, id: string, verb: "hand" | "extend" | "cancel" | "retract", body: Record<string, string>): Promise<Record<string, any>>;
    /** An app's corrections, in a state ("" for all) (Viewer). */
    corrections(app: string, status?: string): Promise<Record<string, any>>;
    /** Approves, rejects or retires a correction (Operator). */
    decideCorrection(app: string, id: string, verb: "approve" | "reject" | "retire", reason?: string): Promise<Record<string, any>>;
    /** An app's prompt tuning runs, newest first, with its prompts and how many eval cases it has (Viewer). */
    tunings(app: string): Promise<{
        tunings: Array<Record<string, any>>;
        prompts: string[];
        cases: number;
    }>;
    /** One tuning run, with the current and the proposed text (Viewer). */
    tuning(app: string, id: string): Promise<Record<string, any>>;
    /** Starts a tuning run of a prompt on the app's eval cases (Operator); follow it with tuning(app, id). */
    startTuning(app: string, prompt: string, q?: {
        only?: string;
        candidates?: number;
    }): Promise<Record<string, any>>;
    /** An app's failures kept as test data, in a state ("" for all), newest first (Viewer). */
    failures(app: string, status?: string): Promise<Record<string, any>>;
    /** Approves a failure, with the reviewer's edits, or rejects it (Operator). Approval is refused while personal data is in it. */
    decideFailure(app: string, id: string, verb: "approve" | "reject", o?: {
        note?: string;
        input?: string;
        expect?: string;
        ideal?: string;
    }): Promise<Record<string, any>>;
    /** The approved failures as an evals/*.yaml file ("evals") or chat fine-tuning lines ("jsonl") (Viewer). */
    exportFailures(app: string, format?: "evals" | "jsonl"): Promise<string>;
    /** The certificate content is marked with, and the apps that mark (Viewer). */
    provenance(): Promise<Record<string, any>>;
    /** A dry run of one of an app's routes (Operator; ADR 0124): what it would change and do, as someone with roles. */
    /** The app's live voice and its recent sessions (ADR 0125). */
    voice(app: string): Promise<Record<string, any>>;
    /** A kept voice transcript or recording; the reason is recorded in the audit log (Operator). */
    voiceFile(app: string, name: string, reason: string, tenant?: string): Promise<{
        name: string;
        content_type: string;
        size: number;
        data_b64: string;
    }>;
    dryRun(app: string, o: {
        route: string;
        method?: string;
        body?: unknown;
        roles?: string[];
    }): Promise<Record<string, any>>;
    /** Proves what holds in the agents' limits and model routing, with Z3 (ADR 0123); smt includes each query's SMT-LIB script. */
    proofs(o?: {
        smt?: boolean;
    }): Promise<ProofReport>;
    /** Was this content made here? Send the bytes exactly as they came, and the X-AIApp-Provenance record if there is one (Viewer). */
    verifyContent(content: Blob | ArrayBuffer | Uint8Array | string, o?: {
        contentType?: string;
        record?: string;
    }): Promise<Record<string, any>>;
    /** Ends the app's running tuning run (Operator). */
    stopTuning(app: string): Promise<Record<string, any>>;
    /** Approves a proposed prompt, which becomes the prompt's active version, or rejects it (local Admin). */
    decideTuning(app: string, id: string, verb: "approve" | "reject", note?: string): Promise<Record<string, any>>;
    /** Tries a proposed prompt on `share` percent (1 to 50) of the app's live requests before a decision; the quality judge grades both sides (Admin, ADR 0139). */
    trialTuning(app: string, id: string, share: number): Promise<Record<string, any>>;
    /** Ends a proposal's live trial; its record keeps both sides (Admin). */
    endTuningTrial(app: string, id: string): Promise<Record<string, any>>;
    /** An app's saved generated pages (Viewer). */
    pages(app: string): Promise<Record<string, any>>;
    /** One saved page, with its blocks (Viewer). */
    page(app: string, id: string): Promise<Record<string, any>>;
    /** Deletes a saved page (Admin). */
    deletePage(app: string, id: string): Promise<Record<string, any>>;
    /** Closes a realtime session and stops its calls (Operator). */
    closeRealtime(id: string): Promise<Record<string, any>>;
    logs(app: string, limit?: number): Promise<{
        records: Array<Record<string, any>>;
    }>;
    /** Live answer quality: the pass rate against the app's quality: criteria. */
    quality(app: string): Promise<Record<string, any>>;
    evals(app: string, limit?: number): Promise<{
        runs: Array<Record<string, any>>;
    }>;
    evalRun(app: string, id?: string): Promise<Record<string, any>>;
    /** The evaluation cases of the deployed version, and the progress of a run started with startEvals. */
    evalState(app: string): Promise<{
        cases: Array<Record<string, any>>;
        progress?: Record<string, any>;
        problem?: string;
    }>;
    /** Kafka bridges: state, records copied and the last problem. */
    kafka(app: string): Promise<{
        bridges: Array<Record<string, any>>;
    }>;
    /** Customer organizations of an app that keeps tenants apart: what each uses, and its limits (operator role). */
    tenants(app: string): Promise<{
        isolated: boolean;
        tenants: Array<Record<string, any>>;
        each: Record<string, any>;
    }>;
    dead(app: string): Promise<{
        dead: Array<Record<string, any>>;
    }>;
    /** The app's watches for unusual values: latest value, usual range and recent triggers (ADR 0106). */
    watch(app: string): Promise<{
        declared: number;
        running: boolean;
        watches: Array<Record<string, any>>;
        triggers: Array<Record<string, any>>;
    }>;
    jobs(app: string): Promise<Record<string, any>>;
    cron(app: string): Promise<Record<string, any>>;
    sources(app: string): Promise<Record<string, any>>;
    topics(app: string): Promise<Record<string, any>>;
    approvals(app: string): Promise<Record<string, any>>;
    /** Mission control: the agent mesh, traffic between agents, the human inbox, cost and work per agent. */
    mesh(since?: string): Promise<Record<string, any>>;
    /** One agent of the mesh, with its skills, topics and permissions. */
    agent(name: string): Promise<Record<string, any>>;
    /** The server-wide audit log (auditor and admin roles). */
    audit(q?: AuditQuery): Promise<{
        records: Array<Record<string, any>>;
    }>;
    auditExport(): Promise<{
        sinks: Array<Record<string, any>>;
    }>;
    replayDead(app: string, topic: string): Promise<unknown>;
    purgeDead(app: string, topic: string): Promise<unknown>;
    retryJob(app: string, id: string): Promise<unknown>;
    cancelJob(app: string, id: string): Promise<unknown>;
    runCron(app: string, name: string): Promise<unknown>;
    /** What the app remembers (ADR 0107): counts, limits, procedures and, with subject, that person's memory. Admin only. */
    memory(app: string, o?: {
        subject?: string;
        tenant?: string;
    }): Promise<Record<string, any>>;
    /** Turns episodes into facts now (memory.summarize, ADR 0134): one person's, or everyone's with new episodes. Admin only. */
    summarizeMemory(app: string, o?: {
        subject?: string;
        tenant?: string;
    }): Promise<{
        people: number;
        episodes: number;
        facts: number;
        summaries: {
            subject: string;
            episodes: number;
            facts: string[];
        }[];
    }>;
    /** Deletes one memory (id), all of a person's (subject without id), or a procedure (kind "procedure" and id). Audited. */
    forgetMemory(app: string, o: {
        subject?: string;
        tenant?: string;
        id?: string;
        kind?: string;
    }): Promise<{
        deleted: number;
    }>;
    /** Learned skills (ADR 0108): which version runs, proposals waiting for a person, uses and failures. */
    skills(app: string): Promise<{
        on: boolean;
        skills: Array<Record<string, any>>;
        waiting: number;
    }>;
    /** One learned skill: every version (steps, answer, warnings), test and result. */
    skill(app: string, name: string): Promise<Record<string, any>>;
    /** Lets a version run (default the newest); one made from untrusted work needs acceptUntrusted. Admin only, audited. */
    approveSkill(app: string, name: string, o?: {
        version?: number;
        acceptUntrusted?: boolean;
    }): Promise<Record<string, any>>;
    rejectSkill(app: string, name: string, o?: {
        version?: number;
        reason?: string;
    }): Promise<Record<string, any>>;
    /** Runs the approved version before the current one. */
    rollbackSkill(app: string, name: string): Promise<Record<string, any>>;
    /** Stops the skill: no version runs until one is approved again. */
    retireSkill(app: string, name: string): Promise<Record<string, any>>;
    /** Adds a test: { name, inputs, results, calls: [{tool, arguments}], answer }. Every version is checked against it. */
    addSkillTest(app: string, name: string, test: Record<string, unknown>): Promise<Record<string, any>>;
    deleteSkillTest(app: string, name: string, id: string): Promise<Record<string, any>>;
    deleteSkill(app: string, name: string): Promise<{
        deleted: string;
    }>;
    /** Clean records (ADR 0110): each table's clean: setting, and the records waiting for a person. */
    cleanReviews(app: string): Promise<{
        tables: Record<string, any>;
        reviews: Array<Record<string, any>>;
        waiting: number;
    }>;
    cleanReview(app: string, id: string): Promise<Record<string, any>>;
    /** same (merge into match, default the best candidate), new (store it) or discard. Admin only, audited. */
    decideClean(app: string, id: string, decision: "same" | "new" | "discard", o?: {
        match?: string;
        note?: string;
    }): Promise<Record<string, any>>;
    /** What clean would do with a record: nothing is written. */
    tryClean(app: string, table: string, record: Record<string, unknown>, o?: {
        tenant?: string;
    }): Promise<Record<string, any>>;
    /** Indexes the records written without clean, so duplicates of them are found. */
    reindexClean(app: string, table: string, o?: {
        tenant?: string;
    }): Promise<{
        table: string;
        records: number;
    }>;
    /** Approved metrics (ADR 0111): the app's insights.metrics, with their definitions. */
    metrics(app: string): Promise<{
        metrics: Array<Record<string, any>>;
        grains: string[];
    }>;
    /** The SQL a metric query compiles to and, for databases, its rows (run: false for the SQL only). Admin only, audited when run. */
    queryMetric(app: string, q: {
        metrics: string[];
        by?: string[];
        where?: Record<string, unknown>;
        from?: string;
        to?: string;
        order?: string;
        limit?: number;
        tenant?: string;
        run?: boolean;
    }): Promise<{
        sql: string;
        database: string;
        columns: string[];
        rows?: string[][];
        truncated?: boolean;
        ran: boolean;
        time?: string;
    }>;
    /** The knowledge graph (ADR 0112): its graph: setting, size and most named entities. Admin only. */
    graph(app: string): Promise<{
        graph: Record<string, any> | null;
        stats: {
            entities: number;
            relations: number;
            documents: number;
        };
        top: Array<Record<string, any>>;
    }>;
    /** Entities whose name contains q. */
    graphEntities(app: string, q?: string, limit?: number): Promise<{
        entities?: Array<Record<string, any>>;
    }>;
    /** What an entity (an id or a name) relates to; filter narrows the passages, as search's filter. */
    graphEntity(app: string, id: string, o?: {
        hops?: number;
        relation?: string;
        filter?: Record<string, string>;
    }): Promise<{
        entities?: Array<Record<string, any>>;
        edges?: Array<Record<string, any>>;
        facts?: Array<Record<string, any>>;
    }>;
    /** The entities a question names and the facts an answer would get. */
    askGraph(app: string, b: {
        question: string;
        passages?: string[];
        hops?: number;
        filter?: Record<string, string>;
        limit?: number;
    }): Promise<{
        entities?: Array<Record<string, any>>;
        edges?: Array<Record<string, any>>;
        facts?: Array<Record<string, any>>;
    }>;
    deleteCleanReview(app: string, id: string): Promise<{
        deleted: string;
    }>;
    private skillAction;
    /** Starts a watch's job now with a made-up unusual value, to try its handler. */
    testWatch(app: string, name: string): Promise<Record<string, any>>;
    syncSources(app: string): Promise<unknown>;
    /** Tells a connector source which documents changed (object keys, blob names, row ids), or to sync in full. Each is looked up at the source and indexed or removed within about a second. */
    sourceChanged(app: string, source: string, changed: string[], full?: boolean): Promise<{
        accepted: number;
        full: boolean;
    }>;
    /** The tones an app's style offers people (style.people), how many chose each, and who (operators). */
    tones(app: string): Promise<{
        tones: Array<{
            name: string;
            tone: string;
        }>;
        counts: Record<string, number>;
        people: Array<{
            subject: string;
            tenant?: string;
            tone: string;
        }>;
    }>;
    /** Chooses a person's tone for them ("" forgets their choice). */
    setTone(app: string, subject: string, tone: string, tenant?: string): Promise<Record<string, any>>;
    /** Which tier a model with tiers gives a question, and why; with by: examples, the nearest examples too. Local Admins only. */
    tierPreview(app: string, model: string, text: string): Promise<{
        tier: "easy" | "hard";
        model: string;
        reason: string;
        note?: string;
        nearest?: Array<{
            q: string;
            tier: string;
            similarity: number;
        }>;
    }>;
    /** Asks a model's easy tier questions with known answers: those it gets right are easy examples, the others hard, for by: examples. One answer a question. Local Admins only. */
    learnTiers(app: string, model: string, questions: Array<{
        q: string;
        a: string;
    }>): Promise<{
        examples: Array<{
            q: string;
            tier: "easy" | "hard";
            got?: string;
            error?: string;
        }>;
        easy: number;
        hard: number;
        model: string;
        cost_usd: number;
    }>;
    /** Runs the deployed version's evaluation cases on the server; follow it with evalState. */
    startEvals(app: string, q?: {
        only?: string;
        label?: string;
    }): Promise<{
        progress: Record<string, any>;
    }>;
    stopEvals(app: string): Promise<unknown>;
    /** The kill switch: freeze an agent (or every agent, with no name), with a reason everyone it stops sees. */
    /** Concerns people reported about an app (auditor role); resolving one needs the operator role and a note. */
    concerns(app: string, state?: string): Promise<{
        concerns: Array<Record<string, any>>;
    }>;
    resolveConcern(app: string, id: string, note: string): Promise<unknown>;
    freeze(reason: string, agent?: string): Promise<unknown>;
    unfreeze(agent?: string): Promise<unknown>;
}
/** One checked property of the policy proofs. */
export interface ProofFinding {
    kind: "limit_runs" | "limit_stops" | "limit_argument" | "grant" | "routing" | string;
    subject: string;
    status: "ok" | "problem" | "unknown";
    /** The status rests on the solver showing that no example exists. */
    proved: boolean;
    claim: string;
    detail: string;
    example?: Record<string, unknown>;
    smt?: string;
}
/** The result of ConsoleClient.proofs. */
export interface ProofReport {
    checked: string;
    solver: string;
    ok: number;
    problems: number;
    unknown: number;
    findings: ProofFinding[];
}
export {};
