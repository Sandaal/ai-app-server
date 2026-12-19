# A help desk that learns which questions are easy

> **Needs AI App Server 4.4.0**, which isn't released yet.

An IT help desk that answers easy questions with a small model on your own machine, for free, and sends the rest to a hosted model. Which questions are easy isn't guessed from words: it is learned from the small model itself.

1. `questions.yaml` holds help desk questions with known answers.
2. `aiapp model tier learn` asks the small model each one. The ones it gets right become easy examples, the others hard, in `tiers.yaml`.
3. On each call, the server compares the question with those examples (with a local embedding model), and the five most alike decide which model answers.

| | |
|---|---|
| `ai-app.yaml` | the app: `small` (Qwen2.5 3B in Ollama), `big` (hosted), and `chat`, which chooses between them `by: examples` |
| `handlers.py` | `/ask` |
| `questions.yaml` | questions with known answers |
| `tiers.yaml` | the examples, as `aiapp model tier learn` wrote them: Qwen2.5 3B got 17 of the 27 questions right |
| `tests/` | tests: `aiapp test` |

Guide: [Learn from your own questions](https://sandaal.github.io/ai-app-server/install/models/#tier-examples) (on the docs site from 4.4.0).

## Run it

With a running server ([install](https://sandaal.github.io/ai-app-server/install/)), [Ollama](https://ollama.com) and an OpenAI key (`aiapp secret set OPENAI_API_KEY`):

```bash
ollama pull qwen2.5:3b && ollama pull nomic-embed-text
aiapp deploy
```

Ask a few questions, and see which model answered each:

```bash
curl -X POST -d '{"question":"Which port does SSH use?"}' http://127.0.0.1:8080/apps/helpdesk-tiers/ask
curl -X POST -d '{"question":"A RAID 6 array has 8 disks of 4 TB. How many TB are usable?"}' http://127.0.0.1:8080/apps/helpdesk-tiers/ask
aiapp model tier helpdesk-tiers chat "Which port does SMTP use?"
```

`aiapp model tier` prints the tier, the reason and the nearest examples. With these examples (compared with text-embedding-3-small; see below):

```
$ aiapp model tier helpdesk-tiers chat "Which port does SMTP use?"
easy: small (examples: like 5 of 5 close examples (closest, easy at 0.65: "Which port does DNS use?"))
  0.65  easy  Which port does DNS use?
  0.64  easy  Which port does SSH use by default?
  0.60  easy  Which port does HTTPS use by default?
  0.57  easy  Which port does Remote Desktop (RDP) use by default?
  0.57  easy  Which protocol carries email between mail servers?

$ aiapp model tier helpdesk-tiers chat "A RAID 6 array has 8 disks of 4 TB. How many TB are usable?"
hard: big (examples: like 3 of 5 close examples (closest, hard at 0.96: "A RAID 5 array has 6 disks of 4 TB each. How many TB are usable?"))
  0.96  hard  A RAID 5 array has 6 disks of 4 TB each. How many TB are usable?
  0.94  hard  A RAID 10 array has 8 disks of 2 TB each. How many TB are usable?
  ...

$ aiapp model tier helpdesk-tiers chat "Tell me a joke"
easy: small (no example close enough; rules: short, with no code, arithmetic or reasoning words)
```

The traces in Admin say the same for each call.

## Learn your own examples

Write questions like the ones your users ask, with their answers, then:

```bash
aiapp model tier learn helpdesk-tiers chat questions.yaml --out tiers.yaml
aiapp deploy
```

Each question costs one answer from the small model. A numeric answer must be the last number of the reply; a text answer must appear in it. A question unlike every example goes to the server's rules, so you can start small and add examples where the traces show the rules deciding.

## Tried with

Learning and the output above come from a run with Qwen2.5 3B (Q4_K_M) in llama.cpp, gpt-5.4-mini and text-embedding-3-small on Azure OpenAI. Each embedding model has its own scale of similarity: with `nomic-embed-text`, check a few questions with `aiapp model tier` and set `min_similarity` if unlike questions come out close.
