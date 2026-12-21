// ConsoleClient talks to the server's web console API: the local console
// (`aiapp console`) or the hosted one at /_console/ with sign-in. The
// console page itself is built on it. Reads go to /api/admin/...; actions are
// POSTs with the console's CSRF header; nothing else of the admin API is
// reachable (keys, secrets, deploys and backups stay on the CLI).
import { AIAppError } from "./client.js";
/** The header every console action must carry (CSRF). */
export const CONSOLE_ACTION_HEADER = "X-Aiapp-Console";
export class ConsoleClient {
    constructor(opts = {}) {
        this.baseUrl = opts.baseUrl ?? "";
        const f = opts.fetch || globalThis.fetch;
        if (!f)
            throw new Error("no fetch available; pass one in ConsoleOptions.fetch");
        this.fetchImpl = (input, init) => f(input, init);
    }
    url(path, query) {
        let u = this.baseUrl + path;
        if (query) {
            const q = new URLSearchParams();
            for (const [k, v] of Object.entries(query))
                if (v !== undefined && v !== "")
                    q.set(k, String(v));
            const s = q.toString();
            if (s)
                u += "?" + s;
        }
        return u;
    }
    async send(method, path, query, payload) {
        const init = { method, cache: "no-store" };
        if (method !== "GET") {
            init.headers = { [CONSOLE_ACTION_HEADER]: "1", "Content-Type": "application/json" };
            init.body = JSON.stringify(payload ?? {});
        }
        const resp = await this.fetchImpl(this.url(path, query), init);
        const text = await resp.text();
        let body = undefined;
        try {
            body = text ? JSON.parse(text) : undefined;
        }
        catch {
            body = text;
        }
        if (!resp.ok) {
            const b = (body && typeof body === "object" ? body : {});
            throw new AIAppError(resp.status, b.error || "http_" + resp.status, b.message || b.error || resp.statusText, "");
        }
        return body;
    }
    /** GETs an admin API path the console allows, e.g. "apps" or "apps/hr/jobs". */
    get(path, query) {
        return this.send("GET", "api/admin/" + path, query);
    }
    /** Downloads a model in the background: a catalog model by name, or one from a cloud bucket
     * (s3://BUCKET/KEY or azblob://ACCOUNT/CONTAINER/KEY; KEY/ for a folder) with its sha256,
     * optionally an adapter for a stored base model (needs AI App Server 4.5.0 for buckets). */
    downloadModel(name, from) {
        return this.send("POST", "api/admin/models/" + encodeURIComponent(name) + "/download", undefined, from || {});
    }
    /** Sets or clears a stored model's base (it is an adapter for that model) and version label. */
    labelModel(name, base = "", version = "") {
        return this.send("PUT", "api/admin/models/" + encodeURIComponent(name), undefined, { base, version });
    }
    /** POSTs a console action, e.g. "apps/hr/cron/nightly/run"; some take a reason (a freeze needs one). */
    act(path, reason) {
        return this.send("POST", "api/admin/" + path, undefined, reason ? { reason } : undefined);
    }
    /** Who is signed in, and what they may do (401 when the session has ended). */
    me() {
        return this.send("GET", "me");
    }
    /** Signs out of the hosted console; returns the provider's sign-out URL, if any. */
    async signOut() {
        const r = await this.send("POST", "logout");
        return r.end_session || "";
    }
    // Reads.
    apps() { return this.get("apps"); }
    traces(app = "", limit = 100) { return this.get("traces", { limit, app }); }
    trace(id) { return this.get("traces/" + encodeURIComponent(id)); }
    gateway() { return this.get("gateway"); }
    /** The AI system register: each app's owner, purpose, risk, models, sources and versions. */
    register() { return this.get("register"); }
    quota(app) { return this.get("quotas/" + encodeURIComponent(app)); }
    /** Tokens and cost, grouped by person, team, model, route, app, tenant or day (operator role). */
    usage(q = {}) {
        return this.get("usage", q);
    }
    versions(app) { return this.get(appPath(app, "versions")); }
    /** The app's workers: how many run (with scale:, between min and max), calls answered and waiting. */
    workers(app) { return this.get(appPath(app, "workers")); }
    /** The app's rollout in progress, or how its last one ended (404: none since the server started). */
    rollout(app) { return this.get(appPath(app, "rollout")); }
    /** Roll out a version from the history beside the live one: shadow copies, then a growing share (ADR 0113). */
    startRollout(app, b) {
        return this.send("POST", "api/admin/" + appPath(app, "rollout"), undefined, b);
    }
    /** Make the new version the live one now, skipping any steps left. */
    promoteRollout(app) { return this.send("POST", "api/admin/" + appPath(app, "rollout/promote"), undefined, {}); }
    /** Stop the new version; the live one answers every call again. */
    withdrawRollout(app, reason = "") { return this.send("POST", "api/admin/" + appPath(app, "rollout/withdraw"), undefined, { reason }); }
    /** This server's part in a fleet (ADR 0115): hub (its sites) or site (its hub). */
    fleet() { return this.get("fleet"); }
    /** Hub: registers a site; the join token in the answer is shown once. */
    addFleetSite(name) { return this.send("POST", "api/admin/fleet/sites", undefined, { name }); }
    removeFleetSite(name) { return this.send("DELETE", "api/admin/fleet/sites/" + encodeURIComponent(name)); }
    /** Hub: sends an app it runs, to every site or to these, from the next publish (needs AI App Server 4.5.0). */
    sendFleetApp(app, sites = []) { return this.send("POST", "api/admin/fleet/apps", undefined, { app, sites }); }
    /** Hub: stops sending an app from the next publish; sites keep the version they run. */
    stopFleetApp(app) { return this.send("DELETE", "api/admin/fleet/apps/" + encodeURIComponent(app)); }
    /** Hub: signs the governance, the model registry and the apps it sends as the next revision. */
    publishFleet(note = "") { return this.send("POST", "api/admin/fleet/publish", undefined, { note }); }
    /** Hub: the signed bundle, to carry to a site with no link. */
    fleetBundle() { return this.get("fleet/bundle"); }
    /** Site: joins a fleet; without hub, it takes bundles from files only. */
    joinFleet(token, hub = "") { return this.send("POST", "api/admin/fleet/join", undefined, { token, hub }); }
    leaveFleet() { return this.send("POST", "api/admin/fleet/leave", undefined, {}); }
    syncFleet() { return this.send("POST", "api/admin/fleet/sync", undefined, {}); }
    /** Site: applies a signed bundle (the JSON of bundle.json). */
    importFleet(bundle) { return this.send("POST", "api/admin/fleet/import", undefined, bundle); }
    /** Data residency (ADR 0116): where sensitive calls may go, each deployment's place, and counts by app. */
    residency() { return this.get("residency"); }
    /** How a call with this text would be classified, and where it could go. Nothing is sent to a model. */
    checkResidency(app, model, text) { return this.send("POST", "api/admin/residency/check", undefined, { app, model, text }); }
    /** Realtime connections (ADR 0117): the apps that take them, the live sessions, and counts. */
    realtime() { return this.get("realtime"); }
    /** An app's promises, without what they are about or who they are for (Viewer). */
    loops(app, status = "open") { return this.get("apps/" + encodeURIComponent(app) + "/loops", { status }); }
    /** Hands a loop over, gives it more time, cancels it or takes back a wrong proof (Operator). */
    loopDo(app, id, verb, body) {
        return this.send("POST", "api/admin/apps/" + encodeURIComponent(app) + "/loops/" + encodeURIComponent(id) + "/" + verb, undefined, body);
    }
    /** An app's corrections, in a state ("" for all) (Viewer). */
    corrections(app, status = "") { return this.get("apps/" + encodeURIComponent(app) + "/corrections", status ? { status } : undefined); }
    /** Approves, rejects or retires a correction (Operator). */
    decideCorrection(app, id, verb, reason = "") {
        return this.send("POST", "api/admin/apps/" + encodeURIComponent(app) + "/corrections/" + encodeURIComponent(id) + "/" + verb, undefined, { reason });
    }
    /** An app's prompt tuning runs, newest first, with its prompts and how many eval cases it has (Viewer). */
    tunings(app) { return this.get(appPath(app, "tuning")); }
    /** One tuning run, with the current and the proposed text (Viewer). */
    tuning(app, id) { return this.get(appPath(app, "tuning/" + encodeURIComponent(id))); }
    /** Starts a tuning run of a prompt on the app's eval cases (Operator); follow it with tuning(app, id). */
    startTuning(app, prompt, q = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "tuning"), undefined, { prompt, ...q });
    }
    /** An app's failures kept as test data, in a state ("" for all), newest first (Viewer). */
    failures(app, status = "") { return this.get(appPath(app, "failures"), status ? { status } : undefined); }
    /** Approves a failure, with the reviewer's edits, or rejects it (Operator). Approval is refused while personal data is in it. */
    decideFailure(app, id, verb, o = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "failures/" + encodeURIComponent(id) + "/" + verb), undefined, { reason: o.note ?? "", ...o });
    }
    /** The approved failures as an evals/*.yaml file ("evals") or chat fine-tuning lines ("jsonl") (Viewer). */
    async exportFailures(app, format = "evals") {
        const resp = await this.fetchImpl(this.url("api/admin/" + appPath(app, "failures/export"), { format }), { cache: "no-store" });
        const text = await resp.text();
        if (!resp.ok) {
            let msg = resp.statusText;
            try {
                msg = JSON.parse(text).error || msg;
            }
            catch { /* not JSON */ }
            throw new AIAppError(resp.status, "http_" + resp.status, msg, "");
        }
        return text;
    }
    /** The certificate content is marked with, and the apps that mark (Viewer). */
    provenance() { return this.get("provenance"); }
    /** A dry run of one of an app's routes (Operator; ADR 0124): what it would change and do, as someone with roles. */
    /** The app's live voice and its recent sessions (ADR 0125). */
    voice(app) { return this.get(appPath(app, "voice")); }
    /** A kept voice transcript or recording; the reason is recorded in the audit log (Operator). */
    voiceFile(app, name, reason, tenant = "") {
        return this.send("POST", "api/admin/" + appPath(app, "voice/file"), undefined, { name, tenant, reason });
    }
    dryRun(app, o) {
        return this.send("POST", "api/admin/" + appPath(app, "dryrun"), undefined, { route: o.route, method: o.method || "POST", body: o.body, roles: o.roles || [] });
    }
    /** Proves what holds in the agents' limits and model routing, with Z3 (ADR 0123); smt includes each query's SMT-LIB script. */
    proofs(o = {}) { return this.get("proofs", o.smt ? { smt: "1" } : undefined); }
    /** Was this content made here? Send the bytes exactly as they came, and the X-AIApp-Provenance record if there is one (Viewer). */
    async verifyContent(content, o = {}) {
        const headers = { [CONSOLE_ACTION_HEADER]: "1", "Content-Type": o.contentType || (content instanceof Blob && content.type) || "application/octet-stream" };
        if (o.record)
            headers["X-AIApp-Provenance"] = o.record;
        const resp = await this.fetchImpl(this.url("api/admin/provenance/verify"), { method: "POST", headers, body: content, cache: "no-store" });
        const text = await resp.text();
        let body;
        try {
            body = JSON.parse(text);
        }
        catch {
            body = {};
        }
        if (!resp.ok)
            throw new AIAppError(resp.status, body.error || "http_" + resp.status, body.message || body.error || resp.statusText, "");
        return body;
    }
    /** Ends the app's running tuning run (Operator). */
    stopTuning(app) { return this.send("POST", "api/admin/" + appPath(app, "tuning/stop"), undefined, {}); }
    /** Approves a proposed prompt, which becomes the prompt's active version, or rejects it (local Admin). */
    decideTuning(app, id, verb, note = "") {
        return this.send("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/" + verb), undefined, { note });
    }
    /** Tries a proposed prompt on `share` percent (1 to 50) of the app's live requests before a decision; the quality judge grades both sides (Admin, ADR 0139). */
    trialTuning(app, id, share) {
        return this.send("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/trial"), undefined, { share });
    }
    /** Ends a proposal's live trial; its record keeps both sides (Admin). */
    endTuningTrial(app, id) {
        return this.send("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/end-trial"), undefined, {});
    }
    /** An app's saved generated pages (Viewer). */
    pages(app) { return this.get("apps/" + encodeURIComponent(app) + "/pages"); }
    /** One saved page, with its blocks (Viewer). */
    page(app, id) { return this.get("apps/" + encodeURIComponent(app) + "/pages/" + encodeURIComponent(id)); }
    /** Deletes a saved page (Admin). */
    deletePage(app, id) { return this.send("DELETE", "api/admin/apps/" + encodeURIComponent(app) + "/pages/" + encodeURIComponent(id)); }
    /** Closes a realtime session and stops its calls (Operator). */
    closeRealtime(id) { return this.send("POST", "api/admin/realtime/" + encodeURIComponent(id) + "/close"); }
    logs(app, limit = 500) { return this.get(appPath(app, "logs"), { limit }); }
    /** Live answer quality: the pass rate against the app's quality: criteria. */
    quality(app) { return this.get(appPath(app, "quality")); }
    evals(app, limit = 30) { return this.get(appPath(app, "evals"), { limit }); }
    evalRun(app, id = "latest") { return this.get(appPath(app, "evals/" + encodeURIComponent(id))); }
    /** The evaluation cases of the deployed version, and the progress of a run started with startEvals. */
    evalState(app) { return this.get(appPath(app, "evals/run")); }
    /** Kafka bridges: state, records copied and the last problem. */
    kafka(app) { return this.get(appPath(app, "kafka")); }
    /** Customer organizations of an app that keeps tenants apart: what each uses, and its limits (operator role). */
    tenants(app) { return this.get(appPath(app, "tenants")); }
    dead(app) { return this.get(appPath(app, "dead")); }
    /** The app's watches for unusual values: latest value, usual range and recent triggers (ADR 0106). */
    watch(app) {
        return this.get(appPath(app, "watch"));
    }
    jobs(app) { return this.get(appPath(app, "jobs")); }
    cron(app) { return this.get(appPath(app, "cron")); }
    sources(app) { return this.get(appPath(app, "connectors")); }
    topics(app) { return this.get(appPath(app, "topics")); }
    approvals(app) { return this.get(appPath(app, "approvals")); }
    /** Mission control: the agent mesh, traffic between agents, the human inbox, cost and work per agent. */
    mesh(since = "24h") { return this.get("mesh", { since }); }
    /** One agent of the mesh, with its skills, topics and permissions. */
    agent(name) { return this.get("agents/" + encodeURIComponent(name)); }
    /** The server-wide audit log (auditor and admin roles). */
    audit(q = {}) { return this.get("audit", q); }
    auditExport() { return this.get("audit/export"); }
    // Actions (operator and admin roles).
    replayDead(app, topic) { return this.act(appPath(app, "dead/" + encodeURIComponent(topic) + "/replay")); }
    purgeDead(app, topic) { return this.act(appPath(app, "dead/" + encodeURIComponent(topic) + "/purge")); }
    retryJob(app, id) { return this.act(appPath(app, "jobs/" + encodeURIComponent(id) + "/retry")); }
    cancelJob(app, id) { return this.act(appPath(app, "jobs/" + encodeURIComponent(id) + "/cancel")); }
    runCron(app, name) { return this.act(appPath(app, "cron/" + encodeURIComponent(name) + "/run")); }
    /** What the app remembers (ADR 0107): counts, limits, procedures and, with subject, that person's memory. Admin only. */
    memory(app, o = {}) {
        return this.get(appPath(app, "memory"), { subject: o.subject, tenant: o.tenant });
    }
    /** Turns episodes into facts now (memory.summarize, ADR 0134): one person's, or everyone's with new episodes. Admin only. */
    summarizeMemory(app, o = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "memory/summarize"), undefined, { subject: o.subject || "", tenant: o.tenant || "" });
    }
    /** Deletes one memory (id), all of a person's (subject without id), or a procedure (kind "procedure" and id). Audited. */
    forgetMemory(app, o) {
        const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
        return this.send("DELETE", "api/admin/" + appPath(app, "memory") + (q ? "?" + q : ""));
    }
    /** Learned skills (ADR 0108): which version runs, proposals waiting for a person, uses and failures. */
    skills(app) { return this.get(appPath(app, "skills")); }
    /** One learned skill: every version (steps, answer, warnings), test and result. */
    skill(app, name) { return this.get(appPath(app, "skills/" + encodeURIComponent(name))); }
    /** Lets a version run (default the newest); one made from untrusted work needs acceptUntrusted. Admin only, audited. */
    approveSkill(app, name, o = {}) {
        return this.skillAction(app, name, "approve", { version: o.version ?? 0, accept_untrusted: !!o.acceptUntrusted });
    }
    rejectSkill(app, name, o = {}) {
        return this.skillAction(app, name, "reject", { version: o.version ?? 0, reason: o.reason ?? "" });
    }
    /** Runs the approved version before the current one. */
    rollbackSkill(app, name) { return this.skillAction(app, name, "rollback", {}); }
    /** Stops the skill: no version runs until one is approved again. */
    retireSkill(app, name) { return this.skillAction(app, name, "retire", {}); }
    /** Adds a test: { name, inputs, results, calls: [{tool, arguments}], answer }. Every version is checked against it. */
    addSkillTest(app, name, test) { return this.skillAction(app, name, "tests", test); }
    deleteSkillTest(app, name, id) {
        return this.send("DELETE", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name) + "/tests/" + encodeURIComponent(id)));
    }
    deleteSkill(app, name) { return this.send("DELETE", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name))); }
    /** Clean records (ADR 0110): each table's clean: setting, and the records waiting for a person. */
    cleanReviews(app) { return this.get(appPath(app, "clean")); }
    cleanReview(app, id) { return this.get(appPath(app, "clean/" + encodeURIComponent(id))); }
    /** same (merge into match, default the best candidate), new (store it) or discard. Admin only, audited. */
    decideClean(app, id, decision, o = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "clean/" + encodeURIComponent(id) + "/decide"), undefined, { decision, match: o.match ?? "", note: o.note ?? "" });
    }
    /** What clean would do with a record: nothing is written. */
    tryClean(app, table, record, o = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "clean/try"), undefined, { table, record, tenant: o.tenant ?? "" });
    }
    /** Indexes the records written without clean, so duplicates of them are found. */
    reindexClean(app, table, o = {}) {
        return this.send("POST", "api/admin/" + appPath(app, "clean/reindex"), undefined, { table, tenant: o.tenant ?? "" });
    }
    /** Approved metrics (ADR 0111): the app's insights.metrics, with their definitions. */
    metrics(app) { return this.get(appPath(app, "metrics")); }
    /** The SQL a metric query compiles to and, for databases, its rows (run: false for the SQL only). Admin only, audited when run. */
    queryMetric(app, q) {
        return this.send("POST", "api/admin/" + appPath(app, "metrics/query"), undefined, q);
    }
    /** The knowledge graph (ADR 0112): its graph: setting, size and most named entities. Admin only. */
    graph(app) { return this.get(appPath(app, "graph")); }
    /** Entities whose name contains q. */
    graphEntities(app, q = "", limit = 0) { return this.get(appPath(app, "graph/entities"), { q, limit: limit ? String(limit) : "" }); }
    /** What an entity (an id or a name) relates to; filter narrows the passages, as search's filter. */
    graphEntity(app, id, o = {}) {
        return this.get(appPath(app, "graph/entities/" + encodeURIComponent(id)), { hops: o.hops ? String(o.hops) : "", relation: o.relation ?? "", ...(o.filter ?? {}) });
    }
    /** The entities a question names and the facts an answer would get. */
    askGraph(app, b) {
        return this.send("POST", "api/admin/" + appPath(app, "graph/ask"), undefined, b);
    }
    deleteCleanReview(app, id) { return this.send("DELETE", "api/admin/" + appPath(app, "clean/" + encodeURIComponent(id))); }
    skillAction(app, name, action, payload) {
        return this.send("POST", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name) + "/" + action), undefined, payload);
    }
    /** Starts a watch's job now with a made-up unusual value, to try its handler. */
    testWatch(app, name) { return this.act(appPath(app, "watch/" + encodeURIComponent(name) + "/test")); }
    syncSources(app) { return this.act(appPath(app, "connectors/sync")); }
    /** Tells a connector source which documents changed (object keys, blob names, row ids), or to sync in full. Each is looked up at the source and indexed or removed within about a second. */
    sourceChanged(app, source, changed, full = false) { return this.send("POST", "api/admin/" + appPath(app, "connectors/changes"), undefined, { source, changed, full }); }
    /** The tones an app's style offers people (style.people), how many chose each, and who (operators). */
    tones(app) { return this.get(appPath(app, "tones")); }
    /** Chooses a person's tone for them ("" forgets their choice). */
    setTone(app, subject, tone, tenant = "") { return this.send("POST", "api/admin/" + appPath(app, "tones"), undefined, { subject, tenant, tone }); }
    /** Which tier a model with tiers gives a question, and why; with by: examples, the nearest examples too. Local Admins only. */
    tierPreview(app, model, text) {
        return this.send("POST", "api/admin/" + appPath(app, "models/" + encodeURIComponent(model) + "/tier"), undefined, { text });
    }
    /** Asks a model's easy tier questions with known answers: those it gets right are easy examples, the others hard, for by: examples. One answer a question. Local Admins only. */
    learnTiers(app, model, questions) {
        return this.send("POST", "api/admin/" + appPath(app, "models/" + encodeURIComponent(model) + "/tiers/learn"), undefined, { questions });
    }
    /** Runs the deployed version's evaluation cases on the server; follow it with evalState. */
    startEvals(app, q = {}) { return this.send("POST", "api/admin/" + appPath(app, "evals/run"), undefined, q); }
    stopEvals(app) { return this.act(appPath(app, "evals/stop")); }
    /** The kill switch: freeze an agent (or every agent, with no name), with a reason everyone it stops sees. */
    /** Concerns people reported about an app (auditor role); resolving one needs the operator role and a note. */
    concerns(app, state = "open") { return this.get(appPath(app, "concerns"), { state }); }
    resolveConcern(app, id, note) { return this.act(appPath(app, "concerns/" + encodeURIComponent(id) + "/resolve"), note); }
    freeze(reason, agent = "") { return this.act(agent ? "agents/" + encodeURIComponent(agent) + "/freeze" : "mesh/freeze", reason); }
    unfreeze(agent = "") { return this.act(agent ? "agents/" + encodeURIComponent(agent) + "/unfreeze" : "mesh/unfreeze"); }
}
function appPath(app, rest) {
    return "apps/" + encodeURIComponent(app) + "/" + rest;
}
