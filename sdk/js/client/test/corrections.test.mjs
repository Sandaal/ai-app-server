import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { fakeServer, sse } from "./helpers.mjs";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://page.example/" });
for (const k of ["window", "document", "HTMLElement", "customElements", "CustomEvent", "sessionStorage", "Node", "DragEvent"]) {
  globalThis[k] = dom.window[k];
}
const { AIAppClient } = await import("../dist/client.js");
await import("../dist/elements.js");
const until = async (f, ms = 3000) => {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); }
};
const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };

test("client.corrections proposes, lists and decides", async () => {
  const s = await fakeServer({
    "POST /apps/hr/_corrections": (req, body, res) => json(res, 201, { id: "a".repeat(24), status: "proposed", ...JSON.parse(body) }),
    "GET /apps/hr/_corrections": (req, body, res) => json(res, 200, { corrections: [], may_decide: true }),
    [`POST /apps/hr/_corrections/${"a".repeat(24)}/retire`]: (req, body, res) => json(res, 200, { id: "a".repeat(24), status: "retired", note: JSON.parse(body).note }),
  });
  const c = new AIAppClient({ app: "hr", baseUrl: s.url, apiKey: "k" });
  const p = await c.corrections.propose({ text: "26 weeks", question: "How long?", invocationId: "inv1" });
  assert.equal(p.status, "proposed");
  assert.deepEqual(JSON.parse(s.seen[0].body), { text: "26 weeks", question: "How long?", invocation_id: "inv1" });
  assert.equal((await c.corrections.list("proposed")).may_decide, true);
  assert.match(s.seen[1].url, /\?status=proposed$/);
  assert.equal((await c.corrections.retire("a".repeat(24), "wrong")).note, "wrong");
  await s.close();
});

test("<aiapp-chat corrections> sends a correction with the question, the answer and its invocation", async () => {
  const s = await fakeServer({
    "POST /apps/hr/chat": (req, body, res) => sse(res, [["", "Leave is 20 days."], ["end", '{"citations":[]}']]),
    "POST /apps/hr/_corrections": (req, body, res) => json(res, 201, { id: "b".repeat(24), status: "proposed" }),
  });
  const el = document.createElement("aiapp-chat");
  el.setAttribute("app", "hr");
  el.setAttribute("base-url", s.url);
  el.setAttribute("corrections", "");
  el.fetchImpl = fetch;
  document.body.appendChild(el);
  let sent;
  el.addEventListener("aiapp-correction", (e) => { sent = e.detail; });
  await el.ask("How long is leave? <b>");
  const form = el.shadowRoot.querySelector("details.fix");
  assert.ok(form, "the answer has a correction form");
  assert.equal(form.querySelector("textarea").getAttribute("aria-label"), "What is right");
  form.querySelector("button").click();
  assert.equal(s.seen.length, 1, "an empty correction is not sent");
  form.querySelector("textarea").value = "It is 26 weeks since 2026.";
  form.querySelector("button").click();
  await until(() => sent);
  const body = JSON.parse(s.seen[1].body);
  assert.deepEqual(body, { text: "It is 26 weeks since 2026.", question: "How long is leave? <b>", answer: "Leave is 20 days.", invocation_id: "inv1" });
  assert.match(form.querySelector("[role=status]").textContent, /Someone will check it/);
  el.remove();
  await s.close();
});
