---
title: Walkthrough videos
---

# Walkthrough videos

For executives: [The AI-run company](executive.md), a 9-minute briefing on Prime Health as the organization of the future, with chapters, CEO and CTO tracks and the benchmark.

Seven short walkthroughs: one for each part of the feature tour, and one on AI governance. Each has a voice-over and captions. The terminal output in them comes from real runs: in parts 1 to 4, the server with a local model (Ollama, llama3.2:3b) on a laptop CPU; in part 5, the Prime Health showcase with its scripted model; in part 6, the benchmark on an Azure VM; in part 7, a real server with a stand-in model and judge, so the run is repeatable.

The voice-over is computer-generated (offline text-to-speech). Features marked preview are built and tested on emulated hardware, and the videos say so; see [Project status](status.md).

## 1. Architecture (5:11)

One binary in place of Redis, Kafka, a vector database and an AI gateway; how a request flows; Raft clusters; open protocols; per-app isolation.

<video controls preload="none" width="100%" poster="../assets/videos/1-architecture-thumbnail.png">
  <source src="../assets/videos/1-architecture.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/1-architecture.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/1-architecture.mp4) · [Captions (SRT)](assets/videos/1-architecture.srt)

## 2. Enterprise security (4:21)

Sign-in with Entra ID and OIDC, API keys with roles, encryption at rest, the audit log, guardrails blocking a prompt injection, and secrets in your vault.

<video controls preload="none" width="100%" poster="../assets/videos/2-security-thumbnail.png">
  <source src="../assets/videos/2-security.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/2-security.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/2-security.mp4) · [Captions (SRT)](assets/videos/2-security.srt)

## 3. Hardware support (4:32)

CPU-only and offline, sizing to the machine, and the preview work on GPUs with vLLM, CXL memory, BlueField DPUs and confidential VMs.

<video controls preload="none" width="100%" poster="../assets/videos/3-hardware-thumbnail.png">
  <source src="../assets/videos/3-hardware.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/3-hardware.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/3-hardware.mp4) · [Captions (SRT)](assets/videos/3-hardware.srt)

## 4. Time to market (3:22)

The ten ready-made apps, three commands to production, versions and rollback, tests and evaluations, and where it deploys.

<video controls preload="none" width="100%" poster="../assets/videos/4-time-to-market-thumbnail.png">
  <source src="../assets/videos/4-time-to-market.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/4-time-to-market.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/4-time-to-market.mp4) · [Captions (SRT)](assets/videos/4-time-to-market.srt)

## 5. The agent mesh (7:00)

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

## 6. Benchmark (4:03)

The same company built twice, on AI App Server and on FastAPI, LangGraph, Kafka, Redis, OPA and LiteLLM, and measured on the same Azure VM:
- 14 services against 1, and the safety code the stack needs;
- the eight attacks, out of the box and with that code;
- throughput at equal durability;
- the limits of the results.

The numbers are on the [Agent mesh benchmark](build/mesh-benchmark.md) page.

<video controls preload="none" width="100%" poster="../assets/videos/6-benchmark-thumbnail.png">
  <source src="../assets/videos/6-benchmark.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/6-benchmark.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/6-benchmark.mp4) · [Captions (SRT)](assets/videos/6-benchmark.srt)

## 7. AI governance (4:23)

New in v4.2. The six questions every auditor asks, and how the server answers them: AI systems that describe themselves, impact assessments enforced on deploy, the register, concern reporting, live quality monitoring, and signed evidence bundles that catch a changed record. For compliance officers, risk teams and CTOs preparing for ISO/IEC 42001.

<video controls preload="none" width="100%" poster="../assets/videos/7-ai-governance-thumbnail.png">
  <source src="../assets/videos/7-ai-governance.mp4" type="video/mp4">
  <track kind="captions" src="../assets/videos/7-ai-governance.vtt" srclang="en" label="English">
</video>

[Download MP4](assets/videos/7-ai-governance.mp4) · [Captions (SRT)](assets/videos/7-ai-governance.srt)
