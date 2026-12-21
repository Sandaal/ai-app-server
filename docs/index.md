---
title: AI App Server — ship AI apps, not infrastructure
hide:
  - navigation
  - toc
---

<div class="hero" markdown>

<p class="hero-eyebrow">Free to use · v4.5 · Windows, macOS, Linux, Docker, Kubernetes</p>

# Ship AI apps, <br>not infrastructure.

<p class="hero-lead">AI App Server runs chat over your documents, extraction, agents and approval workflows from <strong>one small config file</strong>. The web service, vector search, memory, job queue, model gateway, guardrails and audit log are already inside. One download, about 20 MB.</p>

[Get started in 10 minutes](get-started/quickstart.md){ .md-button .md-button--primary }
[Download v4.5](download.md){ .md-button }
[See it on GitHub](https://github.com/Sandaal/ai-app-server){ .md-button }

</div>

<div class="hero-code" markdown>

```bash
aiapp new knowledge-chat hr-bot --provider openai   # a complete app, ready to run
cd hr-bot && aiapp source add ./policies/            # your documents
aiapp deploy                                         # live at /apps/hr-bot/: chat with citations
```

</div>

<figure class="demo" markdown>
![From aiapp new to a chat that answers from your documents with sources, in three commands](assets/demo.gif)
<figcaption>A real run: a local model on CPU via Ollama, with waits shortened. <a href="videos/">Watch the nine walkthrough videos</a> (3 to 7 minutes each), or the <a href="executive/">executive briefing</a> on the AI-run company. All of them are on our <a href="https://www.youtube.com/channel/UCP6IFZgucQqyAQYKiLsoYOQ">YouTube channel</a>.</figcaption>
</figure>

## New in v4.5: agents that learn, remember and show their work

Two more things in v4.5. **Promises that can't be forgotten**: a referral, a refund or a call back gets an owner, a deadline and the proof that closes it, is chased when nobody moves it, and survives restarts ([Loops](build/loops.md)). And **[Nine Oaks](https://github.com/Sandaal/ai-app-server/tree/main/apps/nine-oaks)**, a complete example for a family practice with seven offices: an AI front desk by message, text or call whose bookings code checks, a fax inbox, claims in X12, a workspace for every role, and a simulated week against a plain agent with the results published.

Most AI apps answer the same way on day one hundred as on day one. In v4.5, apps get better at your work, and people approve new skills and prompts before they run.

<div class="grid cards" markdown>

-   :material-school: **Learn skills from solved work**

    ---

    A task the model solved once becomes a tested routine that runs without a model, after a person approves it. A model picks the right skill for a free-text request, or none. [Learned skills](build/skills.md)

-   :material-brain: **Remember each person**

    ---

    Memory found by meaning, and conversations summarized into lasting facts that people can see and delete. [Memory](build/memory.md)

-   :material-tune-variant: **Propose better prompts**

    ---

    When live quality drops, a tuning run writes a better prompt and checks it on cases kept apart; it can answer real requests before anyone approves. [Prompt tuning](build/tuning.md)

-   :material-certificate-outline: **Show proof**

    ---

    Claims checked against their sources; signed records on streamed answers; C2PA in PDF and Office files; watermarks in photos. [Content provenance](operate/provenance.md)

</div>

Also new: [live voice](build/voice.md) and video, [generated pages](build/pages.md) people change together, approved metrics and charts, [safe rollouts](operate/rollouts.md), autoscaling workers, data that stays home with cloud bursting, fleets of sites, and a key per customer organization. See the [changelog](https://github.com/Sandaal/ai-app-server/blob/main/CHANGELOG.md).

<video controls preload="none" width="100%" poster="assets/videos/9-agents-that-learn-thumbnail.png">
  <source src="assets/videos/9-agents-that-learn.mp4" type="video/mp4">
  <track kind="captions" src="assets/videos/9-agents-that-learn.vtt" srclang="en" label="English">
</video>

## Also new in v4.3: manage it in a browser

![Admin: your server and apps on the left, their features with their state in the middle, actions on the right](assets/console/server.png)

The server now opens with a home page that shows your apps and everything you have installed. From there, [Admin](operate/console.md) manages what you change most: guardrails, models, API keys, budgets, secrets, backups and more. A change to an app starts a new version without downtime, and one click undoes it.

**Costs, per person and team:** [usage reports](operate/usage.md) show what AI costs by person, team, model or app, and budgets keep it in check. **[Reasoning effort](install/models.md#reasoning-effort)** sets how much a model thinks, for a model or a single call.

<video controls preload="none" width="100%" poster="assets/videos/8-admin-thumbnail.png">
  <source src="assets/videos/8-admin.mp4" type="video/mp4">
  <track kind="captions" src="assets/videos/8-admin.vtt" srclang="en" label="English">
</video>

## Also new in v4: audit-ready AI, from the first deploy

Sooner or later every AI system meets an auditor, a regulator or a customer's risk team, asking the same questions: *which AI systems do you run, who owns them, what could they harm, who can stop them, and can you prove it?* AI App Server now keeps those answers as you build, and **helps you meet ISO/IEC 42001**.

<div class="grid cards" markdown>

-   :material-file-document-check: **Describe and enforce**

    ---

    Each app states its owner, purpose, risk and the people it affects. Undescribed apps, overdue reviews and unapproved high-risk assessments don't deploy.

-   :material-account-voice: **Listen**

    ---

    People affected report problems at `/_concerns`, even while an app is frozen. Every concern is recorded, routed and resolved with a note.

-   :material-chart-bell-curve-cumulative: **Keep watching**

    ---

    A sample of live answers is graded against the app's own criteria, with an alert to your SIEM when quality drops.

-   :material-certificate: **Prove it**

    ---

    `aiapp evidence` collects a period's register, deploys, evaluations and audit records into one **signed bundle**. Change one record and verification names the file.

</div>

<video controls preload="none" width="100%" poster="assets/videos/7-ai-governance-thumbnail.png">
  <source src="assets/videos/7-ai-governance.mp4" type="video/mp4">
  <track kind="captions" src="assets/videos/7-ai-governance.vtt" srclang="en" label="English">
</video>

[ISO/IEC 42001 coverage map](adopt/iso-42001.md){ .md-button .md-button--primary }
[AIMS starter kit](https://github.com/Sandaal/ai-app-server/tree/main/aims){ .md-button }
[Supplier assurance](adopt/supplier-assurance.md){ .md-button }

<sub>ISO/IEC 42001 certifies organizations, not software. The coverage map is our own and is reviewed with you during onboarding.</sub>

## The problem: an AI demo takes a day, the production app takes months

The model call is the easy part. Before an AI app can serve real users, someone has to build and run everything around it:

<div class="grid cards pain" markdown>

-   :material-database-cog: **A vector database**, plus the chunking, embedding and re-indexing pipeline that feeds it
-   :material-message-text-clock: **Conversation memory** and a cache, usually Redis
-   :material-tray-full: **A job queue** for long documents and agent runs, often with Kafka
-   :material-swap-horizontal: **A model gateway** for retries, fallbacks, budgets and cost tracking across providers
-   :material-shield-alert: **Guardrails** for personal data, prompt injection and unsupported answers
-   :material-account-key: **Sign-in, roles, audit and secrets** before security will approve it
-   :material-rocket-launch: **Deploys, rollback, monitoring and backups** for every app
-   :material-puzzle: **Glue code** to hold it all together, rewritten for every new app

</div>

That is eight systems to choose, secure, pay for and keep running, before the first user asks a question.

## The answer: one server that already has all of it

<div class="compare" markdown>

| You need | The usual way | With AI App Server |
|---|---|---|
| Search over documents | Vector DB + ingestion pipeline | **Built in:** hybrid vector and keyword search over PDF, Office and web documents, plus connectors |
| Memory and cache | Redis | **Built in,** and Redis clients still work |
| Jobs and events | Celery, Kafka | **Built in,** with retries, dead letters and Kafka bridges |
| Many model providers | An AI gateway | **Built in:** OpenAI, Azure, Anthropic, Gemini, Bedrock, local models |
| Safety | Custom filters | **Built in:** PII redaction, injection checks, citation checks |
| Security sign-off | Weeks of work | **Built in:** Entra ID / OIDC, roles, encrypted storage, audit export |
| Shipping changes | CI scripts per app | `aiapp deploy`, with versions and one-command rollback |

</div>

You write only what makes your app different: a few settings, and Python or JavaScript handlers when you need them.

## What it replaces on Azure, AWS and Google Cloud

On a cloud, an AI app is usually built from one managed service per job: hosting, a model gateway, search, a cache, queues, agents, guardrails, secrets, logging, evaluations and more. **AI App Server does those jobs itself, in one server.** That's the main reason to use it: fewer services to choose, wire together, secure, monitor and pay for, and the same app on any cloud or your own hardware.

**About 20 managed services on each cloud** (21 on Azure, 23 on AWS, 22 on Google Cloud, as named below) are replaced, or needed much less. Few apps use all of them, but most AI apps use several.

**Measured:** we built the same agent-run company twice, on one Azure VM. The usual stack needed **14 services**; AI App Server is **1**. It used **an eighth of the memory**, **60% less CPU per order** and **762 lines of code instead of 1,153**, with no safety code to write, and it stopped **every attack** where the usual stack stopped none. ([Agent mesh benchmark](build/mesh-benchmark.md))

**Replaces** means you no longer need that service for your AI apps. **Reduces** means you still need part of it, as the row says.

<div class="compare" markdown>

| AI App Server feature (built in) | Replaces or reduces | Azure | AWS | Google Cloud |
|---|---|---|---|---|
| **App hosting:** deploy, versions, rollback, safe rollouts, autoscaling | **Reduces.** You still run one VM or container for the server; every app on it needs no hosting service of its own | App Service, Container Apps | App Runner, Lambda | Cloud Run |
| **Model gateway:** any provider, routing, fallbacks, caching, budgets | **Replaces** | API Management (AI gateway) | API Gateway + your own code in front of Bedrock | Apigee |
| **Document search:** hybrid search, re-ranking, knowledge graph, connectors | **Replaces.** Azure AI Search or pgvector can still be the store if you prefer | Azure AI Search | Bedrock Knowledge Bases + OpenSearch Serverless | Vertex AI Search, RAG Engine |
| **OCR** for scans and images, Tesseract built in | **Replaces** for printed text. Handwriting still needs Document Intelligence | Document Intelligence | Textract | Document AI |
| **Key-value store, cache and memory,** Redis clients still work | **Replaces** | Azure Managed Redis | ElastiCache, AgentCore Memory | Memorystore, Agent Engine Memory Bank |
| **Jobs, queues and schedules,** with retries and dead letters | **Replaces** | Service Bus + Functions | SQS + Lambda + EventBridge Scheduler | Cloud Tasks + Cloud Scheduler |
| **Event topics,** with Kafka bridges | **Replaces** inside your AI apps; bridges connect to the Kafka or Event Hubs you already run | Event Grid, Event Hubs | EventBridge, Kinesis, MSK | Pub/Sub |
| **Agents:** tools, MCP, approvals, durable workflows | **Replaces** | Foundry Agent Service + Durable Functions or Logic Apps | Bedrock AgentCore + Step Functions | Vertex AI Agent Engine + Workflows |
| **Agent mesh:** directory, authority limits, kill switch, A2A | **Replaces** the services and the policy code you'd write yourself (preview) | Foundry Agent Service + your own policy code | AgentCore + your own policy code | Agent Engine + your own policy code |
| **Guardrails:** prompt injection, personal data, citations, toxicity | **Replaces.** Azure AI Content Safety can still be added as one more check | AI Content Safety (Prompt Shields) + AI Language PII | Bedrock Guardrails | Model Armor + Sensitive Data Protection |
| **API keys:** roles, rate limits, budgets per key | **Replaces** | API Management | API Gateway usage plans | Apigee |
| **Secrets,** encrypted | **Replaces,** or reads from the vault you already have | Key Vault | Secrets Manager | Secret Manager |
| **Audit log:** encrypted, tamper-evident | **Replaces** the AI audit store. Records can still go to your SIEM | Azure Monitor (Log Analytics) | CloudWatch Logs | Cloud Logging |
| **Observability and cost:** traces, metrics, cost by person and team, Admin | **Reduces.** Everything for the AI apps is built in; send it to your monitoring to see it beside your other systems | Application Insights | CloudWatch, X-Ray, AgentCore Observability | Cloud Trace, Cloud Monitoring |
| **Tests and evaluations,** live quality monitoring | **Replaces** | Foundry evaluations | Bedrock evaluations | Gen AI evaluation service |
| **AI governance:** system register, impact assessments, concerns, signed evidence | **Reduces.** Covers your AI systems; your organization-wide compliance tool stays | Purview Compliance Manager | Audit Manager | Audit Manager, Security Command Center AI Protection |
| **Backup and restore** of the whole server | **Replaces** for the server's data; you keep the copies where you choose | Azure Backup | AWS Backup | Backup and DR |

</div>

**What you keep from your cloud:** compute (a VM, Kubernetes or Container Apps), your models (Azure OpenAI and Foundry, Bedrock, Vertex AI Gemini, or local models), your identity provider (Entra ID or any OIDC provider), and managed stores if you prefer them: apps can keep data in Redis, PostgreSQL with pgvector, Azure AI Search, S3 or Azure Blob with no code changes.

**The trade-off:** managed services come with the provider's scaling, uptime guarantees and certifications. With AI App Server you run the server yourself: upgrades, capacity and backups are yours. In return you get fewer services to secure and pay for, the same app on any cloud or your own hardware, and data that stays where you put it.

**Not measured yet:** a monthly cloud bill for the same app both ways. The benchmark measures services, memory, CPU and code, not price.

<sub>The table compares what each piece does, not every feature of each service. Cloud service names are as of December 2026.</sub>

[Every feature, by category](https://github.com/Sandaal/ai-app-server/blob/main/Features.md){ .md-button }

## From folder to live app in three steps

<div class="grid cards steps" markdown>

-   <span class="step">1</span> **Pick a blueprint**

    ---

    `aiapp new knowledge-chat hr-bot` creates a complete, working app: settings, page and tests.

-   <span class="step">2</span> **Add your documents and model**

    ---

    Point it at a folder, SharePoint, Git or a website. Choose any model provider, or a local model.

-   <span class="step">3</span> **Deploy**

    ---

    `aiapp deploy`. Your app is live with a web page, an API and its own quotas, and can be published to AI agents over MCP.

</div>

## Ten ready-made apps for the most common AI use cases

Start from a blueprint that already works, and change only what you need.

<div class="grid cards blueprints" markdown>

-   :material-book-open-variant: **Knowledge chat**

    Answers from your documents, with citations

-   :material-face-agent: **Customer support**

    Calls your tools, asks a person before refunds

-   :material-file-document-check: **Document extraction**

    Invoices and forms to JSON, with page evidence

-   :material-text-box-search: **Summarization**

    Long documents to key points

-   :material-tag-multiple: **Classification**

    Route tickets and emails to your labels

-   :material-microphone-message: **Meeting notes**

    Recordings to decisions and owners

-   :material-pencil-box-multiple: **Content review**

    Drafts with human review and revisions

-   :material-chart-box: **Data insights**

    Questions over SQL and CSV, queries shown

-   :material-code-braces: **Code assistant**

    Answers about a codebase, citing files and lines

-   :material-robot: **Workflow agent**

    Tools and MCP servers, with approvals

</div>

[Explore the blueprints](build/blueprints.md){ .md-button }

## Built for production from day one

<div class="grid cards" markdown>

-   :material-lock: **Secure by default**

    ---

    Everything on disk is encrypted. API keys with roles, Entra ID and any OIDC sign-in, per-tenant isolation, and an audit log you can stream to your SIEM.

-   :material-shield-check: **Safe answers**

    ---

    Redact personal data before it reaches a model, block prompt injection and banned topics, and withhold answers the documents don't support.

-   :material-cash-lock: **Costs under control**

    ---

    See what AI costs by person, team, model and app, with [budgets](operate/usage.md) for each. Route each request to the cheapest model that meets its latency target, and fall back across providers.

-   :material-chart-timeline-variant: **Observable**

    ---

    Traces of every request, model call and tool, plus Prometheus and OpenTelemetry metrics.

-   :material-view-dashboard-outline: **Managed in a browser**

    ---

    [Admin](operate/console.md) lists your server and apps. Change guardrails, models, keys, budgets, secrets and backups there, run evaluations, and make signed evidence for auditors.

-   :material-backup-restore: **Safe to change**

    ---

    Every deploy is a version. Zero-downtime deploys, instant rollback, evaluations before you ship, and encrypted backups.

-   :material-account-group: **Isolated apps**

    ---

    One misbehaving app can't exhaust another's memory, disk, model budget or workers. It runs in separate worker processes under its own quotas.

</div>

## Runs where your data is

<div class="grid cards four" markdown>

-   :material-laptop: **Your laptop**

    ---

    Windows, macOS and Linux. Starts in seconds. VS Code extension included.

-   :material-server: **Your servers**

    ---

    Docker, Kubernetes (Helm), Azure (`azd up`), or a plain Linux service. Fully offline installs for air-gapped networks.

-   :material-chip: **Your models**

    ---

    Hosted providers, or local models through llama.cpp and Ollama, so data never leaves the building. vLLM on GPUs is in preview.

-   :material-server-network: **Your scale**

    ---

    Grow from one server to a cluster where every node serves and data is replicated across nodes.

</div>

## Numbers, not adjectives

<div class="stats" markdown>

<div class="stat" markdown><span class="stat-value">10</span><span class="stat-label">blueprints, each tested end to end with a real local model</span></div>
<div class="stat" markdown><span class="stat-value">~40 MB</span><span class="stat-label">memory for an idle server</span></div>
<div class="stat" markdown><span class="stat-value">94 req/s</span><span class="stat-label">streamed chat answers on 8 CPUs, with zero errors</span></div>
<div class="stat" markdown><span class="stat-value">0</span><span class="stat-label">acknowledged writes lost when a cluster's leader was killed mid-load</span></div>

</div>

<p class="stats-note">The load test uses a stand-in model with fixed latency, so it measures the server itself: see <a href="operate/sizing/">Performance and sizing</a>. <a href="status/">Project status</a> lists what has been verified on which hardware.</p>

## Who it's for

<div class="grid cards" markdown>

-   :material-application-brackets: **App developers**

    ---

    Get from idea to a working AI app in an afternoon, without assembling a stack first. Python or JavaScript, and your own frameworks if you like.

    [Your first app →](build/first-app.md)

-   :material-domain: **Platform and IT teams**

    ---

    Offer AI apps to the whole organization on one governed platform, with sign-in, audit, quotas and budgets, on your own servers.

    [Operate the server →](operate/index.md)

-   :material-office-building-cog: **Regulated and offline environments**

    ---

    Keep data on-premises with local models and encrypted storage. Confidential computing support is in preview.

    [Security checklist →](operate/security.md)

</div>

## Free, open about its testing, and growing

AI App Server is free to download and use. Its SDKs, example apps and deployment templates are open source under the Apache 2.0 license. The single-server platform is tested on real systems. The newest features, for GPUs, DPUs, CXL memory and confidential VMs, are **in preview**: they are built, but so far tested only on emulated hardware. We say exactly what has been tested on which hardware, and we're looking for partners with that hardware.

[Project status and help wanted](status.md){ .md-button .md-button--primary }
[Offer hardware access](https://github.com/Sandaal/ai-app-server/issues/new?template=hardware-offer.yml){ .md-button }

<div class="cta" markdown>

## Your first AI app is ten minutes away

[Start the quickstart](get-started/quickstart.md){ .md-button .md-button--primary }
[Browse example apps](build/examples.md){ .md-button }

</div>
