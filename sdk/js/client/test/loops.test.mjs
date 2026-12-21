import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeServer } from "./helpers.mjs";

const { AIAppClient } = await import("../dist/client.js");
const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const id = "a".repeat(24);

test("client.loops lists, opens and acts", async () => {
  const s = await fakeServer({
    "GET /apps/oaks/_loops": (req, body, res) => json(res, 200, { loops: [], counts: { asked: 1 }, rev: "r1" }),
    "POST /apps/oaks/_loops": (req, body, res) => json(res, 201, { loop: { id, ...JSON.parse(body) }, new: true }),
    [`POST /apps/oaks/_loops/${id}/hand`]: (req, body, res) => json(res, 200, { loop: { id, owner: { role: JSON.parse(body).to } } }),
    [`POST /apps/oaks/_loops/${id}/cancel`]: (req, body, res) => json(res, 403, { error: "forbidden", message: "a manager cancels it" }),
  });
  const c = new AIAppClient({ app: "oaks", baseUrl: s.url, apiKey: "k" });
  assert.equal((await c.loops.list({ status: "asked", limit: 9 })).counts.asked, 1);
  assert.match(s.seen[0].url, /\?status=asked&limit=9$/);
  assert.equal((await c.loops.open({ kind: "referral", key: "r1" })).key, "r1");
  assert.equal((await c.loops.hand(id, "doctor", "please sign")).owner.role, "doctor");
  assert.deepEqual(JSON.parse(s.seen[2].body), { to: "doctor", text: "please sign" });
  await assert.rejects(c.loops.cancel(id, "x"), /a manager cancels it/);
  await s.close();
});

test("client.loops.watch calls back on changes only, and stops", async () => {
  let n = 0;
  const s = await fakeServer({
    "GET /apps/oaks/_loops": (req, body, res) => {
      n++;
      if (n === 2) return json(res, 200, { rev: "r1", unchanged: true });
      json(res, 200, { loops: [], counts: { open: n }, rev: "r" + n });
    },
  });
  const c = new AIAppClient({ app: "oaks", baseUrl: s.url, apiKey: "k" });
  const stop = new AbortController(), seen = [];
  await c.loops.watch((l) => { seen.push(l.counts.open); if (seen.length === 2) stop.abort(); }, { status: "mine", signal: stop.signal });
  assert.deepEqual(seen, [1, 3]);
  assert.match(s.seen[0].url, /\?status=mine$/);
  assert.match(s.seen[1].url, /since=r1&wait=25$/);
  await s.close();
});
