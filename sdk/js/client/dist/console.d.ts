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
    syncSources(app: string): Promise<unknown>;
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
export {};
