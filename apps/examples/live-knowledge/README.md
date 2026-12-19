# A help center that keeps up

> **Needs AI App Server 4.4.0**, which isn't released yet.

A chat over a help center whose answers follow edits within seconds. The articles live in a PostgreSQL table and the manuals in an S3-compatible bucket (MinIO here). Edit an article, unpublish one or upload a manual, and the next answer already uses it: no waiting for the next sync.

| Where | How the server hears about a change |
|---|---|
| `articles` table | A trigger sends the changed row's id with `pg_notify`; the server listens (`changes: { listen: kb_changed }`) |
| `manuals` bucket | MinIO sends each upload and deletion as a webhook, with the source's secret (`changes: { webhook: true }`) |
| `docs/` folder | Indexed on deploy |

A notice only says *which* document changed. The server asks the source for it, so the query's `WHERE published` still decides what's searchable, and a forged notice can't delete anything. The schedule (`24h`) still runs and catches anything a notice missed.

| | |
|---|---|
| `ai-app.yaml` | the app |
| `docs/` | a local document |
| `sample/compose.yaml` | PostgreSQL and MinIO, set up for the app |
| `sample/init.sql` | the articles table and its trigger |
| `sample/manuals/` | a first manual |
| `tests/` | tests: `aiapp test` |

Guide: [Updates within seconds](https://sandaal.github.io/ai-app-server/build/documents/#updates-within-seconds) (on the docs site from 4.4.0).

## Run it

With a running server ([install](https://sandaal.github.io/ai-app-server/install/)) and a model key (`aiapp secret set OPENAI_API_KEY`):

1. Start PostgreSQL and MinIO. MinIO sends events to the server at `AIAPP_URL`, by default `http://host.docker.internal:8080`; on Linux, start the server with `--addr 0.0.0.0:8080`.

   ```bash
   export MANUALS_HOOK_SECRET=$(openssl rand -hex 16)
   docker compose -f sample/compose.yaml up -d
   ```

2. Give the server the connection details, then deploy:

   ```bash
   aiapp secret set KB_DATABASE_URL       # postgres://postgres:demo-only-pw@127.0.0.1:5432/postgres?sslmode=disable
   aiapp secret set MANUALS_S3_ENDPOINT   # http://127.0.0.1:9000
   aiapp secret set MANUALS_S3_KEY        # minio
   aiapp secret set MANUALS_S3_SECRET     # demo-only-secret
   printf '%s' "$MANUALS_HOOK_SECRET" | aiapp secret set MANUALS_HOOK_SECRET
   aiapp deploy
   aiapp sources live-knowledge
   ```

   `aiapp sources` shows where each source hears about changes.

3. Ask, change, and ask again:

   ```bash
   curl -X POST -d '{"message":"How long do I have to return an item?"}' http://127.0.0.1:8080/apps/live-knowledge/chat
   docker compose -f sample/compose.yaml exec postgres psql -U postgres \
     -c "UPDATE articles SET body = 'You can return an item within 45 days of delivery.', updated_at = now() WHERE id = 1"
   curl -X POST -d '{"message":"How long do I have to return an item?"}' http://127.0.0.1:8080/apps/live-knowledge/chat
   aiapp sources live-knowledge     # the change, and how long it took
   ```

   Upload a manual in the MinIO console (http://127.0.0.1:9001, user `minio`) and ask about it the same way.

Tried on 2026-12-19 with this folder's compose file: an article edit and a deletion were searchable, or gone, 493 ms after the notice, and a new manual 316 ms after MinIO's webhook.

## Send changes from your own systems

Anything that knows the secret can name changed documents:

```bash
curl -X POST http://127.0.0.1:8080/apps/live-knowledge/_changes/manuals \
  -H "Authorization: Bearer $MANUALS_HOOK_SECRET" -d '{"changed": ["router-x2.md"]}'
aiapp source changed live-knowledge articles 1 2    # by hand, on the server
```

The same endpoint understands Amazon EventBridge and Azure Event Grid storage events, and GitHub and GitLab pushes. SQL Server tables use change tracking instead (`changes: { track: dbo.articles }`). Details in the guide.

## Change it and redeploy

Copy the folder into your own repository, point the sources at your own database and bucket, run `aiapp test`, then `aiapp deploy` to your server. `aiapp rollback` goes back.
