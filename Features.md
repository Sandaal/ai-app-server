# AI App Server: every feature, by category

<!-- Maintainers: update this file for every release, before tagging. Set the version and date below,
     add each new feature to its category with the release that added it, move features out of
     preview when they are proven, and check the limits section against site/docs/status.md.
     The release workflow refuses a tag this file doesn't name, and scripts/publish-public.sh
     copies it to the public repository. The key-point table (cloud services replaced) also appears in
     public/README.md and site/docs/index.md: change all three together. -->

This is the one place that lists everything AI App Server offers, as of **v4.5.0 (2026-12-20)**. Each feature has a short description in plain words and the release that added it. Where a feature is a preview, or has a known limit, the last section says so.

Sources: the changelog (v0.1 to v4.5.0), the docs site, our own rating of a 75-feature list of AI platform capabilities, and the public repository (README, `apps/`, and the [project status](https://sandaal.github.io/ai-app-server/status/) page, which says how each area was tested). Checked against the public repository on 2026-12-21.

## The key point: one server instead of many cloud services

On a cloud, an AI app is usually built from one managed service per job: hosting, a model gateway, search, a cache, queues, agents, guardrails, secrets, logging, evaluations and more. **AI App Server does those jobs itself, in one server.** That's the main reason to use it: fewer services to choose, wire together, secure, monitor and pay for, and the same app on any cloud or your own hardware.

**About 20 managed services on each cloud** (21 on Azure, 23 on AWS, 22 on Google Cloud, as named below) are replaced, or needed much less. Few apps use all of them, but most AI apps use several.

**Measured:** we built the same agent-run company twice, on one Azure VM. The usual stack needed **14 services**; AI App Server is **1**. It used **an eighth of the memory**, **60% less CPU per order** and **762 lines of code instead of 1,153**, with no safety code to write, and it stopped **every attack** where the usual stack stopped none. ([Agent mesh benchmark](https://sandaal.github.io/ai-app-server/build/mesh-benchmark/))

**Replaces** means you no longer need that service for your AI apps. **Reduces** means you still need part of it, as the row says.

| AI App Server feature (built in) | Replaces or reduces | Azure | AWS | Google Cloud |
|---|---|---|---|---|
| **App hosting:** deploy, versions, rollback, safe rollouts, autoscaling ([§1](#1-building-apps), [§12](#12-operations-cost-and-scale)) | **Reduces.** You still run one VM or container for the server; every app on it needs no hosting service of its own | App Service, Container Apps | App Runner, Lambda | Cloud Run |
| **Model gateway:** any provider, routing, fallbacks, caching, budgets ([§3](#3-models-and-the-model-gateway)) | **Replaces** | API Management (AI gateway) | API Gateway + your own code in front of Bedrock | Apigee |
| **Document search:** hybrid search, re-ranking, knowledge graph, connectors ([§4](#4-knowledge-documents-and-search)) | **Replaces.** Azure AI Search or pgvector can still be the store if you prefer | Azure AI Search | Bedrock Knowledge Bases + OpenSearch Serverless | Vertex AI Search, RAG Engine |
| **OCR** for scans and images, Tesseract built in ([§4](#4-knowledge-documents-and-search)) | **Replaces** for printed text. Handwriting still needs Document Intelligence | Document Intelligence | Textract | Document AI |
| **Key-value store, cache and memory,** Redis clients still work ([§5](#5-data-and-storage), [§6](#6-agents-and-automation)) | **Replaces** | Azure Managed Redis | ElastiCache, AgentCore Memory | Memorystore, Agent Engine Memory Bank |
| **Jobs, queues and schedules,** with retries and dead letters ([§6](#6-agents-and-automation)) | **Replaces** | Service Bus + Functions | SQS + Lambda + EventBridge Scheduler | Cloud Tasks + Cloud Scheduler |
| **Event topics,** with Kafka bridges ([§6](#6-agents-and-automation)) | **Replaces** inside your AI apps; bridges connect to the Kafka or Event Hubs you already run | Event Grid, Event Hubs | EventBridge, Kinesis, MSK | Pub/Sub |
| **Agents:** tools, MCP, approvals, durable workflows ([§6](#6-agents-and-automation)) | **Replaces** | Foundry Agent Service + Durable Functions or Logic Apps | Bedrock AgentCore + Step Functions | Vertex AI Agent Engine + Workflows |
| **Agent mesh:** directory, authority limits, kill switch, A2A ([§7](#7-agent-mesh-agents-working-together)) | **Replaces** the services and the policy code you'd write yourself (preview) | Foundry Agent Service + your own policy code | AgentCore + your own policy code | Agent Engine + your own policy code |
| **Guardrails:** prompt injection, personal data, citations, toxicity ([§10](#10-security-identity-and-privacy)) | **Replaces.** Azure AI Content Safety can still be added as one more check | AI Content Safety (Prompt Shields) + AI Language PII | Bedrock Guardrails | Model Armor + Sensitive Data Protection |
| **API keys:** roles, rate limits, budgets per key ([§10](#10-security-identity-and-privacy)) | **Replaces** | API Management | API Gateway usage plans | Apigee |
| **Secrets,** encrypted ([§10](#10-security-identity-and-privacy)) | **Replaces,** or reads from the vault you already have | Key Vault | Secrets Manager | Secret Manager |
| **Audit log:** encrypted, tamper-evident ([§11](#11-governance-and-compliance)) | **Replaces** the AI audit store. Records can still go to your SIEM | Azure Monitor (Log Analytics) | CloudWatch Logs | Cloud Logging |
| **Observability and cost:** traces, metrics, cost by person and team, Admin ([§12](#12-operations-cost-and-scale)) | **Reduces.** Everything for the AI apps is built in; send it to your monitoring to see it beside your other systems | Application Insights | CloudWatch, X-Ray, AgentCore Observability | Cloud Trace, Cloud Monitoring |
| **Tests and evaluations,** live quality monitoring ([§8](#8-learning-and-quality)) | **Replaces** | Foundry evaluations | Bedrock evaluations | Gen AI evaluation service |
| **AI governance:** system register, impact assessments, concerns, signed evidence ([§11](#11-governance-and-compliance)) | **Reduces.** Covers your AI systems; your organization-wide compliance tool stays | Purview Compliance Manager | Audit Manager | Audit Manager, Security Command Center AI Protection |
| **Backup and restore** of the whole server ([§5](#5-data-and-storage)) | **Replaces** for the server's data; you keep the copies where you choose | Azure Backup | AWS Backup | Backup and DR |

**What you keep from your cloud:** compute (a VM, Kubernetes or Container Apps), your models (Azure OpenAI and Foundry, Bedrock, Vertex AI Gemini, or local models), your identity provider (Entra ID or any OIDC provider), and managed stores if you prefer them: apps can keep data in Redis, PostgreSQL with pgvector, Azure AI Search, S3 or Azure Blob with no code changes.

**The trade-off:** managed services come with the provider's scaling, uptime guarantees and certifications. With AI App Server you run the server yourself: upgrades, capacity and backups are yours. In return you get fewer services to secure and pay for, the same app on any cloud or your own hardware, and data that stays where you put it.

**Not measured yet:** a monthly cloud bill for the same app both ways. The benchmark measures services, memory, CPU and code, not price.

<sub>The table compares what each piece does, not every feature of each service. Cloud service names are as of December 2026.</sub>

---

**Categories**
0. [The key point: one server instead of many cloud services](#the-key-point-one-server-instead-of-many-cloud-services)
1. [Building apps](#1-building-apps)
2. [Blueprints and examples](#2-blueprints-and-examples)
3. [Models and the model gateway](#3-models-and-the-model-gateway)
4. [Knowledge: documents and search](#4-knowledge-documents-and-search)
5. [Data and storage](#5-data-and-storage)
6. [Agents and automation](#6-agents-and-automation)
7. [Agent mesh: agents working together](#7-agent-mesh-agents-working-together)
8. [Learning and quality](#8-learning-and-quality)
9. [User experience: chat, pages, voice and video](#9-user-experience-chat-pages-voice-and-video)
10. [Security, identity and privacy](#10-security-identity-and-privacy)
11. [Governance and compliance](#11-governance-and-compliance)
12. [Operations, cost and scale](#12-operations-cost-and-scale)
13. [Where it runs: install and hardware](#13-where-it-runs-install-and-hardware)
14. [Integrations and open standards](#14-integrations-and-open-standards)
15. [Adoption resources](#15-adoption-resources)
16. [Previews, limits and what isn't offered](#16-previews-limits-and-what-isnt-offered)

---

## 1. Building apps

An app is a folder with one settings file (`ai-app.yaml`), plus code only where you need it. The server does the rest.

| Feature | What it does | Since |
|---|---|---|
| App folder and settings file | One `ai-app.yaml` describes the app: models, documents, routes, rules, guardrails | 0.1 |
| Three commands to a live app | `aiapp new`, `aiapp source add`, `aiapp deploy` | 0.1 |
| Python handlers | Write app logic in Python, with a full SDK | 0.1 |
| JavaScript handlers | Write app logic in Node.js, with the same features as Python | 3.0 |
| Same behaviour in both languages | A conformance suite runs one app written in Python and JavaScript | 3.0 |
| Full HTTP routes | Any method (GET, POST…), caching headers, byte ranges, signed short-lived links | 4.1 |
| Long-running requests | Routes up to 90 minutes, or background work up to 18 hours with a status link and a signed webhook | 4.1 |
| Large uploads | Files up to 5 GB, in chunks that resume after a dropped connection | 4.1 |
| Realtime connections | One WebSocket or WebRTC channel carries many calls at once, resumes after a drop, with the same checks as HTTP | 4.5 |
| Environments | `ai-app.prod.yaml` overlays for dev, test and production | 1.0 |
| Hot reload | `aiapp dev` redeploys on every save | 1.0 |
| Dry runs | A call runs without keeping anything and returns a plan of every change and action it would make | 4.5 |
| Customize a blueprint's code | Copy a blueprint's code into the app and change it | 1.0 |
| Data migrations | Numbered up and down steps run on deploy and rollback | 4.1 |
| Local tests without a real model | `aiapp test` runs the app with scripted model answers; everything else runs for real | 1.0 |
| pytest support | Ready-made fixtures for pytest | 1.1 |
| JavaScript client | `@sandaal/ai-app-server-client` on npm: streaming chat, calls, uploads, approvals, sign-in | 1.0 |
| Web components | One `<script>` tag gives a page a chat box, an upload box and an approvals list | 1.0 |
| VS Code extension | New app from a blueprint, hot reload, tests, deploy, versions, logs, traces, completion for `ai-app.yaml` | 1.0 |
| AI coding assistants | New apps include Copilot instructions; apps and the server work with Claude and Copilot over MCP | 1.0 |
| JSON Schema for settings | `aiapp schema` for editor checks | 1.0 |
| Command line | `aiapp` covers every feature, with `--json` output for scripts | 0.1 |

## 2. Blueprints and examples

Blueprints are complete, tested apps to start from. Examples show single features and whole businesses.

**The ten blueprints**

| Blueprint | What it does | Since |
|---|---|---|
| Knowledge chat | Answers from your documents, with citations | 0.1 |
| Document extraction | Turns PDFs, Word files and scans into the fields you define, each with its page and quote | 0.5 |
| Workflow agent | Works through a task with your tools and MCP servers; chosen tools wait for a person | 0.5 |
| Customer support | Answers from documents, uses your tools, holds refunds for approval, hands over to a person | 1.0 |
| Summarization | Summaries and key points of long documents, in paragraph, bullet or executive style | 1.0 |
| Classification | Sorts texts into your labels, one at a time, in batches or from an event stream | 1.0 |
| Meeting notes | From a recording or transcript: summary, decisions, action items with owners and dates | 1.0 |
| Content review | A brief becomes an outline and a draft, reviewed by a person, revised, then published | 1.0 |
| Data insights | Questions about data in PostgreSQL, SQL Server or CSV; shows its SQL; read-only | 1.0 |
| Code assistant | Questions about a codebase, with file and line citations | 1.0 |

**Complete examples**

| Example | What it shows | Since |
|---|---|---|
| Nine Oaks | A family practice with seven offices: AI front desk by message, text or phone, fax inbox, insurance claims in X12, a workspace for every role, and a simulated week against a plain agent | 4.5 |
| Prime Health | A medical-supply company run by nine agents on the agent mesh, with five attacks the server stops, deployable to Azure | 4.0 |
| Ten business apps | Ready apps in `apps/`: HR policy chat, invoice extraction, ticket triage, sales insights, meeting notes, content studio, ops agent and more | 3.0 |
| 25 feature examples | One small app per feature in `apps/examples/`: live voice, live video, learned skills, memory, safe rollout, fleet, keep data home, tone per person and more | 3.0–4.5 |

## 3. Models and the model gateway

Every model call goes through one gateway. That gives choice, failover, cost control and one record of every call.

| Feature | What it does | Since |
|---|---|---|
| Hosted providers | OpenAI, Azure OpenAI, Anthropic, Google Gemini, AWS Bedrock, and any OpenAI-compatible server | 1.0 |
| Local models | The server runs and supervises llama.cpp and vLLM itself; works on an ordinary laptop CPU | 3.0 |
| Switch models without code changes | Apps name a logical model; the operator decides what runs behind it | 1.0 |
| Model store | Download, check (SHA-256), import offline, list and delete models | 3.0 |
| Models from your own buckets | Pull models from S3 or Azure Blob, whole folders included | 4.5 |
| Fine-tuned adapters | LoRA adapters and version labels for stored models | 4.5 |
| Routing and fallback | Spread calls by weight, fall back to other deployments, skip failing ones (circuit breaker) | 1.0 |
| Routing by speed or cost | Pick the deployment that answers first, or the cheapest one that meets a speed target (preview) | 3.0 |
| Routing by request size | Long prompts to long-context models, short tasks to small models (preview) | 3.0 |
| Easy questions to a cheaper model | Each question goes to an easy or a hard model; can learn which is which from your own questions (36% fewer tokens at the same pass rate) | 4.5 |
| Faster answers for long conversations | Requests that share a prompt go to the engine that already holds it (first token 1.21 s → 0.08 s on CPU) | 3.0 |
| Answer cache | Exact repeats answered from memory at no cost | 1.0 |
| Similar-question cache | Paraphrased questions answered from earlier answers, never mixing numbers or customers | 1.0 |
| Provider batches | Up to 10,000 requests at the providers' batch price (about half) | 4.5 |
| Several attempts | Ask 2 to 8 times and keep the majority or the judge's pick (85% → 95% right in our test) | 4.5 |
| Reasoning effort | Low, medium or high thinking, per model or per call | 4.3 |
| Structured answers | Answers that must match a JSON schema, a regular expression or an XML shape, checked and retried | 0.5 |
| Streams that hang or break | Timeouts move to a fallback; a broken answer can be resumed | 4.5 |
| Rate-limit handling | Waits as the provider asks instead of failing | 4.5 |
| Vision | Send images to models that read them | 1.0 |
| Speech to text | Transcription through the gateway, with per-minute prices and budgets | 1.0 |
| OpenAI Responses API | Used where newer OpenAI models need it; nothing stored at the provider | 4.5 |
| Context check | Measures how much text a model really handles | 4.5 |
| Model governance | Approved models only, pinned versions, model cards, and a quality gate before a model change goes live | 4.1 |
| Model file guidance | Measured advice on which compressed model files to use (4-bit loses nothing against 8-bit) | 4.5 |

## 4. Knowledge: documents and search

Most useful AI depends on your own information. The server reads, indexes, searches and keeps it up to date.

| Feature | What it does | Since |
|---|---|---|
| Document types | Markdown, text, PDF, Word, PowerPoint, Excel, HTML, CSV and email | 0.1 |
| Scanned documents (OCR) | Tesseract (built in) or Azure Document Intelligence, with word positions and confidence | 4.1 |
| Pictures, charts and recordings | Pictures and charts described by a vision model; recordings transcribed in timed pieces; each hit opens the original at its page or second | 4.5 |
| Connectors | Git, web pages and sitemaps, S3, Azure Blob, PostgreSQL, SQL Server, SharePoint and OneDrive, synced on a schedule | 1.0 |
| Updates within seconds | Webhooks and database change feeds make edits and deletions searchable, or gone, within seconds | 4.5 |
| Hybrid search | Search by meaning and by exact words together | 0.5 |
| Fast vector index | Built-in HNSW index, about 2 ms per search, recall@10 of 1.0 at 100k vectors | 0.5 |
| Re-ranking | A second model re-orders results so the best come first | 4.5 |
| Knowledge graph | Reads people, organizations, products and places and how they relate; answers questions that span documents (27 of 27 vs 12 with search alone) | 4.5 |
| Citations | Answers cite document and page; can refuse to answer without a source | 0.1 |
| Claims checked against sources | Each sentence of an answer checked against its passages, with a confidence | 4.5 |
| Grounded extraction | Every extracted value with its page, position on the page and confidence | 4.1 |
| Clean records | Normalizes names, phones, dates and amounts, looks values up, finds duplicates for review | 4.5 |
| Questions about data | Plain-English questions answered with SQL that's shown, read-only | 1.0 |
| Approved metrics and charts | Business figures defined once, SQL written by the server, answers with charts (27 of 27 vs 23 of 27) | 4.5 |
| Code search | Code indexed per function, with file and line citations | 1.0 |
| Delete from the index | By id, by document or the whole collection | 4.1 |
| Smaller vectors | int8 vectors take a quarter of the memory, with near-identical scores | 1.0 |
| Memory and disk tiers for vectors | Collections used least move to encrypted files and come back on use (preview) | 3.0 |
| External vector stores | PostgreSQL/pgvector or Azure AI Search instead of the built-in index | 3.0 |

## 5. Data and storage

Apps get storage that is encrypted, durable and replicated, without running a database.

| Feature | What it does | Since |
|---|---|---|
| Key-value store with data structures | Hashes, lists, sets, sorted sets, counters, compare-and-set and leases, each with expiry | 1.0 |
| Tables | JSON documents with indexes, filters, paging, versioned writes and transactions | 4.1 |
| Files | Store files in the server, S3 or Azure Blob, with short-lived download links | 4.1 |
| Conversation memory | Chat history kept per conversation | 0.1 |
| Encryption at rest | Each app's data under its own key, protected by the server's master key | 0.5 |
| Every write on disk before the reply | Durable by default, with group commit for speed | 4.0 |
| Redis-compatible access | Redis clients read and write an app's data | 3.0 |
| External key-value store | Redis instead of the built-in store, with no code change | 3.0 |
| Backup and restore | Consistent copy of a running server, checked on restore | 0.5 |

## 6. Agents and automation

Agents that get real work done, with the server keeping them inside the rules.

| Feature | What it does | Since |
|---|---|---|
| Tools | Python or JavaScript functions the model can call | 0.5 |
| MCP tools | Use tools from any MCP server, with allow-lists per app | 0.5 |
| Tools by role | Each role only sees and can call its own tools; tool search for large sets | 4.5 |
| Human approvals | Chosen tools and workflow steps wait for a person | 0.5 |
| Durable workflows | Each step is saved, so a restart doesn't repeat or lose work | 0.5 |
| Background jobs | Retries, dead letters, no duplicates, survive restarts | 0.5 |
| Queues and priorities | Named queues, priorities and fair turns between customers | 4.1 |
| Schedules | Run jobs on a schedule, with time zones and missed-run rules | 1.0 |
| Event topics | Ordered, replayable streams with subscriptions, partitions, consumer groups and dead letters | 1.0 |
| Kafka and Event Hubs bridges | Bring records in from Kafka or send them out | 3.0 |
| Act on unusual values | Watches learn the usual level of a stream or metric and start a job when it changes | 4.5 |
| Loop and runaway protection | Limits on steps, calls and spending; repeated or cycling tool calls are stopped | 4.3 |
| Promises (loops) | A referral, refund or call back gets an owner, a deadline and the proof that closes it; chased when stuck; survives restarts | 4.5 |
| Learned skills | A task the model solved becomes a tested routine that runs without a model, once a person approves; a model picks the right skill for a request | 4.5 |
| Memory in three kinds | Episodes, facts about each person, and the app's own procedures, found by meaning; people can see and delete theirs | 4.5 |
| Memory summaries | Conversations turned into lasting facts | 4.5 |
| Untrusted input tracking | Work influenced by outside documents or messages is marked, and sensitive actions then wait for a person | 4.0 |

## 7. Agent mesh: agents working together

*Preview.* One agent per department, working together through the server under its rules.

| Feature | What it does | Since |
|---|---|---|
| Agent directory | Each agent has a department, a purpose, the skills it offers and the skills it may call | 4.0 |
| Checked calls between agents | The server checks both sides of every call and refuses loops and long chains | 4.0 |
| Authority limits | Above a limit (for example an amount), a call waits for a named person, then runs once | 4.0 |
| Kill switch | Freeze one agent or all of them; nothing is lost | 4.0 |
| Shared events | Agents publish and subscribe to each other's topics, with permissions | 4.0 |
| Mission control | Live view of every agent and call, what waits for a person, cost per agent, "why" for any call | 4.0 |
| A2A | Work with agents on other platforms through the open A2A standard, both ways | 4.0 |
| Agent identity | Each agent gets a short-lived certificate; forged or revoked identities are refused | 4.5 |
| Benchmark | The same company on the usual stack, on one Azure VM: 1 service instead of 14, 762 lines of code instead of 1,153, an eighth of the memory, 1.4 to 3.5 times the orders per second at equal durability, and every attack stopped where the stack stopped none | 4.0 |

## 8. Learning and quality

AI quality treated like software quality: tested, measured and improved with a person in charge.

| Feature | What it does | Since |
|---|---|---|
| Evaluations | Test cases with checks and an AI judge, run against real models; a gate in CI | 1.1 |
| Quality gate on deploy | A version that does worse, or a model change below the pass rate, isn't deployed | 4.1 |
| Live quality monitoring | A sample of real answers graded all the time, with alerts when quality drops | 4.2 |
| Fairness (bias) tests | Each case run per group of people; deploys refused above a gap limit | 4.5 |
| Style guide and tone | A versioned style guide per app and a tone per role, checked by evaluations | 4.5 |
| Corrections | People correct wrong answers; once approved, corrections are used in later answers and can be retired | 4.5 |
| Prompt versions | Change, compare and roll back prompts without deploying the app | 4.5 |
| Prompt tuning | The server writes a better prompt from failing cases, tests it on cases it never saw, and a person approves | 4.5 |
| Live trials | A proposed prompt answers a share of real requests first, and stops by itself if it does worse | 4.5 |
| Test data from failures | Failed answers kept without personal data; approved ones become test cases and training data | 4.5 |
| Load-test kit | `aiapp bench` measures a server on its own hardware | 4.1 |

## 9. User experience: chat, pages, voice and video

AI that goes beyond a chat box, with the same rules everywhere.

| Feature | What it does | Since |
|---|---|---|
| Streaming chat | Answers appear as they're written, with citations | 0.1 |
| Built-in pages | Chat, upload, approvals and review pages for every blueprint | 1.0 |
| Generated pages | The model builds pages from data: charts, tables, forms, stats and text, safe by construction | 4.5 |
| Calculators in pages | Small apps inside a page, with formulas worked out in the browser | 4.5 |
| Editing pages together | Several people change a page at once, block by block, and see who else is there | 4.5 |
| Live voice | People talk with the app and it talks back; every turn is checked | 4.5 |
| Live translation | The voice model can act as an interpreter | 4.5 |
| Live video | People share a camera or screen; the model answers about it or watches for something | 4.5 |
| A tone each person chooses | Brief, step by step or plain words, chosen by each person | 4.5 |
| Home page | Opening the server shows its apps, Admin and every feature with its state | 4.3 |
| Handover to a person | Customer support can pass a conversation to a person | 1.0 |

## 10. Security, identity and privacy

Built into the server, so every app gets it and your security team reviews it once.

| Feature | What it does | Since |
|---|---|---|
| API keys with roles | Keys per app with any roles | 0.1 |
| Lockout | Callers sending repeated wrong keys or tokens are shut out for a while, and it's audited | 4.1 |
| Company sign-in | Microsoft Entra ID or any OpenID Connect provider, with role mapping | 1.0 |
| Sign-in for pages | Built-in pages sign people in with a secure session | 1.1 |
| Step-up sign-in | Chosen routes require a recent, strong sign-in (MFA) | 4.1 |
| Field and row rules | Hide or mask fields, and keep people to their own records, enforced by the server | 4.1 |
| Customer organizations kept apart | Each customer's data, memory, search and events separate | 1.1 |
| A key for each customer | Each customer's data, files and search under its own key; erasing the key makes it unreadable everywhere | 4.5 |
| Encryption everywhere | Data, files, vectors and the audit log encrypted at rest; TLS 1.3 between servers | 0.5 |
| Your own vaults | Secrets read from Azure Key Vault or HashiCorp Vault | 1.1 |
| Guardrails | Prompt injection, blocked topics, size limits, personal data in answers, citations required | 1.0 |
| Guardrail providers | Microsoft Presidio and Azure AI Content Safety | 1.1 |
| Toxicity check | Blocks hate, harassment and threats, without needing Azure | 4.5 |
| Your own guardrails | Write guardrails in Python or Go | 1.0 |
| Personal data hidden from models | Emails, phones, cards, SSNs and IPs replaced with tokens before a model sees them | 4.5 |
| Redacting scans and images | Blacks out personal data in scanned PDFs and images | 4.1 |
| Zero retention | For sensitive apps, nothing people send is kept on disk | 4.5 |
| Keep data home | Every model call is classified; sensitive ones never leave your machines | 4.5 |
| Isolation between apps | One app can't use up another's memory, disk, workers or budget | 1.0 |
| Confidential apps | Apps that run only on attested confidential hardware (preview) | 3.0 |
| Signed releases and SBOMs | Releases signed with Sigstore, with a software bill of materials | 4.1 |
| Hardened image | Distroless, non-root, read-only, FIPS 140-3 cryptography | 4.1 |

## 11. Governance and compliance

Evidence that the system is under control, produced by the system itself.

| Feature | What it does | Since |
|---|---|---|
| Audit log | Every model call, decision and change recorded, without prompt text | 0.1 |
| Tamper-evident audit log | Records hash-chained; any change, removal or insertion is found | 4.1 |
| Encrypted audit log | Every record sealed at rest | 4.0.1 |
| App audit events | Apps add their own events to the same log | 4.1 |
| Audit to your SIEM | Syslog, HTTP or Splunk, with personal data removed | 1.1 |
| ISO/IEC 42001 support | Helps you meet the AI management standard | 4.2 |
| AI system descriptions | Each app names its owner, purpose, risk and the people it affects; undescribed apps don't deploy | 4.2 |
| AI system register | One list of every AI system, its models, data, tools and rules | 4.2 |
| Impact assessments | Required and checked for high-risk systems | 4.2 |
| Concern reporting | Anyone affected can report a problem, even while an app is frozen | 4.2 |
| Signed evidence packs | One command collects a period's records for an auditor; any changed file is found | 4.2 |
| Content capture (opt-in) | Keep sampled questions and answers, redacted, for review | 4.2 |
| Data retention, erasure and legal holds | Keep data as long as rules say, erase a person or customer on request, hold for legal reasons | 4.1 |
| Marked AI content | Every answer signed; pictures, audio, video, PDF and Office files carry C2PA credentials; anyone can check | 4.5 |
| Picture watermarks | Survive resizing and re-saving | 4.5 |
| Policy proofs | A solver proves your limits, agent permissions and routing can't conflict, or shows the request that breaks them | 4.5 |
| Control mappings | NIST SP 800-53, OWASP Top 10 for LLM apps, FedRAMP and StateRAMP deployment guide | 4.1 |
| Compliance kits | ISO/IEC 42001 coverage map, supplier assurance answers, AIMS starter kit | 4.2 |

## 12. Operations, cost and scale

Run it from a browser, know what it costs, and keep it up.

| Feature | What it does | Since |
|---|---|---|
| Admin in the browser | Your server and apps in one place; change access, models, guardrails, budgets, secrets and backups; every change can be undone | 4.3 |
| Usage and cost | What AI costs by person, team, model, app, customer and day | 4.3 |
| Budgets | Daily and monthly limits per app, key, person, team and customer | 1.0 |
| Quotas | Storage, vectors, workers and concurrent requests per app | 1.0 |
| Versions and rollback | Every deploy is a version; roll back with zero downtime | 1.0 |
| Safe rollouts | A new version runs beside the old one, takes a growing share, and is withdrawn by itself if it does worse | 4.5 |
| Autoscaling | Workers grow when calls wait and shrink when idle | 4.5 |
| Clusters | Every server answers; data on a majority before the reply; failover in under a second | 3.0 |
| Rolling upgrades | Upgrade a cluster one server at a time, without downtime | 4.1 |
| Many sites, one view | Offices or sites run as one fleet; rules, models and apps sent from a hub; sites keep working when cut off | 4.5 |
| Keep data home, burst the rest | Sensitive calls stay home; routine calls burst to the cloud when home is busy | 4.5 |
| Traces | Every request, model, tool and storage step, exported over OpenTelemetry | 1.0 |
| Traces in your code | Add your own steps to a request's trace, and pass it on to services you call | 1.1 |
| Metrics | Prometheus metrics for requests, models, tokens, cost, workers and queues | 1.0 |
| Long-term support | 4.1 as the first long-term-support line, with a support policy | 4.1 |

## 13. Where it runs: install and hardware

| Feature | What it does | Since |
|---|---|---|
| Windows, macOS and Linux | Installers and single binaries; tested on all three | 1.0 |
| Docker | Public image for amd64 and arm64 | 1.1 |
| Kubernetes | Helm chart | 1.0 |
| Azure | One-command deploy with azd (Container Apps or AKS) | 1.0 |
| Regulated deployments | A deployment guide for FedRAMP and StateRAMP systems, with the hardened image | 4.1 |
| Offline installs | Air-gapped servers, with models and packages brought in | 1.0 |
| Hardware profile | Reads CPU, memory, disks and GPUs at start and sizes itself (multi-socket, CXL and GPU detection tested on emulated hardware) | 3.0 |
| GPUs | Each local model gets its own GPUs (tested on emulated GPUs) | 3.0 |
| Small download | About 20 MB | 1.0 |
| Small footprint | About 40 MB of memory for an idle server | 1.0 |
| Measured performance | 94 streamed answers a second on 8 CPUs, zero errors at 256 conversations at once | 1.0 |

## 14. Integrations and open standards

| Feature | What it does | Since |
|---|---|---|
| Publish apps over MCP | Apps' tools and routes become tools for Claude, Copilot, VS Code and other MCP clients; tested with the official SDKs | 1.1 |
| Use MCP servers | Agents use tools from any MCP server | 0.5 |
| A2A | Agents talk to agents on other platforms (preview) | 4.0 |
| OpenAI-compatible | Apps with a chat route also answer the OpenAI chat API | 0.1 |
| Redis protocol | Redis clients work with app data | 3.0 |
| Kafka and Azure Event Hubs | Records in and out | 3.0 |
| PostgreSQL, SQL Server, CSV | Query in place, read-only | 1.0 |
| pgvector and Azure AI Search | External vector stores | 3.0 |
| S3 and Azure Blob | Files, documents and models | 4.1 |
| SharePoint, OneDrive, Git, web | Document sources | 1.0 |
| Webhooks | From storage events, GitHub, GitLab and phone providers | 4.5 |
| Key Vault and HashiCorp Vault | Secrets | 1.1 |
| SIEM | Syslog, HTTP and Splunk | 1.1 |
| OpenTelemetry and Prometheus | Monitoring | 1.0 |
| Verified on real Azure services | Blob Storage, AI Search, Document Intelligence, Content Safety, Key Vault, Entra ID | 4.1 |

## 15. Adoption resources

| Resource | What it is |
|---|---|
| Executive briefing | A 9-minute film for CEOs and CTOs on the AI-run company, with an interactive page |
| Walkthrough videos | Nine videos, 3 to 7 minutes each, on the official YouTube channel and the docs site |
| Quickstart | From install to a working app in ten minutes |
| Adoption playbook | One workflow in 30 days, live with people deciding exceptions by day 60, the next department by day 90 |
| Industry guides | E-commerce, healthcare and insurance |
| Security and governance pack | The questions security teams ask, with answers and evidence, and an OWASP Top 10 for LLM apps mapping |
| Use-case form and Discussions | Tell us your workflow; the best fits become pilots |
| Project status page | What is tested for real, against fakes, or on emulated hardware |

## 16. Previews, limits and what isn't offered

**Previews** (built and tested here, not yet production-proven):
- The agent mesh, including A2A and agent identity.
- Routing by speed, cost and request size, and moving vectors between memory and disk (tested on emulated hardware).
- Confidential apps (an emulated attestation platform and a fake key broker).
- GPU and vLLM serving (emulated GPUs only).
- Data-plane drivers and CXL memory tiering (emulated hardware; the BlueField DPU driver isn't built).

**Tested against stand-ins, not yet the real service** (from the public status page):
- Hosted models from OpenAI, Anthropic, Google Gemini and AWS Bedrock (recorded responses). Azure OpenAI is tested live, including the realtime model for voice and video.
- Speech to text (recorded responses).
- Kafka and Azure Event Hubs (an in-process Kafka).
- The S3, SharePoint and OneDrive connectors, and app files on Amazon S3 (MinIO). The Azure Blob connector and files are tested live.
- Entra ID Conditional Access for step-up sign-in (signed test tokens). The rest of Entra sign-in is tested live.
- Commercial SIEMs and token-introspection providers (generic protocol tests).
- The general azd templates compile but weren't deployed. Prime Health's template was deployed to Azure and checked live.

**Other known limits:**
- No outside company runs it in production yet.
- Hardware benchmarks on a standard VM and GPU servers aren't published yet.
- SharePoint updates wait for the schedule; other sources update within seconds.
- App code isn't sandboxed.
- Handwriting needs Azure Document Intelligence.

**Not offered** (from the 75-feature list): computer and OS control by agents, sandboxed code execution, scale-to-zero for local models, splitting inference between edge and cloud, sharing a GPU between models, payments between agents, zero-knowledge proofs of inference, latent-space reasoning, and model distillation.
