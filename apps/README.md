# Example apps

Complete apps you can deploy as they are, then change and redeploy to your own server. Each folder has a README on how to run it, extend it and redeploy it.

## Use cases

| App | What it does | Blueprint |
|---|---|---|
| [hr-policy-chat](hr-policy-chat/) | answers employees' questions from HR documents, with citations | `knowledge-chat` |
| [customer-support](customer-support/) | support chat with order lookup tools, refund approvals and handoff to a person | `customer-support` |
| [invoice-extraction](invoice-extraction/) | fields from invoices (PDF, scans, photos) as JSON with page evidence | `document-extraction` |
| [document-summary](document-summary/) | summaries and key points of long documents | `summarization` |
| [ticket-triage](ticket-triage/) | sorts support tickets into your labels | `classification` |
| [meeting-notes](meeting-notes/) | recordings or transcripts to decisions and action items | `meeting-notes` |
| [content-studio](content-studio/) | brief to draft, with human review and revisions | `content` |
| [sales-insights](sales-insights/) | questions about your data, answered with SQL you can see | `insights` |
| [code-assistant](code-assistant/) | questions about a codebase, with file and line citations | `code-assistant` |
| [ops-agent](ops-agent/) | an agent that uses your tools, with approval for risky ones | `workflow-agent` |

## Showcase: a company run by agents

| App | What it does |
|---|---|
| [prime-health](prime-health/) | Prime Health, a fictional medical-supply company and health plan run by nine agents on the agent mesh: five scenarios (an order, a recall, a shortage, billing fraud, a goal), the attacks the server stops, A2A, and a demo page. Needs v4.0.0 or later |

## Showcase: a family practice on one platform

| App | What it does |
|---|---|
| [nine-oaks](nine-oaks/) | Nine Oaks, a fictional family practice with seven offices: one patient's path from a first message to a paid claim, in a workspace for each role. An AI front desk whose bookings code checks, promises that close only on proof, and a test connection to OpenEMR. Needs v4.5.0 (not released yet) |

## How to add…

| Example | Shows |
|---|---|
| [custom-routes](examples/custom-routes/) | your own routes in Python: JSON, a model call, streaming with memory |
| [tools-agent](examples/tools-agent/) | the model calling your functions |
| [approval-workflow](examples/approval-workflow/) | a durable workflow where a manager approves large refunds |
| [guardrail-plugin](examples/guardrail-plugin/) | your own safety rule next to the built-in guardrails |
| [scheduled-report](examples/scheduled-report/) | a nightly job, events and a subscriber |
| [connectors](examples/connectors/) | SharePoint, Git, websites, databases, S3, Azure Blob |
| [own-web-page](examples/own-web-page/) | your own page with the chat component and your own route |
| [customized-blueprint](examples/customized-blueprint/) | a blueprint's code copied into the app and changed |

### New in 4.4

These need AI App Server 4.4.0 or later.

| Example | Shows |
|---|---|
| [live-voice](examples/live-voice/) | people talk with a clinic's front desk in the browser: guardrails on what is said, interruptions, a Python tool |
| [live-video](examples/live-video/) | a camera or screen watched for a person without a hard hat, with questions about what it shows |
| [keep-data-home](examples/keep-data-home/) | calls with names, addresses or other personal data stay on your machines; the rest may burst to a hosted model |
| [tone-per-person](examples/tone-per-person/) | a bank assistant that writes the bank's way to everyone, and in the tone each person chooses: brief, step by step or plain words |
| [helpdesk-tiers](examples/helpdesk-tiers/) | easy questions to a free local model, the rest to a hosted one; which are easy is learned from the local model's own answers |
| [live-knowledge](examples/live-knowledge/) | a help center whose answers follow edits within seconds: a PostgreSQL trigger and MinIO webhooks tell the server what changed |
| [adapter-from-bucket](examples/adapter-from-bucket/) | your fine-tuned model, loaded from your own bucket |
| [fleet-handbook](examples/fleet-handbook/) | one app, sent to every store |
| [plan-together](examples/plan-together/) | people plan a budget together on a page the model made |
| [reasoning-agent](examples/reasoning-agent/) | an agent that thinks before it uses tools, through the OpenAI Responses API |
| [safe-rollout](examples/safe-rollout/) | a new version rolled out step by step, and rolled back when it does worse |
| [memory-coach](examples/memory-coach/) | a cooking assistant that remembers each person: recall by meaning, and episodes turned into facts |
| [org-vault](examples/org-vault/) | a document vault several companies share: each company's files and search entries apart, under its own key |
| [marked-reports](examples/marked-reports/) | streamed answers, generated pages and PDF reports, each marked as made by AI and checkable by anyone |
| [self-tuning-desk](examples/self-tuning-desk/) | a help desk whose prompt is tuned when live quality drops, tried on live requests, then approved by a person |
| [skill-desk](examples/skill-desk/) | an order desk that learns skills from solved work, with branches, and chooses one for free-text requests |

These need AI App Server 4.5.0, which is not released yet.

| Example | Shows |
|---|---|
| [nothing-dropped](examples/nothing-dropped/) | a clinic's referrals as promises: each has an owner and a deadline, is chased when nobody moves it, and closes only on proof |

## The usual loop

```bash
cp -r apps/customer-support ~/my-support      # start from the closest example
cd ~/my-support
aiapp dev                                     # change files; every save redeploys
aiapp test                                    # tests with scripted models (no cost)
aiapp deploy                                  # to your server; aiapp rollback goes back
```

These apps use OpenAI (`aiapp secret set OPENAI_API_KEY`). To use Azure OpenAI, Anthropic, Gemini, Bedrock or a local Ollama, change `models:` in `ai-app.yaml`: see [Model providers](https://sandaal.github.io/ai-app-server/install/models/).

How the built-in blueprints work inside: their Python source is in [`sdk/python/aiapp/blueprints/`](../sdk/python/aiapp/blueprints/). To change one beyond its settings, copy its logic into your own handlers.
