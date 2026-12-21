// Web components for AI App Server apps:
//   <aiapp-chat app="hr-bot"></aiapp-chat>
//   <aiapp-upload app="invoices" route="/extract"></aiapp-upload>
//   <aiapp-approvals app="support"></aiapp-approvals>
// Load with <script type="module" src="https://YOUR-SERVER/_sdk/aiapp.js"></script>.
// Theme with CSS variables (--aiapp-accent, --aiapp-bg, --aiapp-fg, --aiapp-muted,
// --aiapp-border, --aiapp-radius, --aiapp-font) and ::part(...).
import { AIAppClient, AIAppError } from "./client.js";
import { renderPage, VIEW_STYLE } from "./view.js";
const BASE_STYLE = `
:host { --a: var(--aiapp-accent, #2f6feb); --bg: var(--aiapp-bg, #fff); --fg: var(--aiapp-fg, #1d1d1f);
  --mut: var(--aiapp-muted, #6b6b73); --bd: var(--aiapp-border, #e3e3e8); --r: var(--aiapp-radius, 10px);
  display: block; font: 14px/1.5 var(--aiapp-font, system-ui, -apple-system, "Segoe UI", sans-serif); color: var(--fg); }
@media (prefers-color-scheme: dark) { :host(:not([theme="light"])) { --bg: var(--aiapp-bg, #1d1d20); --fg: var(--aiapp-fg, #ececf1);
  --mut: var(--aiapp-muted, #9a9aa3); --bd: var(--aiapp-border, #2e2e33); --a: var(--aiapp-accent, #6ea0ff); } }
* { box-sizing: border-box; }
.box { background: var(--bg); border: 1px solid var(--bd); border-radius: var(--r); }
button { font: inherit; border: 0; border-radius: calc(var(--r) - 4px); padding: 8px 14px; background: var(--a); color: #fff; cursor: pointer; }
button[disabled] { opacity: .5; cursor: default; }
button.ghost { background: transparent; color: var(--fg); border: 1px solid var(--bd); }
.err { color: #c62828; } .muted { color: var(--mut); }
textarea, input[type=text] { font: inherit; color: var(--fg); background: transparent; border: 1px solid var(--bd); border-radius: calc(var(--r) - 4px); padding: 8px 10px; }
`;
/** Shared attributes: app, base-url, api-key; property tokenProvider for sign-in tokens. */
class AIAppElement extends HTMLElement {
    static get observedAttributes() { return ["app", "base-url", "api-key"]; }
    constructor() {
        super();
        this.root = this.attachShadow({ mode: "open" });
    }
    attributeChangedCallback() { this._client = undefined; }
    get client() {
        if (!this._client) {
            const app = this.getAttribute("app");
            if (!app)
                throw new Error(`<${this.localName}> needs an app attribute`);
            this._client = new AIAppClient({
                app,
                baseUrl: this.getAttribute("base-url") || scriptOrigin(),
                apiKey: this.getAttribute("api-key") || undefined,
                token: this.tokenProvider,
                fetch: this.fetchImpl,
            });
        }
        return this._client;
    }
    emit(name, detail) {
        this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
    }
    errorText(e) {
        if (e instanceof AIAppError) {
            if (e.status === 401)
                this.emit("aiapp-auth-required", { error: e });
            return e.message;
        }
        return "Something went wrong. Please try again.";
    }
}
// The origin the bundle was loaded from, so <script src="https://server/_sdk/aiapp.js">
// talks to that server without a base-url attribute.
const SCRIPT_ORIGIN = (() => {
    try {
        return new URL(import.meta.url).origin;
    }
    catch {
        return "";
    }
})();
function scriptOrigin() {
    return SCRIPT_ORIGIN && SCRIPT_ORIGIN !== "null" && SCRIPT_ORIGIN.startsWith("http") ? SCRIPT_ORIGIN : undefined;
}
export function escapeHTML(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
/** Escapes text, keeps line breaks, bold and inline code, and links [n] to citations. */
export function renderAnswer(text, citations = []) {
    const known = new Set(citations.map((c) => c.n));
    return escapeHTML(text)
        .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`\n]+)`/g, "<code>$1</code>")
        .replace(/\[(\d{1,3})\]/g, (m, n) => (known.has(+n) ? `<sup class="cite" data-n="${n}">[${n}]</sup>` : m))
        .replace(/\n/g, "<br>");
}
/**
 * How many of the answer's statements its sources back, from the end metadata's
 * claims (claims: {check: true}); the ones they don't, in a list. Nothing when the
 * server gave no confidence: a score is only shown where it is reliable.
 */
export function renderClaims(metadata) {
    const c = metadata.claims;
    if (!c || typeof c.confidence !== "number" || !Array.isArray(c.claims) || !c.claims.length)
        return "";
    const backed = c.claims.filter((x) => x.verdict === "supported").length;
    const weak = c.claims.filter((x) => x.verdict !== "supported");
    const label = { partial: "partly backed", unsupported: "not in the sources", contradicted: "the sources say otherwise", unclear: "not checked" };
    const list = weak.map((x) => `<li>${escapeHTML(x.text.replace(/\s*\[\d{1,3}\]/g, ""))} <span class="muted">(${label[x.verdict] ?? escapeHTML(x.verdict)})</span></li>`).join("");
    return `<div class="claims" part="claims">${backed} of ${c.claims.length} statements are backed by the sources.` +
        (weak.length ? `<details><summary>Check these</summary><ul>${list}</ul></details>` : "") + "</div>";
}
function sessionKey(app) { return "aiapp-session:" + app; }
function newSession() {
    const c = globalThis.crypto;
    return c?.randomUUID ? c.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
}
/**
 * <aiapp-chat app="hr-bot" heading="HR assistant" placeholder="Ask about leave..." route="/chat">
 * Streams answers with citations. Attribute memory="none" sends no session id;
 * the default keeps one conversation per app in sessionStorage. When the app
 * checks claims, the answer says how many its sources back; claims="hide" leaves that out. With the corrections attribute
 * (apps with corrections:), each answer has "Correct this answer", which sends what is right for approval.
 * Events: aiapp-answer (ChatResult), aiapp-correction ({text, invocationId}), aiapp-error ({error}), aiapp-auth-required.
 */
export class AIAppChat extends AIAppElement {
    constructor() {
        super(...arguments);
        this.busy = false;
    }
    connectedCallback() {
        if (this.log)
            return;
        this.root.innerHTML = `<style>${BASE_STYLE}
      .box { display: flex; flex-direction: column; height: var(--aiapp-height, 480px); }
      header { padding: 10px 14px; border-bottom: 1px solid var(--bd); font-weight: 600; }
      .log { flex: 1; overflow: auto; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
      .msg { max-width: 85%; padding: 8px 12px; border-radius: var(--r); white-space: normal; word-wrap: break-word; }
      .user { align-self: flex-end; background: var(--a); color: #fff; }
      .bot { align-self: flex-start; background: color-mix(in srgb, var(--fg) 6%, transparent); }
      .cite { color: var(--a); cursor: default; }
      .sources { margin-top: 6px; font-size: 12px; color: var(--mut); }
      .sources li { margin: 0; }
      .claims { margin-top: 6px; font-size: 12px; color: var(--mut); } .claims ul { margin: 4px 0 0; padding-left: 18px; }
      form { display: flex; gap: 8px; padding: 10px; border-top: 1px solid var(--bd); }
      textarea { flex: 1; resize: none; min-height: 40px; max-height: 140px; }
      .empty { color: var(--mut); margin: auto; text-align: center; }
      code { font-size: 12px; }
      .fix { margin-top: 6px; font-size: 12px; } .fix summary { cursor: pointer; color: var(--mut); }
      .fix textarea { display: block; width: 100%; margin: 6px 0; min-height: 54px; } .fix button { padding: 4px 10px; }
    </style>
    <div class="box" part="container">
      ${this.getAttribute("heading") ? `<header part="header">${escapeHTML(this.getAttribute("heading"))}</header>` : ""}
      <div class="log" part="log" role="log" aria-live="polite"><div class="empty">${escapeHTML(this.getAttribute("intro") || "Ask a question.")}</div></div>
      <form part="form"><textarea rows="1" part="input" aria-label="Message"></textarea><button part="send">Send</button></form>
    </div>`;
        this.log = this.root.querySelector(".log");
        this.input = this.root.querySelector("textarea");
        this.send = this.root.querySelector("button");
        this.input.placeholder = this.getAttribute("placeholder") || "Type a message";
        this.root.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); this.submit(); });
        this.input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                this.submit();
            }
        });
    }
    session() {
        var _a;
        if (this.getAttribute("memory") === "none")
            return undefined;
        const key = sessionKey(this.getAttribute("app") || "");
        try {
            let s = sessionStorage.getItem(key);
            if (!s) {
                s = newSession();
                sessionStorage.setItem(key, s);
            }
            return s;
        }
        catch {
            return (_a = this)._s || (_a._s = newSession());
        }
    }
    /** Starts a new conversation. */
    reset() {
        try {
            sessionStorage.removeItem(sessionKey(this.getAttribute("app") || ""));
        }
        catch { /* none */ }
        this._s = undefined;
        this.log.innerHTML = "";
    }
    bubble(cls, html) {
        this.log.querySelector(".empty")?.remove();
        const el = document.createElement("div");
        el.className = "msg " + cls;
        el.setAttribute("part", "message " + cls);
        el.innerHTML = html;
        this.log.appendChild(el);
        this.log.scrollTop = this.log.scrollHeight;
        return el;
    }
    /** Sends a message as if typed (also usable from page code). */
    async ask(message) {
        const q = message.trim();
        if (!q || this.busy)
            return undefined;
        this.busy = true;
        this.send.disabled = true;
        this.bubble("user", escapeHTML(q).replace(/\n/g, "<br>"));
        const el = this.bubble("bot", '<span class="muted">…</span>');
        try {
            const res = await this.client.chat(q, {
                route: this.getAttribute("route") || "/chat",
                sessionId: this.session(),
                onText: (t) => { el.innerHTML = renderAnswer(t); this.log.scrollTop = this.log.scrollHeight; },
            });
            el.innerHTML = renderAnswer(res.text, res.citations);
            if (res.citations.length) {
                const used = res.citations.filter((c) => res.text.includes(`[${c.n}]`));
                const list = (used.length ? used : res.citations).map((c) => `<li>[${c.n}] ${escapeHTML(String(c.source))}${c.page ? `, page ${escapeHTML(String(c.page))}` : ""}</li>`).join("");
                el.insertAdjacentHTML("beforeend", `<ul class="sources" part="sources">${list}</ul>`);
            }
            if (this.getAttribute("claims") !== "hide")
                el.insertAdjacentHTML("beforeend", renderClaims(res.metadata));
            if (this.hasAttribute("corrections"))
                el.append(this.correctionForm(q, res));
            this.emit("aiapp-answer", res);
            return res;
        }
        catch (e) {
            el.innerHTML = `<span class="err">${escapeHTML(this.errorText(e))}</span>`;
            this.emit("aiapp-error", { error: e });
            return undefined;
        }
        finally {
            this.busy = false;
            this.send.disabled = false;
        }
    }
    /** "Correct this answer": sends what is right, with the question and the answer, for approval. */
    correctionForm(question, res) {
        const d = document.createElement("details");
        d.className = "fix";
        d.setAttribute("part", "correction");
        const sum = document.createElement("summary");
        sum.textContent = "Correct this answer";
        const box = document.createElement("textarea");
        box.setAttribute("aria-label", "What is right");
        box.placeholder = "What is right, and where it comes from";
        const go = document.createElement("button");
        go.type = "button";
        go.textContent = "Send correction";
        const said = document.createElement("div");
        said.setAttribute("role", "status");
        said.className = "muted";
        go.addEventListener("click", async () => {
            const text = box.value.trim();
            if (!text) {
                box.focus();
                return;
            }
            go.disabled = true;
            try {
                await this.client.corrections.propose({ text, question, answer: res.text, invocationId: res.invocationId });
                said.textContent = "Thank you. Someone will check it before answers use it.";
                box.disabled = true;
                this.emit("aiapp-correction", { text, invocationId: res.invocationId });
            }
            catch (e) {
                said.textContent = this.errorText(e);
                go.disabled = false;
            }
        });
        d.append(sum, box, go, said);
        return d;
    }
    submit() {
        const v = this.input.value;
        this.input.value = "";
        void this.ask(v);
    }
}
/**
 * <aiapp-upload app="invoices" route="/extract" accept=".pdf,.png" wait="60" label="Drop an invoice">
 * Sends a file and shows the result. Events: aiapp-result ({result, file}), aiapp-error.
 */
export class AIAppUpload extends AIAppElement {
    connectedCallback() {
        if (this.out)
            return;
        this.root.innerHTML = `<style>${BASE_STYLE}
      .drop { padding: 22px; text-align: center; border-style: dashed; cursor: pointer; }
      .drop.over { border-color: var(--a); }
      .out { margin-top: 10px; }
      pre { margin: 0; padding: 10px; overflow: auto; font: 12px ui-monospace, Menlo, Consolas, monospace; }
      input[type=file] { display: none; }
    </style>
    <div class="box drop" part="dropzone" tabindex="0" role="button">
      <div>${escapeHTML(this.getAttribute("label") || "Drop a file here, or click to choose one")}</div>
      <div class="muted" part="hint"></div>
      <input type="file">
    </div>
    <div class="out" part="result" aria-live="polite"></div>`;
        this.out = this.root.querySelector(".out");
        this.fileInput = this.root.querySelector("input");
        const drop = this.root.querySelector(".drop");
        if (this.getAttribute("accept")) {
            this.fileInput.accept = this.getAttribute("accept");
            this.root.querySelector(".muted").textContent = this.getAttribute("accept");
        }
        drop.addEventListener("click", () => this.fileInput.click());
        drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ")
            this.fileInput.click(); });
        drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
        drop.addEventListener("dragleave", () => drop.classList.remove("over"));
        drop.addEventListener("drop", (e) => {
            e.preventDefault();
            drop.classList.remove("over");
            const f = e.dataTransfer?.files?.[0];
            if (f)
                void this.send(f);
        });
        this.fileInput.addEventListener("change", () => { const f = this.fileInput.files?.[0]; if (f)
            void this.send(f); });
    }
    /** Uploads a file (also usable from page code). */
    async send(file, filename) {
        const name = filename || file.name || "upload.bin";
        this.out.innerHTML = `<span class="muted">Sending ${escapeHTML(name)}…</span>`;
        try {
            const wait = this.getAttribute("wait");
            const result = await this.client.upload(this.getAttribute("route") || "/", file, {
                filename: name, query: wait ? { wait } : undefined,
            });
            this.out.innerHTML = `<div class="box"><pre part="output">${escapeHTML(typeof result === "string" ? result : JSON.stringify(result, null, 2))}</pre></div>`;
            this.emit("aiapp-result", { result, file: name });
            return result;
        }
        catch (e) {
            this.out.innerHTML = `<span class="err">${escapeHTML(this.errorText(e))}</span>`;
            this.emit("aiapp-error", { error: e });
            return undefined;
        }
    }
}
/**
 * <aiapp-approvals app="support" refresh="15">
 * Lists workflow steps waiting for a person, with approve and reject. The
 * caller needs the approver role (an API key with --role approver, or a
 * sign-in token whose roles map to approver). Events: aiapp-decided ({approval}).
 */
export class AIAppApprovals extends AIAppElement {
    connectedCallback() {
        if (!this.list) {
            this.root.innerHTML = `<style>${BASE_STYLE}
        .item { padding: 12px 14px; margin-bottom: 10px; }
        .title { font-weight: 600; }
        pre { margin: 8px 0; padding: 8px; overflow: auto; font: 12px ui-monospace, Menlo, Consolas, monospace;
          background: color-mix(in srgb, var(--fg) 5%, transparent); border-radius: 6px; }
        .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .row input { flex: 1; min-width: 140px; }
      </style><div part="list" aria-live="polite"><span class="muted">Loading…</span></div>`;
            this.list = this.root.querySelector("[part=list]");
        }
        void this.refresh();
        const every = Number(this.getAttribute("refresh") || 0);
        if (every > 0 && !this.timer)
            this.timer = setInterval(() => void this.refresh(), every * 1000);
    }
    disconnectedCallback() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = undefined;
    }
    /** Reloads the pending list. */
    async refresh() {
        try {
            const { approvals } = await this.client.approvals.pending();
            this.render(approvals || []);
            return approvals || [];
        }
        catch (e) {
            this.list.innerHTML = `<span class="err">${escapeHTML(this.errorText(e))}</span>`;
            return [];
        }
    }
    render(items) {
        if (!items.length) {
            this.list.innerHTML = `<div class="box item muted">Nothing is waiting for a decision.</div>`;
            return;
        }
        this.list.innerHTML = items.map((a) => `<div class="box item" part="approval" data-id="${escapeHTML(a.id)}">
      <div class="title">${escapeHTML(a.title)}</div>
      <div class="muted">${escapeHTML(a.key)} · expires ${escapeHTML(new Date(a.expires_at).toLocaleString())}</div>
      ${a.details ? `<pre>${escapeHTML(JSON.stringify(a.details, null, 2))}</pre>` : ""}
      <div class="row"><input type="text" placeholder="Comment (optional)" aria-label="Comment">
        <button data-approve="true" part="approve">Approve</button><button class="ghost" data-approve="false" part="reject">Reject</button></div>
    </div>`).join("");
        this.list.querySelectorAll("button").forEach((b) => b.addEventListener("click", async () => {
            const item = b.closest(".item");
            const comment = item.querySelector("input").value;
            item.querySelectorAll("button").forEach((x) => (x.disabled = true));
            try {
                const decided = await this.client.approvals.decide(item.dataset.id, b.dataset.approve === "true", comment);
                this.emit("aiapp-decided", { approval: decided });
                await this.refresh();
            }
            catch (e) {
                item.insertAdjacentHTML("beforeend", `<div class="err">${escapeHTML(this.errorText(e))}</div>`);
                item.querySelectorAll("button").forEach((x) => (x.disabled = false));
            }
        }));
    }
}
/**
 * <aiapp-view app="sales" route="/report"></aiapp-view> shows the generated page a route
 * returns (GET, or POST of the body property). <aiapp-view app="sales" page="ID" live>
 * shows a saved page and follows its changes; add editable to let people who may change
 * it edit it block by block, together (ADR 0132): each block gets Edit, Up, Down, Remove
 * and Add below, and people see who else is on the page and which block they are changing.
 * Set the page property to show one you have. Forms, buttons and calculators in the page
 * call the app's routes and show what they answer.
 * Events: aiapp-page ({page}), aiapp-edit ({result}), aiapp-error ({error}), aiapp-auth-required.
 */
export class AIAppView extends AIAppElement {
    static get observedAttributes() { return ["app", "base-url", "api-key", "route", "page", "live", "editable"]; }
    constructor() {
        super();
        this.mayEdit = false;
        this.you = "";
        this.people = [];
        const style = document.createElement("style");
        style.textContent = BASE_STYLE + VIEW_STYLE + `
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; color: var(--mut); }
.bar:empty { display: none; }
.blk { position: relative; border: 1px dashed transparent; border-radius: 8px; padding: 4px 6px; }
.blk:hover, .blk:focus-within { border-color: var(--bd); }
.blk.busy { border-color: #b26a00; }
.tools { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
.tools button, .bar button, .ed button { padding: 3px 10px; font-size: .85em; }
.who { font-size: .85em; color: #b26a00; }
.ed { display: grid; gap: 8px; border: 1px solid var(--a); border-radius: 8px; padding: 10px; }
.ed label { display: grid; gap: 4px; font-weight: 500; }
.ed textarea { min-height: 90px; font: inherit; }
.ed .note:empty { display: none; }
.ed .note { color: #b26a00; }
.ed .row { display: flex; gap: 8px; flex-wrap: wrap; }`;
        this.bar = document.createElement("div");
        this.bar.className = "bar";
        this.bar.setAttribute("aria-live", "polite");
        this.out = document.createElement("div");
        this.out.setAttribute("part", "page");
        this.out.setAttribute("aria-live", "polite");
        this.root.append(style, this.bar, this.out);
    }
    get page() { return this._page; }
    set page(p) { this._page = p; this._saved = undefined; this.show(); }
    connectedCallback() { void this.load(); }
    disconnectedCallback() { this.stop?.abort(); this.quiet(); }
    attributeChangedCallback() { super.attributeChangedCallback(); if (this.isConnected)
        void this.load(); }
    /** Loads again from the route or the saved page. */
    async load() {
        this.stop?.abort();
        this.quiet();
        this.open = undefined;
        const id = this.getAttribute("page"), route = this.getAttribute("route");
        if (!id && !route) {
            this.show();
            return;
        }
        const stop = (this.stop = new AbortController());
        this.out.setAttribute("aria-busy", "true");
        try {
            if (id) {
                const saved = await this.client.pages.get(id);
                if (stop.signal.aborted)
                    return;
                this.saved(saved);
                if (this.hasAttribute("live")) {
                    this.client.pages.watch(id, (p) => this.saved(p), {
                        signal: stop.signal,
                        onHello: (h) => { this.you = h.you; this.mayEdit = !!h.may_edit; this.show(); this.greet(id, stop.signal); },
                        onPresence: (here) => { this.people = here; this.show(); },
                    })
                        .then(() => { if (!stop.signal.aborted)
                        this.message("This page was deleted."); })
                        .catch((e) => { if (!stop.signal.aborted)
                        this.message(this.errorText(e)); });
                }
            }
            else if (route) {
                const p = this.body === undefined ? await this.client.get(route, { signal: stop.signal }) : await this.client.call(route, this.body, { signal: stop.signal });
                if (stop.signal.aborted)
                    return;
                this._page = p;
                this._saved = undefined;
                this.show();
            }
        }
        catch (e) {
            if (!stop.signal.aborted) {
                this.message(this.errorText(e));
                this.emit("aiapp-error", { error: e });
            }
        }
        finally {
            this.out.removeAttribute("aria-busy");
        }
    }
    editing() { return this.hasAttribute("editable") && this.mayEdit && !!this._saved; }
    /** Says this person is on the page now, and again every 15 seconds while they are. */
    greet(id, signal) {
        this.quiet();
        const say = () => { if (!signal.aborted)
            void this.client.pages.here(id, this.open ? { block: this.open.id, editing: true } : {}).catch(() => { }); };
        say();
        this.beat = setInterval(say, 15000);
        signal.addEventListener("abort", () => this.quiet(), { once: true });
    }
    quiet() {
        if (!this.beat)
            return;
        clearInterval(this.beat);
        this.beat = undefined;
        const id = this.getAttribute("page");
        if (id)
            void this.client.pages.leave(id).catch(() => { });
    }
    saved(p) {
        this._saved = p;
        this._page = { ...p.page, title: p.page.title || p.title };
        this.show();
    }
    show() {
        if (!this._page || !Array.isArray(this._page.blocks)) {
            this.out.replaceChildren();
            this.bar.replaceChildren();
            return;
        }
        const edit = this.editing();
        this.showBar(edit);
        this.out.replaceChildren(renderPage(this._page, {
            call: (r, b) => this.client.call(r, b),
            wrap: edit ? (b, n) => this.wrapBlock(b, n) : undefined,
        }));
        if (edit && this.open && this.open.after !== undefined)
            this.placeNew();
        this.emit("aiapp-page", { page: this._page });
    }
    showBar(edit) {
        const others = this.people.filter((p) => p.who !== this.you);
        const parts = [];
        if (others.length)
            parts.push(document.createTextNode("On this page: " + others.map((p) => p.name || p.who).join(", ")));
        if (edit && !this.open) {
            const add = this.button("Add a block at the top", () => this.startNew(""));
            parts.push(add);
        }
        this.bar.replaceChildren(...parts);
    }
    button(text, onClick, label) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ghost";
        b.textContent = text;
        if (label)
            b.setAttribute("aria-label", label);
        b.addEventListener("click", onClick);
        return b;
    }
    wrapBlock(b, node) {
        const id = typeof b.id === "string" ? b.id : "";
        if (!id)
            return node;
        if (this.open && this.open.id === id && this.open.after === undefined)
            return this.open.node;
        const wrap = document.createElement("div");
        wrap.className = "blk";
        wrap.append(node);
        const busy = this.people.filter((p) => p.who !== this.you && p.editing && p.block === id);
        if (busy.length) {
            wrap.classList.add("busy");
            const w = document.createElement("div");
            w.className = "who";
            w.textContent = busy.map((p) => p.name || p.who).join(", ") + (busy.length > 1 ? " are" : " is") + " changing this";
            wrap.append(w);
        }
        if (this.open)
            return wrap; // one editor at a time
        const what = describe(b);
        const blocks = this._page.blocks;
        const i = blocks.findIndex((x) => x.id === id);
        const tools = document.createElement("div");
        tools.className = "tools";
        tools.append(this.button("Edit", () => this.startEdit(b), "Edit " + what));
        if (i > 0)
            tools.append(this.button("Up", () => void this.send([{ op: "move", id, after: i > 1 ? String(blocks[i - 2].id) : "" }]), "Move up " + what));
        if (i >= 0 && i < blocks.length - 1)
            tools.append(this.button("Down", () => void this.send([{ op: "move", id, after: String(blocks[i + 1].id) }]), "Move down " + what));
        const rm = this.button("Remove", () => {
            if (rm.dataset.sure) {
                void this.send([{ op: "remove", id }]);
                return;
            }
            rm.dataset.sure = "1";
            rm.textContent = "Remove it?";
            setTimeout(() => { delete rm.dataset.sure; rm.textContent = "Remove"; }, 4000);
        }, "Remove " + what);
        tools.append(rm, this.button("Add below", () => this.startNew(id), "Add a block below " + what));
        wrap.append(tools);
        return wrap;
    }
    startEdit(b) {
        const ed = blockEditor(b);
        // If someone removes the block meanwhile, saving adds it back (send sets after).
        this.open = this.editorFor(String(b.id), ed, () => this.open?.after !== undefined ? [{ op: "insert", after: this.open.after, block: ed.read() }]
            : [{ op: "set", id: String(b.id), block: ed.read() }]);
        this.show();
        this.focusEditor();
    }
    startNew(after) {
        const holder = document.createElement("div");
        const pick = document.createElement("select");
        for (const t of ["text", "heading", "callout", "list", "table", "stat", "link", "divider"]) {
            const o = document.createElement("option");
            o.value = o.textContent = t;
            pick.append(o);
        }
        const label = document.createElement("label");
        label.append("Kind of block", pick);
        let ed = blockEditor({ type: "text", text: "" });
        const body = document.createElement("div");
        body.append(ed.node);
        pick.addEventListener("change", () => { ed = blockEditor({ type: pick.value }); body.replaceChildren(ed.node); });
        holder.append(label, body);
        this.open = this.editorFor("", { node: holder, read: () => ed.read() }, () => [{ op: "insert", after, block: ed.read() }]);
        this.open.after = after;
        this.show();
        this.focusEditor();
    }
    editorFor(id, ed, ops) {
        const box = document.createElement("form");
        box.className = "ed";
        box.setAttribute("aria-label", id ? "Change the block" : "New block");
        const note = document.createElement("p");
        note.className = "note";
        note.setAttribute("role", "status");
        const row = document.createElement("div");
        row.className = "row";
        const save = document.createElement("button");
        save.type = "submit";
        save.textContent = "Save";
        row.append(save, this.button("Cancel", () => this.close()));
        box.append(ed.node, note, row);
        const base = this._saved.version;
        const open = { id, base, node: box, read: ed.read, note };
        box.addEventListener("submit", (e) => {
            e.preventDefault();
            save.disabled = true;
            void this.send(ops(), open).finally(() => { save.disabled = false; });
        });
        box.addEventListener("keydown", (e) => { if (e.key === "Escape")
            this.close(); });
        const id0 = this.getAttribute("page");
        if (id0 && id)
            void this.client.pages.here(id0, { block: id, editing: true }).catch(() => { });
        return open;
    }
    placeNew() {
        const o = this.open;
        const page = this.out.firstElementChild;
        if (!page)
            return;
        // Block ids are letters, digits, _ and - (genui), safe in a selector.
        const after = o.after && /^[A-Za-z0-9_-]{1,32}$/.test(o.after) ? page.querySelector(`[data-block="${o.after}"]`)?.closest(".blk") : null;
        if (after)
            after.after(o.node);
        else if (o.after)
            page.append(o.node);
        else
            page.insertBefore(o.node, page.querySelector(".blk"));
    }
    focusEditor() {
        const f = this.open?.node.querySelector("input, textarea, select");
        f?.focus();
    }
    close() {
        const id = this.getAttribute("page");
        this.open = undefined;
        if (id)
            void this.client.pages.here(id, {}).catch(() => { });
        this.show();
    }
    /** Sends changes from the version the edit started at (or the page's now, for moves). */
    async send(ops, open) {
        const id = this.getAttribute("page");
        if (!id || !this._saved)
            return;
        try {
            const res = await this.client.pages.edit(id, { version: open ? open.base : this._saved.version, ops });
            this.emit("aiapp-edit", { result: res });
            const lost = res.conflicts.filter((c) => c.reason === "changed" || c.reason === "removed");
            const bad = res.conflicts.find((c) => c.reason.startsWith("invalid"));
            if (res.page && res.page.version >= this._saved.version)
                this._saved = res.page;
            if (open && (lost.length || bad)) {
                // Keep what they typed; show the page as it is now.
                open.base = this._saved.version;
                open.note.textContent = bad ? "Not saved: " + bad.reason.replace(/^invalid: /, "") + "."
                    : lost[0].reason === "removed" ? "Someone removed this block while you were changing it. Save adds yours again."
                        : "Someone changed this block while you were editing. Their version is on the page now; yours is kept here. Save again to replace theirs.";
                if (lost[0]?.reason === "removed") {
                    open.after = "";
                }
                this.saved(this._saved);
                return;
            }
            if (!open && lost.length)
                this.flash("Someone changed that block first; the page shows theirs.");
            if (open)
                this.open = undefined;
            this.saved(this._saved);
            if (open)
                void this.client.pages.here(id, {}).catch(() => { });
        }
        catch (e) {
            if (open)
                open.note.textContent = this.errorText(e);
            else
                this.flash(this.errorText(e));
            this.emit("aiapp-error", { error: e });
        }
    }
    flash(text) {
        const p = document.createElement("span");
        p.className = "err";
        p.setAttribute("role", "alert");
        p.textContent = text;
        this.bar.append(p);
    }
    message(text) {
        const p = document.createElement("p");
        p.className = "err";
        p.setAttribute("role", "alert");
        p.textContent = text;
        this.out.replaceChildren(p);
    }
}
/** A few words that name a block, for buttons' accessible names. */
function describe(b) {
    const t = typeof b.text === "string" ? b.text : typeof b.title === "string" ? b.title : typeof b.label === "string" ? b.label : typeof b.caption === "string" ? b.caption : "";
    return b.type + (t ? ": " + (t.length > 40 ? t.slice(0, 40) + "…" : t) : "");
}
/** An editor for one block: plain fields for text blocks, JSON for the rest (the server checks it). */
function blockEditor(b) {
    const box = document.createElement("div");
    box.style.display = "grid";
    box.style.gap = "8px";
    const field = (label, value, multi = false) => {
        const l = document.createElement("label");
        const i = multi ? document.createElement("textarea") : document.createElement("input");
        if (!multi)
            i.type = "text";
        i.value = typeof value === "string" || typeof value === "number" ? String(value) : "";
        l.append(label, i);
        box.append(l);
        return i;
    };
    const choice = (label, options, value) => {
        const l = document.createElement("label");
        const s = document.createElement("select");
        for (const o of options) {
            const op = document.createElement("option");
            op.value = op.textContent = o;
            s.append(op);
        }
        s.value = options.includes(String(value)) ? String(value) : options[0];
        l.append(label, s);
        box.append(l);
        return s;
    };
    const lines = (v) => (Array.isArray(v) ? v.map(String).join("\n") : "");
    switch (b.type) {
        case "heading": {
            const t = field("Heading", b.text), lv = choice("Level", ["1", "2", "3"], b.level ?? 1);
            return { node: box, read: () => ({ type: "heading", text: t.value, level: Number(lv.value) }) };
        }
        case "text": {
            const t = field("Text", b.text, true);
            return { node: box, read: () => ({ type: "text", text: t.value }) };
        }
        case "callout": {
            const t = field("Text", b.text, true), tone = choice("Tone", ["info", "success", "warning", "error"], b.tone);
            return { node: box, read: () => ({ type: "callout", text: t.value, tone: tone.value }) };
        }
        case "list": {
            const t = field("Items, one per line", lines(b.items), true);
            const l = document.createElement("label");
            l.className = "check";
            const o = document.createElement("input");
            o.type = "checkbox";
            o.checked = !!b.ordered;
            l.append(o, "Numbered");
            box.append(l);
            return { node: box, read: () => ({ type: "list", items: t.value.split("\n").map((x) => x.trim()).filter(Boolean), ordered: o.checked }) };
        }
        case "table": {
            const cap = field("Caption", b.caption);
            const rows = [Array.isArray(b.columns) ? b.columns : [], ...(Array.isArray(b.rows) ? b.rows : [])].map((r) => (Array.isArray(r) ? r.join(" | ") : ""));
            const t = field("Column names on the first line, then one row per line; cells separated by |", rows.join("\n"), true);
            return {
                node: box, read: () => {
                    const [head = "", ...body] = t.value.split("\n").filter((x) => x.trim());
                    const cells = (x) => x.split("|").map((c) => c.trim());
                    return { type: "table", caption: cap.value, columns: cells(head), rows: body.map(cells) };
                },
            };
        }
        case "stat": {
            const l = field("Label", b.label), v = field("Value", b.value), u = field("Unit", b.unit), n = field("Note", b.note);
            return { node: box, read: () => ({ type: "stat", label: l.value, value: v.value, unit: u.value, note: n.value }) };
        }
        case "link": {
            const t = field("Text", b.text), h = field("Address (https:// or a path on this server)", b.href);
            return { node: box, read: () => ({ type: "link", text: t.value, href: h.value }) };
        }
        case "divider":
            box.append("A line between parts of the page.");
            return { node: box, read: () => ({ type: "divider" }) };
    }
    const { id: _id, ...rest } = b;
    const t = field("The block as JSON (the server checks it)", JSON.stringify(rest, null, 2), true);
    t.style.fontFamily = "ui-monospace, monospace";
    t.style.minHeight = "180px";
    return {
        node: box, read: () => {
            try {
                return JSON.parse(t.value);
            }
            catch {
                return { type: "invalid" };
            }
        },
    };
}
/** Registers the elements (done automatically when this module loads). */
export function defineElements(registry = customElements) {
    if (!registry.get("aiapp-chat"))
        registry.define("aiapp-chat", AIAppChat);
    if (!registry.get("aiapp-upload"))
        registry.define("aiapp-upload", AIAppUpload);
    if (!registry.get("aiapp-approvals"))
        registry.define("aiapp-approvals", AIAppApprovals);
    if (!registry.get("aiapp-view"))
        registry.define("aiapp-view", AIAppView);
}
if (typeof customElements !== "undefined")
    defineElements();
