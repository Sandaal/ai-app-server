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
    req.query           # {"page": "2"} from ?page=2
    req.headers         # lower-case names
    req.session_id      # from the X-Session-Id header (conversation key)
    req.invocation_id   # the id shown in aiapp trace and the X-Invocation-Id header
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

`effort` sets how much a [reasoning model](../install/models.md#reasoning-effort) thinks. It works with `complete`, `stream`, `json` and `run`.

Errors: a failed call (after the server's retries and fallback) raises `ModelError` with `.code` and `.retryable`.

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
