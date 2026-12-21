# Python handlers

A handler is a Python function named in `ai-app.yaml` as `module:function`. It can be `async` (recommended) or plain.

!!! tip "Prefer JavaScript?"
    With `runtime: node`, handlers are JavaScript functions with the same features. See [JavaScript handlers](node.md).

```yaml
routes:
  - { path: /ask, handler: "handlers:ask", stream: true }
  - { path: /refund, handler: "handlers:refund", roles: [refunds] }   # callers need this role
```

## The request

```python
async def ask(req):
    req.method          # "POST"
    req.json()          # parsed JSON body (None if empty)
    req.text            # body as text;  req.body is the raw bytes
    req.transport       # "http", or "websocket" / "webrtc" on a realtime connection
    req.query           # {"page": "2"} from ?page=2
    req.headers         # lower-case names
    req.session_id      # from the X-Session-Id header (conversation key)
    req.invocation_id   # the id shown in aiapp trace and the X-Invocation-Id header
    req.dry_run         # True in a dry run: writes aren't kept (Dry runs; req.dryRun in JavaScript)
    p = req.principal   # who is calling (keys, sign-in)
    p.subject, p.roles, p.claims, p.has_role("approver"), p.tenant
```

## The answer

| Return | The caller gets |
|---|---|
| a `dict` or `list` | JSON |
| a `str` or `bytes` | text or bytes |
| `Response(body, status=201, headers={...}, content_type=...)` | full control |
| `yield` values (generator) | a stream (Server-Sent Events) |

```python
from aiapp import app, Response, set_metadata

async def ask(req):
    hits = await app.vectors.search("sources", req.json()["message"], k=4)
    set_metadata("citations", [{"n": i + 1, "source": h.metadata["source"]} for i, h in enumerate(hits)])
    context = "\n\n".join(h.text for h in hits)
    async for t in app.models.chat.stream(req.json()["message"], system="Answer from:\n" + context):
        yield t

async def create(req):
    return Response({"id": 42}, status=201)
```

`set_metadata` adds data to the stream's final `end` event (the built-in pages show `citations`).

## GET routes, files and links

Routes take any method unless they list `methods:`. Other methods then get `405` with an `Allow` header:

```yaml
routes:
  - { path: /report/chart.png, handler: "handlers:chart", methods: [GET] }
  - { path: /cases, handler: "handlers:cases", methods: [GET, POST] }
```

**GET answers** (up to 32 MB) get an `ETag`, unless the handler sets one. The server answers `304 Not Modified` to a matching `If-None-Match`, and serves byte ranges (`Range: bytes=...`), so browsers cache them and media players can seek. Return bytes with a content type, and any `Cache-Control` you want:

```python
async def chart(req):
    png = await render(req.query.get("period"))
    return Response(png, content_type="image/png", headers={"Cache-Control": "private, max-age=300"})
```

**Links for `<img>` and `<a>`:** a plain link can't send an API key or a token. `app.links.url` signs one:

```python
url = await app.links.url("/report/chart.png", query={"period": "q4"}, expires=900)
# /apps/APP/report/chart.png?period=q4&aiapp_link=...   put it in a page, a mail or a chat answer
```

- **Who it acts as:** the caller who created it, with the same roles and claims. It works for GET only, until it expires: 15 minutes by default, 7 days at most.
- **Tampering:** a changed path or query, or an expired link, gets `403`. The token is removed from the query before the handler sees it.
- **Step-up:** links never satisfy `step_up`.
- **Files:** for files in `app.files`, use `app.files.url` instead.

## Long-running requests

A handler has 2 minutes by default. `timeout:` changes it per route, up to 90 minutes:

```yaml
routes:
  - { path: /summarize, handler: "handlers:summarize", timeout: 10m }
```

Work that takes longer, or that a caller shouldn't wait for, goes on an **async route**. The handler is the same; the server runs it in the background, for up to 90 minutes by default and up to 18 hours with `timeout:`:

```yaml
routes:
  - path: /report
    handler: "handlers:report"
    async: true
    timeout: 6h
    webhook: { url: "${REPORT_HOOK_URL}", secret: REPORT_HOOK_KEY }   # optional
```

```bash
curl -X POST $APP/report -H "Authorization: Bearer $KEY" -d '{"period":"2026-Q4"}'
# 202 Accepted, Location: /apps/finance/_async/op_3f9c...
# {"id":"op_3f9c...","state":"running","status_url":"...","result_url":"...","events_url":"..."}

curl "$SERVER/apps/finance/_async/op_3f9c...?wait=30s" -H "Authorization: Bearer $KEY"   # state: running, done or failed
curl "$SERVER/apps/finance/_async/op_3f9c.../result"   -H "Authorization: Bearer $KEY"   # the handler's own answer
curl -N "$SERVER/apps/finance/_async/op_3f9c.../events" -H "Authorization: Bearer $KEY"  # SSE: progress, then the final state
```

- **Only the caller who started the work can read it:** the same API key or signed-in user. To anyone else, the operation doesn't exist. On an app without sign-in, the operation id (128 random bits) is the only protection.
- **States:**
  - `done`: the handler answered, with any HTTP status. `/result` returns that answer as it was: status, headers and body.
  - `failed`: there was no answer, because of a worker failure, the timeout, a result over 9 MB, or a server restart. A restart doesn't run the work again, because the handler may already have acted.
- **Progress:** a route with `stream: true` sends what it yields to `/events` as it goes, then a `state` event. Other routes send only the `state` events.
- **The webhook** gets a short notice when the work finishes. The notice has the id, the state and the status, never the result. It is signed: `X-AIApp-Signature: sha256=HMAC(key, TIMESTAMP + "." + body)`, with the timestamp in `X-AIApp-Timestamp`. Check the signature, then fetch the result with your key. The notice is tried up to 7 times.
- **Limits:** records and results are kept for 36 hours. An async operation counts against the app's concurrent-request limit while it runs.

## Models

`app.models.NAME` is a model from `models:` in `ai-app.yaml`.

```python
text = await app.models.chat.complete("Summarize: ...", system="Be brief.", temperature=0.2)

async for t in app.models.chat.stream("Explain ...", history=[{"role": "user", "content": "..."}]):
    ...

data = await app.models.chat.json("Extract the invoice fields", schema={
    "type": "object", "properties": {"total": {"type": "number"}, "due": {"type": "string"}}, "required": ["total"]})
# schema can also be a Pydantic model class

vectors = await app.models.embedding.embed(["first text", "second text"])
transcript = await app.models.speech.transcribe(audio_bytes)        # a speech-to-text model
answer = await app.models.chat.complete("What is in this picture?", images=[png_bytes])
plan = await app.models.chat.complete("Plan the move ...", effort="high")   # low, medium or high
```

### Answers in a set shape { #output-formats }

`json` checks an answer against a JSON Schema. For other shapes, `complete` and `stream` take `regex` or `xml`:

```python
code = await app.models.chat.complete("Which order code is in this email? ...", regex=r"[A-Z]-\d{4}")

doc = await app.models.chat.complete("Write the invoice as XML ...",
                                     xml={"root": "invoice", "required": ["invoice/total", "invoice/@id"]})
```

- `regex` must match the **whole** answer (RE2 syntax, as in Go; no look-arounds or back-references).
- `xml` is `True` for any well-formed document, or `{"root": NAME, "required": [PATHS]}`. A path names elements from the root, `invoice/lines/line`; a last step `@id` names an attribute. The answer must have one root element and nothing outside it; a code fence around it is removed. It is **not** checked against an XSD.
- The server tells the model the shape, checks the answer, and asks once more, saying what was wrong. If the second answer doesn't fit either, the call raises `ModelError` with code `invalid_output`. Both tries count for cost and appear in the audit log.
- The answer comes back whole, after it's checked, so `stream` yields it as one piece. The call can't also use tools.

In JavaScript the options are `{ regex: "..." }` and `{ xml: { root, required } }`.

### Pages { #pages }

`ui` asks for a page: charts, tables, forms and text from a fixed set of safe components, built from `data`. Return it with `ui_page`. See [Generated pages](pages.md).

```python
return ui_page(await app.models.chat.ui("A sales report by region", data=rows))
```

### Loops { #loops }

`app.loops.open(kind, key=...)` makes a promise with an owner and a deadline, and `app.loops.prove(loop, proof, ref)` records what closes it. See [Loops](loops.md).

### Corrections { #corrections }

`app.corrections.relevant(question)` returns the approved corrections close to a question, and `app.corrections.propose(text, question=..., invocation_id=...)` keeps one for approval. See [Corrections](corrections.md).

### Failures { #failures }

`app.failures.report(input, answer, reason=..., expect=..., ideal=...)` keeps a failure the handler saw, with personal data taken out, for a person to review as test data. See [Test data from failures](failures.md).

### Provenance { #provenance }

`app.provenance.mark(data, content_type, title=...)` marks content the handler keeps or sends another way: a C2PA manifest for pictures, audio and video, and a signed record for everything. The app's responses are marked by themselves. See [Content provenance](../operate/provenance.md).

### Several attempts { #several-attempts }

For a question with one right answer, ask several times and use the answer most attempts give:

```python
r = await app.models.chat.best_of(question + "\nEnd with a line ANSWER: N.", n=3, vote_on=r"ANSWER: (\d+)")
r.text            # the chosen answer, whole
r.agreement       # 0.67: two of three gave it
r.extra_cost_usd  # what the other attempts cost
```

- `pick="vote"` (the default) counts identical answers: the whole text, ignoring case and spacing, the first group of `vote_on`, or the JSON when you pass `schema=`. Answers `vote_on` doesn't match have no vote; if none match, `ModelError("invalid_output")`.
- `pick="judge"` lets a model choose the best answer against `criteria=`: the app's `judge` model, else the same one, or `judge=NAME`. Use it for answers that can't be compared word for word, such as a summary or a reply to a customer.
- `n` is from 2 to 8. The attempts run at the same time, at temperature 0.8 unless you pass one. With `max_total_tokens=`, they run one after another and stop when the tokens are spent, or when one answer already has a majority. That is slower, but often cheaper.
- Every attempt is a model call in usage, budgets and the audit log. `r.attempts`, `r.chosen`, `r.candidates` and `r.cost_usd` say what happened. Not with tools, `regex`, `xml` or `resume`.

**How much it helps.** On 40 questions with exact answers (`bench/attempts`), gpt-5.4-mini at low effort was right 85% of the time with one answer, 95% with a vote of 3 for 2.6 times the tokens, and 98% with a vote of 5 and a token cap, which took 3.3 attempts on average. A vote can't fix a mistake most attempts make.

In JavaScript: `await app.models.chat.bestOf(question, { n: 3, voteOn: "ANSWER: (\\d+)" })`, with `pick`, `criteria`, `judge`, `maxTotalTokens` and `schema`.

### Check claims against the sources { #check-claims }

`app.check_claims` checks each sentence of an answer against the passages it was written from:

```python
hits = await app.vectors.search("sources", question, k=5)
answer = await app.models.chat.complete(question, system="Answer from the passages, citing [n]:\n" + numbered(hits))
check = await app.check_claims(answer, hits)          # strings, dicts or search hits, numbered 1, 2, ...
set_metadata("claims", check.to_dict())               # the client gets it in the end event
for c in check.unsupported:                           # c.text, c.verdict, c.cites, c.passage, c.quote
    ...
```

- Each sentence gets a verdict: `supported`, `partial` (some of its facts are in the passages), `unsupported`, `contradicted`, or `unclear`. Sentences that state no fact ("I hope this helps") are left out.
- A model gives the verdict and the exact words of the passage that back it. The server looks for those words in the passage. If they aren't there, the verdict becomes `unclear`, so a model can't simply say "supported".
- `check.confidence` is the share of claims supported, with `partial` counting half. It is `None` where a score wouldn't be reliable: no passages, no claims, or more than a third of the claims `unclear`. `check.note` says why.
- The check uses the `judge` model, else `chat`, or `model=`. It is one model call, counted in usage and budgets, with the app's redaction applied.

With `claims: { check: true }` in `ai-app.yaml`, the [knowledge chat blueprint](blueprints.md) checks every answer, and `<aiapp-chat>` shows how many of the answer's statements its sources back, and lists the others. Turn it on in Admin (the app's **Answer quality** page). In evaluations, `expect: { min_confidence: 0.8 }` fails an answer whose claims are less supported.

**How well it works.** On 24 labelled answers with 54 claims (`bench/claims`), Azure OpenAI gpt-5.4-mini rightly marked 96% of claims as backed or not at medium effort, and 93% at low effort, with every contradiction caught at medium effort. Answers differ between runs, so treat one answer's confidence as a guide. Claims that are half wrong are sometimes called contradicted rather than partial. Azure's content filter refuses a check when a passage tries to give the model instructions; the call then raises `ModelError`.

In JavaScript: `const check = await app.checkClaims(answer, passages, { model })`; `check.confidence` is `null` where it isn't reliable.

### Batches { #batches }

For work that can wait, such as classifying a day's tickets or summarizing a backlog, send the requests together. OpenAI, Azure OpenAI and Anthropic answer a batch within 24 hours at about half the price.

```python
b = await app.models.chat.batch(
    [{"id": t["id"], "user": "Classify: " + t["text"]} for t in tickets],
    system="Answer with one word: billing, bug or other.", max_tokens=5,
    then="tickets_classified")            # a job in ai-app.yaml
return {"batch": b.id}                    # b.status is "queued"

async def tickets_classified(req):        # the job; payload {"batch": ID}
    b = await app.batches.get(req.json()["batch"])
    for r in b.results:                   # in request order: r.id, r.text, r.error
        ...
```

- A request is a string (the user message) or a dict with `user` (or `messages`), and optionally `id`, `system`, `temperature`, `max_tokens` and `effort`. The keyword arguments are the defaults. A batch takes text only: no images, tools or JSON schema.
- Up to 10,000 requests. IDs are letters, digits, `_` and `-`; each one defaults to its position.
- The server sends the batch to the model's first deployment, with no fallback, checks on it every minute, and stores the results for 30 days. When the batch ends, the job named by `then` runs. `app.batches.get(id, offset=0, limit=1000)` reads a page of results at any time.
- **Cost:** each answer is charged at the batch price, half the model's `price:` unless `price.batch` sets another share (for example `batch: 0.4`). Budgets, cost reports and the audit log (`model_chat_batch`) show what the batch cost, and what the same tokens would have cost at the normal price.
- **Azure OpenAI:** the deployment must be a *Global Batch* or *Data Zone Batch* deployment.
- **Other providers** (local models, Gemini, Bedrock, OpenAI-compatible servers): the server runs the requests itself, four at a time, at the normal price. The code is the same.
- See and stop batches in Admin (the app's **Jobs** page) or with `aiapp batches APP [ID] [--cancel]`. Stopping keeps the answers already given.

In JavaScript: `await app.models.chat.batch(requests, { then, system, maxTokens })` and `await app.batches.get(id)`.

An app's [style guide](style.md) is added to its chat calls; pass `style=False` (JavaScript `{ style: false }`) to leave it out of one call.

`effort` sets how much a [reasoning model](../install/models.md#reasoning-effort) thinks. It works with `complete`, `stream`, `json` and `run`.

Errors: a failed call (after the server's retries and fallback) raises `ModelError` with `.code` and `.retryable`. Code `interrupted` means the answer broke after it began; `.partial` has the text so far, and `resume=e.partial` asks for the rest ([streams that hang or break](../install/models.md#streams-that-hang-or-break)).

```python
from aiapp import ModelError
try:
    text = await app.models.chat.complete(q)
except ModelError as e:
    return Response({"error": "the model is unavailable, try again"}, status=503)
```

## Dependencies

Put a `requirements.txt` in the app folder; the server installs it into the app's own environment on deploy.

## The manifest from code

`app.manifest` is the parsed `ai-app.yaml`, handy for your own settings.
