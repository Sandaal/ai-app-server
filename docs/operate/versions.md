# Versions and rollback

Every `aiapp deploy` creates a new, immutable version of the app.

- New workers must start and pass a health check **before** traffic switches to them.
- A change made to an app in Admin is a new version too.
- A broken version (code that doesn't load, a bad manifest) is refused, and the old version keeps serving.
- Requests in progress finish on the old workers.

```bash
aiapp versions hr-bot          # all versions, which one serves, when each last served
aiapp rollback hr-bot          # back to the previous version
aiapp rollback hr-bot --to 3   # to version number 3 (or a version label: --to 1.2.0)
```

In Admin: select the app, then **Versions** and **Run this version**, or **Roll back**.

Rollback is instant and has no downtime. Documents, memory and other data are not rolled back; only the app's code and settings.

To move calls to a new version a little at a time, and have it withdrawn by itself if it does worse, use a [safe rollout](rollouts.md): `aiapp rollout ./hr-bot --shadow`.

## Environments

`aiapp deploy --env prod` merges `ai-app.prod.yaml` over `ai-app.yaml`. A server started with `--env prod` (or `AIAPP_ENV=prod`) uses that overlay for apps it deploys from `--apps-dir`.

## Deploy at server start

`aiapp serve --apps-dir /etc/aiapp/apps` (Docker: `/apps`) deploys every folder with an `ai-app.yaml` when the server starts, which suits images and Kubernetes.

## Data migrations

When a new version stores data differently, give it a migration:

```yaml
migrations:
  - { version: 1, up: "migrations:split_names", down: "migrations:join_names" }
  - { version: 2, up: "migrations:add_status" }
```

```python
async def split_names(req):            # req.json() is {"from": 0, "to": 1, "direction": "up"}
    people = app.table("people")
    for d in (await people.find(limit=1000)).docs:
        if "name" in d.data:
            first, _, last = d.data["name"].partition(" ")
            await people.put(d.id, {"first": first, "last": last}, if_version=d.version)
```

**Deploying forward:**

- **When they run:** the server keeps each app's data version. On deploy, the new version's `up` migrations run in order on its own workers, after they start and before they serve.
- **If one fails:** the deploy fails and the running version keeps serving. The data stays at the last migration that succeeded, so write migrations that can run again safely.

**Rolling back:** rolling back to a version that expects older data runs the running version's `down` migrations first, on its own workers, newest first. Only the newer code knows how to undo its own changes. If a migration on the way has no `down`, the rollback is refused and the running version keeps serving.

**Keeping a fallback:** migrations change data in place. To be able to roll back fast, change data in two steps: first add the new fields alongside the old ones, then remove the old ones once nothing reads them.

**Limits and clusters:** each migration may run for up to 90 minutes. In a cluster, the leader runs migrations once, and the other nodes start the migrated version.
