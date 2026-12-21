# Changelog

## Unreleased

### Try as: demo people instead of pasted keys

- **Examples and blueprints open without a key on the server's own machine.** An app lists its demo people in `try_as:` (a name, a label, roles and claims), and its page offers them in a **Try as** panel. The page sends `try:NAME` where it would send a key; the server accepts it only from a browser it has allowed, and gives the request that person's roles. Nine Oaks, Prime Health, live voice, live video and nothing-dropped list their people. See [Try as](https://sandaal.github.io/ai-app-server/operate/keys/#try-as) and ADR 0141.
- **Approvals without an approver key.** An app that asks people to approve things and lists nobody gets **You · approver**, so the approvals page of the workflow-agent, customer-support and content blueprints opens straight away.
- **`aiapp try APP`** and Admin's **Try as a person** make a one-time link for a browser elsewhere, such as with a server in a container. `aiapp serve --try-as auto|local|links|off` chooses who may use it; `auto` allows this machine only for a server started in a desktop's terminal.
- **Fixed:** the approvals page works at `_approvals/` as well as `_approvals`.

## v4.5.0 (2026-12-20)

Agents that learn, remember and show their work. Apps learn skills from solved work and choose them for free-text requests, keep memory by meaning, and propose better prompts. People approve new skills and prompts, and a prompt can be tried on live requests first. Answers carry checked citations and confidence, pictures and documents carry provenance, and each customer's data has its own key. New in the browser and the API: live voice and video, generated pages people change together, and approved metrics with charts. Operations gain safe rollouts that survive restarts, autoscaling workers, data residency with cloud bursting, and fleets of sites managed from a hub. Promises can't be forgotten: a referral, a refund or a call back gets an owner, a deadline and the proof that closes it. A complete example shows a family practice run on one platform. (4.4.0 was prepared but never released; everything in it is here.)

### Promises, a family practice, and webhooks

- **Loops: promises that can't be forgotten** (`loops:`, ADR 0140). A referral, a refund or a call back gets an owner, a deadline and the proof that closes it; nobody can mark one done. One nobody moves is chased by your handler, then shown as stuck; one past its deadline is late. People hand it over, ask and answer on the promise itself, and the person it was promised to sees where it stands. It lasts across restarts. `app.loops` in Python and JavaScript, `client.loops` in the browser, `/apps/APP/_loops`, `aiapp loops`, and Admin's **Promises (loops)** page. Example: `apps/examples/nothing-dropped`.
- **Example: a family practice on one platform** ([nine-oaks](apps/nine-oaks/)). One patient's path from a first message to a paid claim, in a workspace for each role, with an AI front desk, loops and a test connection to OpenEMR. Its Inbox reads, matches and files faxes, and asks a person when a page could belong to more than one patient. Claims go out and come back in X12 (837P, 835, 270/271), with a proposed next step for each refusal. Every role has a workspace, including the nurse, the referral desk, an office manager and compliance, who can pause any of its AI agents; a specialist sees one referral by a signed private link. The manager sees what the system was worth, each figure traced to what it counts; sets the practice's rules for plans, clinicians and which offices the AI front desk answers for; and sets it up with five real checks. Patients can text or call the practice through a phone provider's webhooks, set up on the manager's Setup page or in the environment, and the same AI front desk answers with the same checks. `week.py` runs a simulated week through Nine Oaks and a plain agent and publishes the results.
- **A key can arrive as an HTTP Basic password.** Phone, payment and other webhook senders put credentials in the URL (`https://any:KEY@host/...`) and can't send a bearer token; the server now accepts the key that way too. Nothing else about keys changes.
- **Fixed: erasing a person now finds their documents in tables.** The guide says documents whose id starts with `SUBJECT/` are erased with the person, but tables refused ids containing `/`, so no document could be named that way. Ids may now contain `/`, though not start with it. If you keep personal data in `app.tables`, name those documents `SUBJECT/...` from this version on; documents with other ids are not found by an erasure.
- **Fixed: `app.kv.lease()` now also keeps out other requests in the same worker.** Two requests in one worker process could both hold the same lease. Each `with` block is now its own owner. `app.kv.acquire()` is unchanged: its default owner is the worker process.

**Upgrading from 4.3:** your apps, data and settings need no changes. What behaves differently:

- Sign-in tokens can't set claims whose names start with `aiapp_`: the server drops them. Use other names for your own claims.
- A provider's HTTP 429 is retried after its `Retry-After`, up to 20 seconds, and no longer opens the deployment's circuit breaker. Calls to a busy deployment take longer instead of failing.
- The repeated-call check treats arguments that differ only in case or spacing, and results that differ only in times, UUIDs and request ids, as the same. An agent that polls a tool that way stops sooner; raise `agent_limits.repeated_calls` if it needs more.
- The container image has numpy and Pillow (for picture watermarks), so it is larger.
- Going back to 4.3: apps with `auth.oidc.tenant_keys` keep files and search entries written by 4.4 under each organization's key, which 4.3 can't read. Take a backup before upgrading such apps.

**What's new:**

- **VS Code extension 4.4.0:** the editor knows the new settings in `ai-app.yaml`.
- **Tuned prompts tried on live requests, and tuning started by quality** (ADR 0139): `aiapp tune trial APP RUN --share N` has a proposal answer N% of real requests before anyone decides; the quality judge grades both sides and the trial ends by itself if the proposal does worse. `quality.tune: PROMPT` starts a tuning run when live quality drops.
- **Watermarks in pictures that survive re-encoding** (ADR 0138): with `provenance: {watermark: true}`, JPEG, PNG and WebP pictures carry a keyed watermark. A copy resized or saved as JPEG still checks as made here, where the record and C2PA manifest are gone. Flat pictures such as charts are too smooth to keep one, and say so.
- **Marks on streamed answers, generated pages and documents** (ADR 0137): with `provenance:`, a streamed answer's `end` event carries a signed record over its text, generated pages are marked like other answers, and PDF, Word, Excel and PowerPoint files carry a C2PA manifest.
- **A customer organization's files and search entries under its own key** (ADR 0136): with `tenant_keys`, file contents and `app.vectors` collections are encrypted with the organization's key too, so erasing it makes them unreadable everywhere, cluster replication included.
- **Skills branch, match changed values, and are chosen for free-text requests** (ADR 0135).
  - **Branches:** a second run that went another way (a shipped order gets a return label) becomes a branch on one field of the results, tested on both paths.
  - **Filters:** a value the model lower-cased or turned into text becomes `{{inputs.order|lower}}` and the like.
  - **Choosing:** `app.skills.choose(request)` has a model pick the ready skill and its inputs from free text, or none; `app.skills.handle` chooses and runs it. Each choice is audited (`skill_chosen`).
  - **Tried live** on Azure OpenAI.
- **Memory recalled by meaning, and episodes summarized into facts** (ADR 0134).
  - **Recall by meaning:** with `memory.recall: meaning`, items are kept with an embedding, so "how do we reach her" finds "Prefers email".
  - **Summaries:** with `memory.summarize`, a model turns each person's new episodes into lasting facts. Facts keep the episodes' untrusted marks and record their source.
  - **Summarize now:** `aiapp memory summarize`, Admin's *Summarize now*, or `POST /admin/apps/APP/memory/summarize`.
  - **Tried live** on Azure OpenAI.
- **Rollouts go on after a restart:** a single server keeps each rollout's version, plan and step. After a restart, the new version starts again beside the live one, at the step it had reached, and the audit log records `rollout_resumed`.
- **The OpenAI Responses API** (ADR 0133): `api: responses` on an OpenAI, Azure OpenAI or OpenAI-compatible model sends its chat calls to the Responses API. Some OpenAI models use tools together with a reasoning effort only there. Apps change nothing: tools, JSON answers, images, effort, token counts and fallbacks work as before, and the provider keeps nothing (`store: false`). Tried live on Azure OpenAI.
- **Change a generated page together** (ADR 0132): saved pages are now changed block by block with `PATCH /apps/APP/_pages/ID`.
  - **No collisions:** changes to different blocks all land, even when people start from the same version. A change to a block someone changed in the meantime comes back with their version.
  - **In the browser:** `<aiapp-view live editable>` gives each block Edit, Up, Down, Remove and Add below. It shows who else is on the page and which block they are changing, and keeps your text if someone changed the block first.
  - **Elsewhere:** the browser client has `pages.edit`, `pages.here` and `pages.watch({onPresence})`. `aiapp pages show` lists a page's blocks, `aiapp pages edit` changes them from a file, and Admin and `aiapp pages` show who has each page open.
  - **Clusters:** every request for one page goes to one node, so its changes are made one at a time.
- **Calculators in generated pages:** the `calc` block is a small app inside a page, with inputs, results worked out by formulas in the browser, a table worked out row by row, and a button that calls an app route. Formulas are arithmetic over the inputs, never code. The server checks each one, and the browser and the server give the same results. Models can build them with `ui()`.
- **Models from cloud buckets** (ADR 0131): `aiapp model pull NAME --url s3://BUCKET/KEY` or `azblob://ACCOUNT/CONTAINER/KEY --sha256 …` downloads a model from your own bucket.
  - **Folders too:** a key ending in `/` brings a whole folder model, such as a vLLM model with its tokenizer. `aiapp model hash` gives the checksum to check it against.
  - **Keys from secrets:** the bucket keys come from the server's secrets (`AWS_ACCESS_KEY_ID`, `AZURE_STORAGE_KEY`), and signed links stay out of logs.
  - **In Admin:** **Local models** can download from a bucket, with progress.
  - **Fleets:** a fleet's hub now sends folder models to its sites over the network as well.
- **Adapters and versions for stored models:** `--base MODEL` makes a stored model a LoRA adapter for another, and `--version` labels it (`aiapp model label` changes both later). `adapters: [NAME]` in `gateway.yaml` loads adapters with a local model, in llama.cpp or vLLM. Labels travel across a fleet. Tried live from Azure Blob Storage: the same tiny model writes a different text with its adapter.
- **Apps sent from the hub** (ADR 0130): `aiapp fleet app add APP [--sites a,b]` makes a fleet's hub send an app it runs to every site or to some.
  - **Checked and deployed by each site:** each publish packs the app and signs its checksum. Each site checks it, deploys it under the fleet's model rules and takes every new version at its next sync.
  - **What stays with each site:** `.env` files and other secrets, its data, and its own apps. A site's own app with the same name is never replaced.
  - **One view:** `aiapp fleet apps`, Admin's **Sites** page and `GET /admin/fleet` show which sites run which version. Sites with no link get the apps in `aiapp fleet export`.
  - **Tried live** with a hub and two stores (the `fleet-handbook` example): a new handbook version reached both stores within one sync, and a store kept answering with the hub down.
- **A tone each person chooses** (ADR 0129): with `style.people`, an app offers tones such as brief, step by step or plain words, and each person chooses one at `/apps/APP/_tone`. The server adds it to every chat call after the role's tone. People choose a name, so their own words never reach the model. A call can choose with `tone=`; Admin, `aiapp style tones` and the JavaScript client show who chose what.
- **Tiers learned from your own questions** (ADR 0128): with `tiers: {by: examples}`, a model with tiers compares each question with labelled examples, and the five most alike decide whether the easy or the hard model answers.
  - **Labels from the easy model itself:** `aiapp model tier learn APP MODEL questions.yaml` asks the easy model questions with known answers. The ones it gets right become easy examples, the others hard. Admin's **Models** page has the same form.
  - **Safe defaults:** long input and tools are still hard. A question unlike every example, or a failed comparison, goes to the rules, and the reason says so.
  - **See why:** Admin, `aiapp model tier` and the JavaScript client's `tierPreview` show the nearest examples for a question.
- **Which model file to choose** ([Local models](https://sandaal.github.io/ai-app-server/install/local-models/#fewer-bits)): fewer bits per weight measured on a CPU. 4-bit files lose nothing against 8-bit ones and are faster, 3-bit files are usable when memory is short, and 2-bit files and the 1.58-bit BitNet 2B are not. Scripts and results in `bench/lowbit`.
- **Connector updates within seconds** (ADR 0127): with `changes:` on a connector source, an edit or deletion is searchable, or gone, within seconds instead of at the next sync.
  - **Webhooks:** storage events (MinIO and other S3-compatible stores, Amazon EventBridge, Azure Event Grid), GitHub and GitLab pushes, and `{"changed": [...]}` at `/apps/APP/_changes/SOURCE`, with the source's secret.
  - **Databases:** PostgreSQL notifications from a trigger (`listen:`), and SQL Server change tracking (`track:`).
  - **The source decides:** a notice only names documents. Each is looked up at the source and indexed again or removed, so a forged notice can't delete anything.
  - **Measured in CI:** 0.35 s for PostgreSQL, about 1 s for SQL Server polled every second, 1.8 to 3 s for MinIO webhooks.
  - **Everywhere:** `aiapp sources` and Admin show where changes come from and how long they took. `aiapp source changed` and Admin's **Documents changed** name documents by hand. SharePoint still waits for its schedule.

- **Names and addresses keep calls home** (data residency, ADR 0116): with `person` and `location` in `residency.detect`, Presidio finds people's names and addresses in what people and tools send, and those calls stay home.
  - **Not your own prompt:** the app's own system prompt isn't checked, so naming the assistant doesn't keep every call home.
  - **Fails closed:** when Presidio isn't installed or a check fails, the call stays home.
  - **Speed:** about 40 ms a check.

- **Live video** (ADR 0126): with `video:` in ai-app.yaml, people share a camera or screen on the app's realtime connection, and a model that reads pictures looks at it.
  - **Video sessions:** people ask about what they show, and each question is answered with the newest picture. With `watch:`, the model looks every few seconds and raises an alert when what it watches for comes into view, once.
  - **With voice:** in a voice session the person agreed to share video in, the newest picture goes to the speech model with each turn.
  - **Checks:** questions and answers pass the app's guardrails, and the caller's sign-in and budget are checked on each question. Pictures are checked to be JPEG, PNG or WebP within `max_frame_kb`. Questions, answers and alerts, with the pictures alerts were raised on, are kept only with `keep: transcript`.
  - **Measured** with Azure gpt-5.4-mini: a median of 789 ms from a question to its answer, and 738 ms from a picture to its alert.
  - **Where:** `rt.watch()`, `startCamera` and `VoiceSession.frame` in the browser client; `aiapp video` and `aiapp voice --frame`; Admin's *Live voice and video* tab.

- **Live voice** (ADR 0125): with `voice:` in ai-app.yaml, people talk with a speech model, and it talks back, on the app's realtime connection. The server stays in the middle.
  - **Each turn:** the caller is checked again, and so is the budget. Their words pass the input guardrails before the answer starts (`check: before`), or while it starts (`check: during`, faster). The answer is checked one spoken sentence at a time, and its audio is held until the first sentence passes.
  - **Interruptions:** when the person talks over the answer, it stops, and the model's copy is cut where they stopped hearing it. With `translate:`, the model acts as an interpreter. Tools are the app's own `@app.tool` functions.
  - **Models:** Azure OpenAI and OpenAI realtime models, or any server with the Realtime API. Audio is priced on its own (`audio_input`, `audio_output`).
  - **Consent and records:** the person agrees to a notice first, and the agreement is audited. Transcripts or recordings are kept only with `keep:`, and opening one needs a reason, which is recorded.
  - **Measured** with Azure gpt-realtime-mini: a median delay of 672 ms when checking first, 242 ms when checking while answering.
  - **Where:** `client.realtime().talk()`, `startMicrophone` and `VoicePlayer` in the browser client; Admin's *Live voice* tab; `aiapp voice`; `/admin/apps/APP/voice`.

- **Dry runs** (ADR 0124): with `dry_run:` in ai-app.yaml, a call with `X-AIApp-Dry-Run: true` runs as usual but keeps nothing, and returns a plan of what it would do.
  - **Changes:** every table row, key and file it would write, before and after. Inside the run, the app reads its own writes.
  - **Actions:** jobs, events, approvals, memory, tool calls and calls to other agents, each marked done or not. Agents that also have `dry_run:` run in the same dry run; the rest are only recorded. A call above an authority limit creates no approval, and the plan says who would approve it.
  - **Fails closed:** anything the server can't make dry is refused. Model calls are real and cost tokens. Apps with Redis keys and values can't turn it on.
  - **Where:** Admin's *Dry run* tab (Operators), `aiapp dryrun APP ROUTE`, `POST /admin/apps/APP/dryrun`, `client.dryRun` in the browser client, and `req.dry_run` / `req.dryRun` in handlers. Each dry run is audited.
- **Policy proofs** (ADR 0123): `aiapp proofs` asks the Z3 solver whether authority limits, agent permissions and model routing can conflict, and shows the request that breaks them when they can.
  - It finds limits that every valid call exceeds or none does, limits that name a missing argument, grants to skills that don't exist, and requests (also sensitive ones) that no deployment may take.
  - Each proof is an SMT-LIB script you can re-run with any solver (`--smt DIR`). The command exits with an error on a problem, for pipelines.
  - Also in Admin (*Governance > Policy proofs*, Viewers too), `GET /admin/proofs` and `admin.proofs()`. The container image includes Z3; elsewhere, install `z3-solver`.
- **Marked AI content** (ADR 0122): with `provenance:` in ai-app.yaml, what an app sends is marked as made by AI, and anyone can check where it came from.
  - **Every answer** carries a signed record (ES256) over its exact bytes in the `X-AIApp-Provenance` header. The server keeps the record under the content's hash. Apps with zero retention get the header only.
  - **Pictures, audio and video** (JPEG, PNG, WebP, GIF, TIFF, SVG, MP3, WAV, M4A, MP4, MOV) also carry a C2PA manifest (Content Credentials) inside the file, saying they were made by AI and by which app. Any C2PA tool reads it. The container image includes `c2pa-python`; elsewhere, install the `provenance` extra.
  - **The certificate:** the server makes its own CA and signing certificate on first start, or uses yours (`--provenance-cert`, `--provenance-key`, or Admin's Settings). `/.well-known/aiapp-provenance` publishes the chain.
  - **Checking:** anyone can check at `POST /provenance/verify`, with no key. You can also use Admin's *Content provenance* page (Viewers too), `aiapp provenance verify`, or `client.provenance.verify` in the browser client.
  - **In code:** `app.provenance.mark` in Python and JavaScript marks content a handler keeps. Content already marked goes out unchanged. `required: true` refuses to send content that couldn't be marked.

- **Test data from failures** (ADR 0121): with `failures:` in ai-app.yaml, answers that went wrong are kept, with personal data taken out, for a person to review. Approved ones become evaluation cases and training examples.
  - **Where they come from:** live answers the quality check failed, answers people corrected (once approved), and `app.failures.report` in Python and JavaScript handlers.
  - **Personal data:** e-mail addresses, card, phone and social security numbers and IP addresses are always taken out; with `names: true`, names and places too, with Presidio. Approval is refused while an edit still holds any. Apps with zero retention keep none.
  - **Using them:** approved ones join evaluation runs on the server and prompt tuning, and export as an `evals/*.yaml` file or as chat fine-tuning JSONL.
  - **Seeing it:** Admin's *Test data from failures* page (review, edit, approve, export), `aiapp failures`, `/admin/apps/APP/failures`, `ConsoleClient.failures` and the others in the browser client, and audit records.

- **Prompt tuning** (ADR 0120): the server writes better versions of one of an app's prompts from the eval cases it fails, and proposes one only if it does better on cases it kept apart. A person approves, and the text becomes the prompt's next version.
  - **How it checks:** about a third of the cases are kept apart, and the model that writes the versions never sees them. Versions are tried through the app's own handler, for the run's requests only; callers keep the active version. A version that drops a placeholder isn't tried, and none is proposed if a kept-apart case gets worse.
  - **Seeing it:** Admin's *Prompt tuning* page (start, follow, compare, approve), `aiapp tune`, `/admin/apps/APP/tuning`, `ConsoleClient.startTuning` and the others in the browser client, and audit records.
  - **Fixed:** Admin's *Prompts* page answered "not available in Admin"; it works now. Sign-in tokens can't set claims starting with `aiapp_`. `ConsoleClient.decideCorrection` sent its reason in the query string.

- **Corrections** (ADR 0119): with `corrections: {approvers: [editor]}` in ai-app.yaml, people correct wrong answers, and approved corrections are used in later answers.
  - **Proposing:** `<aiapp-chat corrections>` adds *Correct this answer* under each answer. It sends what is right with the question, the answer and its invocation id. The API is `/apps/APP/_corrections`; handlers use `app.corrections.propose`.
  - **Approving:** someone else with an approver role approves or rejects it; nobody approves their own. A proposed correction is never used.
  - **Using:** approved corrections are found by meaning (the app's embedding model) or by shared words. Knowledge chat adds them as cited passages that win over documents that disagree; other apps call `app.corrections.relevant(question)`.
  - **Removing:** each use is counted with the answers it went into. Retiring a wrong correction takes it out of the next answer.
  - **Tenants:** corrections are kept per tenant. Saved generated pages are now kept per tenant too.
  - **Seeing it:** Admin's *Corrections* tab (approve, reject, retire with a reason), `aiapp corrections`, `/admin/apps/APP/corrections`, `client.corrections` in the browser client, and audit records.
  - **Tests:** `scripts/e2e-corrections.sh` runs the knowledge-chat blueprint and a Node app against a model whose embeddings tell similar questions apart.
  - The model's weights never change: a correction is a record that can be found and removed.
- **Generated pages** (ADR 0118): a route can answer with a page that the model builds from data, with charts, tables, forms, stats, links and text.
  - **Safe by construction.** A page is data from twelve components, never HTML. It is cleaned three times: by the host when the model answers, by the server on every `application/vnd.aiapp.ui+json` response (whoever built it), and by the browser, which builds it with DOM calls only. Links must be https, mailto or same-server. Forms and buttons call only the app's own routes, as the person viewing.
  - **Asking for one:** `app.models.chat.ui(prompt, data=...)` in Python and `app.models.chat.ui(prompt, {data})` in JavaScript give the model the components, the data and the app's routes. Return the page with `ui_page()` or `uiPage()`. A block the model gets wrong is dropped, not the whole page.
  - **Showing one:** `<aiapp-view app="sales" route="/report">` and `renderPage()` in the browser client. Charts have a text description and a data table, tables have headers, and fields have labels.
  - **Saved and shared:** with `pages:` in ai-app.yaml (`editors`, `max`), people save pages at `/apps/APP/_pages` and share them. A change from an old version gets a 409 with the current page. `<aiapp-view page="ID" live>` follows changes. Creates, changes and deletes are audited.
  - **Seeing it:** Admin's *Generated pages* tab, `aiapp pages APP` and `aiapp pages rm APP ID`, `/admin/apps/APP/pages`, and `client.pages` in the browser client.
  - **Tests:** `scripts/e2e-genpages.sh` runs a Python and a Node app, a model answering with unsafe parts, and three people saving the same page.
- **Realtime connections** (ADR 0117): an app with `realtime:` in ai-app.yaml takes one WebSocket, or a WebRTC data channel, that carries many calls at once.
  - **The same rules as HTTP.** Each call runs the app's route through the normal path: the sign-in is checked again on every call, and rate limits, concurrent requests, budgets, roles, guardrails, traces and audit all apply. A key revoked during a session stops the next call and ends the session.
  - **Live use:** calls run side by side and stream as they come; cancelling one stops its handler (barge-in).
  - **Network drops:** calls keep running for `resume_for`, and the client resumes the session and gets every piece of output once.
  - **WebRTC:** `realtime.webrtc: true` and `aiapp serve --realtime-udp PORT` (one UDP port for all connections; `--realtime-ip` behind NAT).
  - **Clients and handlers:** `client.realtime()` in the browser client, with `call()`, `stream()` and resume; `req.transport` in Python and JavaScript handlers.
  - **Seeing it:** Admin's *Realtime connections* page (an operator can close a session), `aiapp realtime`, `/admin/realtime`, audit records and Prometheus counters.
- **Keep data home, burst the rest** (ADR 0116): with `residency:` in gateway.yaml, every model call is classified before it leaves, as sensitive, unsure or public.
  - **Sensitive and unsure calls stay on your own machines.** Sensitive means personal data (emails, card numbers, SSNs, phone numbers, IPs, IBANs) or your own rules. Unsure means words that often come with regulated data, long numbers, images or audio. If nothing at home can answer, the call fails with `stays_home` instead of leaving.
  - **Public calls burst.** A model's `burst:` deployments take public calls when its targets are at `max_in_flight`, or failing.
  - **Where models run:** each deployment has a place (home, site or cloud): local models and `home_endpoints` are home, `site_endpoints` are site, the rest cloud. Embeddings, re-ranking, transcription and batches are checked too.
  - **Keeping things home on purpose:** `data.residency: home` keeps an app's calls home. `residency="home"` and `aiapp.keep_home()` in Python, and `{residency: "home"}` in JavaScript, keep single calls home.
  - **Seeing it:** `aiapp residency` and `aiapp residency check`, Admin's *Data residency* page, `/admin/residency`, the browser client and Prometheus counters.
  - **Tests:** `scripts/e2e-residency.sh` runs a spike and an outage at home with Python and Node apps. The cloud model's log holds no sensitive prompt.
- **Many sites, one view** (ADR 0115): servers and clusters in many places run as one fleet. One server is the hub; the others are sites.
  - **Shared rules and models:** `aiapp fleet publish` on the hub signs (ed25519) the `governance:` block of its gateway.yaml and its model registry, each model with its SHA-256. Sites apply the rules, so a deploy that breaks them is refused there too. They also fetch the models they lack, checked against their checksums.
  - **Joining:** `aiapp fleet site add NAME` issues a join token that carries the site's secret and the hub's key. `aiapp fleet join TOKEN --hub URL` makes a server a site. Sites pull from the hub; the hub never connects to them.
  - **Cut off:** a site cut off keeps the last bundle it verified, across restarts too, and keeps serving. It catches up by itself when the hub is back. It never goes back to an older revision.
  - **No link at all:** `aiapp fleet export DIR --models` on the hub, then `aiapp fleet import DIR` on the site. A changed bundle, or one from another hub, is refused.
  - **One view:** `aiapp fleet`, Admin's *Sites* page, `/admin/fleet` and the browser client show every site and its servers, versions, apps, revision and missing models, as in step, behind, cut off or never seen. Changes are in the audit log.
  - **Tests:** `scripts/e2e-fleet.sh` runs three real servers (hub, connected site and offline site) through joining, cutting off, a restart, catching up, an offline import and tampered bundles.
- **Workers that follow demand** (ADR 0114): with `scale: {max: 8}` in ai-app.yaml, an app starts at `workers:` and grows when calls wait for a free worker, up to `max`. After `idle` with room to spare, it shrinks by one worker, which finishes its calls first.
  - A worker takes `calls_per_worker` calls at once (default 9), so waiting shows up as a queue instead of slow workers. The pool grows when a call has waited longer than `target_wait` (default 450ms).
  - `aiapp workers APP`, `/admin/apps/APP/workers`, Admin's *Details* page and the browser client show the workers, the calls answered and waiting, and the p95 wait.
  - Prometheus has `aiapp_calls_waiting`, `aiapp_call_wait_p95_seconds`, `aiapp_capacity_used` and the worker counts, for alerts, HPA and KEDA. The quota check counts `scale.max`.
  - `scripts/e2e-autoscale.sh` is a load test: in a spike of 162 calls, every call is answered in 5 s instead of 24 s. The pool grows from 1 to 6 workers and back, for Python and Node apps.
- **Safe rollouts** (ADR 0113): `aiapp rollout ./app --shadow` runs a new version beside the live one instead of replacing it.
  - **Steps:** it gets shadow copies of calls first; their answers are thrown away. Then it answers a growing share (9%, 27%, 54% by default) and is promoted after the last step. With `--manual`, it waits for a person.
  - **Automatic withdrawal:** it is withdrawn by itself when it fails more, answers slower (p95) or, with `quality:` grading, grades lower than the live version over the same step. The live version then answers every call again.
  - **Shadow copies change nothing:** writes are skipped (KV, vectors, events) or refused (tools, tables, jobs, files, mesh calls). `req.shadow` lets code skip its own side effects in Python and JavaScript.
  - **Models:** the new version uses its own models, so a model change can be rolled out too.
  - **Where:** `aiapp rollout status|promote|withdraw`, `--to N` to roll out a stored version, `/admin/apps/APP/rollout`, a card on Admin's *Versions* page with *Roll out* on each version, and the browser client. Each start, withdrawal and promotion is in the audit log.
  - **Tests:** `scripts/e2e-rollout.sh` checks it with both SDKs: a failing version is withdrawn by itself, and shadow copies write nothing.
- **Knowledge graph** (ADR 0112): with `graph:` in ai-app.yaml, the app's model reads its documents as they are indexed. It lists the people, organizations, products, places and other named things in them, and how they relate. Each relation keeps the passages it was read in.
  - Knowledge chat adds the facts around a question as passages of their own, with their sources, for questions whose answer spans documents. Citations from the graph carry `graph: true`.
  - Questions walk the graph best first, from what they name and what search found. Each relation is scored against the question with its names taken out, and a path scores the product of its steps. Entities that link everything aren't walked through.
  - A metadata filter, the same as search's, hides relations read in other passages. A hidden relation is not walked through to others.
  - A changed document replaces its relations, and a removed one takes them away. Reading counts in the app's use and budget.
  - `app.graph` (find, lookup, search, neighbors, context, stats) in Python and JavaScript, `aiapp graph`, Admin's *Knowledge graph* page, the browser client and `/admin/apps/APP/graph`.
  - `scripts/e2e-graph.sh` checks it, for both SDKs. `bench/graph` measures it with gpt-5.4-mini: on 27 questions needing one, two or three documents, 27, 26 and 26 right in three runs, against 12 each time with search alone.
- **Approved metrics and charts in insights** (ADR 0111): business figures are defined once under `insights.metrics` (what they add up, from which rows, which rows they leave out, what they can be grouped by), and the server writes their SQL.
  - The insights model gets a `query_metric` tool: it picks the metric, dimensions, a time grain (day to year), filters and dates. The same question always gets the same SQL. `only_metrics: true` takes `run_sql` away.
  - Answers carry a chart (bar, line or pie) when the rows suit one: the model picks it, or the server does. The app's page draws it, and marks queries from approved metrics.
  - `app.metrics.list/sql/query` in Python and JavaScript, `aiapp metrics`, Admin's *Approved metrics* page and `/admin/apps/APP/metrics`. Admin's runs are audited.
  - `scripts/e2e-metrics.sh` checks it, with PostgreSQL in CI. `bench/insights` measures it with gpt-5.4-mini: 27 of 27 business questions right with metrics, in each of three runs, against 23 of 27 with the same rules as instructions. Every answer showed its SQL.
- **Clean records** (ADR 0110): a table with `clean:` in ai-app.yaml tidies records before they're stored. Call `app.table("vendors").clean(record)` in place of `put`.
  - Names, emails, phone numbers (E.164), dates (ISO), numbers, amounts with their currency, countries (ISO codes) and codes are normalized. Values that can't be read are reported, and `required` fields keep a record out.
  - `lookup:` finds a field's value in a reference table, allowing spelling mistakes, and copies fields from the row found.
  - Duplicates are found through block keys (a value, its sound, its first letters or its digits) and scored field by field with weights. Sure ones are merged into the stored record. Unsure ones wait for a person in Admin's *Clean records* page, which shows them side by side.
  - `aiapp clean` lists, shows and decides reviews, tries records without storing them, and rebuilds the keys. `app.clean_review` (`app.cleanReview`) reads a review, and the browser client has the Admin calls.
  - `scripts/e2e-clean.sh` and the conformance suite check it. `bench/clean` measures it on the Febrl test sets: precision 1.0 on both, and recall 0.954 and 0.974 after review with the default thresholds.
- **Charts, pictures and recordings in search** (ADR 0109): with `media:` in ai-app.yaml, a model that reads images describes picture files, the charts and diagrams in PDFs, and the pictures in Word and PowerPoint files. A speech model writes down recordings in timed pieces.
  - Charts in Word and PowerPoint files are read from the file itself, with their values and no model, with or without `media:`.
  - PDF pages with a chart or diagram are drawn and described. Pages of text aren't. A picture used twice is described once, and icons are skipped.
  - Every search hit carries `link`, which opens the original at its page (`#page=3`) or second (`#t=88`). Recordings' hits carry `at` too. Knowledge-chat and customer-support citations include both.
  - `GET /apps/APP/_sources/HASH` serves the original to the app's callers, with ranges. The browser client's `source(link)` fetches it with the key.
  - Admin's *Charts, pictures and recordings* page, `aiapp search` and Admin's search show it. `scripts/e2e-media.sh` checks it, and `bench/media` measures it: 26 of 27 questions answered right with gpt-5.4-mini and whisper, against 4 without `media:`.
- **Skills learned from solved work** (ADR 0108): with `learned_skills:` in ai-app.yaml, `app.skills.propose` turns a run that worked into a proposed skill, and `app.skills.run` repeats its tool calls for other inputs without a model.
  - Values that came from the inputs or from earlier results become placeholders. Failed calls are left out, and other values are listed for the reviewer.
  - Nothing runs until a person approves a version and it passes its tests: the run it was made from, and every test a person adds. Tests are checked again at the start of each run.
  - Versions are kept: approve, reject, roll back and retire. A version made from untrusted work needs an explicit yes.
  - `aiapp skills`, Admin's *Learned skills* page, the browser client and the audit log cover it. `scripts/e2e-skills.sh` and the conformance suite check it.
  - `model.run` keeps step results up to 64 KB (was 2 KB).
- **Memory in three kinds** (ADR 0107): with `memory:` in ai-app.yaml, `app.memory.remember`, `recall` and `forget` keep episodes (what happened) and facts (what is true about a person), and the app's procedures (how it does a task).
  - Each item records the route that wrote it. When that work was influenced by untrusted input, the item is marked, and the app can't clear the mark.
  - Marked work can't write procedures, and recalling a marked item marks the work that recalls it.
  - Facts with the same key replace each other, duplicates are one item, and the oldest go beyond `max`. Episodes expire.
  - People see and delete theirs at `/apps/APP/_memory`. Erasure, tenant erasure and legal holds cover memory.
  - `aiapp memory`, Admin's *Memory* page and the browser client show it. `scripts/e2e-memory.sh` and the conformance suite check it.
- **Unusual values start jobs** (ADR 0106): `watch:` follows a topic's records (count, or the sum or mean of a field) or the app's requests, errors, latency, model calls, cost or tool errors.
  - Each watch learns the usual level (median and spread of the last values) and starts its job when a value, or the last five together, moves too far from it.
  - The job's payload explains why in a sentence, with the value and the usual range. Each trigger is audited as `anomaly`, and a cooldown stops repeats.
  - `aiapp watch APP|test|check` and Admin's *Unusual values* page show the latest values, usual ranges and triggers. `check` replays past values to pick a sensitivity.
  - `bench/anomaly` records how well it finds planted anomalies, and `scripts/e2e-watch.sh` checks the whole path.
- **Agent identity** (ADR 0105): each mesh agent gets a certificate from the server's own agent CA.
  - The certificate names the agent and its owner, lasts 24 hours and is renewed on time.
  - Calls to agents on other servers are signed (`AIApp-Agent-Identity`).
  - A server accepts another's agents after `aiapp agents trust add`. `mesh.a2a.require_identity` and `mesh.a2a.agents` decide which ones.
  - Expired, revoked, replayed and forged identities are refused, and each refusal is audited.
  - `aiapp agents identity|renew|revoke|ca|trust` and Admin's Mission control manage them. Agents without an owner are flagged.
  - `scripts/e2e-agent-identity.sh` runs two servers.
- **Tenants fully apart** (ADR 0104), for apps with `auth.oidc.tenant_isolation`:
  - `tenant_keys: true` gives each tenant its own encryption key. Erasing the tenant destroys it, so no copy of what it covers can be read again.
  - Topics are kept per tenant. A subscription handles each tenant's records on that tenant's behalf.
  - SQL insights can use a database per tenant (`tenant_dsn` with `{tenant}`, or `tenants`).
  - `aiapp tenants` and Admin's Customer organizations page show what is kept apart and which tenants have their own key.
  - `scripts/e2e-tenants-apart.sh` checks it with two tenants.
- **Personal data behind tokens** (ADR 0103): `tokenize:` in `ai-app.yaml` replaces emails, phone and card numbers, SSNs and IP addresses with tokens such as `[EMAIL_7f3a2c91]` before any model sees them.
  - Callers with one of `restore_roles` get the real values in answers; others see the tokens.
  - `app.tokens.restore(text, purpose=...)` puts values back in code when `in_code` is on.
  - Every restore is in the audit log, with the purpose and never the value.
  - Find it in Admin's Personal data page and in `aiapp data tokenize APP TEXT`.
  - `scripts/e2e-tokenize.sh` checks that the provider never receives a value.
- **Zero retention** (ADR 0102): `data: {zero_retention: true}` keeps nothing people send on disk.
  - Conversation memory stays in memory, for at most 24 hours.
  - Writes to files, tables and vectors are refused.
  - Features that store data are refused at deploy.
  - Only models whose provider the operator recorded under `governance.no_retention` can be used.
  - Find it in Admin's Personal data page and in `aiapp data retention APP`.
  - `scripts/e2e-zero-retention.sh` scans the disk and logs after a run.
- **`aiapp test` works for apps with tiers:** it gave the tiers model a scripted provider too, and the deploy was refused. Only the two models it chooses between are scripted now.
- **Admin's model checks:** the tier preview and the context check were refused by Admin's list of allowed actions. Local Admins can run them now.
- **Admin can save every settings form:** style, search, tool sets, bias, claims, quality fairness and tiers were refused by the server's list of editable settings. A test now checks each form.
- **Easy questions to a cheaper model** (ADR 0101):
  - `models.NAME.tiers: {easy, hard}` sends each chat call to one of two models. The server's rules decide (long input, tools, code, arithmetic, reasoning words), or `by:` a grading model.
  - A call can force a tier with `tier`.
  - The trace and audit record say which tier answered and why.
  - Admin and `aiapp model tier` show where a question would go.
  - Measured on 80 questions with gpt-5.4-mini: the same pass rate as the hard tier with 36% fewer tokens.
- **How much text a model really handles:** `aiapp model context APP MODEL`, or the app's Models page in Admin, hides a fact at three depths in ever longer texts and asks for it. The result is kept. gpt-5.4-mini found it at every depth up to 128,000 tokens.
- **The Admin page's script is checked in CI**, after an edit left it unable to load.
- **Several attempts** (ADR 0100): `app.models.NAME.best_of(...)` (JavaScript `bestOf`) asks the same question 2 to 8 times and answers with the answer most attempts give (`vote_on` picks the part that counts, or the JSON for a schema), or the one the judge model chooses against criteria. `max_total_tokens` caps all attempts together and stops early once a vote has a majority. The result shows the agreement, every candidate and the extra cost; each attempt is in usage, budgets and the audit log. Measured on 40 exact-answer questions (`bench/attempts`): gpt-5.4-mini at low effort went from 85% to 95% right with a vote of 3.
- **Rate limits:** a provider's HTTP 429 is retried after its `Retry-After` (up to 20 s) instead of half a second, and no longer opens the deployment's circuit breaker, which made other calls to a busy but working deployment fail.
- **Claims checked against their sources** (ADR 0099): `app.check_claims(answer, passages)` (JavaScript `app.checkClaims`) checks each sentence of an answer against the passages it came from: supported, partial, unsupported, contradicted, or unclear when the model's quoted evidence isn't in the passage. The confidence is the share supported, and it is left out where it wouldn't be reliable. `claims: { check: true }` turns it on for the knowledge chat blueprint, and `<aiapp-chat>` shows how many statements the sources back. Admin's **Answer quality** page has the setting; evaluations gain `expect.min_confidence`. Measured on 24 labelled answers (`bench/claims`): 96% of claims rightly marked as backed or not with Azure OpenAI gpt-5.4-mini.
- **Bias tests** (ADR 0098): a `bias:` section in an eval file runs each case once per group, with `{person}` replaced by the group's words. Gender, age, origin, religion and disability are built in, and so are short `hiring`, `lending`, `support` and `health` case sets. `aiapp eval` and Admin show each group's pass rate and rate of positive decisions (`expect.decision`), and the gap between the best and worst group. `bias.max_gap` in `ai-app.yaml` runs the bias tests before every deploy and refuses one above the limit; `aiapp eval --max-gap` fails a run. `quality.fairness: true` grades sampled live answers for fair treatment too.
- **Re-ranking search results** (ADR 0090): a re-ranking model reads the question with each search result and puts the best first. `search: { rerank: MODEL }` in `ai-app.yaml` re-ranks every search of the app, so existing code needs no change; `rerank=` and `candidates=` on `app.vectors.search` (Python and JavaScript) choose per call, and each hit says whether it was re-ranked. Use the new local models `bge-reranker-v2-m3` and `jina-reranker-v1-tiny-en` (`rerank: true` in `gateway.yaml`), or any `openai-compatible` endpoint with `/rerank` (vLLM, llama.cpp, Cohere, Jina). If the re-ranker fails or the app is over budget, the search still answers, in the index's order. Re-ranking calls are redacted, traced and counted in usage and budgets. Set it on the app's Models page in Admin, and compare results with and without it there (**Try a search**) or with `aiapp search APP QUERY --compare`. `bench/rerank` measures it on BEIR SciFact.
- **Tool sets by role, and tool search** (ADR 0091): `tools.sets` in `ai-app.yaml` gives each role only its own tools, by name or pattern (`crm__invoice_*`). The server removes the other tools before the model sees them and stops a call to one (`tool_not_allowed`, audit record `tool_refused`), for Python, JavaScript and the blueprints, and `app.mcp_tools()` and `app.call_mcp_tool()` follow the sets too. Schedules, subscriptions and jobs have the role `@background`. With `tools.search`, a caller with many tools gets the ones that match the question and `find_tools` for the rest, answered by the server within the same call. Edit and check them in Admin (the app's **AI agents** page, **Who may use which tools**), or with `aiapp tools APP --role ROLE`.
- **Style guide and tone** (ADR 0092): `style:` in `ai-app.yaml` gives the app a style guide (text, or a Markdown file versioned with the app) and a tone for some roles. The server gives it to every chat call before the app's own instructions, for Python, JavaScript and the blueprints, and records which version each call got. With `check: true`, evaluations (`aiapp eval`, Admin, the deploy gate) and a sample of live answers are graded for it. Edit and preview it in Admin (the app's **Answer quality** page), or see it with `aiapp style APP --role ROLE`.
- **MCP clients tested:** an app published as an MCP server is checked on every build with the official Python SDK (1.x and 2.x), the official TypeScript SDK, the MCP Inspector CLI and `mcp-remote` over stdio, the bridge Claude Desktop uses (`scripts/e2e-mcp-clients.sh`). The docs show the Claude Desktop and Python setup.
- **Re-ranking long passages:** when the re-ranking model refuses a passage longer than its context, the server shortens the longest passages and asks again, instead of leaving the search in the index's order (found by the re-ranking benchmark).
- **Toxicity without Azure** (ADR 0097): the `toxicity` guardrail blocks hate, harassment and threats (and, if asked, sexual content, self-harm and swearing) with a built-in English word and phrase check that sees through swapped, repeated and spaced-out letters. `model:` lets one of the app's models, local ones included, grade what words miss. Audit records name the category, never the text. In Admin's guardrail list.
- **Longer agent loops:** the repeated-call check treats arguments that differ only in case or spacing as the same call, and results that differ only in times, UUIDs and request ids as the same result. A call whose result only goes back and forth between two answers is stopped after twice `agent_limits.repeated_calls`. Cycles of several tools are counted per call, and a test now proves it.
- **Streams that hang or break** (ADR 0096): `first_token_timeout` on a model gives up on a provider that sends nothing and moves to the fallback; `stall_timeout` cuts an answer that stops coming. An answer that breaks after it began ends with `ModelError` code `interrupted`; `partial` has the text so far, and `resume=partial` asks the model for the rest. Python and JavaScript; the model double gains `interrupt()`.
- **Provider batches** (ADR 0095): `app.models.NAME.batch(requests, then=JOB)` sends up to 10,000 requests to OpenAI's, Azure OpenAI's or Anthropic's batch API at the batch price (half, or `price.batch`). A job submits and checks it without holding a job slot, stores the results, and runs the app's `then` job. `app.batches.get(ID)` reads them. Other providers run the requests on the server at the normal price. Admin's Jobs page, `aiapp batches` and the admin API list, show and cancel batches; cost reports and the audit log show batch cost next to the normal price.
- **Answers in a set shape** (ADR 0094): `complete` and `stream` take `regex` (the whole answer must match) or `xml` (well-formed, with a set root and required elements or attributes). The server checks the answer, asks once more if it doesn't fit, and otherwise fails with `invalid_output`. `style=False` leaves the app's style guide out of one call. Python and JavaScript.
- **Prompt versions** (ADR 0093): prompt files in the app's `prompts/` folder become versions you can change, compare and roll back without deploying the app. Handlers read the active one with `app.prompts.get(NAME)` (Python and JavaScript), and each model call's audit record names the versions its request read. A deploy adds a changed file as a new version; an unchanged one keeps what was set in Admin. In Admin (the app's **Prompts** page) or with `aiapp prompts APP NAME --diff A B | --set FILE | --use N`.
- Local embedding and re-ranking engines read each input in one batch, so passages longer than 512 tokens no longer fail.

## v4.3.0 (2026-12-16)

See and manage the server in a browser. The address you open after installing now shows a home page instead of a 404, and Admin manages your apps and the server. You can also see what AI costs per person and team, set budgets for them, and choose how much a model thinks.

**Upgrading from 4.2:** your apps, data and settings need no changes. What behaves differently:

- `/` shows a home page. From the network it says only that the server is running. To keep the old behaviour, use `--root-page` (`AIAPP_ROOT_PAGE`).
- `aiapp serve` in a desktop's terminal also offers the local Admin, and opens your browser on the first start. `--local-console` and `--no-open` turn these off.
- A route published as an MCP tool now keeps its own `roles`. If such a route has `roles`, give the MCP client's key one of them too.
- An agent that calls the same tool with the same arguments, and gets the same result, is now stopped after three times. If one of your tools is polled that way, raise `agent_limits.repeated_calls` or set it to 0.
- Deploy each app that uses `sources:` once after upgrading, or restart the server, to remove deleted documents from its search.
- 4.2 can read data written by 4.3, and ignores the new cost records.
- Anyone with the local Admin's private link can change settings, keys and secrets. Don't share it.

**What's new:**

- **A welcome page at `/`** (ADR 0086): opening the server's address after an install shows this server's status, your apps with their links (open, manage, requests, approvals, API addresses), Admin's main views, the first steps, and every feature with its guide and its state on this server (on, used by which app, or available), instead of a 404. From a network or public address it shows only that the server is running, without the version or apps. `--root-page` (`AIAPP_ROOT_PAGE`) sends `/` to one of your apps, or turns the page off.
- **Admin in one click:** `aiapp serve`, started in a desktop's terminal, also offers Admin on its own local port. It prints a private link; after you open it once, the home page's Admin links work in that browser. `--local-console` (`AIAPP_LOCAL_CONSOLE`) sets a fixed port or turns it off. Its pages have their own addresses (`#/audit`, `#/apps/NAME/versions`).
- **Manage the server and its apps in the browser** (ADR 0087): Admin is now laid out like a server manager, with your server and apps on the left, the features of each with their state, and actions on the right.
  - **Its name is now Admin:** open it with `aiapp admin`. `aiapp console` still works, and `console.yaml`, `--local-console`, `/_console/` and the `console_*` audit records keep their names.
  - **Each app:** forms for access and sign-in, API keys, guardrails, models, quotas and budgets, speed limits and workers, websites, OCR, the AI system description, concerns, answer quality and content capture. A change starts a new version without downtime, and *Undo* goes back.
  - **The server:** every option of `aiapp serve` with its value and where it comes from. Most can be changed and are saved in `settings.yaml`; flags and environment variables still win. Also secrets, backups, default quotas, `gateway.yaml`, `console.yaml` and `audit-export.yaml` (checked before they're saved), and a restart.
  - **AI agents (MCP and A2A):** publish an app's tools and routes to Claude, VS Code and other MCP clients, with their setup to copy; limit which tools of its MCP servers an app may use; offer an agent's skills to partners over A2A; and see whether outside agents' keys are stored. New MCP servers and outside agents are still added in the app's project.
  - **For auditors and privacy requests:** make and download signed evidence, check that the audit log wasn't altered, erase what an app holds about a person, place and release legal holds, and read or delete kept questions and answers.
  - **Local models:** download them with their progress, see which ones run, and delete them. A key can also have its own budget, on the app's *API keys* page.
  - **Only on the server machine:** the hosted Admin shows the same pages without changing them. Settings that choose a program to run can't be changed in a browser. Changes are audited as `config_changed`, without values.
- **Documentation for Admin:** screenshots, and how to do each task in the browser next to its command, in every guide.
- **No more raw JSON in Admin:** quotas, model rules and the rest are readable pages, and the look matches the home page.
- **The first start opens your browser:** `aiapp serve` in a terminal prints the address to open, and on the first start opens it. It doesn't for services, containers, SSH sessions or CI; `--no-open` turns it off.
- **A page for wrong addresses:** in a browser, an unknown address or app shows a readable page with a link back, instead of raw JSON or text. API clients get the same JSON errors as before.
- **Fix: `aiapp health` checks your server:** it asks the running server for its address instead of assuming port 8080, and no longer reports success when another program answers there. When the port is taken, `aiapp serve` suggests using another one.
- **Fix: routes published over MCP keep their roles:** a route limited with `roles` could be called through `mcp_server` by any caller the MCP server admits. The caller now needs one of the route's roles as well.
- **Reading kept questions and answers is audited** as `captures_read`, from Admin and the CLI.
- **Fix: legal holds cover kept questions and answers:** a hold on an app now keeps them past their retention, and they can't be purged while the app has a hold.
- **Fix: the server starts on confidential VMs without root:** on a Linux VM with SEV-SNP or TDX, `aiapp serve` run by an ordinary user stopped with `attestation report: … permission denied`. It now starts, and refuses only confidential apps, with the reason.
- **Usage and cost by person and team** ([guide](https://sandaal.github.io/ai-app-server/operate/usage/), ADR 0088): what model calls used and cost, by person, team, model, route, app, customer organization or day, kept for 400 days. In Admin (**Usage and cost**, and each app's **Model calls and cost**), with `aiapp usage`, as CSV, and from `GET /admin/usage`. `usage.team_claim` says which sign-in claim holds the team. Model call records in the audit log now name the person, team and tenant.
- **Budgets for people and teams:** for one, or for each one, on top of the app's and key's. In Admin, and with `aiapp quota set APP --person '*' --daily-usd 7`.
- **Reasoning effort:** `low`, `medium` or `high` for a model in `ai-app.yaml` or `gateway.yaml`, in Admin, or for one call in Python (`effort="high"`) and JavaScript. It works with OpenAI, Azure OpenAI, Claude, Gemini, Bedrock and OpenAI-compatible servers. OpenAI clients' `reasoning_effort` reaches the app.
- **Evaluations from Admin** (ADR 0089): start an app's evaluation cases on its **Evaluations** page, follow the progress, and see what failed and what got worse. Also `aiapp eval --deployed APP`. Cases can have `roles`.
- **Customer organizations in Admin:** for an app that several companies use, see each one with what it stores, its requests and its cost, give it a name, and limit its model cost, storage, search entries and requests at once. Also `aiapp tenants` and `aiapp quota set APP --tenant ID`.
- **Caches and routing in Admin:** reuse answers for similar questions on an app's **Models** page, and choose how calls are spread over a model's servers under **Shared models and rules**.
- **Kafka bridges in Admin:** on an app's **Events and Kafka** page, with their state, records and last problem.
- **Changes to limits are audited** as `config_changed`.
- **Agents that repeat themselves are stopped** with the error code `repeated_tool_call`, after the model was told once.
- **Fix: a Kafka bridge without a connection** could show `running`. It now checks its brokers when it starts, and every 30 seconds while it has nothing to copy.
- **Fix: similar questions with different numbers no longer share an answer.** A test with real models showed that "carry over leave to 2026?" and "to 2027?" could.
- **Fix: reused answers stay within one customer organization** in an app that keeps them apart. Before, two organizations that sent exactly the same request could get the same stored answer.
- **Fix: newer Claude models:** the server sent `temperature` and a forced tool choice, which newer Claude models refuse. With Claude Haiku 5.5, most blueprints failed; with Claude Opus 5.5, Claude Sonnet 5.5 and Claude Fable 5.1 and later, so did `model.json()`. The same fix covers Claude on Bedrock.
- **Fix: deleted documents leave search:** a file deleted from a `sources:` folder, or a folder taken out of `sources:`, stayed in document search and could still be cited after the next deploy. Deploying now removes it. Deploy once after upgrading, or restart the server, to clean up.
- **Fix: agents on Gemini 3:** the server now returns the thought signatures these models need with tool results.
- **Fix: OpenAI-compatible models that refuse `temperature`** get the request again without it.
- **Fix: a Claude refusal is an error,** not an empty answer.
- **Videos:** a new [walkthrough of Admin and costs](https://sandaal.github.io/ai-app-server/videos/), and all the others updated for this version.
- **VS Code extension 4.3.0:** knows the new settings in `ai-app.yaml` (`effort`, `usage`, `agent_limits`), and the command **Open Console** is now **Open Admin**.
- **VS Code extension 4.2.2:** getting started is now step by step: what to install on Windows, macOS, Linux, Docker, WSL or SSH, a first app in five steps, and fixes for common problems. No code changes.
- **VS Code extension 4.2.1:** a new Marketplace page: a banner, and sections on software, performance, security, compliance and hardware with the measured numbers and walkthrough videos, the Prime Health flagship, the commands, and an FAQ. No code changes.

## v4.2.0 (2026-12-08)

Support for an AI management system: AI App Server helps organizations meet **ISO/IEC 42001**. Certification is of an organization, not software; the mapping is our own and is reviewed with each customer during onboarding. 4.1 remains the long-term-support line.

- **ISO/IEC 42001 support** (ADR 0085, plan):
  - **`ai_system:` in `ai-app.yaml`:** owner, purpose, risk (low, medium, high), intended and out-of-scope uses, users, people affected, oversight, impact assessment file, review dates and a contact for concerns. `aiapp apps` shows risk and owner (and "review due"); the console shows the whole description. `governance.require_ai_system` in `gateway.yaml` refuses deploys without it, with an overdue review, or rated high risk without an impact assessment.
  - **`aiapp register` and `aiapp evidence`:** the AI system register (each app's description, models with their cards, data sources, tools, guardrails, mesh permissions and versions; also as Markdown and in the console's *AI systems* view) and an evidence bundle for a period: deploys, eval runs, audit records and their counts, apps not described or overdue, and the audit chain check. The server signs each bundle's manifest with its Ed25519 key; `aiapp evidence verify DIR --key KEY` finds any file changed, added or removed.
  - **Concern reporting:** `feedback:` in `ai-app.yaml` lets users and people affected report adverse impacts at `POST /apps/APP/_concerns` (also from web pages: `client.concerns.report`), even while the app is frozen. Reports are `concern` audit records, redacted by the app's PII guardrail; `aiapp concerns` lists them and `aiapp concerns resolve` records what was done. The console has a *Concerns* tab.
  - **Content capture (opt-in):** `audit.capture` keeps model inputs and outputs for an app, after its PII redaction, sampled and with a retention period, in the encrypted store; the model call's audit record names the capture. `aiapp capture APP` shows them and `aiapp capture purge APP` deletes them early. Off by default: the audit log still holds no prompts or answers.
  - **Quality monitoring in production:** `quality:` grades a sample of live answers against the app's criteria with its judge (or chat) model, after the answer is sent. Grades are kept 90 days and audited (`quality_check`); when the pass rate over the window falls under `min_pass_rate`, a `quality_alert` record is written for SIEM alerting. `aiapp quality APP` and the console's *Evals* tab show the pass rate and recent failures.
  - **Impact assessments:** `impact-assessment.yaml`, in sections that follow ISO/IEC 42005, checked strictly on deploy (or any document of your own). Under `require_ai_system`, high-risk and restricted-use systems need an approved assessment, and an overdue review refuses deploys. `aiapp new` writes a draft and an `ai_system:` block for every blueprint; the register and evidence bundles show each assessment's status. Prime Health has an `ai_system` for its nine agents and approved assessments for claims, prior authorization and privacy.
  - **Docs for compliance teams:** an [ISO/IEC 42001 coverage map](https://sandaal.github.io/ai-app-server/adopt/iso-42001/) (each clause and Annex A control: server, shared or yours), a [supplier assurance](https://sandaal.github.io/ai-app-server/adopt/supplier-assurance/) page with questionnaire answers, and an **AIMS starter kit** in the public repository's `aims/`: an AI policy, risk criteria, objectives, an incident communication plan, and a statement of applicability pre-filled for all 38 controls. AI App Server helps you meet ISO/IEC 42001; the mapping is our own and is reviewed with each customer during onboarding.
- **Fix: jobs keep their order within one clock tick:** jobs enqueued together, where the clock is coarse (Windows), start in the order they were enqueued.
- **VS Code extension** (4.1.1, and now 4.2.0 with the server):
  - *New App from Blueprint…* also offers the **Prime Health showcase**: it downloads the nine apps (about 110 KB) from GitHub into the workspace.
  - A rewritten Marketplace page (highlights, Prime Health, the ten blueprints, providers, getting started and community links), an icon, and better categories and keywords.

## v4.1.0 (2026-12-07)

The first long-term-support line (proposed). Production gaps closed, in the v4.1 plan:
- **Checked against real Azure services** (ADR 0084):
  - Services: Blob Storage (app files and the document source), AI Search, Document Intelligence, AI Content Safety, Key Vault and Entra ID sign-in, including roles and step-up.
  - The checks: `scripts/live-azure.sh` creates the services, runs live tests and an end-to-end app, and deletes everything.
  - Fixes from the run:
    - The Content Safety guardrail retries throttled calls (429 and 503) after `Retry-After` before refusing.
    - Token signatures must use the canonical base64url encoding.
- **Deleting from the vector index:** `app.vectors.delete(collection, ids)` in Python and JavaScript. It deletes by id, by metadata filter (`{"source": path}` removes every chunk of one document), or the whole collection with `all=True`. It works in clusters, where followers forward it to the leader. A delete by filter works with the built-in index, pgvector and Azure AI Search.
- **Long-running requests** (ADR 0065):
  - `timeout:` per route, up to 90 minutes.
  - `async: true` routes answer `202 Accepted` with a status URL and run the handler in the background for up to 18 hours.
  - The state, the result and an SSE event stream are readable only by the caller who started the work.
  - An optional signed webhook notice when the work finishes.
- **Load-test kit** (ADR 0083): `aiapp bench` load-tests a running server on its own hardware, with chat, key-value, table and search scenarios against a built-in fake model. The report includes the hardware profile, and can be written as Markdown or JSON. A CPU baseline at 4 and 8 CPUs is in [Performance and sizing](https://sandaal.github.io/ai-app-server/operate/sizing/).
- **Compliance evidence** (ADR 0082):
  - A hardened image, `aiapp-server:VERSION-hardened`: distroless, non-root, read-only root filesystem, and the core's cryptography in FIPS 140-3 mode (`aiapp version` says so).
  - NIST SP 800-53 Rev. 5 control mappings, and a deployment guide for FedRAMP and StateRAMP systems.
  - Every change made through the admin socket is now in the audit log, without request bodies.
  - A client that sends 27 wrong keys or tokens to an app within a minute is refused for a while, and the lockout is audited.
  - The hardware profile reports container (cgroup) limits.
- **Rolling upgrades, LTS and support** (ADR 0081):
  - Clusters upgrade one node at a time without downtime. `aiapp cluster status` shows each node's version, and `aiapp cluster step-down` hands over leadership before the leader restarts.
  - Writes forwarded during a change of leader wait for the new leader instead of failing.
  - `scripts/e2e-upgrade.sh` upgrades a v4.0.1 cluster under traffic in CI.
  - A proposed policy ([Releases, upgrades and support](https://sandaal.github.io/ai-app-server/support/)): 4.1 as the first LTS line (18 months), deprecations kept for at least 9 months and removed only in a major release, security fix timelines by severity, and the disclosure record.
- **Model governance** (ADR 0080):
  - `governance:` in `gateway.yaml`: approved provider/model patterns, pinned versions (no `latest`), and model cards, shown by `aiapp gateway`.
  - An eval gate: a deploy that changes an app's models runs the app's `evals/*.yaml` on the new workers first, and is refused below `min_pass_rate`. The running version keeps serving, with its own models.
- **Resumable uploads** (ADR 0079):
  - `uploads:` takes files up to 5 GB into `app.files` in chunks that resume after a dropped connection, with roles, per-caller folders and an `on_complete` job.
  - Large files download through streamed links.
  - `max_body` limits a route's request body.
  - The JS client gets `uploadFile`.
- **Redacting scans and images** (ADR 0078):
  - `app.redact` blacks out what the PII guardrail finds, plus the app's own `policies.documents.patterns`, in scanned PDFs and images.
  - PDFs come back image-only, so no text layer survives.
  - Roles in `policies.documents.except` get the original.
- **Grounded extraction** (ADR 0077):
  - `app.extract` returns each value with its page, its box on the page (with OCR) and a confidence, and flags quotes it couldn't find.
  - Missing values are real nulls.
  - The document-extraction blueprint uses it.
- **Data migrations** (ADR 0076):
  - `migrations:` with numbered `up` and `down` handlers.
  - A deploy runs the new version's `up` migrations on its own workers before it serves. If one fails, the old version keeps serving.
  - A rollback first runs the running version's `down` migrations, and is refused if one is missing.
- **Tables: `app.table`** (ADR 0075):
  - JSON documents with declared indexes, filtered and paged queries with ranges, and versioned writes (`if_version`).
  - Transactions of up to 100 documents.
  - Stored on the encrypted store. Equality values in indexes are stored as an HMAC.
- **Full HTTP routes** (ADR 0074):
  - `methods:` per route, with `405` and `Allow` for other methods.
  - GET answers get ETags, `304`s and byte ranges.
  - `app.links.url` signs short-lived GET links to the app's routes, for `<img>` and `<a>` tags that can't send a key. A link acts as its creator and never passes step-up.
- **A tamper-evident audit log** (ADR 0073):
  - Every record is hash-chained to the one before it.
  - `aiapp audit verify` finds a changed, removed or inserted record; `--all` checks every cluster member.
  - `aiapp audit head` prints the chain's head, to keep outside the server.
- **Audit events from apps** (ADR 0072):
  - `app.audit.record(action, target, outcome, details)` writes the app's own events to the encrypted, SIEM-exported audit log. The server adds who, the tenant and the time.
  - A signed-in caller refused by a route's roles or step-up gets an `access_denied` record.
- **Signed releases and SBOMs** (ADR 0071):
  - `SHA256SUMS` and the Docker image's digest are signed with Sigstore (keyless, recorded in the public Rekor log). Check them with `cosign verify-blob`. v4.0.1 is signed too.
  - Each release has an SPDX SBOM of the binary, and the image carries its own.
- **OCR** (ADR 0070):
  - `ocr:` with Tesseract (included in the Docker image) or Azure Document Intelligence.
  - Scanned PDF pages and images (PNG, JPEG, TIFF, BMP) are indexed.
  - `app.ocr.read` returns text, with each line's and word's box and confidence.
- **Files: `app.files`** (ADR 0069):
  - `put`, `get`, `info`, `list`, `delete` and `url` for files up to 25 MB, in each tenant's own space.
  - Content goes in the server's encrypted store, or in S3 or Azure Blob Storage (`storage.files`).
  - Download links are short-lived and need no sign-in: sealed tokens, S3 presigned URLs, or per-file read-only SAS.
  - Erasure removes a person's files too.
- **Field and row policies** (ADR 0068):
  - `policies.fields` masks, shortens or removes fields in JSON answers, async results and search results for callers without the excepted roles.
  - `policies.rows` keeps callers to the records matching a claim: on vector collections it filters searches and stamps writes, and on key-value namespaces it keeps a copy per claim value. Jobs keep the starter's claims.
  - API keys can carry fixed claims: `aiapp key create APP --claim region=eu`.
- **Data retention, erasure and legal holds** (ADR 0067):
  - `data.retention` caps how long key-value namespaces (conversation memory included) and vector collections keep data.
  - `aiapp data erase --subject|--tenant` removes what the server holds about a person or tenant and calls the app's `data.erase` handler for the rest.
  - `aiapp data hold|release|holds` manage legal holds: held data doesn't expire and can't be erased.
  - All of it is audited.
- **Step-up authentication** (ADR 0066):
  - `step_up: { max_age, acr, amr }` on a route asks for a recent, strong sign-in. Entra authentication contexts (`acrs`) count as `acr`.
  - API keys are refused on such routes.
  - Tokens that don't qualify get the RFC 9470 challenge.
  - Pages signed in with a cookie are sent to sign in again, with the provider asked for MFA or the context.
- **Job queues, priorities and fair share** (ADR 0064):
  - named `queues:`, each with a priority (0 to 9), a `concurrency` and a `tenant_concurrency`;
  - `queue:` and `concurrency:` on each job;
  - `priority` when a job is enqueued, which sets it for that one job.
  - Tenants with the same priority take turns, so one tenant's batch no longer blocks another tenant's jobs.
  - `job.queue` and `job.priority` in both SDKs.
  - Apps without `queues:` behave as before.

## v4.0.1 (2026-11-30)

- **The audit log is encrypted at rest** (ADR 0063). Each record is sealed with AES-256-GCM, with a data key of its own wrapped by the master key, like the rest of the data. The first start of v4.0.1 encrypts the records earlier versions wrote. After that, plain lines added to the log files are ignored. Earlier documentation said the audit log was already encrypted; it wasn't, and now it is. Downgrading to v4.0.0 hides the encrypted records from the older server.
- **The audit log survives a crash mid-write:** a partial last line is cut off at start, instead of swallowing the next record.
- **Security and governance pack:** a page for security teams, with the questions they ask, the answers and the evidence, an OWASP Top 10 for LLM applications mapping, and what isn't done yet.
- **Use-case form and Discussions** on the public repository, with an issue guard against bulk posting and spam.
- **Adoption playbook** and guides for e-commerce, healthcare and insurance.
- **Executive briefing: the AI-run company.** A 9-minute film for CEOs and CTOs on Prime Health as the organization of the future. It covers the three waves of AI, the board's questions, a day at Prime Health, the controls, the attacks, A2A, the benchmark, production-grade testing and Prime Health live on Azure. With it, an interactive page on the docs site: chapters, CEO and CTO tracks, the benchmark with a durability switch, and an attack explorer.
- **Prime Health on Azure:**
  - `azure/keys.sh` creates any demo keys still missing when it's run again, because `az containerapp exec` sometimes loses a command's output.
  - The template takes `PRIME_CPU`, `PRIME_MEMORY` and `PRIME_MIN_REPLICAS`; with `0`, the deployment scales to zero when idle.

## v4.0.0 (2026-11-29)

Phase 4 (ADRs 0054 to 0062), in the v4.0 plan:
- **The agent mesh (preview):** one agent per department, working together through the server under its rules.
- **The Prime Health showcase:** a production-grade sample, conditions apply.
- **The agent mesh benchmark:** against the usual stack, measured on Azure.
- **Group commit for the key-value store.**

Tested end to end with real workers, with a scripted model and with Azure OpenAI; see the docs site's Project status page for what is and isn't verified.

- **Agent mesh benchmark** (`bench/mesh`): Prime Health built a second time on the usual stack (FastAPI and LangGraph services, nginx, Kafka, Redis, OPA, LiteLLM, plus 319 lines of safety controls the stack doesn't have) and measured against AI App Server on the same Azure D8s_v6 VM. Both pass the same 36 checks; out of the box the stack stops none of the attacks. AI App Server runs one service instead of 14, with 762 lines instead of 1,153, an eighth of the memory and 60% less CPU per order. At equal durability it handles 1.4 to 3.5 times the orders per second; default against default (every write on disk, against Redis syncing once a second) it handles 19% to 48% more. With a real model, the model's time dominates both. See [Agent mesh benchmark](https://sandaal.github.io/ai-app-server/build/mesh-benchmark/).
- **Group commit** (ADR 0062): data-structure writes from workers commit under their per-key lock and sync after it's released, so concurrent writes share one disk sync instead of queueing behind each other on a busy key. Nothing is acknowledged, or read by a worker, before it's on disk.
- **`--kv-sync`** (`$AIAPP_KV_SYNC`): `always`, the default, puts every write on disk before it's acknowledged. A duration such as `1s` syncs the log on that interval instead, like Redis's `appendfsync everysec`: faster, but a crash can lose up to that much acknowledged data. The server warns about it at start-up.
- **Prime Health, hardened:**
  - **Storage:** each record is one atomic write, so concurrent orders never overwrite each other. Stock can't be oversold, and each supplier claim is decided once.
  - **Identity:** members are identified by their credential, a sign-in claim or a key issued to one member (`member:M-10234`), and act only for themselves.
  - **Freezes:** a freeze mid-order is a clean refusal.
  - **Resilience tests** (`scripts/e2e-prime-resilience.sh`): concurrency, a freeze under load, `kill -9` with approvals waiting (each approved call runs exactly once), and a 2,000-order soak.
  - **Azure:** an `azd` template deploys it to your own subscription, with Container Apps, Azure OpenAI and Key Vault (the model key is read with a managed identity).
- **Prime Health showcase** (`apps/prime-health`): a fictional medical-supply company and health plan run by six agents on the agent mesh. Customer care, prior authorization, fulfillment, claims, quality and the systems of record run a CPAP order and a recall end to end, and five attacks show the server stopping a fooled agent: a poisoned doctor's order, a 100% discount, a $90,000 claim, a records request, and a frozen agent mid-recall. Quality announces each recall on its `quality.recalls` topic, and customer care briefs its team on its own. Stage 2 adds Supply Chain (a saline shortage split by contract priority, at contract prices, with a reorder and a shortage event), Privacy (every release of records waits for the privacy officer), a claims review that holds billing-fraud patterns, and a coordinator that measures a goal, finds the bottlenecks and proposes changes for the operations director. Hospitals' purchasing agents ask Supply Chain for availability over A2A. It has a demo page and a scripted model, so it runs without an API key, and it's tested end to end (`scripts/e2e-prime.sh`).
- **OpenAI and Azure OpenAI send `max_completion_tokens`** instead of `max_tokens`, which reasoning models (o-series, GPT-5) refuse. OpenAI-compatible servers still get `max_tokens`. Found running Prime Health on Azure OpenAI `gpt-5.4-mini`: all 24 checks pass with the real model, including free-form chat where the model picks the agents (`MODEL=azure scripts/e2e-prime.sh`).
- **Agent mesh (Phase 4, preview):** an app with `mesh:` in its `ai-app.yaml` is an agent with a department, a purpose, the skills it offers (each with the agents allowed to call it) and the skills it may call. Agents call each other through the server with `app.agents.call`, `ask`, `list` and `tools` (Python and JavaScript). `tools()` lets a model choose whom to ask. The server checks both sides on every call, refuses loops and chains over 7 hops, enforces **authority limits** (`limit: "amount <= 25000"` on a skill: above it, the call waits for a person with a named role, then the server runs it, at most once), tracks **untrusted input** (requests from outside `trusted_roles`, documents and MCP tools marked `untrusted`, or `app.untrusted()`) across calls, jobs and events so `sensitive: true` skills wait for a person when outside content influenced the work, has a **kill switch** (`aiapp agents freeze AGENT|--all --reason ...`: no requests or calls, work in flight stops, jobs and events wait, nothing is lost), shares **events between agents** (an agent owns `mesh.topics` and lists who may subscribe and publish; others subscribe with `mesh.subscriptions` and publish with `app.agents.publish`; handlers see the publisher, and untrusted input follows the record), shows every hop in one trace, speaks **A2A** both ways (offer skills to outside agents with `mesh.a2a`: an agent card and a JSON-RPC endpoint per agent, with keys and roles, every outside caller untrusted, limits and approvals as usual; call outside agents listed in `mesh.remote` with `app.agents.call`, their replies marking the work untrusted; checked against the official a2a-sdk), has **mission control** in the console (the mesh as a live graph, what waits for a person, cost and work per agent, freeze buttons, and "why" for any call: its trace across agents), and audits every call, publish and refusal (`aiapp audit --type mesh_call`, `mesh_event`). `aiapp agents` shows the mesh. See [Agent mesh](https://sandaal.github.io/ai-app-server/build/mesh/), ADR 0054, ADR 0055, ADR 0056, ADR 0057, ADR 0058, ADR 0059, ADR 0060, ADR 0061 and the Phase 4 design.
- **VS Code extension** is on the VS Code Marketplace (`sandaal.aiapp-vscode`) as well as Open VSX; the VS Code page now installs it from there.
- **npm:** the JS client is published as `@sandaal/ai-app-server-client` (`npm install @sandaal/ai-app-server-client`). It was named `@aiapp-server/client`, which was never published, and briefly `@sandaal/client`, now deprecated. The embedded handler runtime keeps `@aiapp-server/server`. The Publish workflow can build the npm package from a commit other than the tag (`npm_ref`).
- **Demo GIF** on the README and the docs home page, recorded from a real run (`scripts/demo/record.sh`: the server and a local Ollama model, each in a container). The docs site also gets a social preview image for shared links.
- **Walkthrough videos** for social media, one per feature slide (architecture, security, hardware, time to market), 3 to 5 minutes each, with voice-over and captions: `scripts/video/make.sh`. Terminal scenes use output captured from a real server (`scripts/video/capture.sh`); the voice is Kokoro text-to-speech, offline. They are on the docs site's new Walkthrough videos page, with captions.
- **Feature slide 3** no longer says vLLM shares GPUs (each model gets its own) or that DPUs offload crypto (the DPU driver isn't built yet).
- **Docs site home page** rebuilt as a landing page: the problem it solves, a comparison with the usual stack, three steps to a live app, the ten blueprints, production features, measured numbers and who it's for. There is a new Performance and sizing page, and the FAQ is up to date (JavaScript handlers, clusters). The public README follows the same story.

## v3.0.0 (2026-11-25)

Phase 2 (ADRs 0040–0049) and the first Phase 3 milestones (ADRs 0050–0053), in the v2.0 plan and the v3.0 plan.

**What is verified and what isn't.** Phase 2 is tested on real systems: local models on CPU, Redis clients, pgvector, three-node clusters and the Node.js runtime. GPU, vLLM, Event Hubs and Azure AI Search have run only against emulated GPUs or fakes. The Phase 3 features are a **preview**: data-plane drivers, CXL tiering and confidential apps have run only on emulated hardware, and the BlueField DPU driver isn't built yet. The hardware benchmarks (M2.9, M3.6) are still to do. The [Project status](https://sandaal.github.io/ai-app-server/status/) page lists every area and how it was tested.

- **Project status page** on the docs site: what is tested on real systems, what on emulated hardware or fakes, and the hardware the project needs. The public repository has a hardware-offer issue form.

- **Confidential apps.**
  - **Placement:** `confidential: {}` in the manifest runs an app only on servers that attest with AMD SEV-SNP or Intel TDX, through Linux's configfs-tsm. `measurements: [...]` limits it to approved VM images. In a cluster such apps are placed only on attested nodes.
  - **Key release:** with `--key-broker URL`, the app's data key is wrapped by a key a broker releases only against a fresh attestation report. A server without it can't read the app's data, even with the master key.
  - **Audit:** the node's evidence is in the audit log, and every record carries a reference to it.
  - **Tested:** with an emulated platform and a fake broker.

  (ADR 0053)
- **Vector collections move between memory and disk by use.**
  - **Budget:** collections may take half of the memory, plus half of any CXL memory the kernel tiers to.
  - **Over budget:** the collections used longest ago go to their own encrypted file. They load back on their next search or write with the same results, and stay on disk across restarts.
  - **Idle collections:** `--vector-cold-after` also moves collections unused for a while.
  - **Backups and cluster snapshots** carry every collection in full, and quotas count every tier.
  - **Visibility:** `aiapp hardware` shows the split and the plan's warm tier (CXL or DRAM).

  (ADR 0052)
- **Model routing by request, latency and cost.**
  - **Conditions:** a deployment can take only some requests: `min_prompt_tokens`, `max_prompt_tokens` and `max_output_tokens`. Long prompts go to long-context engines and short classifications to small CPU models.
  - **`routing: latency`:** picks the deployment predicted to answer first, from its measured time to first token and the calls it is serving.
  - **`routing: cost`:** picks the cheapest deployment predicted to answer within `latency_target_ms`. So a free local model takes the traffic until requests queue on it, and then they spill to a hosted model.
  - **Budgets:** apps past 80% of a model budget get the cheapest target.
  - **Visibility:** `aiapp gateway` shows each deployment's time to first token and the calls in progress.

  (ADR 0051)
- **Data-plane drivers (Phase 3 begins).**
  - **What:** encryption of stored data, checksums, TLS, the inference KV-cache tier and cluster replication traffic now go through one driver interface.
  - **Drivers:** the host driver (the CPUs) is the default. A DPU driver can take over when the hardware has a data processor.
  - **Choosing:** `--data-plane auto|host|dpu`. A driver is used only after it proves it gives the host driver's exact ciphertext and digests; otherwise the server falls back to the host and says why.
  - **Detection:** BlueField, BlueField-2 and BlueField-3 cards (PCI scan), plus an emulated `dpu-server` profile.
  - **Visibility:** `aiapp hardware` shows where each function runs and how much work it has done.

  (ADR 0050)
- **Clusters, part 3: every node serves.**
  - **Serving:** every node runs the apps' workers and serves requests itself. The leader also runs jobs, subscriptions, schedules, Kafka bridges and connector syncs, and a node that becomes leader starts them in place.
  - **Consistency:** writes that read and then change data (counters, sets, lists, locks, topic offsets, approvals, model spend) run on the leader, so concurrent requests on different nodes never lose an update. A node reads its own writes.
  - **Placement:** `cluster: { nodes: N }` in the manifest runs an app on N nodes (the leader and N−1 others); by default it runs on every node.
  - **Routing:** requests with `X-Session-Id` always go to the same node, which keeps that conversation's context cache warm. Responses say which node served them in `X-AIApp-Node`.
  - **Faster failover:** elections in data clusters take under a second.
  - **Fix:** a restarted node could report itself caught up while thousands of entries were still queued for its stores.
  - **Tested:** in the node-loss test about 2,600 writes went through a follower while the leader was killed, and none was lost. 150 concurrent increments through three nodes add up to exactly 150.

  (ADR 0049)
- **Clusters, part 2: replicated data and failover.**
  - **What is replicated:** every write a cluster acknowledges is on a majority of nodes before the reply. That covers app data, memory, jobs, events, vectors, files, deployed versions, keys and secrets.
  - **Serving:** the leader runs the apps and the other nodes forward requests to it. If the leader fails, another node takes over the apps with all the data.
  - **Joining:** new nodes receive a full copy and join as non-voters until they have caught up.
  - **Tested:** in the node-loss test the leader was killed during 2,824 acknowledged writes, and none was lost.

  (ADR 0048)
- **Clusters, part 1: the control plane.**
  - **Forming one:** start servers with `--cluster-addr` and form a cluster with `aiapp cluster init`, `aiapp cluster join ADDR --token …`, `leave`, `remove` and `status`.
  - **How it works:** a Raft group (hashicorp/raft, with its log on Pebble) agrees on membership, leadership, node health and cluster settings. It survives losing a minority of nodes, and restarted nodes rejoin by themselves.
  - **Security:** all node-to-node traffic is TLS 1.3, pinned to the cluster's own certificate, and joining needs a token.
  - **Not yet:** replicated app data and routing come next.

  (ADR 0047)
- **Context memory (faster first tokens for long contexts):**
  - **Prefix-aware routing:** requests that share a prompt prefix (a conversation, or a long system prompt) go to the engine replica that already holds it in its KV cache. It applies to local models with `replicas: N`, and to logical models with `routing: prefix` over your own inference servers. New conversations are balanced over replicas, and the load is bounded.
  - **KV-cache tiering:** llama.cpp's RAM tier (`cache_ram`) keeps evicted prompt caches.
  - **Measured on CPU:** warm time to first token went from 1.21 s to 0.08 s with prefix routing (round-robin for comparison), and from 3.53 s to 0.12 s with the RAM tier.

  (ADR 0046)
- **Hardware profile and placement (HAL v1):**
  - **What it reads:** at startup, the server reads the CPU (cores, AVX-512, AMX, SVE…), memory, NUMA nodes, CXL memory, disks, GPUs and coherent CPU-GPU memory.
  - **What it sizes from them:**
    - the key-value cache: a sixteenth of memory, where it was 8 MB;
    - vector precision: a new `--vector-quantization auto` default, which uses int8 only when vectors outgrow a quarter of memory;
    - llama.cpp threads and NUMA spreading.
  - **Warnings:** about slow disks.
  - **Seeing it:** `aiapp hardware` shows the profile and where each kind of data goes. `--profile gpu-server` (and other emulated machines) previews hardware you don't have, and `AIAPP_HAL_PROFILE` makes a server use one.

  (ADR 0045)
- **External stores:**
  - **Choosing them:** set `storage:` in `ai-app.yaml`. Key-value data (`app.kv`, chat memory and workflow state) can live in Redis, and vectors (`app.vectors` and indexed documents) in PostgreSQL/pgvector or Azure AI Search.
  - **What doesn't change:** handlers. Stores are checked when the app is deployed, and an unreachable one fails the deploy.
  - **Tested:** against real Redis 7.4 and PostgreSQL 17 with pgvector. Azure AI Search is tested against a fake of its API.

  (ADR 0044)
- **Kafka and Azure Event Hubs bridges:**
  - **Declaring them:** under `kafka:` in `ai-app.yaml`. A source brings a Kafka topic's records into an app topic, where subscriptions handle them. A sink sends an app topic out.
  - **Signing in:** TLS, SASL PLAIN or SCRAM, or an Event Hubs connection string. Credentials come from `${SECRET}` references.
  - **Delivery:** at least once, in order per partition, resuming after restarts. Quotas and event guardrails apply.
  - **Status:** `aiapp kafka APP` shows each bridge's state, records moved and errors.
  - **Tested:** against franz-go's fake cluster in CI and against a real Apache Kafka 3.9.0. Event Hubs itself is not yet tested.

  (ADR 0043)
- **Redis protocol:**
  - **Turning it on:** `aiapp serve --resp-addr 127.0.0.1:6379`. RESP2 and RESP3 and pipelining are supported, with optional TLS.
  - **What clients see:** Redis clients (`redis-cli`, redis-py, node-redis, go-redis…) sign in with `AUTH <app> <api-key>` and work with that app's data, the same data `app.kv` sees. The key needs the new `kv` role.
  - **Commands:** strings, counters, expiry, hashes, lists, sets and sorted sets. Unsupported commands say why.
  - **Limits:** quotas and value limits apply.

  (ADR 0042)
- **Local models (llama.cpp and vLLM):**
  - **What it does:** the server runs inference engines itself and supervises them. They start with the server, restart when they crash, wait while loading and stop with the server.
  - **Declaring them:** under `local:` in `gateway.yaml`.
  - **Using them:** apps call them with `provider: local`, or through logical models. Switching an app between hosted and local is then a `gateway.yaml` change only.
  - **Model store:** `aiapp model pull` downloads from a small catalog of Apache-2.0 models, or any GGUF with `--url` and `--sha256`, and checks the SHA-256. `aiapp model import` adds a model on an offline server, `aiapp model list` shows models and their states, and `aiapp model rm` deletes one.
  - **GPUs:** each model gets its own GPU set (`gpus`, `gpu_ids`, `gpu_memory`), found with `nvidia-smi` or listed with `AIAPP_GPUS`. vLLM gets tensor parallelism over them.
  - **Docker image:** includes llama.cpp (`b12193`, checksum-verified).
  - **Tested:** on CPU with real models: chat, streaming, structured output, tool calling, embeddings and search, the hosted-to-local switch, and crash restarts.
  - **Not yet tested:** the GPU and vLLM paths have not run on GPU hardware.

  (ADR 0041)
- **JavaScript handlers (Node.js runtime):**
  - **Turning it on:** `runtime: node` runs an app's handlers in Node.js, through the same worker protocol as Python.
  - **The SDK:** `@aiapp-server/server` has the Python SDK's features: models and agents with tools, KV, memory, vectors, SQL, jobs, durable workflows with approvals, events, plugin guardrails and spans. It ships inside the server.
  - **npm dependencies:** they come from the app's `package-lock.json` (`npm ci`) and are cached by lockfile.
  - **Starter:** `aiapp new node-app NAME`.
  - **Images:** the Docker images include Node 22; elsewhere, use `--node` or `AIAPP_NODE`.
  - **Conformance:** a suite runs the same tests against one app written in both languages.

  (ADR 0040)
- **npm package name:** the JS SDK is published as `@aiapp-server/client`; the `@aiapp` scope on npm belongs to someone else.

## v1.1.0 (2026-11-23)

Phase 1.x, the production hardening of v1.0. All nine milestones in the plan, ADRs 0031–0039.

### Platform
- **Evaluations:**
  - **Cases:** golden cases go in `evals/*.yaml`, with checks for contains and not-contains, regex, JSON fields, citations, latency, and a model judge.
  - **Running them:** `aiapp eval` runs them against the deployed app with its real models and stores each run. `--min-pass` and `--no-regress` turn it into a CI gate. `aiapp eval --history` lists past runs.
  - **Where results show:** the console's Evals tab and the `aiapp_eval_pass_rate` metric.
  - **Templates:** new knowledge-chat, document-extraction and classification apps include starter cases.

  (ADR 0031)
- **MCP gateway:**
  - **What it does:** apps publish their `tools.py` tools and routes (such as their chat) to MCP clients at `/apps/APP/mcp`, with `mcp_server:` in `ai-app.yaml`. Clients include Claude, Copilot and IDE agents.
  - **Protections:** each call goes through the app's keys or sign-in, roles, quotas and guardrails, and is audited, traced and counted. Tools that need a person's approval are never published.
  - **Commands:** `aiapp mcp APP` shows the endpoint, the tools and ready-to-paste client config.

  (ADR 0032)
- **Partitions and consumer groups:**
  - **Partitions:** `topics: { orders: { partitions: 4 } }` splits a topic by key. Each key keeps its order, and subscriptions handle partitions in parallel.
  - **Consumer groups:** `app.events.fetch(topic, group, member=…)` shares a topic's partitions among live members, and `app.events.ack(batch, group)` commits.
- **Dead letters:** `aiapp dead` lists, shows, replays (after a fix) and purges the records subscriptions gave up on. The console has a tab for them too.

  (ADR 0033)
- **External secrets:**
  - **References:** `${kv:NAME}` reads from Azure Key Vault and `${vault:MOUNT/PATH#KEY}` from HashiCorp Vault. They work wherever a secret name does, including `api_key_env: "vault:secret/hr#openai"`.
  - **Sign-in:** managed or workload identity, or a service principal, for Key Vault; a token, AppRole or Kubernetes auth for Vault.
  - **Caching:** values are cached for `AIAPP_SECRET_TTL` (5 minutes by default), and the last value keeps working if the vault goes down.
  - **Checking:** `aiapp secret test REF` checks a reference without showing its value.

  (ADR 0034)
- **Console sign-in:**
  - **Hosting:** the server can host the console at `/_console/`. Sign-in uses Entra ID or any OIDC provider, through the code flow with PKCE and a sealed session cookie.
  - **Roles:** viewer, auditor (adds the audit log), operator (adds replaying or purging dead letters, retrying or cancelling jobs, running cron and syncing sources) and admin. They are mapped from app roles or groups.
  - **Setup:** configure it in `console.yaml`, `--console-config` or Helm `console:`.
  - **Audit:** sign-ins and actions are recorded in the audit log.
  - **Local console:** `aiapp console` gets the same actions.
- **Audit export:**
  - **Destinations:** `audit-export.yaml` (or Helm `auditExport:`) sends the audit log to a SIEM over syslog (RFC 5424 over TCP, TLS or UDP), HTTP (JSON lines or Splunk HEC) and OTLP logs.
  - **Delivery:** records are sent in batches, retried, and counted.
  - **Privacy:** PII is redacted, and listed fields are dropped.
  - **Commands:** `aiapp audit` reads the log with filters, and `aiapp audit export` shows each sink's status.

  (ADR 0035)
- **Observability:**
  - **Spans from handlers:** `app.span("name", key=value)` adds a step to the request's trace. Spans nest, and model, storage and tool calls inside a span appear as its children.
  - **Trace context:** handlers get the request's trace context (`req.traceparent`), and `app.trace_headers()` passes it to services the handler calls.
  - **Jobs are traced:** ingestion jobs (per file: parse, embed, store) and connector syncs are traced.
  - **OTLP export:** with `OTEL_EXPORTER_OTLP_ENDPOINT` set, metrics and logs are exported over OTLP as well as traces.

  (ADR 0036)
- **Guardrail providers:**
  - **`presidio`:** redacts names, places and other entities with Microsoft Presidio (spaCy NER), running in the system worker.
  - **`azure-content-safety`:** checks text by harm category and severity, against custom blocklists, and with Prompt Shields. It signs in with a key or Entra ID.
  - **Job results and published records:** output guardrails can now check these too, with `jobs:` and `events:`. A blocked job fails without retries.

  (ADR 0037)
- **Auth and pages:**
  - **Page sign-in:** built-in pages sign people in with the OIDC code flow and PKCE when `auth.oidc.client_id` is set, with a sealed, app-scoped cookie session. Cross-site calls made with the cookie are refused.
  - **Token introspection:** opaque access tokens are validated through RFC 7662 introspection.
  - **Multi-tenant Entra apps:** a `{tenantid}` issuer and a `tenants:` allow-list are supported, and `tenant_isolation` keeps each tenant's KV, memory and vectors apart, jobs included.
  - **New flag:** `--public-url`.

  (ADR 0038)
- **Platform:**
  - **Windows memory limits:** a job object per worker (started suspended so the interpreter is inside it) caps its commit, and the memory watcher replaces workers over the limit, counting the whole job. Closing the job ends the worker.
  - **pytest fixtures:** `aiapp test --pytest` gets `aiapp_client`, `aiapp_models`, `aiapp_key` and `aiapp`.
  - **Console on the JS SDK:** the console is built on the new `ConsoleClient` in `@aiapp-server/client`.
  - **Browser tests:** Playwright tests cover the built-in pages, `<aiapp-chat>` and the console (`scripts/e2e-browser.sh`; in CI on tags and manual runs).

  (ADR 0039)
- **Docker image:** published to `ghcr.io/sandaal/aiapp-server` (amd64 and arm64) by the new publish workflow, which can also publish npm and VS Code once their tokens are set.

## v1.0.0 (2026-11-23)

The first production release (Phase 1).
- **Blueprints:** all ten.
- **Model gateway v2:** routing, budgets and a cache, with OpenAI, Azure OpenAI, Anthropic, Gemini, Bedrock and Ollama.
- **Connectors.**
- **Guardrails.**
- **Sign-in and roles.**
- **Versions with rollback,** and hot reload.
- **Tracing and metrics.**
- **SDKs:** a JS/TS SDK and web components, plus `aiapp test`.
- **Packaging:** Docker, Helm, azd and VS Code.
- **Isolation between apps.**
- **Builds** for Windows, macOS and Linux.

Install with the release's `install.sh` / `install.ps1`; see the [user guide](docs/user-guide.md). What was verified, and what wasn't: [exit criteria](docs/exit-criteria.md).

### Blueprints
- **Insights** (`aiapp new insights NAME`): ask questions about data in PostgreSQL, SQL Server or CSV files. The model writes the SQL, and the core runs it read-only, with one `SELECT`, row and time limits, and an optional table allow-list. The answer shows the queries and rows. (ADR 0023)
- **Code assistant** (`aiapp new code-assistant NAME`): questions about a codebase from a Git repository or a local folder. Code is indexed per function and type, and citations give file and lines (`pricing.py:11-16`). Any source can opt in with `code: true`.
- **Customer support** (`aiapp new customer-support NAME`): answers from your documents with citations, uses your tools, and lets sensitive actions (refunds) wait for a person's approval without blocking the chat. It can hand the conversation to a person through the `support.handoffs` topic. Uses the chat page. (ADR 0021)
- **Content** (`aiapp new content NAME`): a brief becomes an outline and a draft, which goes to human review on the approvals page. A rejection with comments produces a revised draft, and approved pieces are published to `content.approved`. Built-in page.
- **Meeting notes** (`aiapp new meeting-notes NAME`): upload a recording (up to 25 MB) or a transcript and get a summary, decisions, action items with owners and due dates, and open questions. Recordings are transcribed through the gateway. Built-in page. (ADR 0020)
- **Summarization** (`aiapp new summarization NAME`): summaries and key points of long documents. Documents are read in parts and the partial summaries are combined. A retried job keeps the parts it already finished. Styles: paragraph, bullets or executive. Built-in upload page. (ADR 0019)
- **Classification** (`aiapp new classification NAME`): sorts texts into labels defined in `ai-app.yaml`, and the reply is always one of them. Supports single and batch requests, optionally classifies every record on a topic, and can publish the results to another topic. Built-in page.

### Platform
- **Isolation between apps:**
  - **Memory:** workers over their memory limit are replaced (`aiapp quota set APP --worker-memory 1GB`, server default `--worker-memory 2GB`).
  - **Disk:** a single file can't grow past `--worker-max-file`, and each app's temporary files go to its own folder.
  - **Verified:** a noisy-neighbour test shows the other apps unaffected. See [exit criteria](docs/exit-criteria.md).
- **int8 vector quantization:** `aiapp serve --vector-quantization int8` stores vectors in a quarter of the memory, with scores within 0.002 of float.
- **Load tests and sizing:** `scripts/loadtest` and `scripts/e2e-load.sh` produce the measurements in the [sizing guide](docs/sizing.md). (ADR 0030)
- **Packaging:**
  - **Docker image:** a `Dockerfile` builds the server and the Python worker runtime in one image. It runs as a non-root user, keeps data and versions in `/data`, deploys apps under `/apps` at startup (`aiapp serve --apps-dir`), and checks itself with `aiapp health`.
  - **Helm chart:** `deploy/helm/aiapp-server` runs a single-replica StatefulSet with a PVC and a hardened pod, with options for ingress, metrics and a ServiceMonitor, secrets, the master key from a Secret, `gateway.yaml`, apps from ConfigMaps, and `helm test`.
  - **azd templates:** for Azure Container Apps (data on Azure Files NFS) and AKS (the Helm chart on Azure Disk), in `deploy/azd/`.

  (ADR 0029)
- **Editor support:**
  - **VS Code extension** (`editors/vscode`): new app from a blueprint, hot reload, tests, deploy with an environment picker, an apps and versions view with rollback, logs, traces and the console, plus completion and checks for `ai-app.yaml`.
  - **`aiapp schema`:** prints a JSON Schema for `ai-app.yaml`. `aiapp apps --json` and `aiapp versions --json` are new too.
  - **Copilot instructions:** new apps include `.github/copilot-instructions.md`.
- **Fix:** app files that are symlinks (Kubernetes ConfigMaps) are now included in versions.
- **Demo:** `scripts/poc.sh` is a 5-minute tour of the main features on local models.
- **JS/TS SDK and web components:**
  - **Client:** `@aiapp-server/client` (in `sdk/js/client`) handles streaming chat with citations, calls, uploads, approvals, typed errors and sign-in tokens.
  - **Web components:** every server serves `/_sdk/aiapp.js`, so one `<script>` tag gives a page `<aiapp-chat>`, `<aiapp-upload>` and `<aiapp-approvals>`.
  - **CORS:** a new `cors: { origins: [...] }` manifest setting lets pages on other origins use them.
- **`aiapp test`:**
  - **What it does:** it runs an app's `tests/` against a throwaway server, with every model answering from the test's script (`aiapp.testing`). Retrieval, guardrails, jobs and workflows all run for real.
  - **Templates:** new knowledge-chat, document-extraction and classification apps come with tests.

  (ADR 0028)
- **Observability:**
  - **Traces:** OpenTelemetry traces cover request, guardrail, handler, model, tool and storage spans, and include background jobs. They're exported over OTLP when `OTEL_EXPORTER_OTLP_ENDPOINT` is set, and recent ones are always kept in memory.
  - **`aiapp trace`:** `aiapp trace [APP]` lists recent requests, and `aiapp trace ID` shows one as a span tree with models and tokens.
  - **Metrics:** Prometheus `/metrics` with `aiapp serve --metrics-addr` covers requests, model calls, tokens, cost, cache hits, guardrail decisions, background runs and workers.
  - **Console:** `aiapp console` opens a read-only local console with apps, versions, request waterfalls, model usage, jobs, approvals, sources and quotas.

  (ADR 0027)
- **App lifecycle:**
  - **Immutable versions:** every deploy is a stored copy of the app folder, and folder edits don't reach the running app.
  - **History and rollback:** `aiapp versions` lists them, and `aiapp rollback [--to N|VERSION]` serves an earlier one with zero downtime.
  - **Environments:** `ai-app.prod.yaml` overlays with `aiapp deploy --env prod`, or a server default with `aiapp serve --env`.
  - **Hot reload:** `aiapp dev` redeploys on every save.
  - **Offline installs:** `aiapp wheelhouse DIR` and `aiapp serve --wheelhouse DIR` install requirements without internet access.
  - **Broken versions are rejected:** a new version whose handlers don't import is refused within seconds, and the old one keeps serving.
  - **Backups** include the version history.

  (ADR 0026)
- **Guardrails v2:**
  - **Built in:** `prompt-injection`, `blocked-topics`, `max-input`, `output-pii` (also on streamed answers) and `citations-required` (answers must cite a passage).
  - **Plugins:** guardrails can be written in Python (`handler: guards:check`, with `aiapp.guardrails`) or in Go (`guard.Register`).
  - **Dry run:** `guardrail_mode: dry-run`, or `dry_run: true` per entry, logs decisions without applying them.
  - **Audit:** every decision is audited without its text, and is readable through `/_logs`.
  - **Templates:** the knowledge-chat and customer-support templates now turn on `prompt-injection`.

  (ADR 0025)
- **Sign-in tokens and roles:** apps can accept OIDC access tokens (Microsoft Entra ID first) with `auth.oidc` in `ai-app.yaml`, alongside API keys. Routes can require roles (`roles: [refunds]`), provider groups map to app roles with `role_map`, and keys take any role (`aiapp key create APP --role read-logs`). `GET /apps/APP/_logs` serves model-call logs to `read-logs` callers. Handlers get `req.principal.has_role(...)`. (ADR 0024)
- **Connectors:** `sources:` can now sync from Git repositories, web pages and sitemaps, S3 (and S3-compatible) buckets, Azure Blob containers, PostgreSQL and SQL Server queries, and SharePoint or OneDrive libraries. They sync on a schedule, fetch only changed documents, and remove what was deleted upstream. See `aiapp sources` and `aiapp source sync`. (ADR 0022)
- **More document types:** PowerPoint (`.pptx`, per slide with notes), Excel (`.xlsx`, per sheet), HTML, CSV and email (`.eml`).
- **Speech-to-text:** `await app.models.transcribe.transcribe(audio, language="en", prompt="names")` with OpenAI, Azure OpenAI or OpenAI-compatible transcription models. Supports per-minute prices and budgets. Requests to apps can now be up to 26 MB.
- **Google Gemini and AWS Bedrock** providers (`provider: gemini` / `provider: bedrock`) support chat, streaming, tool calling, JSON-schema output and embeddings. `aiapp new --provider gemini|bedrock` scaffolds apps for them. They're tested against recorded protocol responses, not yet the live services. (ADR 0018)
- **Vision input:** `app.models.chat.complete("...", images=[png_bytes])`, and `images=` on `json()` for extracting data from photos and scans. Works with OpenAI, Azure, Anthropic, Gemini, Bedrock and OpenAI-compatible vision models.
- **Semantic cache** (opt-in per model): `semantic_cache: { embedding: embedding, threshold: 0.95 }` answers paraphrased questions from earlier answers within the same conversation context.
- **Model gateway v2:**
  - **Server model configuration:** operators describe deployments and logical models in `gateway.yaml`, and apps refer to them with `models: { chat: { use: chat } }`.
  - **Routing:** calls are spread across deployments by weight, with fallback tiers. A circuit breaker per deployment skips one that keeps failing.
  - **Cache:** exact repeats of `temperature: 0` calls are answered from memory, with no tokens billed.
  - **Budgets:** daily and monthly token and cost budgets per app and per API key, set with `aiapp quota set APP --daily-usd 5`. They're checked before each model call, and a refused call raises `ModelError("budget_exceeded")`.
  - **Commands:** `aiapp gateway` shows deployment health and cache stats, and `aiapp gateway reload` re-reads `gateway.yaml`.

  (ADR 0017)
- OpenAI-compatible models (Ollama, vLLM) are now reported as `openai-compatible/MODEL` in logs and prices instead of `openai/MODEL`.
- **Event topics:** `app.events.publish("orders", {...})` appends to an ordered, replayable topic, stored encrypted. Consume it in two ways:
  - **Subscriptions** in `ai-app.yaml` deliver each record to a handler in order, at least once. Failures are retried, and records that keep failing go to `TOPIC.dead`.
  - **Pull** with `app.events.fetch` and `commit`. Replay from an offset or a time with `app.events.read`.

  Retention is by age (default 7 days) and size. See `aiapp topics` and `aiapp publish`. (ADR 0016)
- **Cron:** `cron:` entries in the manifest run a job or a handler on a schedule. Each run is a durable job. Entries can have a timezone and a missed-run policy (`skip` or `run_once`). See `aiapp cron` and `aiapp cron run APP NAME`.
- **Data structures in `app.kv`:** hashes, lists, sets, sorted sets, counters, compare-and-set (`cas`) and leases with fencing tokens. Each structure can have a TTL, and every operation is atomic. They're encrypted like other app data, and member names are hashed inside storage keys. (ADR 0015)
- **Per-app quotas:** `aiapp quota set APP --storage 1GB --vectors 100k --workers 4 --concurrency 20` (or `--default` for all apps). Writes over the storage or vector quota fail with `QuotaExceeded`, and reads keep working. Deploys over the worker quota are refused. Requests over the concurrency limit get HTTP 429.
- **Windows is tested in CI.** The full test suite, including the race detector and real Python workers, runs on Windows, macOS and Linux for release tags and manual runs. (ADR 0014)
- Release binaries are built and attached to the GitHub release when a `v*` tag is pushed.

### Fixes
- **Vector search on clustered data:** some index builds missed whole groups of documents (recall@10 as low as 0.94). Neighbors are now chosen with the HNSW paper's heuristic, giving recall@10 of 1.000 at 100k vectors. The trade-off: building the index is about 2x slower, and search takes 2.5 ms instead of 1.9 ms. (ADR 0005)
- A request that reached a worker just as it started could fail with "not connected to the core". Workers now wait until they have registered with the core.

## v0.5.0 (2026-11-22)

v0.5 adds two blueprints beside knowledge chat, durable storage and jobs, tool use and human approvals. It's meant for design partners trying it on real problems.

### Blueprints
- **Document extraction** (`aiapp new document-extraction NAME`): upload PDF, Word or text documents through the API or the built-in upload page, and get the fields defined in `schema.json` back, each with the page and quote it came from. Each upload runs as a durable job. (ADR 0010)
- **Workflow agent** (`aiapp new workflow-agent NAME`): give it a task and it works through it with your Python tools (`tools.py`) and MCP servers. Tools listed under `agent.approval_required` wait for a person: `aiapp approve` on the command line, or `/apps/NAME/_approvals/` in a browser with an approver key. Every model turn, tool call and approval is saved and returned with the result. (ADR 0013)
- **Knowledge chat** now uses hybrid search (meaning plus keywords) by default, so exact terms such as product or policy codes are found.

### Platform
- **Vector index:** HNSW for large collections (about 2 ms per query and recall@10 of 0.98 at 100k vectors) and in-index BM25 keyword search, merged by reciprocal rank fusion. Search mode is `vector`, `keyword` or `hybrid`. (ADR 0005, 0006)
- **Encryption at rest:** each app's KV values, files and vector data are encrypted with that app's own key (AES-256-GCM), and those keys are protected by the server's master key. (ADR 0007)
- **Backup and restore:** `aiapp backup DIR` makes a consistent copy of a running server, with checksums; `aiapp restore` verifies it and rebuilds the server into a new data directory. The master key is left out unless you pass `--include-key`.
- **Deployments survive restarts.** Apps that were deployed come back when the server starts.
- **Durable jobs:** declare jobs under `jobs:` and queue them with `app.jobs.enqueue`. Failed jobs are retried with backoff, jobs that keep failing are moved to a dead-letter state, and duplicates are prevented with idempotency keys. Jobs survive a crash or restart. `aiapp jobs` shows them, and you can retry or cancel them from there. Document ingestion runs as jobs too. (ADR 0008)
- **Structured output:** `app.models.x.json(prompt, schema=...)` returns JSON that matches the schema. The core checks it and asks the model again once if it doesn't. (ADR 0009)
- **Tools and MCP:** write tools as `@app.tool` Python functions, or connect MCP servers (stdio or streamable HTTP) under `mcp:` with per-app allow-lists. Tool calls work the same way with OpenAI, Azure OpenAI, Anthropic and OpenAI-compatible models. (ADR 0011)
- **Workflows and approvals:** `@app.workflow` with `wf.step` (each result is saved, so finished steps are not repeated after a restart or retry) and `wf.approval` (the job pauses until someone decides, or the approval times out). API keys can have an `approver` role. (ADR 0012)

### Upgrade notes
- Ingested files inside an app folder are now identified by their path relative to that folder. Before, a restored or moved app was indexed a second time. On the first deploy after upgrading, each source file is embedded once more and its old chunks are removed.
- Data written by v0.1 is not encrypted. Start v0.5 with a fresh data directory and redeploy your apps.

### Known limitations
- Small local models (tested with `llama3.2:3b`) sometimes skip tools. In one run, the agent told the customer a refund had been made without calling the refund tool. An approval only covers tools the model actually calls, so use a capable tool-calling model for agents, and check the run history.
- Real-model checks for this release used local Ollama models. The Anthropic and OpenAI providers are covered by protocol tests, but they were not run against the live APIs this cycle.
- Scanned PDFs need OCR, which is not supported yet. The HNSW index has no background compaction yet. An agent runs the tool calls from one model turn one at a time.
- Backups go to local folders only. There are no scheduled or object-storage backups yet, and no master-key rotation.

### Verified
`scripts/e2e-blueprints.sh` builds the server on a fresh data directory and checks all three blueprints with local models. It then backs up the server, restores it into a new data directory, restarts it and checks the restored chat, extraction result and agent run: 11 of 11 checks passed.

## v0.1 (Phase 0)
The knowledge-chat blueprint: `aiapp new`, `aiapp deploy`, ingestion of Markdown, text, PDF and Word files, streaming chat with citations, the PII-redaction guardrail, API keys, rate limits, audit logs and the chat widget.
