// ConsoleClient talks to the server's web console API: the local console
// (`aiapp console`) or the hosted one at /_console/ with sign-in. The
// console page itself is built on it. Reads go to /api/admin/...; actions are
// POSTs with the console's CSRF header; nothing else of the admin API is
// reachable (keys, secrets, deploys and backups stay on the CLI).

import { AIAppError } from "./client.js";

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
  can: { audit: boolean; act: boolean };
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
export const CONSOLE_ACTION_HEADER = "X-Aiapp-Console";

type Query = Record<string, string | number | undefined>;

export class ConsoleClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: ConsoleOptions = {}) {
    this.baseUrl = opts.baseUrl ?? "";
    const f = opts.fetch || (globalThis.fetch as typeof fetch | undefined);
    if (!f) throw new Error("no fetch available; pass one in ConsoleOptions.fetch");
    this.fetchImpl = (input, init) => f(input, init);
  }

  private url(path: string, query?: Query): string {
    let u = this.baseUrl + path;
    if (query) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") q.set(k, String(v));
      const s = q.toString();
      if (s) u += "?" + s;
    }
    return u;
  }

  private async send<T>(method: string, path: string, query?: Query, payload?: Record<string, unknown>): Promise<T> {
    const init: RequestInit = { method, cache: "no-store" };
    if (method !== "GET") {
      init.headers = { [CONSOLE_ACTION_HEADER]: "1", "Content-Type": "application/json" };
      init.body = JSON.stringify(payload ?? {});
    }
    const resp = await this.fetchImpl(this.url(path, query), init);
    const text = await resp.text();
    let body: unknown = undefined;
    try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
    if (!resp.ok) {
      const b = (body && typeof body === "object" ? body : {}) as { error?: string; message?: string };
      throw new AIAppError(resp.status, b.error || "http_" + resp.status, b.message || b.error || resp.statusText, "");
    }
    return body as T;
  }

  /** GETs an admin API path the console allows, e.g. "apps" or "apps/hr/jobs". */
  get<T = unknown>(path: string, query?: Query): Promise<T> {
    return this.send<T>("GET", "api/admin/" + path, query);
  }

  /** Downloads a model in the background: a catalog model by name, or one from a cloud bucket
   * (s3://BUCKET/KEY or azblob://ACCOUNT/CONTAINER/KEY; KEY/ for a folder) with its sha256,
   * optionally an adapter for a stored base model (needs AI App Server 4.5.0 for buckets). */
  downloadModel(name: string, from?: { url: string; sha256: string; base?: string; version?: string }) {
    return this.send<Record<string, any>>("POST", "api/admin/models/" + encodeURIComponent(name) + "/download", undefined, from || {});
  }
  /** Sets or clears a stored model's base (it is an adapter for that model) and version label. */
  labelModel(name: string, base = "", version = "") {
    return this.send<Record<string, any>>("PUT", "api/admin/models/" + encodeURIComponent(name), undefined, { base, version });
  }

  /** POSTs a console action, e.g. "apps/hr/cron/nightly/run"; some take a reason (a freeze needs one). */
  act<T = unknown>(path: string, reason?: string): Promise<T> {
    return this.send<T>("POST", "api/admin/" + path, undefined, reason ? { reason } : undefined);
  }

  /** Who is signed in, and what they may do (401 when the session has ended). */
  me(): Promise<ConsoleMe> {
    return this.send<ConsoleMe>("GET", "me");
  }

  /** Signs out of the hosted console; returns the provider's sign-out URL, if any. */
  async signOut(): Promise<string> {
    const r = await this.send<{ end_session?: string }>("POST", "logout");
    return r.end_session || "";
  }

  // Reads.
  apps() { return this.get<{ apps: Array<Record<string, any>> }>("apps"); }
  traces(app = "", limit = 100) { return this.get<{ traces: Array<Record<string, any>> }>("traces", { limit, app }); }
  trace(id: string) { return this.get<Record<string, any>>("traces/" + encodeURIComponent(id)); }
  gateway() { return this.get<Record<string, any>>("gateway"); }
  /** The AI system register: each app's owner, purpose, risk, models, sources and versions. */
  register() { return this.get<{ systems: Array<Record<string, any>> }>("register"); }
  quota(app: string) { return this.get<Record<string, any>>("quotas/" + encodeURIComponent(app)); }
  /** Tokens and cost, grouped by person, team, model, route, app, tenant or day (operator role). */
  usage(q: { by?: string; app?: string; days?: number; from?: string; to?: string } = {}) {
    return this.get<{ from: string; to: string; by: string[]; rows: Array<Record<string, any>>; total: Record<string, any> }>("usage", q as Query);
  }
  versions(app: string) { return this.get<Record<string, any>>(appPath(app, "versions")); }
  /** The app's workers: how many run (with scale:, between min and max), calls answered and waiting. */
  workers(app: string) { return this.get<Record<string, any>>(appPath(app, "workers")); }
  /** The app's rollout in progress, or how its last one ended (404: none since the server started). */
  rollout(app: string) { return this.get<Record<string, any>>(appPath(app, "rollout")); }
  /** Roll out a version from the history beside the live one: shadow copies, then a growing share (ADR 0113). */
  startRollout(app: string, b: { to: string; shadow?: boolean; steps?: number[]; every?: string; min_calls?: number; manual?: boolean }) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "rollout"), undefined, b);
  }
  /** Make the new version the live one now, skipping any steps left. */
  promoteRollout(app: string) { return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "rollout/promote"), undefined, {}); }
  /** Stop the new version; the live one answers every call again. */
  withdrawRollout(app: string, reason = "") { return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "rollout/withdraw"), undefined, { reason }); }
  /** This server's part in a fleet (ADR 0115): hub (its sites) or site (its hub). */
  fleet() { return this.get<Record<string, any>>("fleet"); }
  /** Hub: registers a site; the join token in the answer is shown once. */
  addFleetSite(name: string) { return this.send<{ site: string; token: string; hub_key: string }>("POST", "api/admin/fleet/sites", undefined, { name }); }
  removeFleetSite(name: string) { return this.send<Record<string, any>>("DELETE", "api/admin/fleet/sites/" + encodeURIComponent(name)); }
  /** Hub: sends an app it runs, to every site or to these, from the next publish (needs AI App Server 4.5.0). */
  sendFleetApp(app: string, sites: string[] = []) { return this.send<Record<string, any>>("POST", "api/admin/fleet/apps", undefined, { app, sites }); }
  /** Hub: stops sending an app from the next publish; sites keep the version they run. */
  stopFleetApp(app: string) { return this.send<Record<string, any>>("DELETE", "api/admin/fleet/apps/" + encodeURIComponent(app)); }
  /** Hub: signs the governance, the model registry and the apps it sends as the next revision. */
  publishFleet(note = "") { return this.send<Record<string, any>>("POST", "api/admin/fleet/publish", undefined, { note }); }
  /** Hub: the signed bundle, to carry to a site with no link. */
  fleetBundle() { return this.get<Record<string, any>>("fleet/bundle"); }
  /** Site: joins a fleet; without hub, it takes bundles from files only. */
  joinFleet(token: string, hub = "") { return this.send<Record<string, any>>("POST", "api/admin/fleet/join", undefined, { token, hub }); }
  leaveFleet() { return this.send<Record<string, any>>("POST", "api/admin/fleet/leave", undefined, {}); }
  syncFleet() { return this.send<Record<string, any>>("POST", "api/admin/fleet/sync", undefined, {}); }
  /** Site: applies a signed bundle (the JSON of bundle.json). */
  importFleet(bundle: Record<string, any>) { return this.send<Record<string, any>>("POST", "api/admin/fleet/import", undefined, bundle); }
  /** Data residency (ADR 0116): where sensitive calls may go, each deployment's place, and counts by app. */
  residency() { return this.get<Record<string, any>>("residency"); }
  /** How a call with this text would be classified, and where it could go. Nothing is sent to a model. */
  checkResidency(app: string, model: string, text: string) { return this.send<Record<string, any>>("POST", "api/admin/residency/check", undefined, { app, model, text }); }
  /** Realtime connections (ADR 0117): the apps that take them, the live sessions, and counts. */
  realtime() { return this.get<Record<string, any>>("realtime"); }
  /** An app's promises, without what they are about or who they are for (Viewer). */
  loops(app: string, status = "open") { return this.get<Record<string, any>>("apps/" + encodeURIComponent(app) + "/loops", { status }); }
  /** Hands a loop over, gives it more time, cancels it or takes back a wrong proof (Operator). */
  loopDo(app: string, id: string, verb: "hand" | "extend" | "cancel" | "retract", body: Record<string, string>) {
    return this.send<Record<string, any>>("POST", "api/admin/apps/" + encodeURIComponent(app) + "/loops/" + encodeURIComponent(id) + "/" + verb, undefined, body);
  }
  /** An app's corrections, in a state ("" for all) (Viewer). */
  corrections(app: string, status = "") { return this.get<Record<string, any>>("apps/" + encodeURIComponent(app) + "/corrections", status ? { status } : undefined); }
  /** Approves, rejects or retires a correction (Operator). */
  decideCorrection(app: string, id: string, verb: "approve" | "reject" | "retire", reason = "") {
    return this.send<Record<string, any>>("POST", "api/admin/apps/" + encodeURIComponent(app) + "/corrections/" + encodeURIComponent(id) + "/" + verb, undefined, { reason });
  }
  /** An app's prompt tuning runs, newest first, with its prompts and how many eval cases it has (Viewer). */
  tunings(app: string) { return this.get<{ tunings: Array<Record<string, any>>; prompts: string[]; cases: number }>(appPath(app, "tuning")); }
  /** One tuning run, with the current and the proposed text (Viewer). */
  tuning(app: string, id: string) { return this.get<Record<string, any>>(appPath(app, "tuning/" + encodeURIComponent(id))); }
  /** Starts a tuning run of a prompt on the app's eval cases (Operator); follow it with tuning(app, id). */
  startTuning(app: string, prompt: string, q: { only?: string; candidates?: number } = {}) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tuning"), undefined, { prompt, ...q });
  }
  /** An app's failures kept as test data, in a state ("" for all), newest first (Viewer). */
  failures(app: string, status = "") { return this.get<Record<string, any>>(appPath(app, "failures"), status ? { status } : undefined); }
  /** Approves a failure, with the reviewer's edits, or rejects it (Operator). Approval is refused while personal data is in it. */
  decideFailure(app: string, id: string, verb: "approve" | "reject", o: { note?: string; input?: string; expect?: string; ideal?: string } = {}) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "failures/" + encodeURIComponent(id) + "/" + verb), undefined, { reason: o.note ?? "", ...o });
  }
  /** The approved failures as an evals/*.yaml file ("evals") or chat fine-tuning lines ("jsonl") (Viewer). */
  async exportFailures(app: string, format: "evals" | "jsonl" = "evals"): Promise<string> {
    const resp = await this.fetchImpl(this.url("api/admin/" + appPath(app, "failures/export"), { format }), { cache: "no-store" });
    const text = await resp.text();
    if (!resp.ok) {
      let msg = resp.statusText;
      try { msg = JSON.parse(text).error || msg; } catch { /* not JSON */ }
      throw new AIAppError(resp.status, "http_" + resp.status, msg, "");
    }
    return text;
  }
  /** The certificate content is marked with, and the apps that mark (Viewer). */
  provenance() { return this.get<Record<string, any>>("provenance"); }
  /** A dry run of one of an app's routes (Operator; ADR 0124): what it would change and do, as someone with roles. */
  /** The app's live voice and its recent sessions (ADR 0125). */
  voice(app: string) { return this.get<Record<string, any>>(appPath(app, "voice")); }
  /** A kept voice transcript or recording; the reason is recorded in the audit log (Operator). */
  voiceFile(app: string, name: string, reason: string, tenant = "") {
    return this.send<{ name: string; content_type: string; size: number; data_b64: string }>("POST", "api/admin/" + appPath(app, "voice/file"), undefined, { name, tenant, reason });
  }
  dryRun(app: string, o: { route: string; method?: string; body?: unknown; roles?: string[] }) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "dryrun"), undefined, { route: o.route, method: o.method || "POST", body: o.body, roles: o.roles || [] });
  }
  /** Proves what holds in the agents' limits and model routing, with Z3 (ADR 0123); smt includes each query's SMT-LIB script. */
  proofs(o: { smt?: boolean } = {}) { return this.get<ProofReport>("proofs", o.smt ? { smt: "1" } : undefined); }
  /** Was this content made here? Send the bytes exactly as they came, and the X-AIApp-Provenance record if there is one (Viewer). */
  async verifyContent(content: Blob | ArrayBuffer | Uint8Array | string, o: { contentType?: string; record?: string } = {}): Promise<Record<string, any>> {
    const headers: Record<string, string> = { [CONSOLE_ACTION_HEADER]: "1", "Content-Type": o.contentType || (content instanceof Blob && content.type) || "application/octet-stream" };
    if (o.record) headers["X-AIApp-Provenance"] = o.record;
    const resp = await this.fetchImpl(this.url("api/admin/provenance/verify"), { method: "POST", headers, body: content as BodyInit, cache: "no-store" });
    const text = await resp.text();
    let body: any; try { body = JSON.parse(text); } catch { body = {}; }
    if (!resp.ok) throw new AIAppError(resp.status, body.error || "http_" + resp.status, body.message || body.error || resp.statusText, "");
    return body;
  }
  /** Ends the app's running tuning run (Operator). */
  stopTuning(app: string) { return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tuning/stop"), undefined, {}); }
  /** Approves a proposed prompt, which becomes the prompt's active version, or rejects it (local Admin). */
  decideTuning(app: string, id: string, verb: "approve" | "reject", note = "") {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/" + verb), undefined, { note });
  }
  /** Tries a proposed prompt on `share` percent (1 to 50) of the app's live requests before a decision; the quality judge grades both sides (Admin, ADR 0139). */
  trialTuning(app: string, id: string, share: number) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/trial"), undefined, { share });
  }
  /** Ends a proposal's live trial; its record keeps both sides (Admin). */
  endTuningTrial(app: string, id: string) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tuning/" + encodeURIComponent(id) + "/end-trial"), undefined, {});
  }
  /** An app's saved generated pages (Viewer). */
  pages(app: string) { return this.get<Record<string, any>>("apps/" + encodeURIComponent(app) + "/pages"); }
  /** One saved page, with its blocks (Viewer). */
  page(app: string, id: string) { return this.get<Record<string, any>>("apps/" + encodeURIComponent(app) + "/pages/" + encodeURIComponent(id)); }
  /** Deletes a saved page (Admin). */
  deletePage(app: string, id: string) { return this.send<Record<string, any>>("DELETE", "api/admin/apps/" + encodeURIComponent(app) + "/pages/" + encodeURIComponent(id)); }
  /** Closes a realtime session and stops its calls (Operator). */
  closeRealtime(id: string) { return this.send<Record<string, any>>("POST", "api/admin/realtime/" + encodeURIComponent(id) + "/close"); }
  logs(app: string, limit = 500) { return this.get<{ records: Array<Record<string, any>> }>(appPath(app, "logs"), { limit }); }
  /** Live answer quality: the pass rate against the app's quality: criteria. */
  quality(app: string) { return this.get<Record<string, any>>(appPath(app, "quality")); }
  evals(app: string, limit = 30) { return this.get<{ runs: Array<Record<string, any>> }>(appPath(app, "evals"), { limit }); }
  evalRun(app: string, id = "latest") { return this.get<Record<string, any>>(appPath(app, "evals/" + encodeURIComponent(id))); }
  /** The evaluation cases of the deployed version, and the progress of a run started with startEvals. */
  evalState(app: string) { return this.get<{ cases: Array<Record<string, any>>; progress?: Record<string, any>; problem?: string }>(appPath(app, "evals/run")); }
  /** Kafka bridges: state, records copied and the last problem. */
  kafka(app: string) { return this.get<{ bridges: Array<Record<string, any>> }>(appPath(app, "kafka")); }
  /** Customer organizations of an app that keeps tenants apart: what each uses, and its limits (operator role). */
  tenants(app: string) { return this.get<{ isolated: boolean; tenants: Array<Record<string, any>>; each: Record<string, any> }>(appPath(app, "tenants")); }
  dead(app: string) { return this.get<{ dead: Array<Record<string, any>> }>(appPath(app, "dead")); }
  /** The app's watches for unusual values: latest value, usual range and recent triggers (ADR 0106). */
  watch(app: string) {
    return this.get<{ declared: number; running: boolean; watches: Array<Record<string, any>>; triggers: Array<Record<string, any>> }>(appPath(app, "watch"));
  }
  jobs(app: string) { return this.get<Record<string, any>>(appPath(app, "jobs")); }
  cron(app: string) { return this.get<Record<string, any>>(appPath(app, "cron")); }
  sources(app: string) { return this.get<Record<string, any>>(appPath(app, "connectors")); }
  topics(app: string) { return this.get<Record<string, any>>(appPath(app, "topics")); }
  approvals(app: string) { return this.get<Record<string, any>>(appPath(app, "approvals")); }
  /** Mission control: the agent mesh, traffic between agents, the human inbox, cost and work per agent. */
  mesh(since = "24h") { return this.get<Record<string, any>>("mesh", { since }); }
  /** One agent of the mesh, with its skills, topics and permissions. */
  agent(name: string) { return this.get<Record<string, any>>("agents/" + encodeURIComponent(name)); }
  /** The server-wide audit log (auditor and admin roles). */
  audit(q: AuditQuery = {}) { return this.get<{ records: Array<Record<string, any>> }>("audit", q as Query); }
  auditExport() { return this.get<{ sinks: Array<Record<string, any>> }>("audit/export"); }

  // Actions (operator and admin roles).
  replayDead(app: string, topic: string) { return this.act(appPath(app, "dead/" + encodeURIComponent(topic) + "/replay")); }
  purgeDead(app: string, topic: string) { return this.act(appPath(app, "dead/" + encodeURIComponent(topic) + "/purge")); }
  retryJob(app: string, id: string) { return this.act(appPath(app, "jobs/" + encodeURIComponent(id) + "/retry")); }
  cancelJob(app: string, id: string) { return this.act(appPath(app, "jobs/" + encodeURIComponent(id) + "/cancel")); }
  runCron(app: string, name: string) { return this.act(appPath(app, "cron/" + encodeURIComponent(name) + "/run")); }
  /** What the app remembers (ADR 0107): counts, limits, procedures and, with subject, that person's memory. Admin only. */
  memory(app: string, o: { subject?: string; tenant?: string } = {}) {
    return this.get<Record<string, any>>(appPath(app, "memory"), { subject: o.subject, tenant: o.tenant });
  }
  /** Turns episodes into facts now (memory.summarize, ADR 0134): one person's, or everyone's with new episodes. Admin only. */
  summarizeMemory(app: string, o: { subject?: string; tenant?: string } = {}) {
    return this.send<{ people: number; episodes: number; facts: number; summaries: { subject: string; episodes: number; facts: string[] }[] }>(
      "POST", "api/admin/" + appPath(app, "memory/summarize"), undefined, { subject: o.subject || "", tenant: o.tenant || "" });
  }
  /** Deletes one memory (id), all of a person's (subject without id), or a procedure (kind "procedure" and id). Audited. */
  forgetMemory(app: string, o: { subject?: string; tenant?: string; id?: string; kind?: string }) {
    const q = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();
    return this.send("DELETE", "api/admin/" + appPath(app, "memory") + (q ? "?" + q : "")) as Promise<{ deleted: number }>;
  }
  /** Learned skills (ADR 0108): which version runs, proposals waiting for a person, uses and failures. */
  skills(app: string) { return this.get<{ on: boolean; skills: Array<Record<string, any>>; waiting: number }>(appPath(app, "skills")); }
  /** One learned skill: every version (steps, answer, warnings), test and result. */
  skill(app: string, name: string) { return this.get<Record<string, any>>(appPath(app, "skills/" + encodeURIComponent(name))); }
  /** Lets a version run (default the newest); one made from untrusted work needs acceptUntrusted. Admin only, audited. */
  approveSkill(app: string, name: string, o: { version?: number; acceptUntrusted?: boolean } = {}) {
    return this.skillAction(app, name, "approve", { version: o.version ?? 0, accept_untrusted: !!o.acceptUntrusted });
  }
  rejectSkill(app: string, name: string, o: { version?: number; reason?: string } = {}) {
    return this.skillAction(app, name, "reject", { version: o.version ?? 0, reason: o.reason ?? "" });
  }
  /** Runs the approved version before the current one. */
  rollbackSkill(app: string, name: string) { return this.skillAction(app, name, "rollback", {}); }
  /** Stops the skill: no version runs until one is approved again. */
  retireSkill(app: string, name: string) { return this.skillAction(app, name, "retire", {}); }
  /** Adds a test: { name, inputs, results, calls: [{tool, arguments}], answer }. Every version is checked against it. */
  addSkillTest(app: string, name: string, test: Record<string, unknown>) { return this.skillAction(app, name, "tests", test); }
  deleteSkillTest(app: string, name: string, id: string) {
    return this.send<Record<string, any>>("DELETE", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name) + "/tests/" + encodeURIComponent(id)));
  }
  deleteSkill(app: string, name: string) { return this.send<{ deleted: string }>("DELETE", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name))); }
  /** Clean records (ADR 0110): each table's clean: setting, and the records waiting for a person. */
  cleanReviews(app: string) { return this.get<{ tables: Record<string, any>; reviews: Array<Record<string, any>>; waiting: number }>(appPath(app, "clean")); }
  cleanReview(app: string, id: string) { return this.get<Record<string, any>>(appPath(app, "clean/" + encodeURIComponent(id))); }
  /** same (merge into match, default the best candidate), new (store it) or discard. Admin only, audited. */
  decideClean(app: string, id: string, decision: "same" | "new" | "discard", o: { match?: string; note?: string } = {}) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "clean/" + encodeURIComponent(id) + "/decide"), undefined,
      { decision, match: o.match ?? "", note: o.note ?? "" });
  }
  /** What clean would do with a record: nothing is written. */
  tryClean(app: string, table: string, record: Record<string, unknown>, o: { tenant?: string } = {}) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "clean/try"), undefined, { table, record, tenant: o.tenant ?? "" });
  }
  /** Indexes the records written without clean, so duplicates of them are found. */
  reindexClean(app: string, table: string, o: { tenant?: string } = {}) {
    return this.send<{ table: string; records: number }>("POST", "api/admin/" + appPath(app, "clean/reindex"), undefined, { table, tenant: o.tenant ?? "" });
  }
  /** Approved metrics (ADR 0111): the app's insights.metrics, with their definitions. */
  metrics(app: string) { return this.get<{ metrics: Array<Record<string, any>>; grains: string[] }>(appPath(app, "metrics")); }
  /** The SQL a metric query compiles to and, for databases, its rows (run: false for the SQL only). Admin only, audited when run. */
  queryMetric(app: string, q: { metrics: string[]; by?: string[]; where?: Record<string, unknown>; from?: string; to?: string; order?: string; limit?: number; tenant?: string; run?: boolean }) {
    return this.send<{ sql: string; database: string; columns: string[]; rows?: string[][]; truncated?: boolean; ran: boolean; time?: string }>(
      "POST", "api/admin/" + appPath(app, "metrics/query"), undefined, q);
  }
  /** The knowledge graph (ADR 0112): its graph: setting, size and most named entities. Admin only. */
  graph(app: string) { return this.get<{ graph: Record<string, any> | null; stats: { entities: number; relations: number; documents: number }; top: Array<Record<string, any>> }>(appPath(app, "graph")); }
  /** Entities whose name contains q. */
  graphEntities(app: string, q = "", limit = 0) { return this.get<{ entities?: Array<Record<string, any>> }>(appPath(app, "graph/entities"), { q, limit: limit ? String(limit) : "" }); }
  /** What an entity (an id or a name) relates to; filter narrows the passages, as search's filter. */
  graphEntity(app: string, id: string, o: { hops?: number; relation?: string; filter?: Record<string, string> } = {}) {
    return this.get<{ entities?: Array<Record<string, any>>; edges?: Array<Record<string, any>>; facts?: Array<Record<string, any>> }>(
      appPath(app, "graph/entities/" + encodeURIComponent(id)), { hops: o.hops ? String(o.hops) : "", relation: o.relation ?? "", ...(o.filter ?? {}) });
  }
  /** The entities a question names and the facts an answer would get. */
  askGraph(app: string, b: { question: string; passages?: string[]; hops?: number; filter?: Record<string, string>; limit?: number }) {
    return this.send<{ entities?: Array<Record<string, any>>; edges?: Array<Record<string, any>>; facts?: Array<Record<string, any>> }>(
      "POST", "api/admin/" + appPath(app, "graph/ask"), undefined, b);
  }
  deleteCleanReview(app: string, id: string) { return this.send<{ deleted: string }>("DELETE", "api/admin/" + appPath(app, "clean/" + encodeURIComponent(id))); }
  private skillAction(app: string, name: string, action: string, payload: Record<string, unknown>) {
    return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "skills/" + encodeURIComponent(name) + "/" + action), undefined, payload);
  }
  /** Starts a watch's job now with a made-up unusual value, to try its handler. */
  testWatch(app: string, name: string) { return this.act(appPath(app, "watch/" + encodeURIComponent(name) + "/test")) as Promise<Record<string, any>>; }
  syncSources(app: string) { return this.act(appPath(app, "connectors/sync")); }
  /** Tells a connector source which documents changed (object keys, blob names, row ids), or to sync in full. Each is looked up at the source and indexed or removed within about a second. */
  sourceChanged(app: string, source: string, changed: string[], full = false) { return this.send<{ accepted: number; full: boolean }>("POST", "api/admin/" + appPath(app, "connectors/changes"), undefined, { source, changed, full }); }
  /** The tones an app's style offers people (style.people), how many chose each, and who (operators). */
  tones(app: string) { return this.get<{ tones: Array<{ name: string; tone: string }>; counts: Record<string, number>; people: Array<{ subject: string; tenant?: string; tone: string }> }>(appPath(app, "tones")); }
  /** Chooses a person's tone for them ("" forgets their choice). */
  setTone(app: string, subject: string, tone: string, tenant = "") { return this.send<Record<string, any>>("POST", "api/admin/" + appPath(app, "tones"), undefined, { subject, tenant, tone }); }
  /** Which tier a model with tiers gives a question, and why; with by: examples, the nearest examples too. Local Admins only. */
  tierPreview(app: string, model: string, text: string) {
    return this.send<{ tier: "easy" | "hard"; model: string; reason: string; note?: string; nearest?: Array<{ q: string; tier: string; similarity: number }> }>("POST", "api/admin/" + appPath(app, "models/" + encodeURIComponent(model) + "/tier"), undefined, { text });
  }
  /** Asks a model's easy tier questions with known answers: those it gets right are easy examples, the others hard, for by: examples. One answer a question. Local Admins only. */
  learnTiers(app: string, model: string, questions: Array<{ q: string; a: string }>) {
    return this.send<{ examples: Array<{ q: string; tier: "easy" | "hard"; got?: string; error?: string }>; easy: number; hard: number; model: string; cost_usd: number }>("POST", "api/admin/" + appPath(app, "models/" + encodeURIComponent(model) + "/tiers/learn"), undefined, { questions });
  }
  /** Runs the deployed version's evaluation cases on the server; follow it with evalState. */
  startEvals(app: string, q: { only?: string; label?: string } = {}) { return this.send<{ progress: Record<string, any> }>("POST", "api/admin/" + appPath(app, "evals/run"), undefined, q); }
  stopEvals(app: string) { return this.act(appPath(app, "evals/stop")); }
  /** The kill switch: freeze an agent (or every agent, with no name), with a reason everyone it stops sees. */
  /** Concerns people reported about an app (auditor role); resolving one needs the operator role and a note. */
  concerns(app: string, state = "open") { return this.get<{ concerns: Array<Record<string, any>> }>(appPath(app, "concerns"), { state }); }
  resolveConcern(app: string, id: string, note: string) { return this.act(appPath(app, "concerns/" + encodeURIComponent(id) + "/resolve"), note); }
  freeze(reason: string, agent = "") { return this.act(agent ? "agents/" + encodeURIComponent(agent) + "/freeze" : "mesh/freeze", reason); }
  unfreeze(agent = "") { return this.act(agent ? "agents/" + encodeURIComponent(agent) + "/unfreeze" : "mesh/unfreeze"); }
}

function appPath(app: string, rest: string): string {
  return "apps/" + encodeURIComponent(app) + "/" + rest;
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
