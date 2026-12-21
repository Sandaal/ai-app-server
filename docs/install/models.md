# Model providers

Store provider keys with the server. They are encrypted and never written into app files:

```bash
aiapp secret set OPENAI_API_KEY        # asks for the value
```

Or add it in Admin: select the server, then **Secrets**. Environment variables work too (`OPENAI_API_KEY=… aiapp serve`, or `/etc/aiapp/env` for the Linux service).

## Providers

| Provider | `aiapp new … --provider` | Secrets |
|---|---|---|
| OpenAI | `openai` | `OPENAI_API_KEY` |
| Azure OpenAI | `azure-openai` | `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`; set the deployment names in `ai-app.yaml` |
| Anthropic | `anthropic` | `ANTHROPIC_API_KEY`, plus `OPENAI_API_KEY` for embeddings (Anthropic has none) |
| Google Gemini | `gemini` | `GEMINI_API_KEY` |
| AWS Bedrock | `bedrock` | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| Ollama (local, free) | `ollama` | none; first run `ollama pull llama3.2 && ollama pull nomic-embed-text` |
| Local models run by the server (llama.cpp, vLLM) | `provider: local`, see [Local models](local-models.md) | none |
| vLLM, LM Studio, other OpenAI-compatible | edit `ai-app.yaml` | depends on the server |

## In an app

!!! tip "In Admin"
    Select the app, then **Models**, to change a model and what to use when it fails. Models and rules shared by all apps are under the server's **Shared models and rules**. See [Admin](../operate/console.md#manage-an-app).

Each app names the models it uses, usually `chat` and `embedding`:

```yaml
models:
  chat:      { provider: openai, model: gpt-4o-mini }
  embedding: { provider: openai, model: text-embedding-3-small }
```

```yaml
# Azure OpenAI: use your deployment names
models:
  chat:      { provider: azure-openai, deployment: gpt-4o-mini }
  embedding: { provider: azure-openai, deployment: text-embedding-3-small }
```

```yaml
# Any OpenAI-compatible server
models:
  chat: { provider: openai-compatible, endpoint: "http://gpu-box:8000/v1", model: llama-3.1-8b, api_key_env: VLLM_KEY }
```

```yaml
# A hosted re-ranking model: Cohere, Jina, or vLLM / llama.cpp serving /rerank
models:
  rerank: { provider: openai-compatible, endpoint: "https://api.cohere.com/v2", model: rerank-v3.5, api_key_env: COHERE_KEY, price: { input: 0.05 } }
search:
  rerank: rerank
```

A re-ranking model puts the best search results first; see [Re-ranking](../build/storage.md#re-ranking). OpenAI and Azure OpenAI don't offer one.

**Useful settings on a model:**

| Setting | What it does |
|---|---|
| `fallback: anthropic/claude-haiku-5-5` | used when the main model fails or is down |
| `api_key_env: MY_KEY` | which secret holds the key (also `kv:NAME` or `vault:PATH#KEY`, see [Secrets](../operate/secrets.md)) |
| `price: { input: 0.15, output: 0.60 }` | USD per million tokens, for cost tracking and budgets. `batch: 0.5` is the share of that price a [batch](../build/handlers.md#batches) costs (0.5, half, unless set). A speech model's audio tokens take `audio_input` and `audio_output` ([live voice](../build/voice.md)) |
| `api: responses` | send chat calls to the OpenAI Responses API instead of Chat Completions; for OpenAI, Azure OpenAI and OpenAI-compatible models ([below](#responses-api)) |
| `effort: low` | how much a reasoning model thinks: `low`, `medium` or `high` ([below](#reasoning-effort)) |
| `cache: false` | turn off the answer cache for this model ([below](#answers-given-again)) |
| `semantic_cache: …` | also reuse answers for similar questions ([below](#answers-given-again)) |
| `first_token_timeout: 20s` | give up on a provider that sends nothing for this long and retry or use the fallback ([below](#streams-that-hang-or-break)) |
| `stall_timeout: 60s` | cut an answer that stops coming for this long ([below](#streams-that-hang-or-break)) |

## Streams that hang or break { #streams-that-hang-or-break }

The server retries a failed call and then tries the `fallback:` model, as long as no text has gone to the app yet. When a provider is rate limited (HTTP 429), the retry waits as long as its `Retry-After` asks, up to 20 seconds; rate limits don't open a deployment's circuit breaker, because the deployment works. Some failures don't show up as an error:

- **A provider that never starts.** With `first_token_timeout`, a call that gets no text and no tool call in that time is given up on and handled like a failure: it is retried, then sent to the fallback. Leave it unset for reasoning models at high effort, which can think for minutes before the first token, or set it above their longest think.
- **An answer that breaks halfway.** Once text has reached the app, the server doesn't switch models, because the two halves wouldn't fit together. The call ends with `ModelError` code `interrupted`, and `e.partial` holds the text that came. Ask for the rest with `resume=e.partial` and the same messages: the model gets its own partial answer and is told to continue from where it stopped. With `stall_timeout`, an answer that stops coming without an error also ends this way.

```python
try:
    text = await app.models.chat.complete(q)
except ModelError as e:
    if e.code != "interrupted":
        raise
    text = e.partial + await app.models.chat.complete(q, resume=e.partial)
```

`resume` can't move an answer to another model mid-sentence, and nothing makes the continuation start on exactly the right character. It works with plain chat calls only: no tools, JSON schema, `regex` or `xml`. Operators set the same two timeouts on models in `gateway.yaml`.

## Answers given again { #answers-given-again }

The server can reuse an answer instead of calling the model again. That is faster and costs nothing. Answers are kept in memory for a limited time, and lost at a restart.

| | When it is used | Default |
|---|---|---|
| **The same question** (`cache`) | exactly the same request, for calls with `temperature=0` | on |
| **A similar question** (`semantic_cache`) | the last question means nearly the same, and everything before it (instructions, documents, conversation) is identical | off |

```yaml
models:
  chat:      { provider: openai, model: gpt-5.4-mini, semantic_cache: { embedding: embedding, threshold: 0.95 } }
  embedding: { provider: openai, model: text-embedding-3-small }      # compares the questions
```

In Admin, both are on the app's **Models** page. The **Model gateway** page shows how many answers were reused.

- **Try it with your own questions.** Similar isn't identical, so a question can get the answer to a different one. Raise `threshold` toward 1 if that happens.
- **Different numbers never match:** "carry over leave to 2026?" and "to 2027?" are different questions, however alike they look.

With the local model `nomic-embed-text-v1.5` and the default `threshold` of 0.95, we measured:

| Earlier question | New question | Similarity | Earlier answer used |
|---|---|---|---|
| How do I reset my password? | How can I reset my password? | 0.987 | yes |
| What is the parental leave policy? | What's the policy on parental leave? | 0.976 | yes |
| Is overtime paid? | Is overtime not paid? | 0.939 | no |
| How much leave do part-time staff get? | How much leave do full-time staff get? | 0.923 | no |

Other embedding models give other numbers, so test yours.

- **It helps most with fixed instructions.** If each question brings its own documents into the prompt, the text before it differs, so little is reused.
- **Calls with tools or images** are never answered this way.
- **Customer organizations** never share answers in an app with `tenant_isolation`. Other callers of an app do, so don't turn on similar answers where people put personal details in their questions.

## Reasoning effort

Reasoning models think before they answer. More thinking helps with hard questions, and takes longer and costs more. Set the level once for a model, or for a single call:

```yaml
models:
  chat: { provider: azure-openai, deployment: gpt-5.4-mini, effort: low }
```

```python
plan = await app.models.chat.complete(question, effort="high")     # JavaScript: { effort: "high" }
```

In Admin, it is the **Reasoning effort** list on the app's **Models** page. Without a setting, the model uses its own default. The level of a call wins over the model's in `ai-app.yaml`, and that wins over `effort:` on a shared model in `gateway.yaml`.

| Provider | What the server sends |
|---|---|
| OpenAI, Azure OpenAI, OpenAI-compatible, local | `reasoning_effort` |
| Anthropic, Claude on AWS Bedrock | `effort` on models that have it, and a thinking budget on older ones |
| Google Gemini | a thinking level on Gemini 3, and a thinking budget on Gemini 2.5 |

- **Models without reasoning** ignore the setting.
- **Thinking counts as output:** you pay for it, and it uses up `max_tokens`. With a small `max_tokens` and `high`, an answer can end early.
- **An example:** on `gpt-5.4-mini`, one word problem was answered wrong with the default (12 output tokens), and right with `low` (125 tokens, 1.6 seconds), `medium` (350, 1.7 seconds) and `high` (3,233, 14.9 seconds). Start with `low`, and go up only if your [evaluations](../build/testing.md) improve.
- **Temperature:** newer reasoning models refuse `temperature`. The server leaves it out for them, so an app works with both kinds.
- **Tools with an effort:** some OpenAI models refuse tools together with an effort on Chat Completions; the server then leaves the effort out. With `api: responses` ([below](#responses-api)) they keep it.
- **Programs that use the app's OpenAI-compatible address** can send `reasoning_effort`. Your `/chat` handler gets it as `effort` in the request.

## The OpenAI Responses API { #responses-api }

The server talks to OpenAI models with Chat Completions. The newest OpenAI models do more through the Responses API: some use tools and a reasoning effort together only there. `api: responses` sends a model's chat calls to it:

```yaml
models:
  chat: { provider: azure-openai, deployment: gpt-5.4-mini, effort: medium, api: responses }
```

- **Nothing changes for the app:** tools, JSON answers, images, effort, token counts, retries and the fallback work as before.
- **Nothing is kept by the provider:** each call sends `store: false` and the whole conversation, so any deployment or the fallback can take the next call.
- **Where it works:** `openai`, `azure-openai` and `openai-compatible` models, in `ai-app.yaml` and on deployments in `gateway.yaml`. Other providers refuse it when the app is deployed. Embeddings, batches and voice keep their own APIs.
- **Tried live** on Azure OpenAI `gpt-5.4-mini`: a tool call at effort `medium`, then the answer from the tool's result ("Product 7 has **18 units** in stock."), and a JSON answer.

## Easy questions to a cheaper model { #tiers }

Most questions an app gets are easy: a lookup, a greeting, a short rewrite. A model with tiers sends those to a cheaper model, or the same model at lower effort, and the rest to the stronger one. Handlers call it like any other model:

```yaml
models:
  small: { provider: azure-openai, deployment: gpt-5.4-mini, effort: low }
  big:   { provider: azure-openai, deployment: gpt-5.4-mini, effort: high }
  chat:
    tiers: { easy: small, hard: big }          # by: rules (the default)
```

**Who decides.** With `by: rules`, the server decides at once, for free. A call is hard when:

- its input is longer than `long_input` tokens (4,000 by default);
- it offers tools;
- it holds code, arithmetic, or words such as *calculate*, *how many*, *compare*, *plan*, *explain why*;
- it asks three questions or more.

Everything else is easy. With `by: grader`, where `grader` is another model of the app, that model grades each question first. It costs one small call, and catches hard questions that the rules miss. When the grading call fails, the hard model answers.

### Learn from your own questions { #tier-examples }

!!! note "Needs AI App Server 4.5.0"

What is hard depends on the app and on its easy model. With `by: examples`, the server learns it from questions you label: each call's question is compared with them, and the five most alike vote.

```yaml
models:
  small:     { provider: local, model: qwen2.5-3b }
  big:       { provider: azure-openai, deployment: gpt-5.4-mini }
  embedding: { provider: azure-openai, deployment: text-embedding-3-small }
  chat:
    tiers:
      easy: small
      hard: big
      by: examples
      examples_file: tiers.yaml     # in the app folder
      # embedding: embedding        # the model that compares (the default)
      # min_similarity: 0.35        # less alike than this: the rules decide
```

**Write the examples with the easy model itself.** Give questions with known answers. The server asks the easy model each one: those it gets right become easy examples, the others hard.

```bash
aiapp model tier learn shop chat questions.yaml --out tiers.yaml
```

`questions.yaml` is a list of `{ q, a }`. A numeric answer must be the last number of the reply; a text answer must appear in it. Each question costs one answer from the easy model. In Admin, the app's **Models** page has the same form. You can also write `tiers.yaml` by hand, as a list of `{ q, tier }` with `tier` easy or hard, or put the list under `tiers.examples`.

**How it decides:**

- Long input and tools are hard, as with the rules.
- The examples are compared once with the embedding model, then each call compares one question. The comparison is in the call's usage, as an embedding.
- A tie between easy and hard goes to hard.
- A question unlike every example goes to the rules, and the reason says so. So does a call when the embedding model fails: the call still gets an answer.
- To see the nearest examples for a question, type it on the **Models** page, or run `aiapp model tier shop chat "QUESTION"`.

Up to 5,000 examples a model. Both kinds are needed. Each embedding model has its own scale of similarity: check a few unlike questions with `aiapp model tier`, and set `min_similarity` to suit.

**Measured** with Qwen2.5-3B on a laptop's CPU as the easy tier and gpt-5.4-mini as the hard one, on 80 questions: 40 lookups and 40 exact-answer questions. Each question was routed with examples learned from the other half:

| Way | Right | Sent to the local model |
|---|---|---|
| Always the hard tier | 85% | none |
| Always the easy tier | 45% | all |
| Tiers chosen by rules | 60% | 42 |
| Tiers chosen by examples | 80% | 30 |

- **The rules don't know what a small model can't do.** They sent it 21 questions it got wrong; the examples sent it 4.
- **The examples found a weakness nobody wrote down:** asked for an atomic number, the small model gave the atomic mass. Those questions became hard examples, and similar ones followed them.
- The results are in `bench/tiers/results-examples.md` in the repository.

**A single call can choose:** `tier="hard"` in Python, `{ tier: "hard" }` in JavaScript.

**What you see:**

- Each call's trace and audit record say which tier answered and why.
- Admin shows the tiers on the app's **Models** page. Type a question there to see which way the rules would send it.
- From the command line, `aiapp model tier APP chat "QUESTION"` shows the same.

**Measured** on 40 easy lookups and 40 hard exact-answer questions, with gpt-5.4-mini at low effort as the easy tier and at high effort as the hard one:

| Way | Right | Tokens |
|---|---|---|
| Always the hard tier | 98% | 22,068 |
| Always the easy tier | 95% | 11,288 |
| Tiers chosen by rules | 98% | 14,112 |
| Tiers chosen by a grading model | 92% | 34,468 |

- **The rules** kept the hard tier's pass rate with 36% fewer tokens.
- **The grading model** cost more than it saved: it used more tokens than the answers, and called almost every question easy.
- **Tiers pay off most** when the easy model is much cheaper than the hard one. Check with your own [evaluations](../build/testing.md).

The questions and results are in `bench/tiers` in the repository.

## How much text a model really handles { #context-check }

A provider states a context window. That doesn't mean the model reads all of it well: facts in the middle of a long text are often missed. The context check measures it. It hides a fact (a secret code) at the start, the middle and the end of ever longer texts, and asks for it. The texts are 1,000, 4,000 and 16,000 tokens long, then double up to the limit you give. The check stops at the first length where a fact is missed or the provider refuses the text.

```bash
aiapp model context APP chat --max 128000
```

In Admin, it is **How much text … really handles** on the app's **Models** page, with the last result.

- **It costs tokens:** a check up to 128,000 tokens sends about 735,000 tokens in all. The tool says how many before it starts, and the cost goes into the app's usage.
- **It takes minutes.** Each length is asked three times, one call after another.
- **Rate limits:** a deployment allowed fewer tokens a minute than the longest text can't be checked that far.
- The texts are the same on each run, so results can be compared over time and between models.
- The result is kept with the app and shown until the next check.
- **It measures finding one fact.** Using many facts at once, or reasoning across a long text, can fail at shorter lengths.

**Measured:** Azure OpenAI gpt-5.4-mini found the fact at the start, middle and end of every text up to 128,000 tokens. The check used 703,000 tokens and took 18 seconds. The first try stopped at 64,000 tokens on the deployment's rate limit. The check now waits and tries again.

## For operators: one model setup for all apps

Describe deployments once in `DATA_DIR/gateway.yaml`, with weighted routing, fallbacks and prices:

```yaml
deployments:
  gpt-east: { provider: azure-openai, deployment: gpt-4o, endpoint: "https://east.openai.azure.com", api_key_env: AZURE_EAST_KEY, weight: 3 }
  gpt-west: { provider: azure-openai, deployment: gpt-4o, endpoint: "https://west.openai.azure.com", api_key_env: AZURE_WEST_KEY }
  claude:   { provider: anthropic, model: claude-haiku-5-5 }
models:
  chat: { targets: [gpt-east, gpt-west], fallback: [claude] }
prices:
  anthropic/claude-haiku-5-5: { input: 0.1, output: 0.5 }    # USD per million tokens
```

Several inference servers of your own (for example vLLM instances) can share one logical model with `routing: prefix`. Requests that share a prompt prefix (a conversation, or the same long system prompt) then go to the same server, which reuses its KV cache:

```yaml
deployments:
  vllm-a: { provider: openai-compatible, model: llama-3.1-8b, endpoint: "http://gpu-a:8000/v1" }
  vllm-b: { provider: openai-compatible, model: llama-3.1-8b, endpoint: "http://gpu-b:8000/v1" }
models:
  chat: { targets: [vllm-a, vllm-b], routing: prefix }
```

Apps then refer to the logical name: `models: { chat: { use: chat } }`. After editing, run `aiapp gateway reload`. `aiapp gateway` shows each deployment's health (circuit breakers), its measured time to first token, the calls it has in progress, and the cache.

### Routing by request, latency and cost

One logical model can mix hardware and providers: a small model on CPUs, a local GPU model, a hosted model and an engine built for long contexts. The gateway then sends each request to the deployment that suits it.

**Conditions** on a deployment limit the requests it takes:

| Setting | The deployment takes |
|---|---|
| `max_prompt_tokens: N` | prompts up to about N tokens (its context window) |
| `min_prompt_tokens: N` | only prompts of at least N tokens (long-context engines, prefill-heavy work) |
| `max_output_tokens: N` | only requests that set `max_tokens` to N or less (classification, extraction) |

Prompts are estimated at four characters a token. A request no deployment takes fails with an error that says how long it was.

**Routing strategies:**

| `routing:` | Picks |
|---|---|
| `weighted` (default) | at random, by `weight` |
| `prefix` | the same deployment for requests that share a prompt prefix |
| `latency` | the deployment predicted to answer first: its measured time to first token, times the calls it is already serving |
| `cost` | the cheapest deployment predicted to answer within `latency_target_ms`, and the fastest if none can |

```yaml
deployments:
  classify: { provider: local, model: qwen-0.5b, max_prompt_tokens: 2000, max_output_tokens: 16 }
  local:    { provider: local, model: qwen-7b, max_prompt_tokens: 8000 }
  hosted:   { provider: openai, model: gpt-4o-mini }
  longctx:  { provider: openai-compatible, model: llama-3.1-70b, endpoint: "http://dynamo:8000/v1", min_prompt_tokens: 8001 }
models:
  chat: { targets: [classify, local, hosted, longctx], routing: cost, latency_target_ms: 1500 }
prices:
  openai/gpt-4o-mini: { input: 0.15, output: 0.6 }
```

With this setup:

- a short classification goes to the small model;
- a prompt over 8,000 tokens goes to the long-context engine;
- other chats go to the free local model while it answers within 1.5 seconds. When requests queue on it, they go to the hosted model.

Deployments without a price count as free, so give hosted ones their `prices:`. A deployment that hasn't been measured yet is tried and measured first.

**Budgets:** when an app has used 80% of a daily or monthly model budget (`aiapp quota set APP --daily-usd …`), its `cost`-routed models take the cheapest deployment even if it misses the latency target.

**Prefill/decode-split engines** (NVIDIA Dynamo, vLLM's disaggregated serving, llm-d) do their split inside the engine. Add each engine's OpenAI-compatible endpoint as a deployment, and use conditions to send it the requests it is built for.

### Model governance

An organization that approves models before teams use them can make the server enforce it. Add `governance:` to `gateway.yaml`:

```yaml
governance:
  approved:                       # provider/model patterns apps may name
    - "azure-openai/gpt-5.4-*"
    - "openai-compatible/llama3*"
  pinned: true                    # refuse floating aliases such as latest or :latest
  eval_gate: true                 # check model changes with the app's evals
  min_pass_rate: 0.9              # default 0.9
  cards:                          # what you recorded about each approved model
    azure-openai/gpt-5.4-mini:
      owner: platform team
      purpose: customer-facing chat and extraction
      limitations: no medical or legal advice
      data: Sweden Central; no retention by the provider
      evaluated: 2026-12-03
```

- **Approved models:** an app whose manifest names a provider and model that no pattern matches fails to deploy, and its fallbacks are checked too. Patterns match like file names (`*`, `?`); `*` doesn't cross a `/`. Models from the gateway's own deployments (`use: chat`) are yours and always pass.
- **Described AI systems:** with `require_ai_system: true`, apps must have an `ai_system:` block, a review that isn't overdue, and an impact assessment when their risk is high. See [AI governance](../operate/ai-governance.md#require-it-governancerequire_ai_system).
- **Pinned versions:** with `pinned: true`, model names ending in `latest` are refused, so a provider can't change a model under a running app.
- **The eval gate:** when a deploy changes an app's models, the server runs the app's `evals/*.yaml` (the cases [`aiapp eval`](../build/testing.md) runs) against the new version's workers before they take traffic, including any `judge:` criteria. Below `min_pass_rate`, the deploy is refused, the running version keeps serving with its own models, and the error names the failed cases. A deploy that changes models but has no evals is refused too. Deploys that don't change models, and an app's first deploy, skip the gate.
- **Many sites:** a fleet hub signs this block and its model store, and its sites apply both. See [many sites, one view](../operate/fleet.md).
- **Data residency:** `residency:` keeps sensitive calls on your own machines and lets the rest burst. See [keep data home, burst the rest](../operate/residency.md).
- **Model cards:** `aiapp gateway` lists the policy and each card, and `GET /admin/gateway` returns them as JSON.

After editing, run `aiapp gateway reload`. The policy applies to the next deploy. Apps already running keep their models.
