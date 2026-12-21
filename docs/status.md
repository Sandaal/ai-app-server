# Project status and help wanted

*Updated 2026-12-20 for v4.5.0.*

AI App Server is built and tested by a very small team. Much of it runs on any computer and has been tested for real. Some of it is for hardware and paid services we don't have yet, such as GPU servers, DPUs, CXL memory and confidential VMs. Those parts are built and tested against **emulated hardware or fakes of the services**, and this page says exactly which ones. If you have access to that hardware, [you can help](#how-you-can-help).

## Where the project is

| Phase | Version | What it adds | Status |
|---|---|---|---|
| 0 | v0.5.0 | The single-server runtime: apps from `ai-app.yaml`, Python handlers, embedded storage | Released |
| 1 | v1.0.0 | Ten blueprints, the model gateway, agents and workflows, security, Admin, installers | Released |
| 1.x | v1.1.0 | Production hardening: evaluations, MCP, guardrail providers, sign-in, secrets and vaults | Released |
| 2 | v3.0.0 | JavaScript handlers, local models, Redis and Kafka compatibility, external stores, hardware profiles, context memory, clusters | Released. Hardware benchmarks not yet run |
| 3 | v3.0.0 | Data-plane drivers, routing by latency and cost, vector tiering, confidential apps | **Preview:** tested on emulated hardware only. The DPU driver isn't built yet |
| 4 | v4.0.0 | The agent mesh: department agents calling each other under two-sided permissions, authority limits, untrusted-input tracking, a kill switch, events between agents, mission control and A2A; the Prime Health showcase | **Preview:** built and tested; new in v4.0.0 |
| 4.1 | v4.1.0 | Production gaps closed (data lifecycle, step-up sign-in, field and row policies, object storage, OCR, signed releases and SBOMs, checks against real Azure services); the first long-term-support line | Released (LTS proposed) |
| 4.2 | v4.2.0 | Support for an AI management system (ISO/IEC 42001): AI system descriptions and impact assessments checked on deploy, the register, signed evidence bundles, concern reporting, opt-in content capture, live quality monitoring | Released |
| 4.3 | v4.3.0 | A home page, and Admin to manage the server and its apps in a browser; usage, cost and budgets by person and team; reasoning effort | Released |
| 4.5 | v4.5.0 | Promises that can't be forgotten (loops, with owners, deadlines and proof); a complete family-practice example; agents that learn and remember (skills from solved work, memory by meaning, prompt tuning with live trials); claims checked against sources; provenance marks and picture watermarks; live voice and video; generated pages; approved metrics and charts; safe rollouts, autoscaling workers, data residency with bursting, fleets of sites; a key per customer organization | Released. Most new features are built and tested here, but not yet tried by an outside user |

## What "tested" means here

- **Real:** it ran against the real thing, such as real models, real servers or real operating systems.
- **Fake:** it ran against a stand-in that speaks the same protocol, such as recorded API responses, an in-process Kafka, or a fake key broker. This checks our side of the protocol, but not the service's quirks.
- **Emulated:** the hardware was simulated, from a hardware profile (`AIAPP_HAL_PROFILE`) or an emulated attestation platform. This checks the logic and the fallbacks, but not real hardware.
- **Not yet:** built, but not run end to end.

Every push runs the full test suite with the race detector on Linux. Release tags also run it on macOS and Windows, plus the browser tests.

## Tested for real

| Area | How it was tested |
|---|---|
| All ten blueprints, from `aiapp new` to a correct answer | Real local models (Ollama `llama3.2:3b`, `nomic-embed-text`) on an 8-core desktop |
| Linux, macOS and Windows builds; Docker; Kubernetes (Helm) | CI, plus container and Helm restart tests that keep the data |
| AI governance (v4.2): `ai_system` and governance, impact assessments, the register, signed evidence bundles and their verification, concerns, content capture, live quality monitoring and its alerts | End to end with a real server and Python apps (48 checks), with an OpenAI-compatible stand-in for the model and the judge; Prime Health's nine agents deploy with their descriptions and assessments |
| Live checks on Azure OpenAI (v4.5) | With `gpt-5.4-mini`, `text-embedding-3-small` and the realtime model: the Responses API with tools and effort; memory recalled by meaning and summarized into facts; a model choosing skills for free-text requests; live voice; prompt tuning started by a quality alert, with a live trial; provenance on streamed answers, pages and PDFs, read by an outside C2PA tool |
| Everything else new in v4.5 | End-to-end tests with real servers and Python and JavaScript apps, with stand-ins for models where the run must repeat. Picture watermarks were measured on four public-domain photos and eight charts and screenshots |
| The home page and Admin (v4.3) | In a browser, with real apps on Linux: changing and undoing app settings, keys, secrets, server settings and a restart. The hosted Admin with a real OIDC provider (Dex). Turning on Presidio, Azure Content Safety or OCR from a form isn't tested end to end |
| Restarts, backup and restore, version rollback | End-to-end tests on a server running all ten apps |
| App isolation (memory, disk, files, budgets, request floods) | A misbehaving app next to a well-behaved one, on Linux |
| Python and JavaScript (Node.js) handlers | Conformance suite for both runtimes |
| Local models on CPU (llama.cpp) and context memory | Real models on CPU; time-to-first-token gains measured |
| Redis clients (RESP3) | `redis-cli`, redis-py and node-redis |
| External stores: Redis, PostgreSQL with pgvector | Real servers in containers |
| Secrets from HashiCorp Vault | Real Vault dev server |
| MCP server and client | A client built on the official MCP Go SDK, with real workers and a local model |
| Clusters: three nodes, replication, failover | Three containers on one machine; a node-loss test with about 2,600 writes, none lost |
| Web pages and components | Browser tests (Playwright) |
| The agent mesh (v4.0.0) | End-to-end tests with real workers: permissions, limits and approvals, untrusted input, the kill switch, events and A2A |
| The Prime Health showcase (v4.0.0): nine agents, five scenarios, the attacks | End to end with a scripted model, and with Azure OpenAI `gpt-5.4-mini`, including free-form chat |
| The agent mesh against a typical stack (v4.0.0) | [Benchmark](build/mesh-benchmark.md) on an Azure D8s_v6 VM: the same 36 checks and a load test on both builds |
| A2A (v4.0.0) | The official A2A Python SDK (`a2a-sdk` 1.3.1) as the client |
| Azure services (v4.1.0): Blob Storage for app files and as a document source, AI Search as the vector store, Document Intelligence OCR, AI Content Safety with Prompt Shields, Key Vault, Entra ID sign-in | Live, on 2026-12-07, against services created for the run and deleted afterwards. 7 tests call each service directly, and 16 checks run one app through the server that uses them all: files in Blob with the key read from Key Vault, app and user tokens from Entra ID with roles and step-up, and the Content Safety guardrail. Content Safety was checked with the resource key and with an Entra ID token |

## Tested against fakes

These need accounts or paid services. We plan to check them against the real services before calling them verified.

| Area | Fake used |
|---|---|
| Hosted models: OpenAI, Anthropic, Google Gemini, AWS Bedrock | Recorded protocol responses. Azure OpenAI chat is also tested live (the showcase, above) |
| Speech-to-text (OpenAI, Azure) for meeting notes | Recorded responses |
| Kafka and Azure Event Hubs | franz-go's in-process Kafka (a real broker can be used with `KAFKA_BROKERS`) |
| Entra ID authentication contexts (`acrs`, Conditional Access) for step-up | Signed test tokens. Conditional Access needs an Entra ID P1 license; the rest of Entra sign-in is tested live (above) |
| Connectors: S3, SharePoint, OneDrive | Fakes. SQL Server is compiled but not run; private Git with tokens isn't tried. The Azure Blob connector is tested live (above) |
| App files on Amazon S3 | MinIO, which speaks the S3 API |
| Commercial SIEMs and token-introspection providers | Generic protocol tests |
| Model routing to prefill/decode engines such as NVIDIA Dynamo | Fake OpenAI-compatible backends with set latencies |
| Key brokers for confidential apps | A fake broker that speaks the server's protocol |
| Azure deployment (azd) | Prime Health's template deployed to Azure Container Apps with `azd up` and checked live with a real model; the general `deploy/azd` templates compile but weren't deployed |

## Tested on emulated hardware

| Feature | What's emulated | What real hardware would show |
|---|---|---|
| GPU allocation and vLLM supervision | GPUs in a hardware profile | Whether vLLM, GPU allocation and KV-cache offload (LMCache) work and how fast |
| Hardware detection: multi-socket NUMA, CXL memory, GPUs, Grace-class coherent memory | Built-in hardware profiles | Whether detection reads real machines correctly |
| Vector tiering onto CXL memory | `cxl-server` profile; the kernel's tiering setting | Real latency and capacity gains |
| Data-plane drivers and BlueField detection | `dpu-server` profile | Detection on a real card (the DPU driver itself isn't built, see below) |
| Confidential apps (AMD SEV-SNP, Intel TDX) | An emulated attestation platform with a public test key | Real attestation reports and real key brokers |

## Not built yet

- **BlueField DPU driver (M3.2):** encryption, checksums and TLS offloaded to the DPU. It needs a BlueField-2 or BlueField-3 card and NVIDIA's DOCA SDK to build and test. The server already detects the card, checks a driver's results against the CPU's, and falls back.
- **Hardware benchmarks (M2.9, M3.6):** published numbers on a standard VM, a GPU server, and next-generation hardware. The Phase 3 target is at least 30% lower time to first token on long-context chat and 30% less host CPU per request.

## What we need

| What | What it unlocks | Size of the ask |
|---|---|---|
| A cloud VM, 16 vCPU / 64 GB | Baseline benchmarks for the CPU-only setup | A few days |
| One or more NVIDIA GPUs (L4/L40S/H100 class) | vLLM, GPU allocation, KV-cache offload, prefill/decode routing, GPU benchmarks | Days to a few weeks |
| A confidential VM: AMD SEV-SNP or Intel TDX (for example Azure DCasv5/ECasv5 or a TDX VM) | Real attestation and key release for confidential apps | Days |
| A server with an NVIDIA BlueField-2/3 DPU, with DOCA | Building the DPU driver and measuring offload | Weeks |
| A server with CXL memory | Verifying CXL detection and vector tiering | Days |
| A multi-socket server, or a Grace Hopper / Grace Blackwell system | NUMA and coherent-memory placement | Days |
| An Azure subscription with credits | Event Hubs and the general azd templates (the other Azure services are now tested live) | Ongoing, small |
| A Microsoft 365 tenant | Live checks of the SharePoint and OneDrive connectors | Small |
| An AWS account | Live checks of app files on S3 and the S3 connector | Small |
| API credits for hosted models (OpenAI, Anthropic, Gemini, Bedrock, Azure OpenAI) | Live checks of every provider adapter | Small |

## How you can help

1. **Offer hardware access or cloud credits.** Open a [hardware offer](https://github.com/Sandaal/ai-app-server/issues/new?template=hardware-offer.yml). Say what you have and for how long. Remote access for a few days is often enough. Don't post credentials in the issue; we'll arrange access privately.
2. **Share your machine's profile.** If you run on any of the hardware above, install the server and run:

    ```bash
    aiapp hardware --json > my-hardware.json
    ```

    Attach the file to a hardware offer, or to an [issue](https://github.com/Sandaal/ai-app-server/issues). It shows whether detection reads your machine correctly. It contains your CPU, memory, disk, GPU and PCI device details, and no data. Read it before you post it.
3. **Try the server against a real service** you already use (Kafka, Event Hubs, S3, SharePoint, a SIEM, a hosted model) and report what works and what doesn't.
4. **Improve the example apps and SDKs** in [`apps/`](https://github.com/Sandaal/ai-app-server/tree/main/apps) and [`sdk/`](https://github.com/Sandaal/ai-app-server/tree/main/sdk) through pull requests.

Results from contributed hardware will be published on this page, with credit if you want it.
