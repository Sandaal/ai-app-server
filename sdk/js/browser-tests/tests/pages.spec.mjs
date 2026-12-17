import { test, expect } from "@playwright/test";
import fs from "node:fs";

// The server half (scripts/e2e-browser-server.sh) deploys:
//   kb    ui: chat-widget, a streaming /chat on a fake model ("tok0 tok1 ...")
//   kbui  ui: ./ui, a page of its own with <aiapp-chat> from /_sdk/aiapp.js
// and starts `aiapp console`, writing its link to /out/console.txt.

test("the built-in chat page streams an answer", async ({ page }) => {
  await page.goto("/apps/kb/");
  await page.fill("#input", "How many days of leave?");
  await page.click("#send");
  await expect(page.locator("#log")).toContainText("tok0 tok1 tok2", { timeout: 15_000 });
  await expect(page.locator("#log")).toContainText("How many days of leave?");
});

test("<aiapp-chat> on the app's own page streams an answer", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/apps/kbui/");
  const chat = page.locator("aiapp-chat");
  await expect(chat).toBeVisible();
  await chat.locator("textarea").fill("What about remote work?");
  await chat.locator("button").click();
  await expect(chat.locator(".log")).toContainText("tok0 tok1 tok2", { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test("the console shows apps, model calls, the audit log and acts", async ({ page }) => {
  const link = fs.readFileSync("/out/console.txt", "utf8").match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+\//)[0];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(link);
  await expect(page.locator("#mode")).toHaveText("Admin");
  const go = (hash) => page.locator(`#nav [data-go="${hash}"]`).click();
  await expect(page.locator("main")).toContainText("Address and home page"); // the server's features
  await go("#/apps/kbui");
  await expect(page.locator("main h2")).toHaveText("kbui");
  await go("#/apps/kb");
  await expect(page.locator("main h2")).toHaveText("kb");
  await page.locator(".icons a", { hasText: "Model calls and cost" }).click();
  await expect(page.locator("#body")).toContainText("model calls from the audit log");
  await go("#/apps/kb");
  await page.locator(".icons a", { hasText: "Schedules" }).click();
  const run = page.locator("button[data-act]", { hasText: "Run now" });
  await expect(run).toBeVisible();
  await run.click(); // POST through ConsoleClient with the CSRF header
  await go("#/apps/kb");
  await page.locator(".icons a", { hasText: "Jobs" }).click();
  await expect(page.locator("#body")).toContainText("nightly", { timeout: 10_000 });
  await go("#/audit");
  await expect(page.locator("main")).toContainText("Newest records");
  await expect(page.locator("main")).toContainText("model_chat");
  await go("#/traces");
  await expect(page.locator("main table")).toContainText("kb");
  expect(errors).toEqual([]);
});

test("the console changes an app and undoes it", async ({ page }) => {
  const link = fs.readFileSync("/out/console.txt", "utf8").match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+\//)[0];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(link + "#/apps/kb/guardrails");
  const guard = page.locator("#g-prompt-injection");
  await expect(guard).not.toBeChecked();
  await guard.check();
  await page.locator("main button", { hasText: "Apply" }).click();
  await expect(page.locator("#flash")).toContainText("Applied. kb now runs version", { timeout: 60_000 });
  await expect(guard).toBeChecked();
  page.on("dialog", (d) => d.accept());
  await page.locator("#flash button", { hasText: "Undo" }).click();
  await expect(page.locator("#g-prompt-injection")).not.toBeChecked({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

const consolePage = async (page, hash) => {
  const link = fs.readFileSync("/out/console.txt", "utf8").match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+\//)[0];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(link + hash);
  return errors;
};
const button = (page, text) => page.locator("main button", { hasText: text });

test("the console checks the audit log and makes signed evidence", async ({ page }) => {
  const errors = await consolePage(page, "#/audit");
  await button(page, "Check that nothing was altered").click();
  await expect(page.locator("#flash")).toContainText("Nothing was changed, removed or reordered in");
  await page.locator("#nav .root").click();
  await page.locator(".icons a", { hasText: "Signed evidence" }).click();
  const saved = page.waitForEvent("download");
  await button(page, "Create and download").click();
  await (await saved).saveAs("/out/evidence.zip"); // e2e-browser.sh checks it with `aiapp evidence verify`
  fs.writeFileSync("/out/evidence.key", (await page.locator("#once").textContent()).trim());
  await expect(page.locator("#made")).toContainText("Unaltered");
  expect(errors).toEqual([]);
});

test("the console keeps, shows and deletes questions and answers", async ({ page }) => {
  const errors = await consolePage(page, "#/apps/kb/capture");
  await page.locator('[data-f="audit.capture.inputs"]').check();
  await page.locator('[data-f="audit.capture.outputs"]').check();
  await button(page, "Apply").click();
  await expect(page.locator("#flash")).toContainText("Applied.", { timeout: 60_000 });
  const r = await page.request.post("/apps/kb/chat", { data: { message: "How much leave do I have?" } });
  expect(r.ok()).toBeTruthy();
  await button(page, "Show kept questions and answers").click();
  await page.locator("tr.click", { hasText: "How much leave" }).click();
  await expect(page.locator("#body")).toContainText("tok0 tok1 tok2");
  await page.locator("#body a", { hasText: "back" }).click();
  await page.locator("#kept-inv").fill("no-such-request");
  await button(page, "Find").click();
  await expect(page.locator("#body")).toContainText("Nothing is kept for that request");
  await page.locator("#body a", { hasText: "back" }).click();
  await button(page, "Delete all").click();
  await expect(page.locator("#flash")).toContainText("Deleted 1.");
  expect(errors).toEqual([]);
});

test("the console erases a person's data, unless a hold covers it", async ({ page }) => {
  expect((await page.request.post("/apps/kb/chat", { data: { message: "hello", user: "oidc:ann" } })).ok()).toBeTruthy();
  const errors = await consolePage(page, "#/apps/kb/data");
  await page.locator("#eid").fill("ann");
  await button(page, "See what would go").click();
  await expect(page.locator("#flash")).toContainText("starts with oidc:");
  await page.locator("#hkind").selectOption("subject");
  await page.locator("#hid").fill("oidc:ann");
  await page.locator("#hreason").fill("Case 9");
  await button(page, "Place hold").click();
  await expect(page.locator("#body table")).toContainText("Person or key oidc:ann");
  await page.locator("#eid").fill("oidc:ann");
  await button(page, "See what would go").click();
  await expect(page.locator("#flash")).toContainText("a legal hold covers this data");
  await button(page, "Release").click();
  await expect(page.locator("#flash")).toContainText("The hold is released");
  await page.locator("#eid").fill("oidc:ann");
  await button(page, "See what would go").click();
  await expect(page.locator("#erase-result")).toContainText("this server holds 1 stored entry");
  await button(page, "Erase for good").click();
  await expect(page.locator("#flash")).toContainText("Erased.");
  await page.locator("#eid").fill("oidc:ann");
  await button(page, "See what would go").click();
  await expect(page.locator("#erase-result")).toContainText("holds nothing about them");
  expect(errors).toEqual([]);
});

test("the console gives a key its own budget", async ({ page }) => {
  const errors = await consolePage(page, "#/apps/kbui/keys");
  await page.locator("#kname").fill("website");
  await button(page, "Create key").click();
  await expect(page.locator("#flash")).toContainText("Key created");
  await button(page, "Set budget").click();
  await page.locator('[data-f="daily_usd"]').fill("2.5");
  await button(page, "Apply").click();
  await expect(page.locator("#flash")).toContainText("The budget of website is in force now");
  await expect(page.locator("#body table")).toContainText("$2.5 a day");
  await button(page, "Revoke").click(); // the other tests use this app without a key
  await expect(page.locator("#flash")).toContainText("Key revoked");
  expect(errors).toEqual([]);
});

test("Admin shows who spent what and sets a team's budget", async ({ page }) => {
  const errors = await consolePage(page, "#/costs");
  await expect(page.locator("#cost-by")).toBeVisible();
  await page.locator("#cost-by").selectOption("person");
  await expect(page.locator("#body")).toContainText("Not signed in, or background work"); // the chats of the tests above
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#cost-csv").click()]);
  expect(file.suggestedFilename()).toMatch(/^usage-.*\.csv$/);
  await page.evaluate(() => { location.hash = "#/apps/kb/quota"; });
  await page.locator("#bkind").selectOption("team");
  await page.locator("#bid").fill("R&D / Lab");
  await page.locator("#b-monthly_usd").fill("16");
  await page.locator("#addbudget").click();
  const row = page.locator("tr", { hasText: "Team R&D / Lab" });
  await expect(row).toContainText("$16 a month");
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the console lists, starts and stops local model downloads", async ({ page }) => {
  const errors = await consolePage(page, "#/localmodels");
  const row = page.locator("#lm tr", { hasText: "qwen2.5-0.5b-instruct" });
  await row.locator("button", { hasText: "Download" }).click();
  await row.locator("button", { hasText: /Stop|Clear/ }).click(); // Clear: no internet here
  await expect(row.locator("button", { hasText: "Download" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Admin publishes an app to AI agents and limits the tools it uses", async ({ page, request }) => {
  const errors = await consolePage(page, "#/apps/travel/agents");
  const list = () => request.post("/apps/travel/mcp", { headers: { Accept: "application/json, text/event-stream" }, data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect((await list()).status()).toBe(404);
  await expect(page.locator("#main")).toContainText("Connected. It offers 2 tools.");
  await expect(page.getByLabel("book_trip")).toBeDisabled(); // it waits for a person
  await page.getByLabel("Publish this app").check();
  await page.getByLabel("find_trip").check();
  await page.locator("#publish").click();
  await expect(page.locator("#flash")).toContainText("Applied.");
  await expect(page.locator("#c-claude")).toContainText("claude mcp add --transport http travel");
  expect((await (await list()).json()).result.tools.map((t) => t.name)).toEqual(["find_trip"]);
  await page.getByLabel("delete_event").uncheck();
  await expect(page.locator("#ms0-all")).not.toBeChecked();
  await page.locator("#ms0").click();
  await expect(page.locator("#flash")).toContainText("Applied.");
  await expect(page.getByLabel("delete_event")).not.toBeChecked();
  await expect(page.getByLabel("list_events")).toBeChecked();
  expect(errors).toEqual([]);
});

test("Admin offers an agent's skills to outside agents", async ({ page, request }) => {
  const errors = await consolePage(page, "#/apps/records/agents");
  const card = () => request.get("/apps/records/.well-known/agent-card.json");
  expect((await card()).status()).toBe(404);
  await page.getByLabel("lookup").last().check(); // the skill, after the tool of the same name
  await page.locator("#f-a2a-roles").fill("partner");
  await page.locator("#offer").click();
  await expect(page.locator("#c-card")).toContainText("/apps/records/.well-known/agent-card.json");
  expect((await (await card()).json()).skills.map((s) => s.name)).toEqual(["lookup"]);
  await page.getByLabel("lookup").last().uncheck();
  await page.locator("#f-a2a-roles").fill("");
  await page.locator("#offer").click();
  await expect(page.locator("#c-card")).toHaveCount(0); // the page shows the new version
  expect((await card()).status()).toBe(404);
  expect(errors).toEqual([]);
});

test("the home page shows the apps", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toContainText("AI App Server is running");
  await expect(page.locator("main")).toContainText("kbui");
});

test("mission control shows the mesh, explains a call and freezes an agent", async ({ page }) => {
  const link = fs.readFileSync("/out/console.txt", "utf8").match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]+\//)[0];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(link + "#/mission");
  await expect(page.locator("main h2")).toHaveText("Mission control");
  await expect(page.locator("svg.graph .node")).toHaveCount(2);
  await expect(page.locator("svg.graph")).toContainText("desk");
  await expect(page.locator(".cards")).toContainText("Calls between agents");
  await page.locator("tr.click", { hasText: "records.lookup" }).first().click(); // why?
  await expect(page.locator(".wf")).toContainText("mesh records.lookup");
  await page.locator("#back").click();
  page.once("dialog", (d) => d.accept("browser test")); // the reason everyone it stops sees
  await page.locator("tr", { hasText: "Front desk" }).locator("button", { hasText: "Freeze" }).click();
  await expect(page.locator("main")).toContainText("FROZEN: browser test");
  page.once("dialog", (d) => d.accept());
  await page.locator("tr", { hasText: "Front desk" }).locator("button", { hasText: "Unfreeze" }).click();
  await expect(page.locator("tr", { hasText: "Front desk" })).toContainText("active");
  expect(errors).toEqual([]);
});

test("Admin runs an app's evaluations and shows what failed", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = await consolePage(page, "#/apps/saas/evals");
  await page.locator("#elabel").fill("from the browser");
  await button(page, "Start").click();
  await expect(page.locator("#flash")).toContainText("The evaluation is finished", { timeout: 60_000 });
  await expect(page.locator("#body")).toContainText("1 of 2 passed");
  await expect(page.locator("tr", { hasText: "knows the number" }).last()).toContainText('contains "forty-two"');
  await page.locator("#eonly").fill("smoke");
  await button(page, "Start").click();
  await expect(page.locator("#body")).toContainText("1 of 1 passed", { timeout: 60_000 });
  await page.locator("tr", { hasText: "from the browser" }).locator("a").click();
  await expect(page.locator("#body")).toContainText("from the browser");
  await expect(page.locator("#body")).toContainText("1 of 2 passed");
  expect(errors).toEqual([]);
});

test("Admin lists customer organizations and limits one", async ({ page, request }) => {
  const ask = async (tid) => {
    const token = await (await request.get("http://127.0.0.1:9400/token?sub=ann&tid=" + tid)).text();
    return request.post("/apps/saas/chat", { data: { message: "hello" }, headers: { Authorization: "Bearer " + token } });
  };
  expect((await ask("t-acme")).ok()).toBeTruthy();
  expect((await ask("t-globex")).ok()).toBeTruthy();
  const errors = await consolePage(page, "#/apps/saas/tenants");
  const acme = page.locator("tr", { hasText: "t-acme" });
  await expect(page.locator("tr", { hasText: "t-globex" })).toBeVisible();
  await expect(page.locator("#body")).not.toContainText("_evaluation");
  await acme.getByRole("button", { name: "Name and limits" }).click();
  await page.locator('[data-f="label"]').fill("Acme Ltd");
  await page.locator('[data-f="daily_tokens"]').fill("1"); // used up by the question above
  await button(page, "Apply").click();
  await expect(page.locator("#flash")).toContainText("The limits are in force now");
  await expect(acme).toContainText("Acme Ltd");
  expect(await (await ask("t-acme")).text()).toContain("budget");
  expect(await (await ask("t-globex")).text()).toContain("tok1");
  await page.getByRole("button", { name: "Set limits for each" }).click();
  await page.locator('[data-f="storage_bytes"]').fill("2");
  await button(page, "Apply").click();
  await expect(page.locator("#body")).toContainText("storage 2 GB");
  await expect(acme).toContainText("of 2 GB");
  expect(errors).toEqual([]);
});

test("Admin shows that a Kafka bridge has no connection", async ({ page }) => {
  const errors = await consolePage(page, "#/apps/saas/topics");
  const row = page.locator("tr", { hasText: "orders-in" });
  await expect(async () => {
    await button(page, "Refresh").click();
    await expect(row).toContainText("Not connected, trying again", { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(row).toContainText("connect: ");
  expect(errors).toEqual([]);
});

test("Admin sets which answers are given again, and how calls are spread", async ({ page }) => {
  const errors = await consolePage(page, "#/apps/saas/models");
  const similar = page.locator('[data-f="models.chat.semantic_cache.embedding"]'), level = page.locator('[data-f="models.chat.semantic_cache.threshold"]');
  await level.fill("0.9");
  await button(page, "Apply").first().click();
  await expect(page.locator("#flash")).toContainText("Choose the model that compares questions first");
  await similar.selectOption("embedding");
  await button(page, "Apply").first().click();
  await expect(page.locator("#flash")).toContainText("Applied. saas now runs version", { timeout: 60_000 });
  await expect(similar).toHaveValue("embedding");
  await expect(level).toHaveValue("0.9");
  const first = await page.locator("#flash").textContent();
  await similar.selectOption("");
  await button(page, "Apply").first().click();
  await expect(page.locator("#flash")).not.toHaveText(first, { timeout: 60_000 }); // another version number
  await expect(page.locator("#flash")).toContainText("Applied. saas now runs version");
  await expect(similar).toHaveValue("");

  await page.evaluate(() => { location.hash = "#/settings/models"; });
  await page.locator('[data-f="routing"]').selectOption("prefix");
  await page.locator(".box", { hasText: "Shared model shared" }).getByRole("button", { name: "Apply" }).click();
  await expect(page.locator("#flash")).toContainText("Applied to shared");
  await expect(page.locator('[data-f="routing"]')).toHaveValue("prefix");
  await expect(page.locator("#file-gateway")).toHaveValue(/# two servers[\s\S]*routing: prefix/);
  expect(errors).toEqual([]);
});
