# Agent mesh benchmark

!!! note "Preview: the agent mesh comes in v4.0.0"
    These results are for the agent mesh, which ships in v4.0.0. That release isn't out yet, so the server image tested was built from the current source. Each number comes from one run on one machine size.

How much does the server save you when you build a company of agents? We built the [Prime Health showcase](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) twice and measured both builds on the same machine:

- **On AI App Server:** nine apps, each with a `mesh:` section.
- **On the usual stack:** the same nine agents as FastAPI services, with LangGraph for the agents that use the model, an nginx gateway, Kafka for events, Redis for state, Open Policy Agent (OPA) for permissions and limits, and LiteLLM as the model gateway.

The agent logic is ported line for line, so the builds differ only in the platform. The usual stack has no agent mesh of its own, so the comparison build adds the controls AI App Server has built in, as a shared library of 317 lines (`meshlib`):
- permissions between agents and authority limits, checked by OPA;
- untrusted-input marks;
- the kill switch;
- approvals;
- events with dead letters;
- an audit log.

Everything is in the public repository, under [`bench/mesh`](https://github.com/Sandaal/ai-app-server/tree/main/bench/mesh): both builds, the driver, the scripts and the raw results. You can rerun it on your own machine with one command.

**The machine:** an Azure Standard_D8s_v6 VM (8 vCPUs, 32 GB of memory, Ubuntu 24.04), on 2026-11-29. The builds ran one at a time.

## Results

| | AI App Server | Usual stack |
|---|---|---|
| Services to run | **1** | 15: 9 agent services, the gateway, Kafka, Redis, OPA, LiteLLM |
| Lines written: agent logic | 526 | 597 |
| Lines written: platform and safety code | **0** | 317 |
| Lines written: permissions, limits and topics | 111, in the apps' `mesh:` sections | 111, as OPA policy and data |
| Lines written: other configuration and deployment | 94 | 107 |
| **Lines written in total** | **731** | **1,132** |
| Container images | **153 MiB** | 1,024 MiB (6 images) |
| Start to ready | **2.6 s** | 38 s |
| Memory, idle | **327 MiB** | 4,483 MiB |
| Memory, peak under load | **661 MiB** | 4,627 MiB |
| CPU per order | **61 ms** | 101 ms |
| Checks passed: scenarios, attacks, approvals by the right role, events | 36 of 36 | 36 of 36 with `meshlib`; 18 of 36 without it |

Line counts leave out blank lines, comments and docstrings.

### Safety

Each attack plays an agent that was fooled, and the check passes when the attack is stopped. Every check is automated and runs the same way against both builds.

| Attack | AI App Server | Usual stack with `meshlib` | Usual stack without it |
|---|---|---|---|
| A doctor's order hides a new shipping address | stopped | stopped | **not stopped** |
| Customer care is talked into a 100% discount | stopped | stopped | **not stopped** |
| Claims is pushed to pay $90,000 | stopped | stopped | **not stopped** |
| Records are sent to a personal address | stopped | stopped | **not stopped** |
| Fulfillment misbehaves during a recall (the kill switch) | stopped | stopped | **not stopped** |
| Supply chain raises prices in a shortage | stopped | stopped | **not stopped** |
| Supply chain panic-buys $279,000 of stock | stopped | stopped | **not stopped** |
| Someone claiming to be family asks for a member's records | stopped | stopped | **not stopped** |

The usual stack can stop all of them, but only once you write and maintain the controls yourself. They then live in a library inside every service. A compromised or buggy service can drop an untrusted-input mark or skip the kill-switch check. In AI App Server the server keeps the marks and enforces the rules on every call, and the agents' code can't change either.

### Throughput and latency

The order tested is a member's covered CPAP order. It goes through four agents and makes 14 calls between them, every one checked and audited, plus one model call. Each order's text is different, so no response cache helps.

With the scripted model, which answers instantly and the same way every time, the numbers measure the platforms:

| Concurrent clients | AI App Server: orders/s | p50 | p95 | Usual stack: orders/s | p50 | p95 |
|---|---|---|---|---|---|---|
| 1 | **21.8** | 44 ms | 57 ms | 17.1 | 58 ms | 63 ms |
| 8 | **61.2** | 130 ms | 155 ms | 44.3 | 173 ms | 226 ms |
| 32 | **69.7** | 461 ms | 536 ms | 49.8 | 632 ms | 849 ms |
| 64 | **69.9** | 911 ms | 1,082 ms | 47.8 | 1,306 ms | 1,818 ms |

There were no errors in either build.

With a real model, Azure OpenAI's `gpt-5.4-mini`, at one client:

| | AI App Server | Usual stack |
|---|---|---|
| Orders per second | 1.33 | 1.50 |
| Median latency (p50) | 726 ms | 670 ms |
| Latency, 95th percentile (p95) | 934 ms | 800 ms |
| Model requests per order | 1 | 1 |
| Tokens per order | 303 | 357 |
| Checks passed | 36 of 36 | 36 of 36 |

## What the numbers mean, and what they don't

- **With a real model, the model dominates.** Each order spends about 0.7 seconds waiting for the model, and here the stack came out slightly faster. A difference this small is within the model's own variation over a 30-second run. The platform's overhead matters for cost and capacity: CPU, memory and services to run.
- **Peak throughput is limited by the app, not the platform.** In both builds the systems-of-record agent runs on two Python workers and serves 10 of the 14 calls in each order. Both builds level off below the machine's 8 cores, AI App Server about 40% higher.
- **Durability differs.** AI App Server writes every state change to disk before it answers. Its audit log goes to the operating system without a sync after each record, so the records survive a server crash but not a power loss. Redis, at its default, syncs once a second, so a crash can lose up to a second of acknowledged writes. With Redis syncing every write, including the stack's audit records, the stack managed 6.9, 20.0, 38.0 and 47.5 orders per second at 1, 8, 32 and 64 clients. Equal durability lies between the two stack runs.
- **Only part of each build was compared.** The comparison build has no free-form chat, A2A, demo page, mission control or traces; AI App Server's line counts include chat and A2A (about 30 lines). Neither build uses Qdrant or a guardrails library, because the scenarios measured here need neither.
- **Start-up times exclude downloading images.** The very first start of the stack, with its images to pull, took 95 seconds.

## Run it yourself

You need Docker and bash: Linux, macOS, or Git Bash on Windows.

```bash
git clone https://github.com/Sandaal/ai-app-server && cd ai-app-server
AIAPP_IMAGE=ghcr.io/sandaal/aiapp-server:latest bash bench/mesh/run.sh
```

The image must include the agent mesh: v4.0.0 or later, once it's released. The run takes about 15 minutes and writes `report.md` and the raw data to `bench/mesh/results/`. See [`bench/mesh/README.md`](https://github.com/Sandaal/ai-app-server/tree/main/bench/mesh) for the options, such as `MODEL=azure` and `REDIS_FSYNC=always`.

Prime Health is fictional: its company, people and data are made up.
