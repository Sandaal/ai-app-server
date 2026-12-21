# Local models (your own hardware)

The server can run models itself, so no data leaves your machines and calls cost nothing per token. It uses two inference engines:

- **llama.cpp on CPU:** any server or laptop. The Docker image includes it.
- **vLLM on NVIDIA or AMD GPUs.**

The server starts the engines, restarts them if they crash, and stops them when it stops. Apps call local models like any other model, and you can move an app between a hosted model and a local one by changing configuration only.

## 1. Get a model

!!! tip "In Admin"
    Select the server, then **Local models**. **Download** shows the progress, and goes on when you leave the page. The same page shows which models run and deletes the ones you no longer need. See [Admin](../operate/console.md#manage-the-server).

```bash
aiapp model list --catalog              # models the server can download by name
aiapp model pull qwen2.5-1.5b-instruct  # a chat model (1.1 GB)
aiapp model pull nomic-embed-text-v1.5  # an embedding model for document search (140 MB)
```

| Catalog model | Kind | Size | Good for |
|---|---|---|---|
| `qwen2.5-0.5b-instruct` | chat | 470 MB | tests, simple tasks, slow CPUs |
| `qwen2.5-1.5b-instruct` | chat | 1.1 GB | chat and tool calling on a CPU |
| `nomic-embed-text-v1.5` | embedding | 140 MB | document search (768 dimensions) |
| `bge-reranker-v2-m3` | re-ranking | 440 MB | [re-ranking search results](../build/storage.md#re-ranking), many languages |
| `jina-reranker-v1-tiny-en` | re-ranking | 37 MB | re-ranking English results, fast on a CPU |

The catalog models are Apache-2.0 licensed. Any other model in GGUF format works too: give its URL and SHA-256.

```bash
aiapp model pull llama-3.1-8b --url https://huggingface.co/…/Llama-3.1-8B-Instruct-Q4_K_M.gguf --sha256 9f3a…
```

!!! info "Every download is checked"
    The server checks each download's SHA-256 against the catalog or `--sha256`, and discards the file if they differ. A model is code the server runs, so a pull without a checksum is refused.

**Servers without internet access:** copy the file over, then import it with `aiapp model import NAME /path/to/model.gguf --sha256 …`. A folder works too, for vLLM models in the Hugging Face format.

Stored models live in `<data-dir>/models/`. `aiapp model list` shows them, and `aiapp model rm NAME` deletes one, unless a local model still uses it.

### From a cloud bucket { #buckets }

!!! note "Needs AI App Server 4.5.0"

Keep your models in your own bucket and pull them from there, the same way on every server:

```bash
aiapp secret set AWS_ACCESS_KEY_ID          # or AZURE_STORAGE_KEY for Azure Blob Storage
aiapp secret set AWS_SECRET_ACCESS_KEY
aiapp model pull support-7b --url s3://models/support/support-7b-q4.gguf --sha256 9f3a…
aiapp model pull qwen-vllm  --url s3://models/qwen2.5-7b/ --sha256 b5c7…          # a folder: ends in /
aiapp model pull support-7b --url azblob://myaccount/models/support-7b-q4.gguf --sha256 9f3a…
```

| Address | Reads | Credentials (secrets or environment) |
|---|---|---|
| `s3://BUCKET/KEY` | AWS S3, or an S3-compatible store such as MinIO | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`; `AWS_REGION`; `AWS_ENDPOINT_URL_S3` for another store |
| `azblob://ACCOUNT/CONTAINER/KEY` | Azure Blob Storage | `AZURE_STORAGE_KEY`; `AZURE_STORAGE_BLOB_ENDPOINT` for another endpoint |

- **Checked like every download.** Each file is fetched over a link that is valid for one hour, streamed to disk and checked against `--sha256`. A file or folder that doesn't match is discarded.
- **Folders.** A key ending in `/` brings every object under it, such as a vLLM model folder with its tokenizer. The checksum covers the whole folder: `aiapp model hash PATH` gives it for a local copy (and a file's SHA-256 for a file).
- **Keys stay out of sight.** Keys are read from the server's [secrets](../operate/secrets.md). The signed links appear in no log or error message.
- **In Admin**, **Local models → Download from a cloud bucket** takes a name, the address and the SHA-256, and shows the progress. Admin accepts only bucket addresses there. A link of any other kind needs `aiapp model pull --url`.
- **Fleets.** A [fleet](../operate/fleet.md)'s hub sends the models in its store to its sites, folder models included. So with a fleet, one pull from the bucket on the hub reaches every site.

### Versions and adapters { #adapters }

!!! note "Needs AI App Server 4.5.0"

A stored model can carry a version label, and an adapter (LoRA) names the model it is for:

```bash
aiapp model pull tiny-song --url s3://models/tiny/tiny-song-lora.gguf --sha256 6a05… --base tiny --version 1
# Pulled tiny-song (18.3 MB, sha256 verified).
# It is an adapter for tiny. Use it in gateway.yaml:
#   local:
#     tiny-song: { engine: llama.cpp, model: tiny, adapters: [tiny-song] }
aiapp model label tiny-song --base tiny --version 2     # a new label, no download
aiapp model list
# STORED     VERSION  ADAPTER FOR  SIZE     SHA256         SOURCE
# tiny       -        -            72.9 MB  94f9d6c72345…  s3://models/tiny/tiny-base.gguf
# tiny-song  2        tiny         18.3 MB  6a05dc300a23…  s3://models/tiny/tiny-song-lora.gguf
```

- **Running an adapter.** Run it with its model, under `local:`, with `adapters: [NAME]`. llama.cpp applies the adapters to every answer of that local model. Run the model a second time, without `adapters:`, to have both. vLLM serves each adapter as a model name of its own.
- **Checks.** An adapter must be for the model it runs with, and a model that has adapters can't be removed until they are.
- **Fleets.** Versions and bases travel with the models.

Tried with llama.cpp's own test models: a tiny Llama trained to continue Carl Sagan's *Pale Blue Dot*, and an adapter trained on a song. Both were pulled from Azure Blob Storage, and again from MinIO. Each local model was given "I see a little silhouetto":

| Local model | Wrote |
|---|---|
| `tiny` | love every and, and their everyone,,. saint,, and, being in and species a love species and species |
| `tiny-song` (with the adapter) | of a man / Scaramouche, Scaramouche, will you do the Fandango? / Thunderbolt |

The store keeps one copy of each name. To keep two versions side by side, pull them under two names.

## 2. Run it

Add the models to `gateway.yaml` in the data folder, under `local:`, then run `aiapp gateway reload` (or restart the server):

```yaml
local:
  qwen:  { engine: llama.cpp, model: qwen2.5-1.5b-instruct, context: 4096, threads: 8 }
  embed: { engine: llama.cpp, model: nomic-embed-text-v1.5, embeddings: true }
  rerank: { engine: llama.cpp, model: bge-reranker-v2-m3, rerank: true, context: 8192, parallel: 4 }
```

llama.cpp shares `context` among the `parallel` slots, and an embedding or re-ranking model must read each passage (with the question) in one slot. Above, each slot holds 2,048 tokens, which fits the server's document chunks. The server sets the matching batch size by itself.

`aiapp model list` shows each local model's state: `starting` while it loads, then `ready`.

| Setting | Meaning |
|---|---|
| `engine` | `llama.cpp` (CPU, or GPU with a CUDA build) or `vllm` (GPU) |
| `model` | one of: a stored model; a path to a `.gguf` file or a model folder; or, for vLLM, a Hugging Face id such as `Qwen/Qwen2.5-7B-Instruct`, which vLLM downloads itself |
| `context` | context length in tokens (llama.cpp default 4096) |
| `threads` | CPU threads (llama.cpp) |
| `parallel` | requests answered at once (llama.cpp slots) |
| `embeddings` | serve embeddings instead of chat (llama.cpp) |
| `rerank` | serve re-ranking (`/rerank`) instead of chat (llama.cpp; vLLM recognizes re-ranking models by itself) |
| `gpus` / `gpu_ids` | how many GPUs the model gets, or exactly which ones |
| `gpu_memory` | memory the model needs on each GPU, e.g. `20GB`; only GPUs that have it are used |
| `args`, `env` | extra engine arguments and environment variables |
| `replicas` | run this many engines for the model, each with its own GPUs (see below) |
| `routing` | how requests are spread over replicas: `prefix` (default) or `round-robin` |
| `cache_ram` | llama.cpp's RAM tier for evicted prompt caches, e.g. `4GB` (`"0"` turns it off; default 8 GB) |
| `adapters` | LoRA adapters to load with the model: stored adapters for it, or paths (at most 8; see [adapters](#adapters)) |

A model that isn't pulled yet waits, without blocking the others. `aiapp model list` shows it as `failed`, with the `aiapp model pull` command to run, and it starts as soon as the pull finishes.

## 3. Use it in apps

Directly, in the app's `ai-app.yaml`:

```yaml
models:
  chat:      { provider: local, model: qwen }
  embedding: { provider: local, model: embed }
```

Or through a logical model, so that apps never name the provider:

```yaml
# gateway.yaml
deployments:
  local-qwen: { provider: local, model: qwen }
  gpt:        { provider: openai, model: gpt-4o-mini }
models:
  chat: { targets: [local-qwen], fallback: [gpt] }   # local first; hosted if the engine is down
```

```yaml
# ai-app.yaml
models:
  chat: { use: chat }
```

To move every app from hosted to local, or back, change `targets:` and run `aiapp gateway reload`. The apps don't change.

Everything an app does with a model works with local models:

- streaming, structured output (`json`) and tool-calling agents (`run`);
- embeddings and document search;
- guardrails, budgets, logs and traces.

Calls made while an engine is loading wait for it, for up to 3 minutes. If an engine can't start, calls fail with a retryable error, so a `fallback:` takes over.

## Smaller files: fewer bits per weight { #fewer-bits }

A GGUF file comes in several sizes. The name says how many bits each weight keeps: `Q8_0` about 8, `Q4_K_M` about 4.5, `Q3_K_M` and `IQ3_XS` about 3, `Q2_K` and `IQ2_M` about 2.5. Smaller files need less memory and disk. Whether they are faster, and how much they lose, we measured with Qwen2.5-3B-Instruct on a laptop CPU (llama.cpp, 6 threads), on 40 lookups, 40 hard exact-answer questions and 20 extractions:

| File | Size | Lookups | Hard questions | Extraction | Tokens/s |
|---|---|---|---|---|---|
| Q8_0 | 3.1 GiB | 39 of 40 | 4 of 40 | 18 of 20 | 12.9 |
| **Q4_K_M** | 1.8 GiB | 40 of 40 | 7 of 40 | 20 of 20 | 16.1 |
| Q3_K_M | 1.5 GiB | 39 of 40 | 7 of 40 | 19 of 20 | 15.4 |
| IQ3_XS | 1.3 GiB | 40 of 40 | 8 of 40 | 20 of 20 | 9.3 |
| Q2_K | 1.2 GiB | 34 of 40 | 4 of 40 | 20 of 20 | 17.8 |
| IQ2_M | 1.1 GiB | 29 of 40 | 4 of 40 | 7 of 20 | 11.2 |

- **Use `Q4_K_M`** unless memory is short. It lost nothing against `Q8_0` here, and it is faster.
- **Short of memory, use a 3-bit file.** `Q3_K_M` and `IQ3_XS` kept their answers. `IQ3_XS` is the smallest that did, but on a CPU it is slower.
- **Avoid 2-bit files** for answers that matter: they missed lookups and, for `IQ2_M`, most extractions.
- **1.58-bit models** (BitNet b1.58 2B) were faster, about 24 tokens a second, but answered few questions right: 9 of 40 lookups at best. llama.cpp's own `TQ2_0` file gave nonsense. The server doesn't offer them.

A server serves any of these files the same way: give the file's URL to `aiapp model pull`. The questions, scripts and all results are in `bench/lowbit` in the repository.

## Faster answers for long contexts (context memory)

An engine keeps the computed prompt (its KV cache) for each conversation, so a follow-up question that starts with the same long context doesn't recompute it. The time to first token then falls from seconds to milliseconds. This holds for the same system prompt, retrieved documents and earlier turns. Two settings keep that cache useful:

- **Prefix-aware routing:** with `replicas: N`, each conversation keeps going to the replica that already holds its context. A new conversation goes to the replica with the fewest active conversations, and it moves only if its replica is much busier than the others.
- **A RAM tier:** when an engine's slots are full, older prompt caches move to RAM (`cache_ram`) instead of being discarded, and are restored on the next turn.

```yaml
local:
  qwen: { engine: llama.cpp, model: qwen2.5-1.5b-instruct, replicas: 2, parallel: 4, cache_ram: 4GB }
```

Measured with `scripts/bench-context.sh` (llama.cpp on 8 CPU cores, Qwen2.5 0.5B, six conversations with about 800 tokens of context each, asked in a random order):

| Setup | Warm time to first token (mean) | Cache hits |
|---|---|---|
| 2 replicas, round-robin | 1.21 s (p90 3.42 s) | 8 of 12 |
| 2 replicas, prefix routing | **0.08 s** (p90 0.08 s) | 12 of 12 |
| 1 replica with 1 slot, RAM tier off | 3.53 s | 1 of 12 |
| 1 replica with 1 slot, RAM tier 2 GB | **0.12 s** | 12 of 12 |

The same routing works across inference servers you run yourself (for example several vLLM instances): give the logical model `routing: prefix` in `gateway.yaml`, as shown in [Model providers](models.md). vLLM's own prefix caching is on by default.

## GPUs and vLLM

vLLM isn't in the Docker image, because GPU images are many gigabytes. Install it where the server runs (`pip install vllm`, see the [vLLM docs](https://docs.vllm.ai)), or point `--vllm` (or `AIAPP_VLLM`) at it.

```yaml
local:
  qwen7b:  { engine: vllm, model: Qwen/Qwen2.5-7B-Instruct, gpus: 1, gpu_memory: 20GB, context: 8192 }
  llama70: { engine: vllm, model: /models/Llama-3.1-70B-Instruct, gpus: 4 }   # tensor parallel over 4 GPUs
```

**How GPUs are given out:**

- **Detection:** the server finds the GPUs with `nvidia-smi`.
- **No sharing:** each GPU runs one model. A model with `gpus: N` gets its own N GPUs, and vLLM gets `--tensor-parallel-size N`.
- **Which GPUs:** the engine sees only its own, through `CUDA_VISIBLE_DEVICES` and `HIP_VISIBLE_DEVICES`.
- **Not enough GPUs:** if the GPUs can't hold every model, `aiapp gateway reload` refuses the change and says what is free.
- **AMD or other machines:** where `nvidia-smi` doesn't apply, list the GPUs with `AIAPP_GPUS=0:24GB,1:24GB`, or `2x80GB`. The same variable limits the server to some of a machine's GPUs.

!!! warning "Not yet tested on GPUs"
    The GPU features are tested against emulated GPUs. This covers how GPUs are given out, the vLLM command line and supervision. They have not yet been run on GPU hardware. CPU inference with llama.cpp is tested end to end with real models.

## Where things are

| What | Where |
|---|---|
| Stored models | `<data-dir>/models/NAME/` |
| Engine output (load errors, crashes) | `<data-dir>/logs/inference/NAME.log` |
| llama.cpp | `--llama-server` or `AIAPP_LLAMA_SERVER`; the Docker image has it at `/opt/llama/llama-server` |
| vLLM | `--vllm` or `AIAPP_VLLM` |

`aiapp backup` doesn't copy `<data-dir>/models`. After a restore, pull the models again; their checksums are in `gateway.yaml` or the catalog.
