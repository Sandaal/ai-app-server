<div align="center">

# AI App Server

### Ship AI apps, not infrastructure.

Chat over your documents, document extraction, agents and approval workflows, from **one small config file**.<br>
Vector search, memory, jobs, a model gateway, guardrails, sign-in and audit are already inside.

[![Release](https://img.shields.io/github/v/release/Sandaal/ai-app-server?label=release&color=7c4dff)](https://github.com/Sandaal/ai-app-server/releases/latest)
[![Docs](https://img.shields.io/badge/docs-sandaal.github.io-3f51b5)](https://sandaal.github.io/ai-app-server/)
[![Platforms](https://img.shields.io/badge/runs%20on-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Docker%20%7C%20Kubernetes-00b8d4)](https://sandaal.github.io/ai-app-server/install/)
[![SDK license](https://img.shields.io/badge/SDKs%20%26%20examples-Apache%202.0-green)](LICENSE)

**[Documentation](https://sandaal.github.io/ai-app-server/)** · **[Quickstart](https://sandaal.github.io/ai-app-server/get-started/quickstart/)** · **[Download](https://github.com/Sandaal/ai-app-server/releases/latest)** · **[Every feature](Features.md)** · **[Project status](https://sandaal.github.io/ai-app-server/status/)**

</div>

---

<p align="center"><img src="docs/assets/demo.gif" alt="From aiapp new to a chat that answers from your documents with sources, in three commands" width="820"></p>
<p align="center"><sub>A real run: a local model on CPU via Ollama, with waits shortened. · <a href="https://sandaal.github.io/ai-app-server/videos/">Nine walkthrough videos</a> (3 to 7 minutes each) · <a href="https://sandaal.github.io/ai-app-server/executive/">Executive briefing</a> (9 minutes) · <a href="https://www.youtube.com/channel/UCP6IFZgucQqyAQYKiLsoYOQ">YouTube channel</a></sub></p>

```bash
aiapp new knowledge-chat hr-bot --provider openai   # a complete app, ready to run
cd hr-bot && aiapp source add ./policies/            # your documents
aiapp deploy                                         # live: chat with citations at /apps/hr-bot/
```

## New in v4.5: agents that learn, remember and show their work

Two more things in v4.5. **Promises that can't be forgotten**: a referral, a refund or a call back gets an owner, a deadline and the proof that closes it, is chased when nobody moves it, and survives restarts ([Loops](https://sandaal.github.io/ai-app-server/build/loops/)). And **[Nine Oaks](https://github.com/Sandaal/ai-app-server/tree/main/apps/nine-oaks)**, a complete example for a family practice with seven offices: an AI front desk by message, text or call whose bookings code checks, a fax inbox, claims in X12, a workspace for every role, and a simulated week against a plain agent with the results published.

Most AI apps answer the same way on day one hundred as on day one. In v4.5, apps get better at your work, and people approve new skills and prompts before they run:
- **Learn skills from solved work:** a task the model solved once becomes a tested routine that runs without a model, once a person approves it. A model picks the right skill for a free-text request, or none.
- **Remember each person:** memory found by meaning, and conversations summarized into lasting facts people can see and delete.
- **Propose better prompts:** when live quality drops, a tuning run writes a better prompt, checks it on cases kept apart, and can try it on real requests before anyone approves.
- **Show proof:** claims checked against their sources; signed records on streamed answers; C2PA in PDF and Office files; watermarks in photos.
- **Also new:** live voice and video, generated pages people change together, approved metrics and charts, safe rollouts, autoscaling workers, data that stays home with cloud bursting, fleets of sites, and a key per customer organization.

**[Watch the walkthrough: agents that learn](https://sandaal.github.io/ai-app-server/videos/#9-agents-that-learn)**

## Also new in v4.3: manage it in a browser

<img src="docs/assets/console/server.png" alt="Admin: your server and apps on the left, their features with their state in the middle, actions on the right" width="820">

The server now opens with a home page that shows your apps and everything you have installed. From there, **[Admin](https://sandaal.github.io/ai-app-server/operate/console/)** manages what you change most: guardrails, models, API keys, budgets, secrets, backups and more. A change to an app starts a new version without downtime, and one click undoes it.

**Costs, per person and team:** [usage reports](https://sandaal.github.io/ai-app-server/operate/usage/) show what AI costs by person, team, model or app, and budgets keep it in check. **Reasoning effort** sets how much a model thinks, for a model or a single call.

**[Watch the 5-minute walkthrough](https://sandaal.github.io/ai-app-server/videos/#8-admin)**

## Also new in v4: audit-ready AI

<a href="https://sandaal.github.io/ai-app-server/videos/#7-ai-governance-423"><img src="docs/assets/videos/7-ai-governance-thumbnail.png" alt="AI governance walkthrough: audit-ready AI from the first deploy" width="460" align="right"></a>

Every AI system eventually meets an auditor, a regulator or a customer's risk team. AI App Server now keeps the answers as you build, and **helps you meet ISO/IEC 42001**:
- **Describe and enforce:** each app states its owner, purpose, risk and the people it affects; undescribed or unapproved high-risk systems don't deploy.
- **Listen:** people report problems at `/_concerns`; every concern is recorded and resolved with a note.
- **Keep watching:** live answers are graded against the app's criteria, with alerts when quality drops.
- **Prove it:** `aiapp evidence` writes one **signed** bundle for any period; change a record and verification names the file.

**[Watch the 4-minute walkthrough](https://sandaal.github.io/ai-app-server/videos/#7-ai-governance-423)** · [Coverage map](https://sandaal.github.io/ai-app-server/adopt/iso-42001/) · [AIMS starter kit](aims/) · [Supplier assurance](https://sandaal.github.io/ai-app-server/adopt/supplier-assurance/)

<sub>ISO/IEC 42001 certifies organizations, not software. The coverage map is our own and is reviewed with you during onboarding.</sub>
<br clear="right">

## The AI-run company

<a href="https://sandaal.github.io/ai-app-server/executive/"><img src="docs/assets/videos/executive-briefing-thumbnail.png" alt="Executive briefing: the AI-run company is closer than you think" width="560" align="right"></a>

Nobody can say exactly how AI will reshape the way companies work. One shape is emerging: **departments run by AI agents**, working with each other and with partners' agents, while **people decide the exceptions**.

**[Prime Health](apps/prime-health)** is that company, with nine department agents. It runs on AI App Server's **agent mesh**, with the controls enforced on every call between agents:
- permissions on both sides of each call;
- authority limits;
- untrusted-input tracking;
- a kill switch;
- mission control;
- A2A for partners' agents.

Measured against the same company on the usual stack, on one Azure VM:
- **1 service instead of 14**;
- **762 lines instead of 1,153**, with no safety code to write;
- **an eighth of the memory**;
- **1.4 to 3.5 times the orders per second** at equal durability;
- **every attack stopped**, where the stack out of the box stopped none.

**[Watch the executive briefing](https://sandaal.github.io/ai-app-server/executive/)** (9 minutes, for CEOs and CTOs) · [Read the benchmark](https://sandaal.github.io/ai-app-server/build/mesh-benchmark/) · [Deploy Prime Health to your Azure](apps/prime-health#deploy-to-azure)

<sub>The agent mesh is a preview, new in v4.0. Prime Health is a fictional company.</sub>
<br clear="right">

## For businesses

Four steps, each an hour or less, from first look to your own evidence:

| Step | What you'll know |
|---|---|
| 1. **See it:** the [executive briefing](https://sandaal.github.io/ai-app-server/executive/) (9 minutes) | What an organization of agents looks like, and how it stays under your control |
| 2. **Try it:** run [Prime Health](apps/prime-health#run-it) on a laptop, with no API key | Nine agents, five business scenarios, and the attacks the server stops |
| 3. **Deploy it:** [`azd up`](apps/prime-health#deploy-to-azure) to your own Azure subscription | The same sample with Azure OpenAI and Key Vault, in your environment |
| 4. **Verify it:** rerun the [benchmark](bench/mesh) | Whether our numbers hold on your machine |

Then follow the **[adoption playbook](https://sandaal.github.io/ai-app-server/adopt/)**: one workflow in 30 days, live with people deciding the exceptions by day 60, the next department by day 90. There are guides for **[e-commerce](https://sandaal.github.io/ai-app-server/adopt/ecommerce/)**, **[healthcare](https://sandaal.github.io/ai-app-server/adopt/healthcare/)** and **[insurance](https://sandaal.github.io/ai-app-server/adopt/insurance/)**.

Have a workflow in mind? **[Tell us your use case](https://github.com/Sandaal/ai-app-server/issues/new?template=use-case.yml)**: the best fits become pilots and design partnerships.

## Why AI App Server?

An AI demo takes a day. The production app takes months, because the model call is the easy part. Around it you need a vector database and ingestion pipeline, memory and a cache, a job queue, a gateway across model providers, guardrails, sign-in and audit, and deploys, monitoring and backups. That's **eight systems** to choose, secure, pay for and run, for every app.

**AI App Server is all of them in one ~20 MB download.**

| You need | The usual way | With AI App Server |
|---|---|---|
| Search over documents | Vector DB + ingestion pipeline | ✅ Built in: hybrid search, PDF/Office/web documents, SharePoint, Git, S3… |
| Memory and cache | Redis | ✅ Built in, and Redis clients still work |
| Jobs and events | Celery, Kafka | ✅ Built in, with retries, dead letters and Kafka bridges |
| Many model providers | An AI gateway | ✅ OpenAI, Azure OpenAI, Anthropic, Gemini, Bedrock, local models |
| Safety | Custom filters | ✅ PII redaction, prompt-injection and citation checks |
| Security sign-off | Weeks of work | ✅ Entra ID / OIDC, roles, encrypted storage, SIEM-ready audit log |
| Shipping changes | CI scripts per app | ✅ `aiapp deploy`, versions, one-command rollback |

You write only what makes your app different: settings, plus Python or JavaScript handlers when you need them.

**[Every feature, by category](Features.md)**: about 220 features in 17 sections, each with the release that added it, and what's still a preview.

## What it replaces on Azure, AWS and Google Cloud

An AI app built from cloud services uses one service for each job in the table below. With AI App Server, each of these jobs is done by the server, so you run one program on one VM or container instead of wiring the services together.

| AI App Server, built in | Azure | AWS | Google Cloud |
|---|---|---|---|
| **App hosting:** deploy, versions, one-command rollback | App Service, Container Apps | App Runner, Lambda | Cloud Run |
| **Model gateway:** any provider, budgets, retries, fallbacks, caching | API Management (AI gateway) | API Gateway + your own code in front of Bedrock | Apigee |
| **Document search:** hybrid vector and keyword search, ingestion, connectors | Azure AI Search | Bedrock Knowledge Bases + OpenSearch Serverless | Vertex AI Search, RAG Engine |
| **OCR** for scanned PDFs and images (Tesseract built in) | Document Intelligence | Textract | Document AI |
| **Memory and cache,** and Redis clients still work | Azure Managed Redis | ElastiCache, AgentCore Memory | Memorystore, Agent Engine Memory Bank |
| **Jobs and schedules:** queues, retries, dead letters, cron | Service Bus + Functions | SQS + Lambda + EventBridge Scheduler | Cloud Tasks + Cloud Scheduler |
| **Events,** with Kafka bridges | Event Grid, Event Hubs | EventBridge, Kinesis, MSK | Pub/Sub |
| **Agents:** tools, MCP, human approvals, durable workflows | Foundry Agent Service + Durable Functions or Logic Apps | Bedrock AgentCore + Step Functions | Vertex AI Agent Engine + Workflows |
| **Agent teams:** directory, authority limits, kill switch, A2A (preview) | Foundry Agent Service + your own policy code | AgentCore + your own policy code | Agent Engine + your own policy code |
| **Guardrails:** prompt injection, PII redaction, citation checks | AI Content Safety (Prompt Shields) + AI Language PII | Bedrock Guardrails | Model Armor + Sensitive Data Protection |
| **API keys:** roles, rate limits, token budgets per key | API Management | API Gateway usage plans | Apigee |
| **Secrets,** encrypted | Key Vault | Secrets Manager | Secret Manager |
| **Audit log:** encrypted, exported to your SIEM | Azure Monitor (Log Analytics) | CloudWatch Logs | Cloud Logging |
| **Observability:** traces, metrics, cost by person and team, web admin | Application Insights | CloudWatch, X-Ray, AgentCore Observability | Cloud Trace, Cloud Monitoring |
| **Tests and answer-quality evaluations** | Foundry evaluations | Bedrock evaluations | Gen AI evaluation service |
| **AI governance:** system register, impact assessments, concern reporting, signed evidence | Purview Compliance Manager | Audit Manager | Audit Manager, Security Command Center AI Protection |
| **Backup and restore** of the whole server | Azure Backup | AWS Backup | Backup and DR |

**What you keep from your cloud:**
- **Compute:** a VM, Kubernetes (AKS, EKS, GKE) or Container Apps.
- **Models:** Azure OpenAI and Foundry, Bedrock, Vertex AI Gemini, or local models.
- **Your identity provider:** Entra ID, or any OIDC provider. The server accepts its sign-in tokens.
- **Managed stores, if you prefer them:** apps can keep data in Redis, PostgreSQL with pgvector, Azure AI Search, S3 or Azure Blob instead of the server's own storage, with no code changes. The server can also call Document Intelligence, Content Safety and Key Vault.

**The trade-off:**
- Managed services come with the provider's scaling, uptime guarantees and certifications.
- With AI App Server, you run the server: the upgrades, capacity and backups are yours.
- In return, you get:
  - fewer services to secure and pay for;
  - the same app on any cloud or on your own hardware;
  - data that stays where you put it.

<sub>The table compares what each piece does, not every feature of each service. Cloud service names are as of December 2026. Which integrations are tested against the real services is listed on the [project status](https://sandaal.github.io/ai-app-server/status/) page.</sub>

## Ten apps, ready to deploy

| | | |
|---|---|---|
| 📚 **Knowledge chat**: answers from your documents, with citations | 🎧 **Customer support**: calls your tools, asks before refunds | 🧾 **Document extraction**: invoices and forms to JSON |
| 📝 **Summarization**: long documents to key points | 🏷️ **Classification**: route tickets and emails | 🎙️ **Meeting notes**: decisions and action owners |
| ✍️ **Content review**: drafts with human approval | 📊 **Data insights**: questions over SQL and CSV | 💻 **Code assistant**: answers citing files and lines |
| 🤖 **Workflow agent**: tools and MCP, with approvals | | |

Complete, tested source for each one is in [`apps/`](apps/). Copy one, change it, and deploy it.

## Built for production

- 🔒 **Secure by default:** encrypted storage, API keys with roles, Entra ID and OIDC sign-in, tenant isolation, audit export to your SIEM.
- 🏛️ **Helps you meet ISO/IEC 42001:** an AI system register, impact assessments checked on deploy, concern reporting, live quality monitoring and signed evidence bundles for auditors. [Coverage map](https://sandaal.github.io/ai-app-server/adopt/iso-42001/) · [AIMS starter kit](aims/).
- 💰 **Costs under control:** [reports](https://sandaal.github.io/ai-app-server/operate/usage/) and budgets by person, team, customer, app and key, routing to the cheapest model that meets a latency target, fallbacks across providers.
- 🧱 **Isolated apps:** one misbehaving app can't exhaust another's memory, disk, budget or workers.
- 📈 **Observable:** traces of every request, model call and tool, Prometheus and OpenTelemetry metrics.
- 🖥️ **Managed in a browser:** [Admin](https://sandaal.github.io/ai-app-server/operate/console/) lists your server and apps. Change guardrails, models, keys, budgets, secrets and backups there, run evaluations, and make signed evidence for auditors.
- 🏠 **Runs where your data is:** a laptop, your servers, Kubernetes, Azure, or a fully offline network, with local models through llama.cpp and Ollama.
- 🌐 **Scales out:** clusters where every node serves and data is replicated across nodes.

## Install

**Windows** (PowerShell):

```powershell
irm https://github.com/Sandaal/ai-app-server/releases/latest/download/install.ps1 -OutFile install.ps1
powershell -ExecutionPolicy Bypass -File install.ps1
```

**macOS / Linux:**

```bash
curl -fsSLO https://github.com/Sandaal/ai-app-server/releases/latest/download/install.sh
sh install.sh
```

**Docker:**

```bash
docker run -d -p 8080:8080 -v aiapp-data:/data -e OPENAI_API_KEY=sk-... ghcr.io/sandaal/aiapp-server:latest
```

Kubernetes (Helm) and Azure (`azd`) templates are in [`deploy/`](deploy/). The VS Code extension is on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=sandaal.aiapp-vscode), on [Open VSX](https://open-vsx.org/extension/sandaal/aiapp-vscode) and in each [release](https://github.com/Sandaal/ai-app-server/releases/latest).

**Next:** the [10-minute quickstart](https://sandaal.github.io/ai-app-server/get-started/quickstart/).

## Project status and help wanted

**v4.5** is the current release, adding agents that learn skills, remember people and propose better prompts, with people in charge, proof of origin for what they make, and safer operations; most of its new features are tested here but not yet by an outside user. **v4.3** added a home page and Admin, with costs and budgets by person and team; **v4.1** is the first long-term-support line (proposed). The single-server platform, the ten blueprints, local models on CPU and clusters are tested on real systems. The **agent mesh**, new in v4.0, is a preview: tested end to end with real workers and a real model, benchmarked on Azure, and running there as Prime Health. The newest features, for GPUs, BlueField DPUs, CXL memory and SEV-SNP/TDX confidential VMs, are **in preview**: built, but tested only on emulated hardware so far. Azure Blob, AI Search, Document Intelligence, Content Safety, Key Vault and Entra ID sign-in are tested against the real services; most other hosted model providers and services are tested against fakes of their APIs. **[Project status](https://sandaal.github.io/ai-app-server/status/)** lists exactly what was tested how.

🙌 **Have that hardware, or cloud credits?** [Open a hardware offer](https://github.com/Sandaal/ai-app-server/issues/new?template=hardware-offer.yml). Remote access for a few days helps verify a feature for everyone.

## What's in this repository

| Folder | What it holds |
|---|---|
| [`apps/`](apps/) | Complete, tested apps for ten use cases, and examples of every extension point |
| [`sdk/`](sdk/) | Source of the Python SDK (including how each blueprint works) and the JavaScript client and web components |
| [`deploy/`](deploy/) | Helm chart, Azure (`azd`) templates and a systemd unit |
| [`bench/`](bench/) | The agent mesh benchmark: Prime Health on the usual stack, the driver, and the published results |
| [`schema/`](schema/) | JSON Schema for `ai-app.yaml`, for editor checks |
| [`docs/`](docs/) | Source of the [documentation site](https://sandaal.github.io/ai-app-server/) |
| [`Features.md`](Features.md) | Every feature, by category, updated with each release |

The server itself is distributed as binaries and a Docker image, and is free to use. The SDKs, example apps and templates here are licensed under the [Apache License 2.0](LICENSE). Films are on the official [YouTube channel](https://www.youtube.com/channel/UCP6IFZgucQqyAQYKiLsoYOQ). Questions and ideas are welcome in [Discussions](https://github.com/Sandaal/ai-app-server/discussions), and bug reports as [issues](https://github.com/Sandaal/ai-app-server/issues); for security issues see [SECURITY.md](SECURITY.md).
