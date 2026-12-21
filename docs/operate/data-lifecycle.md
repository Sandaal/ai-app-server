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

## Zero retention { #zero-retention }

Some apps may keep nothing of what people send them, such as a health or legal assistant under a strict agreement. Turn on zero retention for such an app:

```yaml
data:
  zero_retention: true
```

The app then keeps no prompt or answer on disk:

| What | With zero retention |
|---|---|
| Key-value data, conversation memory included | Kept in the server's memory only. Gone on restart, and at most 24 hours after the last write; a shorter `data.retention.kv` rule wins. |
| `app.files`, `app.table` writes, `app.vectors.upsert`, jobs, batches, events, approvals, calls to other agents | Refused while the app runs, with an error that says why. |
| Model calls | Only to providers the operator recorded as keeping nothing (below), and to local models. |
| The app's printed lines | Not written to the server log; the log says how many bytes were withheld. |
| A grading model's reason for a [tier](../install/models.md#tiers) | Only its verdict goes in the audit log, since its words may quote the question. |
| Audit records and traces | Kept as for any app. They hold no prompt text, and traces live in memory. |
| The documents in `sources` | Indexed as usual: they are your organization's documents, not what people sent. |

**Refused at deploy.** Features that store what people send can't be on with zero retention:

- `audit.capture`, `uploads`, `feedback` and `quality`;
- jobs, queues and cron;
- topics, subscriptions and Kafka;
- `mesh`, and routes with `async`;
- an agent's `approval_required`;
- `storage.kv` in an outside store;
- blueprints that keep results, which is all except knowledge chat, classification and code assistant.

The deploy names each one.

**Providers.** A provider keeps nothing only by agreement, such as a zero data retention agreement with OpenAI, Anthropic or Azure OpenAI. The operator records those models in `gateway.yaml`. A zero-retention app whose models, fallbacks or shared models aren't covered is refused at deploy:

```yaml
governance:
  no_retention: ["azure-openai/*", "anthropic/claude-*"]   # provider/model patterns
```

In Admin, zero retention is a switch on the app's **Data** page, and the app list marks such apps.

**What it doesn't cover:**

- Traces you export to your own OpenTelemetry collector: that is your system.
- What the app's own code sends to outside services, for example through MCP tools.
- Crash dumps of the operating system, and swap.

`scripts/e2e-zero-retention.sh` in the repository checks all of this against a running server: after the test, no file and no log line holds the text sent, and the app's memory is gone after a restart.

## Personal data behind tokens { #tokens }

The [`pii-redaction` guardrail](../build/guardrails.md) removes personal data before a model sees it, for good. Some apps need the value again after the model has answered: a support agent who must see the customer's email, or code that sends the confirmation. Tokenization replaces each value with a token instead, and puts it back only for those allowed:

```yaml
tokenize:
  types: [EMAIL, PHONE]          # default: EMAIL, PHONE, CARD, SSN, IP
  restore_roles: [support-lead]  # these callers see the real values in answers
  in_code: true                  # the app's code may put values back, with a purpose
  keep: 30d                      # after this, tokens can't be put back
```

**What the model sees.** `Mail ann@example.com` becomes `Mail [EMAIL_7f3a2c91]` in every chat, embedding, search, batch and re-ranking call. The same value in the same app and tenant always gets the same token, so the model can still tell two customers apart, and a value from one tenant never matches another's.

**What callers see.** A caller with one of `restore_roles` gets the real values in the app's answers, streamed or not, even when a token is split between two chunks. Everyone else sees the tokens.

**What the app's code sees.** With `in_code: true`, or for a caller with a restore role, the code can put values back:

```python
text = await app.tokens.restore(answer, purpose="send the order confirmation")
```

```javascript
const text = await app.tokens.restore(answer, { purpose: "send the order confirmation" });
```

A purpose is required. Unknown tokens, and tokens older than `keep`, stay as they are.

**Audit.** Each restore writes a `token_restore` record: who, which role allowed it, the purpose, where (`code` or `response`) and how many values of each type. Never the values.

**Where values are kept.** In the server's key-value store, encrypted like the rest of its data, under a secret key that only this server holds. Erasing a tenant erases its values; after `keep` they expire.

**Try it.** Admin's **Personal data** page has the settings and shows what a model would see for a sentence you type. So does `aiapp data tokenize APP "Mail ann@example.com"`. Neither keeps anything.

`tokenize` replaces the `pii-redaction` guardrail, so an app can't have both. If the key-value store fails, values are removed as `pii-redaction` would, never sent.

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

- **Key-value entries whose key starts with `SUBJECT/`, in any of the app's namespaces.** Conversation memory is stored this way already, because session ids start with the subject, and so is [long-term memory](../build/memory.md). Store your own per-person data the same way: `app.kv.put(req.principal.subject + "/profile", ...)`.
- **Vector records whose metadata has `subject: SUBJECT`.** Add it when you upsert per-person records.
- **The async operations the person started.**
- **Their name on costs.** What they spent stays in the [usage reports](usage.md) as `erased`.

**What the server removes for a tenant:** everything in the tenant's own scope. That means its key-value namespaces, its vector collections, its topics, and the jobs it started that aren't running. If the app gives [each tenant its own key](sign-in.md#tenant-keys), the erase then destroys the key: a copy of what that key covers left anywhere, such as in a backup or a replica, can't be read again.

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
