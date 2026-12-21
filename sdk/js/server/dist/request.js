// What handlers receive (Request) and may return (Response).
/** The authenticated caller, as established by the core. */
export class Principal {
    subject;
    roles;
    claims;
    constructor(subject = "", roles = [], claims = {}) {
        this.subject = subject;
        this.roles = roles;
        this.claims = claims;
    }
    get authenticated() { return this.subject !== ""; }
    /** The caller's tenant when the app keeps tenants apart (auth.oidc.tenant_isolation), else "". */
    get tenant() { return this.claims["aiapp_tenant"] ?? ""; }
    /** True if the caller has one of roles; admin has them all. */
    hasRole(...roles) {
        return this.roles.includes("admin") || roles.some((r) => this.roles.includes(r));
    }
}
/** One topic record (for subscription handlers: `req.event`). */
export class Event {
    topic;
    offset;
    key;
    time;
    headers;
    value;
    delivery;
    partition;
    publisher;
    constructor(topic, offset, key, time, headers, value, delivery = 1, partition = 0, 
    /** For a mesh topic: the agent that published the record. */
    publisher = "") {
        this.topic = topic;
        this.offset = offset;
        this.key = key;
        this.time = time;
        this.headers = headers;
        this.value = value;
        this.delivery = delivery;
        this.partition = partition;
        this.publisher = publisher;
    }
    get text() { return this.value.toString("utf8"); }
    json() { return this.value.length ? JSON.parse(this.text) : null; }
}
/** One HTTP request routed to a handler. Header names are lower-case. */
export class Request {
    method;
    route;
    headers;
    body;
    sessionId;
    invocationId;
    principal;
    query;
    /** W3C trace context of the core's span for this call. */
    traceparent;
    /**
     * A shadow copy for a new version being rolled out: its answer is thrown
     * away and the server skips or refuses writes, so skip your own side
     * effects too (email, payments, outside APIs). See "Safe rollouts".
     */
    shadow;
    /**
     * A dry run: the call runs against a copy of its data and the server
     * records side effects instead of doing them, so skip your own (email,
     * payments, outside APIs) too, and say what you would do. See "Dry runs".
     */
    dryRun;
    constructor(msg) {
        this.method = msg.method ?? "";
        this.route = msg.route ?? "";
        this.headers = Object.fromEntries(Object.entries(msg.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
        this.body = Buffer.from(msg.body ?? []);
        this.sessionId = msg.session_id ?? "";
        this.invocationId = msg.invocation_id ?? "";
        const p = msg.principal ?? {};
        this.principal = new Principal(p.subject ?? "", p.roles ?? [], p.claims ?? {});
        this.query = Object.fromEntries(new URLSearchParams(msg.query ?? "").entries());
        this.traceparent = msg.traceparent ?? "";
        this.shadow = Boolean(msg.shadow);
        this.dryRun = Boolean(msg.dry_run);
    }
    /** How the call came: "http", or "websocket" or "webrtc" for a call on a realtime connection (ADR 0117). */
    get transport() { return this.headers["x-aiapp-transport"] || "http"; }
    /** The body decoded as UTF-8. */
    get text() { return this.body.toString("utf8"); }
    /** The body parsed as JSON (null for an empty body). */
    json() { return this.body.length ? JSON.parse(this.text) : null; }
    /** For a subscription handler: the delivered record (the value is the body). */
    get event() {
        const h = this.headers;
        if (!("x-aiapp-topic" in h))
            return null;
        const own = {};
        for (const [k, v] of Object.entries(h))
            if (k.startsWith("x-aiapp-header-"))
                own[k.slice("x-aiapp-header-".length)] = v;
        return new Event(h["x-aiapp-topic"], Number(h["x-aiapp-offset"] ?? 0), h["x-aiapp-key"] ?? "", h["x-aiapp-time"] ?? "", own, this.body, Number(h["x-aiapp-delivery"] || 1), Number(h["x-aiapp-partition"] || 0), h["x-aiapp-publisher"] ?? "");
    }
}
/** Return this from a handler to control the status code and headers. */
export class Response {
    body;
    status;
    headers;
    contentType;
    constructor(body = "", init = {}) {
        this.body = body;
        this.status = init.status ?? 200;
        this.headers = init.headers ?? {};
        this.contentType = init.contentType;
    }
}
/** The content type of a generated page (ADR 0118). */
export const UI_CONTENT_TYPE = "application/vnd.aiapp.ui+json";
/** Returns a generated page: the server cleans it before it leaves, and <aiapp-view> shows it. */
export function uiPage(page, status = 200) {
    return new Response(JSON.stringify(page), { status, contentType: UI_CONTENT_TYPE });
}
