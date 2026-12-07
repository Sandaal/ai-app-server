# External stores

By default an app's data lives in the server's own storage. An app can keep it in systems your organization already runs instead:

| Data | External store |
|---|---|
| Key-value data: `app.kv`, `app.memory` (chat history), workflow state | Redis |
| Vectors: `app.vectors` and the app's indexed documents | PostgreSQL with pgvector, or Azure AI Search |
| File content: `app.files` | Amazon S3 (or an S3-compatible store), or Azure Blob Storage |

```yaml
storage:
  kv: { redis: "${APP_REDIS}" }                 # redis://user:password@host:6379/0, or rediss:// for TLS
  vectors: { pgvector: "${APP_PG}" }            # postgres://user:password@host:5432/db?sslmode=require
```

```yaml
storage:
  vectors:
    azure_ai_search: { endpoint: "https://contoso-search.search.windows.net", api_key: "${SEARCH_ADMIN_KEY}" }
```

Store the URLs and keys with `aiapp secret set APP_REDIS` and so on, not in the file. `kv`, `vectors` and `files` are independent: set any of them.

## What changes, and what doesn't

- **The SDK:** handlers don't change. `app.kv`, `app.memory`, `app.vectors` and document search behave the same, and the Redis-protocol listener reaches the external data too.
- **Checked at deploy:** the server connects when the app is deployed. If it can't reach a store, the deploy fails with the reason, and the running version keeps serving.
- **What stays in the server:** jobs, topics, API keys, audit and traces.
- **Existing data isn't moved:** switching an existing app to external stores starts it with empty stores. Removing `storage:` brings back what the built-in stores held.
- **Quotas:** checks on writes still apply. Measure usage in the external system itself.

## Redis

- **Versions:** Redis 6.2 or later, Valkey, Azure Cache for Redis or Amazon ElastiCache.
- **Keys:** they look like `aiapp:{APP/NAMESPACE}:v:KEY` (values), `…:s:KEY` (hashes, lists, sets, sorted sets, counters) and `…:l:KEY` (leases). The braces keep an app's namespace in one Redis Cluster slot.
- **Atomic operations:** compare-and-set and leases are Lua scripts, so they stay atomic.
- **Expiry:** uses Redis's own.

## PostgreSQL with pgvector

- **Setup:** the `vector` extension must be installed, or creatable by the user. The server creates the table `aiapp_collections` and one table per collection (`aiapp_v_…`).
- **Indexes:** each collection table has an HNSW cosine index on the vectors, full-text search on the texts and a GIN index on the metadata.
- **Search modes:** `mode="vector"` uses the vector index, `"keyword"` uses Postgres full-text search, and `"hybrid"` fuses both rankings.
- **Managed services:** Azure Database for PostgreSQL, Amazon RDS and Supabase work where pgvector is enabled.

## Azure AI Search

- **Indexes:** one per collection, named `aiapp-…`, created on first use with an HNSW cosine vector field, the text (searchable) and the metadata (filterable).
- **Search modes:** `"keyword"` uses the service's BM25, and `"hybrid"` its built-in fusion.
- **Key:** use an admin key, which is needed to create indexes.

- **Tested against the service** (REST API 2024-07-01), on the free tier: index creation, upserts, vector, keyword and hybrid search, metadata filters and deletes. Newly indexed documents become searchable within a second or two, so a search right after a write may not see it yet.

## Files on S3 or Azure Blob Storage

```yaml
storage:
  files:
    s3: { bucket: contoso-app-files, prefix: hr-bot, region: eu-west-1,
          access_key: "${FILES_KEY}", secret_key: "${FILES_SECRET}" }    # default AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
```

```yaml
storage:
  files:
    azure_blob: { account: contosofiles, container: app-files, prefix: hr-bot, account_key: "${FILES_ACCOUNT_KEY}" }
```

- **What the store holds:** the content. Records (name, size, type, metadata) stay in the server's encrypted store. Objects are named `PREFIX/_files/NAME`; a tenant's files are under `PREFIX/_tenants/…/_files/`.
- **Download links** come from the store itself: a presigned GET for S3, and for Azure a read-only SAS for that one blob, minted from the account key and valid until the link expires. A link can't list, write, or reach another file.
- **Checked at deploy:** the bucket or container must exist. The deploy fails if it doesn't, or if the keys can't reach it.
- **S3-compatible stores** such as MinIO take `endpoint: https://...`; requests then use path-style addressing.
- **Deleting a file, or [erasing a person](../operate/data-lifecycle.md), deletes the object.** Use the store's own versioning or lifecycle rules if you need copies kept.
- **Tested against MinIO, Azurite (the Azure Storage emulator) and Azure Storage itself:** signed links, expiry, delete and erasure. Amazon S3 itself isn't checked yet; MinIO speaks the same API.
