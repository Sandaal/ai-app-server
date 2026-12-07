# Storage, memory and search

Every app has private, encrypted storage on the server: no database to install. Other apps can't see it.

## Key-value store: `app.kv`

```python
await app.kv.put("greeting", "hello", ttl=3600)        # seconds; 0 = keep
value = await app.kv.get("greeting")                    # bytes, or None
await app.kv.delete("greeting")
ok = await app.kv.cas("counter", "1", "2")    # compare-and-set: write "2" only if the value is "1"
ok = await app.kv.cas("lock", None, "me")      # None: only if the key doesn't exist yet
```

Keys live in namespaces (`namespace="orders"`, default `"default"`).

**Data structures**, like Redis:

| Kind | Calls |
|---|---|
| Counters | `incr(key, by=1)` |
| Hashes | `hset(key, {...})`, `hget`, `hgetall`, `hdel` |
| Lists | `lpush`, `rpush`, `lpop`, `rpop`, `lrange` |
| Sets | `sadd`, `srem`, `sismember`, `smembers` |
| Sorted sets | `zadd(key, {"ann": 3})`, `zincrby`, `zscore`, `zrange`, `zrangebyscore` |
| Expiry | `expire(key, ttl)`, `ttl(key)`, `type(key)`, `len(key)` |

**Leases** (a lock with a timeout), for work that only one worker may do at a time:

```python
from aiapp import LeaseHeld

try:
    async with app.kv.lease("nightly-sync", ttl=60):
        await sync()            # runs only while holding the lease; released afterwards
except LeaseHeld:
    pass                        # another worker is doing it
```

`app.kv.acquire(key, ttl)` takes or renews a lease without a `with` block (it returns `None` when someone else holds it), and `app.kv.release(lease)` frees it.

## Conversation memory: `app.memory`

```python
history = await app.memory.history(req.session_id, last=10)   # [{"role", "content"}, ...]
answer = await app.models.chat.complete(question, history=history)
await app.memory.append(req.session_id, question, answer)
await app.memory.clear(req.session_id)
```

Callers keep a conversation by sending the same `X-Session-Id` header. The built-in chat pages do this for you. Idle conversations are forgotten after 30 days.

## Vector search: `app.vectors`

Documents from [sources](documents.md) are in the `sources` collection. You can make your own collections too:

```python
await app.vectors.upsert("products", [
    {"id": "p1", "text": "Espresso machine, 15 bar", "metadata": {"category": "coffee"}},
    {"id": "p2", "text": "Burr grinder",             "metadata": {"category": "coffee"}},
])   # vectors are made with the app's embedding model when you don't pass them

hits = await app.vectors.search("products", "something to grind beans", k=3,
                                filter={"category": "coffee"}, mode="hybrid")
for h in hits:
    print(h.id, h.score, h.text, h.metadata)
```

| `mode` | Finds by |
|---|---|
| `vector` (default) | meaning |
| `keyword` | shared words (BM25), no embedding call |
| `hybrid` | both; best for exact terms like product codes |

Remove records with exactly one of `ids`, `filter` or `all`. It returns how many were removed:

```python
await app.vectors.delete("products", ["p2"])                       # by id; missing ids are ignored
await app.vectors.delete("sources", filter={"source": "old.pdf"})  # every chunk of one document
await app.vectors.delete("products", all=True)                     # empty the collection
```

Deleted records stop appearing in searches at once. In a cluster, the delete reaches every node.

Chunks you delete from `sources` stay deleted until that document changes and is synced again. To take a document out for good, remove it from the source as well. A store kept outside the server deletes by id; a delete by `filter` or `all` works with the built-in index, pgvector and Azure AI Search.

## Tables: `app.table`

JSON documents you query by their fields, with paging and transactions. Declare the indexes your queries need:

```yaml
tables:
  claims:
    indexes:
      - { fields: [status], order_by: amount }      # where status = ..., sorted by amount
      - { fields: [member, status] }                # where member = ... and status = ...
```

```python
claims = app.table("claims")
await claims.put("C-1077", {"member": "M-17", "status": "open", "amount": 4500})
doc = await claims.get("C-1077")                     # TableDoc(id, version, data, updated_ms), or None

page = await claims.find({"status": "open"}, order_by="amount", desc=True, limit=20,
                         range={"gte": 1000})        # page.docs, page.next
more = await claims.find({"status": "open"}, order_by="amount", desc=True, limit=20, after=page.next)

await claims.put("C-1077", {**doc.data, "status": "approved"}, if_version=doc.version)  # TableConflict if it changed
await claims.create("C-2000", {...})                 # only if new
await app.tables.transaction([                       # all or nothing
    {"op": "put", "table": "claims", "id": "C-1077", "data": {...}, "if_version": doc.version},
    {"op": "delete", "table": "drafts", "id": "D-9"},
])
```

- **Queries:** a query must match an index. `where` gives values for exactly the index's `fields`; `order_by` is the index's `order_by`; `range` takes `gte`, `gt`, `lte` and `lt` on it. Without `where` or `order_by`, `find()` lists all documents by id. A query no index serves fails with a message naming what to declare.
- **Versions:** each document has a `version`. `if_version` makes a write conditional: `0` means only if new, and `n` means only if the document is still at version `n`.
- **Transactions:** up to 100 documents.
- **Limits:** documents up to 1 MB.
- **Encryption:** documents are encrypted like all app data. In index entries, equality fields are stored as an HMAC. The `order_by` field is stored as is, so it can sort; don't order by a field that is itself sensitive.
- **Tenants:** each tenant of a multi-tenant app has its own tables.
- **Erasure:** documents whose id starts with `req.principal.subject + "/"` are removed by [erasure](../operate/data-lifecycle.md), with their index entries.
- **JavaScript:** `app.table("claims").find({ status: "open" }, { orderBy: "amount" })`, and `app.tables.transaction([...])`. A conflict throws `TableConflict`.

## Files: `app.files`

Named files up to 25 MB each, such as uploads, generated reports and images:

```python
info = await app.files.put("invoices/2026/a.pdf", pdf_bytes, content_type="application/pdf",
                           metadata={"customer": "c-17"})
data = await app.files.get("invoices/2026/a.pdf")          # bytes, or None
await app.files.info("invoices/2026/a.pdf")                # size, type, sha256, metadata (no content)
await app.files.list("invoices/2026/")                     # names starting with this
link = await app.files.url("invoices/2026/a.pdf", expires=900)   # a download link for <a> and <img>
await app.files.delete("invoices/2026/a.pdf")
```

- **Download links** need no sign-in. The link itself is the access, until it expires: 15 minutes by default, 7 days at most. A changed or expired link answers 404. Links serve the file with `nosniff` and a sandbox policy, and HTML, SVG and scripts download instead of opening, so an uploaded file can't run as your app.
- **Storage and tenants:** content is encrypted in the server's own store, or kept in [S3 or Azure Blob Storage](external-stores.md#files-on-s3-or-azure-blob-storage). Each tenant of a multi-tenant app has its own files.
- **Per-person files:** start their names with `req.principal.subject + "/"`, so that [erasure](../operate/data-lifecycle.md) removes them.

## SQL over your databases: `app.sql`

Databases listed under `insights.databases` (read-only logins) can be queried from handlers:

```python
result = await app.sql.query("sales", "SELECT region, SUM(total) AS total FROM orders GROUP BY region")
tables = await app.sql.tables("sales")
```

## Limits

Each app has storage and vector quotas; see [Quotas and limits](../operate/quotas.md). Over the limit, writes raise `QuotaExceeded`.

### Large files: resumable uploads

`app.files.put` takes files up to 25 MB, the size a handler call can carry. Larger files, such as scans, recordings and exports up to 5 GB, go straight from the client to the server in chunks, and resume after a dropped connection:

```yaml
uploads:
  max_size: 2GB
  roles: [uploader]            # who may upload (any caller when empty)
  per_caller: true             # files land under uploads/SUBJECT/... (so erasure finds them)
  on_complete: index_upload    # a job under jobs:, queued with {"name", "size", "subject"}
```

```js
// In the browser, with the client SDK:
const file = await client.uploadFile(input.files[0], { onProgress: (p) => bar.value = p.received / p.size });
// After an interruption, pass uploadId (from onProgress) to continue where it stopped.
```

**The protocol, for any HTTP client:**

- `POST /apps/APP/_uploads` with `{"name", "size", "content_type"}` returns an `id`.
- `PUT /apps/APP/_uploads/ID` sends chunks of up to 32 MB, with `Upload-Offset: N` (or `Content-Range: bytes N-M/T`). A chunk at the wrong offset gets `409` and the offset to resume from.
- `GET` on the upload says where it stopped; `DELETE` abandons it.

**After the upload:**

- **Where it goes:** the last chunk streams the file into `app.files`, in the server's encrypted store or in S3 or Azure, and reports its SHA-256.
- **Expiry:** unfinished uploads are dropped after a day.
- **Who can see it:** only the caller who started an upload can continue or see it.
- **Downloading:** large files are shared with `app.files.url`, whose links stream them. `app.files.get` reads files up to 25 MB.

**Smaller limits per route:** `max_body` caps a route's request body (default 26 MB, at most 30 MB):

```yaml
routes:
  - { path: /feedback, handler: "handlers:feedback", max_body: 64KB }
```
