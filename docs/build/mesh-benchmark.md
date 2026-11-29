# Agent mesh benchmark

!!! note "Preview: the agent mesh comes in v4.0.0"
    These results are for the agent mesh, which ships in v4.0.0. That release isn't out yet, so the server image tested was built from the current source. Each number comes from one run on one machine size.

How much does the server save you when you build a company of agents? We built the [Prime Health showcase](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) twice and measured both builds on the same machine:

- **On AI App Server:** nine apps, each with a `mesh:` section.
- **On the usual stack:** the same nine agents as FastAPI services, with LangGraph for the agents that use the model, an nginx gateway, Kafka for events, Redis for state, Open Policy Agent (OPA) for permissions and limits, and LiteLLM as the model gateway.

The agent logic is ported line for line, so the builds differ only in the platform. Both use the same storage design: one atomic write per record, so concurrent orders never overwrite each other.

The usual stack has no agent mesh of its own, so the comparison build adds the controls AI App Server has built in, as a shared library of 319 lines (`meshlib`):
- permissions between agents and authority limits, checked by OPA;
- untrusted-input marks;
- the kill switch;
- approvals;
- events with dead letters;
- an audit log.

Everything is in the public repository, under [`bench/mesh`](https://github.com/Sandaal/ai-app-server/tree/main/bench/mesh): both builds, the driver, the scripts and the raw results. You can rerun it on your own machine with one command.

**The machine:** an Azure Standard_D8s_v6 VM (8 vCPUs, 32 GB of memory, a Premium SSD, Ubuntu 24.04), on 2026-11-29. The builds ran one at a time, on the same VM.

## Results

| | AI App Server | Usual stack |
|---|---|---|
| Services to run | **1** | 14: 9 agent services, the gateway, Kafka, Redis, OPA, LiteLLM |
| Lines written: agent logic | 555 | 616 |
| Lines written: platform and safety code | **0** | 319 |
| Lines written: permissions, limits and topics | 111, in the apps' `mesh:` sections | 111, as OPA policy and data |
| Lines written: other configuration and deployment | 96 | 107 |
| **Lines written in total** | **762** | **1,153** |
| Container images | **153 MiB** | 1,024 MiB (6 images) |
| Start to ready | **2.6 s** | 39 s, with the images already downloaded |
| Memory, idle | **328 MiB** | 4,488 MiB |
| Memory, peak under load | **539 MiB** | 4,603 MiB |
| CPU per order | **35 ms** | 87 ms |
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

### Throughput, at equal durability

The order tested is a member's covered CPAP order. It goes through four agents and makes 14 calls between them, every one checked and audited, plus one model call. Each order's text is different, so no response cache helps. The scripted model answers instantly and the same way every time, so the numbers measure the platforms.

Durability decides throughput here, so the builds are compared at the same setting. There were no errors in any run.

**Every write on disk before it's acknowledged.** This is AI App Server's default; for the stack, Redis runs with `appendfsync always`.

| Concurrent clients | AI App Server: orders/s | p50 | p95 | Usual stack: orders/s | p50 | p95 |
|---|---|---|---|---|---|---|
| 1 | **21.9** | 42 ms | 55 ms | 7.7 | 128 ms | 137 ms |
| 8 | **74.7** | 100 ms | 184 ms | 23.8 | 334 ms | 379 ms |
| 32 | **91.6** | 352 ms | 482 ms | 60.2 | 527 ms | 580 ms |
| 64 | **96.5** | 698 ms | 916 ms | 68.0 | 925 ms | 1,113 ms |

**The log synced once a second.** This is Redis's default (`appendfsync everysec`); for AI App Server, it's `--kv-sync 1s`. A crash can lose up to a second of acknowledged writes.

| Concurrent clients | AI App Server: orders/s | p50 | p95 | Usual stack: orders/s | p50 | p95 |
|---|---|---|---|---|---|---|
| 1 | **44.7** | 22 ms | 24 ms | 18.3 | 54 ms | 62 ms |
| 8 | **191.0** | 41 ms | 52 ms | 62.1 | 128 ms | 164 ms |
| 32 | **229.2** | 137 ms | 153 ms | 70.0 | 452 ms | 587 ms |
| 64 | **230.8** | 275 ms | 296 ms | 65.3 | 959 ms | 1,304 ms |

At equal durability AI App Server handled 1.4 to 3.5 times the orders per second. Compared default against default, AI App Server still handled 19% to 48% more orders per second at every load. That's with AI App Server syncing every write and Redis syncing once a second.

### With a real model

Azure OpenAI's `gpt-5.4-mini`, at one client:

| | AI App Server | Usual stack |
|---|---|---|
| Orders per second | 1.37 | 1.43 |
| Median latency (p50) | 740 ms | 671 ms |
| Latency, 95th percentile (p95) | 968 ms | 887 ms |
| Model requests per order | 1 | 1 |
| Tokens per order | 303 | 357 |
| Checks passed | 36 of 36 | 36 of 36 |

## What the numbers mean, and what they don't

- **With a real model, the model dominates.** Each order spends about 0.7 seconds waiting for the model, and here the stack came out slightly faster. A difference this small is within the model's own variation over a 30-second run. The platform's overhead matters for cost and capacity: CPU, memory and services to run.
- **The disk matters.** With every write synced, throughput depends on how fast the disk syncs, and cloud disks vary. Compare builds measured on the same VM, as here, not numbers from different machines.
- **How we got here.** The first runs stored each record as two writes and synced each write while holding a lock, so AI App Server lost to Redis at its default. Two changes closed that, and both are in v4.0.0:
  - **The showcase** now writes each record once.
  - **The server** syncs after releasing the lock, so concurrent writes share one sync (group commit, ADR 0062).
- **Only part of each build was compared.** The comparison build has no free-form chat, A2A, demo page, mission control or traces; AI App Server's line counts include chat and A2A (about 30 lines). Neither build uses Qdrant or a guardrails library, because the scenarios measured here need neither.
- **Start-up times exclude downloading images.** The stack's first start on a new VM, pulling its images, took 141 seconds.

## Run it yourself

You need Docker and bash: Linux, macOS, or Git Bash on Windows.

```bash
git clone https://github.com/Sandaal/ai-app-server && cd ai-app-server
AIAPP_IMAGE=ghcr.io/sandaal/aiapp-server:latest bash bench/mesh/run.sh
REDIS_FSYNC=always bash bench/mesh/run.sh stack       # the stack syncing every write
AIAPP_KV_SYNC=1s bash bench/mesh/run.sh aiapp         # AI App Server syncing once a second
```

The image must include the agent mesh: v4.0.0 or later, once it's released. A full run takes about 15 minutes and writes `report.md` and the raw data to `bench/mesh/results/`. See [`bench/mesh/README.md`](https://github.com/Sandaal/ai-app-server/tree/main/bench/mesh) for the options, such as `MODEL=azure`.

Prime Health is fictional: its company, people and data are made up.
