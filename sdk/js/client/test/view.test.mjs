import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { fakeServer } from "./helpers.mjs";

const dom = new JSDOM("<!doctype html><body></body>", { url: "http://page.example/" });
for (const k of ["window", "document", "HTMLElement", "customElements", "CustomEvent", "sessionStorage", "Node", "DragEvent"]) {
  globalThis[k] = dom.window[k];
}
const { renderPage, safeHref, safeRoute } = await import("../dist/view.js");
await import("../dist/elements.js");
const until = async (f, ms = 3000) => {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error("timed out"); await new Promise((r) => setTimeout(r, 10)); }
};

const page = {
  title: "Sales <b>Q3</b>",
  blocks: [
    { type: "heading", text: "Overview", level: 2 },
    { type: "text", text: "<img src=x onerror=alert(1)><script>alert(2)</script>" },
    { type: "callout", text: "Late", tone: "warning" },
    { type: "table", caption: "By region", columns: ["Region", "Sales"], rows: [["North", "18"], ["<i>South</i>", "27"]] },
    { type: "chart", kind: "bar", title: "Sales", labels: ["Jul", "Aug"], series: [{ name: "2026", values: [18, 27] }], unit: "k" },
    { type: "chart", kind: "pie", title: "Mix", labels: ["A", "B"], series: [{ values: [1, 3] }] },
    { type: "link", text: "Bad", href: "javascript:alert(1)" },
    { type: "link", text: "Docs", href: "https://example.com/x" },
    { type: "form", title: "Ask", route: "/ask", fields: [{ name: "q", label: "Question", kind: "text", required: true }, { name: "n", label: "How many", kind: "number" }] },
    { type: "button", label: "Refresh", route: "/_admin" },
    { type: "script", text: "alert(3)" },
    { type: "columns", cells: [[{ type: "stat", label: "Total", value: "45", unit: "k" }], [{ type: "columns", cells: [] }]] },
  ],
};

test("renderPage builds DOM only: markup stays text, unsafe parts are dropped", () => {
  const el = renderPage(page);
  assert.equal(el.querySelectorAll("script, img, iframe, i, b").length, 0);
  assert.ok(el.textContent.includes("<img src=x onerror=alert(1)><script>alert(2)</script>"));
  assert.equal(el.querySelector("h2").textContent, "Sales <b>Q3</b>");
  assert.ok(!el.innerHTML.includes("javascript:"));
  assert.equal(el.querySelectorAll("a").length, 1);
  assert.equal(el.querySelector("a").rel, "noopener noreferrer");
  assert.equal(el.querySelectorAll("button").length, 1, "the /_admin button is dropped; only the form's submit remains");
  assert.ok(!el.textContent.includes("alert(3)"));
  assert.equal(el.querySelectorAll(".cols .cols").length, 0, "columns nest one level only");
});

test("renderPage keeps pages accessible", () => {
  const el = renderPage(page);
  const ths = [...el.querySelectorAll("th")];
  assert.ok(ths.length >= 2 && ths.every((t) => t.scope === "col"));
  assert.equal(el.querySelector("caption").textContent, "By region");
  const svgs = [...el.querySelectorAll("svg")];
  assert.equal(svgs.length, 2);
  for (const s of svgs) assert.equal(s.getAttribute("role"), "img");
  assert.match(svgs[0].getAttribute("aria-label"), /Sales: 2026: Jul 18 k, Aug 27 k/);
  assert.equal(el.querySelectorAll("figure details table").length, 2, "every chart has its data as a table");
  const input = el.querySelector("input[name=q]");
  assert.equal(input.closest("label").textContent, "Question");
  assert.ok(input.required);
  assert.equal(el.querySelector("[role=note]").textContent, "Late");
  assert.ok(el.querySelector("form").getAttribute("aria-labelledby"));
});

test("a form calls its route and shows the answer, a page too", async () => {
  const calls = [];
  const el = renderPage(page, { call: async (route, body) => { calls.push([route, body]); return { blocks: [{ type: "text", text: "Done <b>" }] }; } });
  document.body.append(el);
  el.querySelector("input[name=q]").value = "why";
  el.querySelector("input[name=n]").value = "3";
  el.querySelector("form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await until(() => el.querySelector(".result").textContent.includes("Done"));
  assert.deepEqual(calls, [["/ask", { q: "why", n: 3 }]]);
  assert.equal(el.querySelectorAll(".result b").length, 0);
  el.remove();
});

test("safeHref and safeRoute", () => {
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("data:text/html,x"), null);
  assert.equal(safeHref("//evil.example/x"), null);
  assert.equal(safeHref("/apps/x/report"), "/apps/x/report");
  assert.equal(safeHref("mailto:a@b.example"), "mailto:a@b.example");
  assert.equal(safeRoute("/_admin"), null);
  assert.equal(safeRoute("/a/../b"), null);
  assert.equal(safeRoute("/report"), "/report");
});

test("<aiapp-view> shows a saved page and follows its changes", async () => {
  let version = 1, ended;
  const s = await fakeServer({
    "GET /apps/sales/_pages/p1": (req, body, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "p1", title: "Saved", version, page: { blocks: [{ type: "text", text: "v" + version }] } }));
    },
    "GET /apps/sales/_pages/p1/events": (req, body, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: page\ndata: ${JSON.stringify({ id: "p1", title: "Saved", version: 2, page: { blocks: [{ type: "text", text: "v2 <b>" }] } })}\n\n`);
      ended = () => { res.write("event: deleted\ndata: {}\n\n"); res.end(); };
    },
  });
  const el = document.createElement("aiapp-view");
  el.setAttribute("app", "sales");
  el.setAttribute("base-url", s.url);
  el.setAttribute("page", "p1");
  el.setAttribute("live", "");
  el.fetchImpl = fetch;
  document.body.appendChild(el);
  await until(() => el.shadowRoot.textContent.includes("v2 <b>"));
  assert.equal(el.shadowRoot.querySelector("h2").textContent, "Saved");
  assert.equal(el.shadowRoot.querySelectorAll("b, script").length, 0);
  ended();
  await until(() => el.shadowRoot.textContent.includes("This page was deleted."));
  el.remove();
  await s.close();
});

test("<aiapp-view route> shows what a route returns", async () => {
  const s = await fakeServer({
    "GET /apps/sales/report": (req, body, res) => {
      res.writeHead(200, { "Content-Type": "application/vnd.aiapp.ui+json" });
      res.end(JSON.stringify({ blocks: [{ type: "stat", label: "Total", value: 45 }] }));
    },
  });
  const el = document.createElement("aiapp-view");
  el.setAttribute("app", "sales");
  el.setAttribute("base-url", s.url);
  el.fetchImpl = fetch;
  let shown;
  el.addEventListener("aiapp-page", (e) => { shown = e.detail.page; });
  el.setAttribute("route", "/report");
  document.body.appendChild(el);
  await until(() => shown);
  assert.equal(el.shadowRoot.querySelector(".stat .v").textContent, "45");
  el.remove();
  await s.close();
});

test("formulas: the browser works out what the server does (expr-cases.json)", async () => {
  const { compileFormula } = await import("../dist/expr.js");
  const { readFile } = await import("node:fs/promises");
  const { cases } = JSON.parse(await readFile(new URL("./expr-cases.json", import.meta.url), "utf8"));
  for (const c of cases) {
    if (c.error) { assert.throws(() => compileFormula(c.expr), Error, c.expr); continue; }
    const got = compileFormula(c.expr).eval(c.vars || {});
    if (c.want === null) assert.ok(Number.isNaN(got), `${c.expr} = ${got}, want NaN`);
    else assert.ok(Math.abs(got - c.want) < 1e-9, `${c.expr} = ${got}, want ${c.want}`);
  }
  assert.throws(() => compileFormula("b + 1", (n) => n === "a"), /"b"/);
  // A name is only a variable: it never reaches an object's properties.
  assert.equal(compileFormula("constructor + toString + __proto__").eval({}), 0);
});

test("a calculator works out its results as people change the inputs", async () => {
  const calls = [];
  const el = renderPage({ blocks: [{ type: "calc", id: "loan", title: "Loan", inputs: [
    { name: "amount", label: "Amount", kind: "range", value: 250000, min: 1000, max: 900000, step: 1000 },
    { name: "rate", label: "Rate", kind: "number", value: 6, unit: "%" },
    { name: "years", label: "Years", kind: "select", value: 30, options: [{ label: "15 years", value: 15 }, { label: "30 years", value: 30 }] },
    { name: "extra", label: "Pay off early", kind: "checkbox", value: 0 }],
    outputs: [
      { name: "r", label: "Monthly rate", expr: "rate / 1200", format: "percent", digits: 3 },
      { name: "monthly", label: "Monthly payment", expr: "amount * r / (1 - (1 + r) ^ -(years * 12)) + extra * 90", format: "money", unit: "$" },
      { label: "Broken", expr: "fetch()" },
      { label: "Zero", expr: "1 / (extra - extra)" }],
    repeat: { count: "min(years, 3)", caption: "First years", columns: [{ name: "y", label: "Year", expr: "row" }, { label: "Paid", expr: "monthly * 12 * y", format: "money" }] },
    route: "/save", submit: "Save the plan" }] }, { call: async (r, b) => { calls.push([r, b]); return "Saved."; } });
  document.body.append(el);
  const out = () => [...el.querySelectorAll("dd output")].map((o) => o.textContent);
  assert.equal(el.querySelector("section.calc").dataset.block, "loan");
  assert.deepEqual(out(), ["0.005%", "$1,498.88", "—"]);
  assert.equal(el.querySelectorAll("dt").length, 3, "a formula that doesn't parse is left out");
  assert.equal(el.querySelectorAll("tbody tr").length, 3);
  assert.equal(el.querySelector("tbody tr:nth-child(2) td:nth-child(2)").textContent, "35,973.03");
  const years = el.querySelector("select[name=years]");
  years.value = "0";
  years.dispatchEvent(new window.Event("change"));
  assert.equal(out()[1], "$2,109.64");
  const extra = el.querySelector("input[name=extra]");
  extra.checked = true;
  extra.dispatchEvent(new window.Event("change"));
  assert.equal(out()[1], "$2,199.64");
  const amount = el.querySelector("input[name=amount]");
  amount.value = "100000";
  amount.dispatchEvent(new window.Event("input"));
  assert.equal(out()[1], "$933.86");
  assert.equal(el.querySelector(".calc label .row output").textContent, "100,000");
  el.querySelector(".calc button").click();
  await until(() => calls.length && el.textContent.includes("Saved."));
  assert.equal(calls[0][0], "/save");
  assert.equal(calls[0][1].years, 15);
  assert.equal(Math.round(calls[0][1].results.monthly * 100), 93386);
  assert.ok(el.querySelector("section.calc").getAttribute("aria-labelledby"));
  el.remove();
});

test("<aiapp-view editable> edits a page block by block with others", async () => {
  const blocks = (h, t) => [{ id: "h", type: "heading", text: h }, { id: "t", type: "text", text: t }];
  let version = 1, patches = [], here = [];
  const saved = (v, h, t) => ({ id: "p1", title: "Plan", version: v, page: { blocks: blocks(h, t) } });
  const s = await fakeServer({
    "GET /apps/sales/_pages/p1": (req, body, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(saved(1, "Goals", "Ship it"))); },
    "GET /apps/sales/_pages/p1/events": (req, body, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`event: hello\ndata: ${JSON.stringify({ you: "key:ann", may_edit: true })}\n\n`);
      res.write(`event: page\ndata: ${JSON.stringify(saved(1, "Goals", "Ship it"))}\n\n`);
      res.write(`event: presence\ndata: ${JSON.stringify({ here: [{ who: "key:ann" }, { who: "key:bob", name: "Bob", block: "t", editing: true }] })}\n\n`);
    },
    "POST /apps/sales/_pages/p1/presence": (req, body, res) => { here.push(JSON.parse(body || "{}")); res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"here":[]}'); },
    "DELETE /apps/sales/_pages/p1/presence": (req, body, res) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"left":true}'); },
    "PATCH /apps/sales/_pages/p1": (req, body, res) => {
      const e = JSON.parse(body);
      patches.push(e);
      res.setHeader("Content-Type", "application/json");
      if (patches.length === 1) { version = 2; res.writeHead(200); res.end(JSON.stringify({ page: saved(2, e.ops[0].block.text, "Ship it"), applied: 1, conflicts: [] })); return; }
      if (patches.length === 2) {
        version = 3;
        res.writeHead(409);
        res.end(JSON.stringify({ error: "conflict", page: saved(3, "Goals for May", "Bob's words"), applied: 0, conflicts: [{ op: 0, id: "t", reason: "changed", block: { id: "t", type: "text", text: "Bob's words" } }] }));
        return;
      }
      version = 4;
      res.writeHead(200);
      res.end(JSON.stringify({ page: saved(4, "Goals for May", e.ops[0].block.text), applied: 1, conflicts: [] }));
    },
  });
  const el = document.createElement("aiapp-view");
  for (const [k, v] of [["app", "sales"], ["base-url", s.url], ["page", "p1"], ["live", ""], ["editable", ""]]) el.setAttribute(k, v);
  el.fetchImpl = fetch;
  document.body.appendChild(el);
  const root = el.shadowRoot;
  await until(() => root.textContent.includes("Bob is changing this"));
  assert.ok(root.querySelector(".bar").textContent.includes("On this page: Bob"));
  assert.ok(!root.querySelector(".bar").textContent.includes("key:ann"), "you aren't listed to yourself");
  const button = (label) => [...root.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") || b.textContent) === label);
  assert.ok(button("Edit heading: Goals") && button("Move down heading: Goals") && !button("Move up heading: Goals"));
  await until(() => here.length >= 1);

  // Change the heading: one change, from the version it started at.
  button("Edit heading: Goals").click();
  let ed = root.querySelector("form.ed");
  ed.querySelector("input").value = "Goals for May";
  ed.dispatchEvent(new window.Event("submit", { cancelable: true }));
  await until(() => root.querySelector("[data-block=h]")?.textContent === "Goals for May" && !root.querySelector("form.ed"));
  assert.deepEqual(patches[0], { version: 1, ops: [{ op: "set", id: "h", block: { type: "heading", text: "Goals for May", level: 1 } }] });
  assert.ok(here.some((h) => h.block === "h" && h.editing), "others see which block you are changing");

  // Bob changed the text first: theirs shows, yours stays in the editor; saving again replaces theirs.
  button("Edit text: Ship it").click();
  ed = root.querySelector("form.ed");
  ed.querySelector("textarea").value = "Ship it on Friday";
  ed.dispatchEvent(new window.Event("submit", { cancelable: true }));
  await until(() => root.querySelector("form.ed .note")?.textContent.includes("Someone changed this block"));
  assert.equal(root.querySelector("form.ed textarea").value, "Ship it on Friday");
  assert.equal(patches[1].version, 2);
  root.querySelector("form.ed").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await until(() => !root.querySelector("form.ed") && root.textContent.includes("Ship it on Friday"));
  assert.equal(patches[2].version, 3);

  // Add a block below the heading.
  button("Add a block below heading: Goals for May").click();
  ed = root.querySelector("form.ed");
  assert.equal(ed.previousElementSibling.querySelector("[data-block]").dataset.block, "h", "the new block's editor sits below the heading");
  el.remove();
  await s.close();
});
