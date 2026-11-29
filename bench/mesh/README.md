# Prime Health benchmark: AI App Server and the usual stack

The same company of agents, built twice and measured on the same machine:

- **On AI App Server:** the showcase in [`apps/prime-health`](../../apps/prime-health), nine apps with a `mesh:` section each.
- **On the usual stack** ([`stack/`](stack)): the same nine agents as FastAPI services, with LangGraph for the agents that use the model, an nginx gateway, Kafka for events, Redis for state, Open Policy Agent for permissions and limits, and LiteLLM as the model gateway.

The agent logic is ported line for line, so the builds differ only in the platform. The usual stack has no agent mesh of its own, so [`stack/meshlib`](stack/meshlib/__init__.py) adds the controls AI App Server has built in:
- API keys with roles;
- an identity for each service;
- two-sided permissions and authority limits, checked by OPA;
- untrusted-input marks that follow the work;
- loop and hop limits;
- the kill switch;
- approvals that run a call once;
- events with dead letters;
- an audit log.

Its line count is part of the result. With `CONTROLS=off` the same services run without these controls, which is the stack as it comes out of the box.

## What's measured

| | How |
|---|---|
| **Correctness and safety** | [`driver.py`](driver.py) runs 36 checks against each build: Prime Health's five scenarios, seven attacks and a records request, approvals by the right role, and events between agents. They are the checks of `scripts/e2e-prime.sh`. |
| **Operations** | Services to run, image sizes, time from start to ready, and idle memory, from Docker. Lines of code and configuration by kind, from [`loc.py`](loc.py); blank lines, comments and docstrings aren't counted. |
| **Performance** | A member's covered CPAP order: four agents, 14 calls between them, one model call. It runs at 1, 8 and 32 concurrent clients for 30 seconds each, after 3 seconds of warm-up. Reported: orders per second, latency percentiles and errors, plus memory and CPU sampled every 2 seconds. Every order's text is different, so no response cache helps. |
| **Model use** | Requests and tokens per order, counted by the model server both builds share ([`model.py`](model.py)). |

The model is Prime Health's scripted model by default: free, instant and the same every time, so the numbers measure the platforms rather than a model. With `MODEL=azure` the same run uses an Azure OpenAI deployment instead.

## Run it

You need Docker and bash: Linux, macOS, or Git Bash on Windows.

```bash
bash bench/mesh/run.sh                     # AI App Server, the stack, the stack out of the box
bash bench/mesh/run.sh stack               # one of: aiapp, stack, stack-off
LEVELS=1,8,32 DURATION=30 bash bench/mesh/run.sh
AIAPP_IMAGE=ghcr.io/sandaal/aiapp-server:4.0.0 bash bench/mesh/run.sh aiapp
```

The results go in `bench/mesh/results/TIMESTAMP/`: `report.md`, plus the raw JSON, logs and Docker samples.

## Fairness notes

- **Same work:** the same agent code paths, the same seed data, the same model server, the same checks and load, on the same machine, with one build running at a time.
- **Worker processes:** two per agent in both builds (one each for Privacy and the coordinator), as in the apps' manifests.
- **Compare at equal durability:** by default AI App Server puts every write on disk before it answers, while the stack's Redis syncs its append-only file once a second (`appendfsync everysec`), so a crash can lose up to a second of acknowledged writes. Run `REDIS_FSYNC=always` to give the stack the same durability as AI App Server's default, or `AIAPP_KV_SYNC=1s` to give AI App Server Redis's default. The published results ([`published/`](published)) have both pairs, measured on one VM.
- **No per-key rate limit:** the server's default of 60 requests a minute per key is lifted in the benchmark copy of the apps. The stack has no such limit.
- **The stack's controls are libraries:** each service forwards untrusted-input marks and checks the kill switch itself. A compromised service could drop a mark. In AI App Server the server keeps the marks, and workers can't change them.
- **Not built in the stack:** free-form chat, A2A, the demo page, mission control and traces. AI App Server's line counts include chat and A2A (about 30 lines); the stack's include none of these.
- **Not in the stack at all:** Qdrant and a guardrails library. None of the benchmarked scenarios use knowledge search or the chat route's guardrail.
- **Library and image versions:** the stack's Python libraries are the newest at build time and are recorded in `stack-pip-freeze.txt`. Its images are pinned in [`stack/docker-compose.yml`](stack/docker-compose.yml).

Prime Health is fictional: its company, people and data are made up.
