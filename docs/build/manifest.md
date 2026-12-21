# The ai-app.yaml file

Every app has one. Your editor can check it: `aiapp schema` prints its JSON Schema, and the [VS Code extension](vscode.md) uses it for completion.

```yaml
app: hr-bot                 # name: 2-63 lowercase letters, digits or hyphens; the URL is /apps/hr-bot/
version: "1.2.0"            # your version label; every deploy also gets a number
blueprint: knowledge-chat   # optional: a ready-made app type
runtime: python3.12         # or node: handlers in JavaScript (see JavaScript handlers)
workers: 2                  # worker processes for this app
scale: {max: 8}             # optional: grow when calls wait for a worker, shrink when idle (Autoscaling)
realtime: {max_calls: 7}    # optional: a WebSocket / WebRTC connection for many calls at once (Realtime connections)
pages: {editors: [analyst]} # optional: people save and share generated pages (Generated pages)
corrections: {approvers: [editor]}  # optional: people correct answers; approved corrections join later answers (Corrections)
loops: {managers: [manager], kinds: {}}  # optional: promises with an owner, a deadline and the proof that closes them (Loops)
failures: {names: true}     # optional: failed answers kept, redacted, as test data a person reviews (Test data from failures)
provenance: {}              # optional: answers signed as made here; C2PA in pictures, audio and video (Content provenance)
dry_run: {}                 # optional: calls with X-AIApp-Dry-Run change nothing and return a plan (Dry runs)
voice: {model: speech}      # optional: people talk with a speech model on the realtime connection (Live voice)
video: {model: vision}      # optional: people share a camera or screen with a model that reads pictures (Live video)
rate_limit: 600             # requests per minute per client (optional)

models:                     # model names your app uses: app.models.chat, app.models.embedding
  chat:      { provider: openai, model: gpt-4o-mini, fallback: anthropic/claude-haiku-5-5 }
  embedding: { provider: openai, model: text-embedding-3-small }
  rerank:    { provider: local, model: bge-reranker }
search: { rerank: rerank, candidates: 30 }   # re-rank every search (optional)

sources:                    # documents to answer from
  - path: ./policies/
  - { name: handbook, git: { url: "https://github.com/contoso/handbook", token: "${GITHUB_TOKEN}" }, schedule: 1h }

routes:                     # your own HTTP routes; listing them replaces a blueprint's defaults,
  - { path: /chat }           #   so list the blueprint's routes too (path only: the handler is filled in)
  - { path: /ask, handler: "handlers:ask", stream: true, roles: [staff] }
  - { path: /report, handler: "handlers:report", async: true, timeout: 6h }   # 202 + status URL

jobs:                       # background work
  - { name: report, handler: "handlers:report", max_attempts: 3, timeout: 10m }
cron:                       # schedules
  - { name: nightly, schedule: "0 2 * * *", job: report, timezone: Europe/Paris }
topics:                     # event streams
  orders: { partitions: 4, retention: 7d }
subscriptions:              # handlers called for each event
  - { topic: orders, handler: "handlers:on_order", max_attempts: 5 }

guardrails:                 # checks on requests and answers
  - pii-redaction
  - prompt-injection
  - citations-required: { routes: [/chat] }

mcp:                        # MCP servers whose tools your app can use
  - { name: crm, url: "https://crm.example.com/mcp", headers: { Authorization: "Bearer ${CRM_TOKEN}" } }
style: { file: style.md, check: true }   # how answers are written (optional)
prompts: prompts            # the folder of prompt files, versioned apart from deploys (default)
tools:                      # who may use which tools (optional)
  sets: { billing: { roles: [billing], tools: [refund_order, "crm__invoice_*"] } }
  search: { above: 20 }     # with many tools, the model finds the ones it needs
mcp_server:                 # publish your tools and routes to AI agents
  tools: [lookup_order]
  roles: [mcp]

auth:                       # sign-in (API keys work without this)
  oidc: { issuer: "https://login.microsoftonline.com/TENANT/v2.0", audience: ["api://hr-bot"], client_id: "..." }
cors: { origins: ["https://intranet.contoso.com"] }
ui: chat-widget             # built-in page, or a folder of your own: ui: ./ui
```

## Sections

| Section | Guide |
|---|---|
| `models` | [Model providers](../install/models.md), [tiers](../install/models.md#tiers) |
| `usage` | [Usage and cost](../operate/usage.md) |
| `sources` | [Documents and connectors](documents.md) |
| `search` | [Re-ranking](storage.md#re-ranking) |
| `routes`, `runtime` | [Python handlers](handlers.md), [JavaScript handlers](node.md) |
| `jobs`, `cron`, `topics`, `subscriptions` | [Jobs, schedules and events](jobs-events.md) |
| `guardrails`, `guardrail_mode` | [Guardrails](guardrails.md) |
| `style` | [Style guide and tone](style.md) |
| `claims` | [Check claims against the sources](handlers.md#check-claims) |
| `data` | [Retention, zero retention and erasure](../operate/data-lifecycle.md) |
| `tokenize` | [Personal data behind tokens](../operate/data-lifecycle.md#tokens) |
| `bias`, `quality` | [Bias tests](testing.md#bias-tests), [AI governance](../operate/ai-governance.md) |
| `prompts` | [Prompt versions](prompts.md) |
| `mcp`, `agent`, `agent_limits`, `tools` | [Agents, tools and MCP](agents.md) |
| `mcp_server` | [Publish apps to AI agents](mcp-server.md) |
| `auth`, `cors` | [Sign-in](../operate/sign-in.md), [Pages](web.md) |
| `ui` | [Pages and web components](web.md) |
| `cluster` | [Clusters](../operate/cluster.md#placement-and-routing) |
| `confidential` | [Confidential apps](../operate/confidential.md) |
| `ai_system` | [AI governance (ISO/IEC 42001)](../operate/ai-governance.md) |
| `insights`, `support`, `summary`, `classification`, `meeting_notes`, `content` | [Blueprint settings](blueprints.md) |

## Values from secrets

Anywhere in connector and MCP settings, `${NAME}` is replaced by a secret or environment variable, `${kv:NAME}` by an Azure Key Vault secret, and `${vault:MOUNT/PATH#KEY}` by a HashiCorp Vault secret. Never put keys in the file itself. See [Secrets and vaults](../operate/secrets.md).

## Environments

`ai-app.prod.yaml` next to `ai-app.yaml` is merged over it when you run `aiapp deploy --env prod` (or the server runs with `--env prod`). Use it for other models, quotas or sign-in in production:

```yaml
# ai-app.prod.yaml
models:
  chat: { use: chat }        # the operator's model setup in production
auth:
  oidc: { issuer: "https://login.microsoftonline.com/TENANT/v2.0", audience: ["api://hr-bot"] }
```
