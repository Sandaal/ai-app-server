/** The authenticated caller, as established by the core. */
export declare class Principal {
    readonly subject: string;
    readonly roles: string[];
    readonly claims: Record<string, string>;
    constructor(subject?: string, roles?: string[], claims?: Record<string, string>);
    get authenticated(): boolean;
    /** The caller's tenant when the app keeps tenants apart (auth.oidc.tenant_isolation), else "". */
    get tenant(): string;
    /** True if the caller has one of roles; admin has them all. */
    hasRole(...roles: string[]): boolean;
}
/** One topic record (for subscription handlers: `req.event`). */
export declare class Event {
    readonly topic: string;
    readonly offset: number;
    readonly key: string;
    readonly time: string;
    readonly headers: Record<string, string>;
    readonly value: Buffer;
    readonly delivery: number;
    readonly partition: number;
    /** For a mesh topic: the agent that published the record. */
    readonly publisher: string;
    constructor(topic: string, offset: number, key: string, time: string, headers: Record<string, string>, value: Buffer, delivery?: number, partition?: number, 
    /** For a mesh topic: the agent that published the record. */
    publisher?: string);
    get text(): string;
    json<T = any>(): T | null;
}
/** One HTTP request routed to a handler. Header names are lower-case. */
export declare class Request {
    readonly method: string;
    readonly route: string;
    readonly headers: Record<string, string>;
    readonly body: Buffer;
    readonly sessionId: string;
    readonly invocationId: string;
    readonly principal: Principal;
    readonly query: Record<string, string>;
    /** W3C trace context of the core's span for this call. */
    readonly traceparent: string;
    /**
     * A shadow copy for a new version being rolled out: its answer is thrown
     * away and the server skips or refuses writes, so skip your own side
     * effects too (email, payments, outside APIs). See "Safe rollouts".
     */
    readonly shadow: boolean;
    /**
     * A dry run: the call runs against a copy of its data and the server
     * records side effects instead of doing them, so skip your own (email,
     * payments, outside APIs) too, and say what you would do. See "Dry runs".
     */
    readonly dryRun: boolean;
    constructor(msg: any);
    /** How the call came: "http", or "websocket" or "webrtc" for a call on a realtime connection (ADR 0117). */
    get transport(): string;
    /** The body decoded as UTF-8. */
    get text(): string;
    /** The body parsed as JSON (null for an empty body). */
    json<T = any>(): T | null;
    /** For a subscription handler: the delivered record (the value is the body). */
    get event(): Event | null;
}
export interface ResponseInit {
    status?: number;
    headers?: Record<string, string>;
    contentType?: string;
}
/** Return this from a handler to control the status code and headers. */
export declare class Response {
    readonly body: unknown;
    readonly status: number;
    readonly headers: Record<string, string>;
    readonly contentType?: string;
    constructor(body?: unknown, init?: ResponseInit);
}
/** The content type of a generated page (ADR 0118). */
export declare const UI_CONTENT_TYPE = "application/vnd.aiapp.ui+json";
/** Returns a generated page: the server cleans it before it leaves, and <aiapp-view> shows it. */
export declare function uiPage(page: Record<string, unknown>, status?: number): Response;
