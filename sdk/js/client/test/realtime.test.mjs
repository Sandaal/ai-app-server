import { test } from "node:test";
import assert from "node:assert/strict";
import { AIAppClient, AIAppError } from "../dist/index.js";

// A fake WebSocket: the test plays the server.
function fakeWS() {
  const opened = [];
  class FakeWS {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.sent = [];
      this.closed = false;
      opened.push(this);
    }
    send(t) { this.sent.push(JSON.parse(t)); }
    close(code) { this.drop(code || 1000, ""); }
    // test side
    serve(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
    drop(code, reason = "") { if (!this.closed) { this.closed = true; this.onclose?.({ code, reason }); } }
    calls() { return this.sent.filter((m) => m.type === "call"); }
  }
  return { FakeWS, opened };
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timed out");
    await tick();
  }
}

async function open(extra = {}) {
  const { FakeWS, opened } = fakeWS();
  const c = new AIAppClient({ app: "live", baseUrl: "https://ai.example", apiKey: "aiapp_k1" });
  const p = c.realtime({ WebSocket: FakeWS, ...extra });
  await until(() => opened.length === 1);
  opened[0].serve({ type: "hello", session: "S1", resumed: false, seq: 0, resume_seconds: 9 });
  return { rt: await p, opened };
}

test("signs in with the key as a subprotocol and runs calls", async () => {
  const { rt, opened } = await open();
  const ws = opened[0];
  assert.equal(ws.url, "wss://ai.example/apps/live/_realtime");
  assert.equal(ws.protocols[0], "aiapp.v1");
  assert.equal(Buffer.from(ws.protocols[1].slice("aiapp.bearer.".length), "base64url").toString(), "aiapp_k1");

  const answer = rt.call("/echo", { q: 1 });
  await until(() => ws.calls().length === 1);
  const call = ws.calls()[0];
  assert.deepEqual([call.route, call.method, call.body], ["/echo", "POST", { q: 1 }]);
  ws.serve({ type: "start", id: call.id, seq: 1, status: 200, headers: { "content-type": "application/json" } });
  ws.serve({ type: "data", id: call.id, seq: 2, text: '{"ok":' });
  ws.serve({ type: "data", id: call.id, seq: 3, text: "true}" });
  ws.serve({ type: "done", id: call.id, seq: 4, status: 200 });
  assert.deepEqual(await answer, { ok: true });

  const evs = [];
  const s = (async () => { for await (const ev of rt.stream("/chat", { message: "hi" })) evs.push(ev); })();
  await until(() => ws.calls().length === 2);
  const id = ws.calls()[1].id;
  ws.serve({ type: "start", id, seq: 5, status: 200, headers: { "content-type": "text/event-stream" } });
  ws.serve({ type: "data", id, seq: 6, text: "Hello" });
  ws.serve({ type: "event", id, seq: 7, event: "end", data: { citations: [] } });
  ws.serve({ type: "done", id, seq: 8, status: 200 });
  await s;
  assert.deepEqual(evs, [{ type: "text", text: "Hello" }, { type: "end", metadata: { citations: [] } }]);
  await until(() => ws.sent.some((m) => m.type === "ack" && m.seq === 8), 1500);
  rt.close();
  assert.equal(rt.state, "closed");
});

test("a dropped connection resumes, and frames sent twice count once", async () => {
  const states = [];
  const { rt, opened } = await open({ onState: (s) => states.push(s) });
  const ws = opened[0];
  const evs = [];
  const s = (async () => { for await (const ev of rt.stream("/chat", {})) evs.push(ev.type === "text" ? ev.text : ev.type); })();
  await until(() => ws.calls().length === 1);
  const id = ws.calls()[0].id;
  ws.serve({ type: "start", id, seq: 1, status: 200, headers: {} });
  ws.serve({ type: "data", id, seq: 2, text: "a" });
  ws.drop(1006);
  await until(() => opened.length === 2);
  const again = opened[1];
  assert.equal(again.url, "wss://ai.example/apps/live/_realtime?resume=S1&last_seq=2");
  again.serve({ type: "hello", session: "S1", resumed: true, seq: 3 });
  again.serve({ type: "data", id, seq: 2, text: "a" }); // the server sends from last_seq: already seen
  again.serve({ type: "data", id, seq: 3, text: "b" });
  again.serve({ type: "event", id, seq: 4, event: "end", data: {} });
  again.serve({ type: "done", id, seq: 5, status: 200 });
  await s;
  assert.deepEqual(evs, ["a", "b", "end"]);
  assert.deepEqual(states, ["open", "reconnecting", "open"]);
  rt.close();
});

test("a sign-out ends the session without reconnecting", async () => {
  const { rt, opened } = await open();
  const ws = opened[0];
  const p = rt.call("/echo", "x");
  await until(() => ws.calls().length === 1);
  ws.serve({ type: "bye", seq: 1, code: 4001, reason: "the connection's sign-in is no longer accepted" });
  ws.drop(4001);
  await assert.rejects(p, (e) => e instanceof AIAppError && e.code === "signed_out");
  await tick(30);
  assert.equal(opened.length, 1);
  assert.equal(rt.state, "closed");
});

test("an aborted call is cancelled on the server; a refused one throws its code", async () => {
  const { rt, opened } = await open();
  const ws = opened[0];
  const ac = new AbortController();
  const p = rt.call("/slow", {}, { signal: ac.signal });
  await until(() => ws.calls().length === 1);
  const id = ws.calls()[0].id;
  ac.abort();
  assert.deepEqual(ws.sent.at(-1), { type: "cancel", id });
  ws.serve({ type: "done", id, seq: 1, status: 0, cancelled: true });
  await assert.rejects(p, (e) => e.code === "cancelled");

  const q = rt.call("/slow", {});
  await until(() => ws.calls().length === 2);
  ws.serve({ type: "error", id: ws.calls()[1].id, seq: 2, error: "too_many_calls", message: "wait" });
  await assert.rejects(q, (e) => e.code === "too_many_calls");

  const r = rt.call("/echo", {});
  await until(() => ws.calls().length === 3);
  const rid = ws.calls()[2].id;
  ws.serve({ type: "start", id: rid, seq: 3, status: 429, headers: { "retry-after": "2" } });
  ws.serve({ type: "data", id: rid, seq: 4, text: '{"error":"rate_limited"}' });
  ws.serve({ type: "done", id: rid, seq: 5, status: 429 });
  await assert.rejects(r, (e) => e.status === 429 && e.code === "rate_limited" && e.retryAfter === 2);
  rt.close();
});
