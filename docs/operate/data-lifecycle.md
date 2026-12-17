# Data retention and erasure

Records rules and privacy law ask three things of an AI app's data: keep it no longer than allowed, delete everything about a person when asked, and keep everything when a legal hold says so. The server does all three across the data it stores for apps.

## Retention

```yaml
data:
  retention:
    kv: { memory: 30d, drafts: 7d }     # key-value namespaces, conversation memory included
    vectors: { notes: 90d }             # vector collections
```

Periods are a number with `d`, `w` or `y` (365 days), or a duration such as `36h`. The rules apply to each tenant's copy of the namespace or collection too.

- **Key-value data:** each write to the namespace gets an expiry no later than the period. So a value lives at most that long after it was last written. A shorter `ttl` that the app sets still applies.
- **Vectors:**
  - Records older than the period are deleted every hour.
  - Records written before v4.1 count from the first check.
  - Retention for vectors works with the built-in vector index. pgvector and Azure AI Search keep their own data.
- **Kept by the server already:**
  - Finished jobs are deleted after 7 days.
  - [Async route](../build/handlers.md#long-running-requests) results are deleted after 36 hours.
  - Topics follow their own `retention`.

## Erasing a person or a tenant

!!! tip "In Admin"
    Select the app, then **Personal data**. **See what would go** counts the data first, and **Erase for good** removes it. Legal holds are on the same page. See [Admin](console.md#manage-an-app).

```bash
aiapp data erase hr-bot --subject oidc:7f3c... --dry-run   # what would go
aiapp data erase hr-bot --subject oidc:7f3c...             # remove it
aiapp data erase hr-bot --tenant 72f988bf-...              # one customer organization (multi-tenant apps)
```

The subject is the caller as the server sees it: `oidc:` plus the user's id for a signed-in person, or `key:` plus the key id for an API key. `req.principal.subject` in handlers.

**What the server removes for a subject:**

- **Key-value entries whose key starts with `SUBJECT/`, in any of the app's namespaces.** Conversation memory is stored this way already, because session ids start with the subject. Store your own per-person data the same way: `app.kv.put(req.principal.subject + "/profile", ...)`.
- **Vector records whose metadata has `subject: SUBJECT`.** Add it when you upsert per-person records.
- **The async operations the person started.**
- **Their name on costs.** What they spent stays in the [usage reports](usage.md) as `erased`.

**What the server removes for a tenant:** everything in the tenant's own scope. That means its key-value namespaces, its vector collections, and the jobs it started that aren't running.

**Your app's own records:** name an erase handler, and the server calls it first with `{"subject": ...}` or `{"tenant": ...}`:

```yaml
data:
  erase: handlers:erase
```

```python
async def erase(req):
    who = req.json().get("subject")
    if who:
        await crm.delete_customer(who)          # data the server can't see: your database, files, mailboxes
    return {"erased": True}
```

**After the erase:**

- **Audit:** the erase is recorded in the [audit log](audit.md) (`data_erase`), with the counts and the handler's result.
- **If the handler fails:** the server's part is still done, and the command exits with an error. Run it again once the handler works; an erase can be repeated safely.
- **Not removed:**
  - The audit log keeps its record of what happened (no prompts or answers).
  - [Kept questions and answers](ai-governance.md#content-capture-keep-what-the-model-saw), if the app keeps them, aren't tied to a person. They go when their retention ends, or all at once with `aiapp capture purge APP`.
  - The shared `sources` collection holds documents, not personal data. Remove a document at its source.

## Legal holds

```bash
aiapp data hold hr-bot --reason "Case 2026-17"                    # the whole app
aiapp data hold hr-bot --tenant 72f988bf-... --reason "Audit"     # one tenant
aiapp data hold hr-bot --subject oidc:7f3c... --reason "Complaint" # one person: erasing them is refused
aiapp data holds
aiapp data release hr-bot hold_5e1c...
```

While a hold on an app or a tenant exists:

- **Nothing in it expires.** Retention and `ttl` are paused, so values past their expiry stay readable, and vector retention skips it. A hold on the whole app also covers its kept questions and answers.
- **Erasing data under it is refused.**

When the hold is released, retention applies again, and values already past their expiry go at once.

A subject hold only blocks erasing that person, because expiry can't be tied to a person. Placing and releasing holds is audited (`legal_hold`, `legal_hold_released`).

In a cluster, run `aiapp data` on the leader. Holds and erasures replicate to every node.
