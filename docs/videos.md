---
title: Walkthrough videos
---

# Walkthrough videos

All of these films are also on the official [AI App Server YouTube channel](https://www.youtube.com/channel/UCP6IFZgucQqyAQYKiLsoYOQ). Subscribe there to hear about new ones.

New to AI App Server? Start with the [10-minute overview](#what-is-ai-app-server).

For executives: [The AI-run company](executive.md), a 9-minute briefing on Prime Health as the organization of the future, with chapters, CEO and CTO tracks and the benchmark.

Nine short walkthroughs: one for each part of the feature tour, one on AI governance, and one on what's new in v4.5. Each has a voice-over and captions. The terminal output in them comes from real runs: in parts 1 to 4, the server with a local model (Ollama, llama3.2:3b) on a laptop CPU; in part 5, the Prime Health showcase with its scripted model; in part 6, the benchmark on an Azure VM; in part 7, a real server with a stand-in model and judge, so the run is repeatable; in part 8, screens of a real v4.3 server with example apps, people and a stand-in model; in part 9, the example apps run live on Azure OpenAI (gpt-5.4-mini), with excerpts of the real output.

The voice-over is computer-generated (offline text-to-speech). Features marked preview are built and tested on emulated hardware, and the videos say so; see [Project status](status.md).

## New here? What is AI App Server? (10:06) { #what-is-ai-app-server }

Start here. What AI App Server is and why it's useful for building AI solutions: the cloud services it can take the place of, the features inside it, how security, compliance and performance are tested, and the ready-made blueprints you can try on your own machine. Every feature is listed in [Features.md](https://github.com/Sandaal/ai-app-server/blob/main/Features.md).

<video controls preload="none" width="100%" poster="../assets/videos/what-is-ai-app-server-thumbnail.png">
  <source src="../assets/videos/what-is-ai-app-server.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/what-is-ai-app-server.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/what-is-ai-app-server.mp4) · [Captions (SRT)](assets/videos/what-is-ai-app-server.srt)

## 1. Architecture (5:13) { #1-architecture-511 }

One binary in place of Redis, Kafka, a vector database and an AI gateway; how a request flows; Raft clusters; open protocols; per-app isolation.

<video controls preload="none" width="100%" poster="../assets/videos/1-architecture-thumbnail.png">
  <source src="../assets/videos/1-architecture.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/1-architecture.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/1-architecture.mp4) · [Captions (SRT)](assets/videos/1-architecture.srt)

## 2. Enterprise security (4:21) { #2-enterprise-security-421 }

Sign-in with Entra ID and OIDC, API keys with roles, encryption at rest, the audit log, guardrails blocking a prompt injection, and secrets in your vault.

<video controls preload="none" width="100%" poster="../assets/videos/2-security-thumbnail.png">
  <source src="../assets/videos/2-security.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/2-security.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/2-security.mp4) · [Captions (SRT)](assets/videos/2-security.srt)

## 3. Hardware support (4:32) { #3-hardware-support-432 }

CPU-only and offline, sizing to the machine, and the preview work on GPUs with vLLM, CXL memory, BlueField DPUs and confidential VMs.

<video controls preload="none" width="100%" poster="../assets/videos/3-hardware-thumbnail.png">
  <source src="../assets/videos/3-hardware.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/3-hardware.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/3-hardware.mp4) · [Captions (SRT)](assets/videos/3-hardware.srt)

## 4. Time to market (3:31) { #4-time-to-market-322 }

The ten ready-made apps, three commands to production, versions and rollback, tests and evaluations, and where it deploys.

<video controls preload="none" width="100%" poster="../assets/videos/4-time-to-market-thumbnail.png">
  <source src="../assets/videos/4-time-to-market.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/4-time-to-market.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/4-time-to-market.mp4) · [Captions (SRT)](assets/videos/4-time-to-market.srt)

## 5. The agent mesh (7:00) { #5-the-agent-mesh-700 }

The AI-run company: Prime Health, a fictional company run by nine department agents, a production-grade sample (conditions apply, on screen).

The eight new features of v4.0.0:
- the agent directory;
- calls between agents;
- authority limits;
- untrusted input;
- the kill switch;
- events between agents;
- mission control;
- A2A.

Then a CPAP order, attacks by fooled agents, a recall with the kill switch, a shortage, billing fraud, a goal, the human inbox and partners' agents over A2A. The agent mesh is a preview, new in v4.0.0; see [Agent mesh](build/mesh.md).

<video controls preload="none" width="100%" poster="../assets/videos/5-agent-mesh-thumbnail.png">
  <source src="../assets/videos/5-agent-mesh.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/5-agent-mesh.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/5-agent-mesh.mp4) · [Captions (SRT)](assets/videos/5-agent-mesh.srt)

## 6. Benchmark (4:05) { #6-benchmark-403 }

The same company built twice, on AI App Server and on FastAPI, LangGraph, Kafka, Redis, OPA and LiteLLM, and measured on the same Azure VM:
- 14 services against 1, and the safety code the stack adds;
- the eight attacks, before and after that code;
- throughput at equal durability;
- how to read the results.

The numbers are on the [Agent mesh benchmark](build/mesh-benchmark.md) page.

<video controls preload="none" width="100%" poster="../assets/videos/6-benchmark-thumbnail.png">
  <source src="../assets/videos/6-benchmark.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/6-benchmark.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/6-benchmark.mp4) · [Captions (SRT)](assets/videos/6-benchmark.srt)

## 7. AI governance (4:30) { #7-ai-governance-423 }

New in v4.2. The six questions every auditor asks, and how the server answers them: AI systems that describe themselves, impact assessments enforced on deploy, the register, concern reporting, live quality monitoring, and signed evidence bundles that catch a changed record. For compliance officers, risk teams and CTOs preparing for ISO/IEC 42001.

<video controls preload="none" width="100%" poster="../assets/videos/7-ai-governance-thumbnail.png">
  <source src="../assets/videos/7-ai-governance.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/7-ai-governance.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/7-ai-governance.mp4) · [Captions (SRT)](assets/videos/7-ai-governance.srt)

## 8. Admin and costs (4:50) { #8-admin }

New in v4.3. The server in your browser:
- the home page, and Admin for the server and its apps;
- a change that starts a new version without downtime, and *Undo*;
- what AI costs by person and team, and budgets for them;
- how much a model thinks (reasoning effort);
- evaluations, customer organizations, publishing to Claude and Copilot over MCP, and evidence for auditors.

See [Admin](operate/console.md) and [Usage and cost](operate/usage.md).

<video controls preload="none" width="100%" poster="../assets/videos/8-admin-thumbnail.png">
  <source src="../assets/videos/8-admin.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/8-admin.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/8-admin.mp4) · [Captions (SRT)](assets/videos/8-admin.srt)

## 9. Agents that learn (5:02) { #9-agents-that-learn }

New in v4.5. Apps that get better at your work, with people approving new skills and prompts:
- a task the model solved once becomes a tested skill, approved by a person, that runs without a model; a second way of solving it becomes a branch;
- a model chooses the skill for a free-text request, and does nothing when details are missing or the request tries to steer it;
- memory found by meaning, and conversations summarized into lasting facts;
- a better prompt proposed when live quality is low, which can be tried on real requests before approval;
- proof of origin on streamed answers, PDF and Office files, and photos;
- a key per customer, safe rollouts, data that stays home, and workers that follow demand.

See [Learned skills](build/skills.md), [Memory](build/memory.md), [Prompt tuning](build/tuning.md) and [Content provenance](operate/provenance.md). The example apps are [skill-desk](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/skill-desk), [memory-coach](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/memory-coach), [self-tuning-desk](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/self-tuning-desk), [marked-reports](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/marked-reports) and [org-vault](https://github.com/Sandaal/ai-app-server/tree/main/apps/examples/org-vault).

<video controls preload="none" width="100%" poster="../assets/videos/9-agents-that-learn-thumbnail.png">
  <source src="../assets/videos/9-agents-that-learn.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/9-agents-that-learn.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/9-agents-that-learn.mp4) · [Captions (SRT)](assets/videos/9-agents-that-learn.srt)
