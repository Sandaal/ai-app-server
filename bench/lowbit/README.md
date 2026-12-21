# Low-bit models (research R1)

Are models with fewer bits per weight good enough, and faster, on a CPU? One model at six sizes, Qwen2.5-3B-Instruct from Q8_0 down to IQ2_M, and the 1.58-bit BitNet b1.58 2B4T, in two engines:

- llama.cpp (`ghcr.io/ggml-org/llama.cpp:server`), for every file, the BitNet `TQ2_0` file included;
- bitnet.cpp, Microsoft's engine for BitNet, built by `bitnet.Dockerfile`, with the official `I2_S` file.

Three exact-answer sets, greedy decoding:

| Set | Questions | From |
|---|---|---|
| Lookups | 40 | `bench/tiers/easy.yaml` |
| Hard questions | 40 | `bench/attempts/questions.yaml`: weekdays of dates, multiplications, letter counts |
| Extraction | 20 | invoices written by `driver.py` (seed 7): six fields as JSON |

## Results

Measured 2026-12-19 on a laptop CPU, 6 threads, in Docker. Quality and memory from `run.sh`; speed from `speed.sh` (128 tokens after a short prompt, median of five, with nothing else running).

| Model | File | Lookups | Hard | Extraction | Tokens/s out | Prompt tokens/s |
|---|---|---|---|---|---|---|
| Qwen2.5-3B Q8_0 | 3.06 GiB | 39 of 40 | 4 of 40 | 18 of 20 | 12.9 | 50.0 |
| Qwen2.5-3B Q4_K_M | 1.80 GiB | 40 of 40 | 7 of 40 | 20 of 20 | 16.1 | 78.6 |
| Qwen2.5-3B Q3_K_M | 1.48 GiB | 39 of 40 | 7 of 40 | 19 of 20 | 15.4 | 46.0 |
| Qwen2.5-3B IQ3_XS | 1.30 GiB | 40 of 40 | 8 of 40 | 20 of 20 | 9.3 | 32.0 |
| Qwen2.5-3B Q2_K | 1.19 GiB | 34 of 40 | 4 of 40 | 20 of 20 | 17.8 | 35.8 |
| Qwen2.5-3B IQ2_M | 1.06 GiB | 29 of 40 | 4 of 40 | 7 of 20 | 11.2 | 30.1 |
| BitNet 2B, TQ2_0, llama.cpp | 0.83 GiB | 1 of 40 | 3 of 40 | 0 of 20 | 25.2 | 88.2 |
| BitNet 2B, I2_S, bitnet.cpp | 1.11 GiB | 9 of 40 | 0 of 40 | 0 of 20 | 23.2 | 135.6 |
| BitNet 2B, I2_S, bitnet.cpp, its chat template | 1.11 GiB | 6 of 40 | 1 of 40 | 0 of 20 | | |

`results/` holds each run's answers (three samples a set), peak memory and the file sizes. `python summarize.py` prints the quality table.

## What we learned

- **4 bits lose nothing here.** Q4_K_M matched or beat Q8_0 on every set, and was faster: on a CPU, reading fewer bytes matters more than the arithmetic.
- **3 bits are usable.** Q3_K_M and IQ3_XS kept their answers. The `IQ` files are slower on a CPU than the `K` files of the same size: their weights cost more to unpack.
- **2 bits start to break:** Q2_K missed 6 lookups; IQ2_M missed 11 and most extractions.
- **1.58-bit BitNet isn't ready for answers that matter.** It is about 1.5 times as fast, but a 2B model trained at 1.58 bits answered few questions right. In mainline llama.cpp its `TQ2_0` file gave nonsense even on plain completion. bitnet.cpp worked, but its server doesn't apply the model's chat template; written out by hand, the template didn't help.
- **The hard questions are hard for any 3B model** (4 to 8 of 40): small differences there are noise.

So the server keeps offering any GGUF file through llama.cpp, recommends Q4_K_M, and 3-bit files when memory is short. It doesn't ship bitnet.cpp. See [Local models: smaller files](../../site/docs/install/local-models.md#fewer-bits).

## Run it

The model files go in the Docker volume `aiapp-r1-models` (`/m/qwen/Qwen2.5-3B-Instruct-*.gguf`, `/m/bitnet-tq2/…`, `/m/bitnet-i2s/…`). Build bitnet.cpp once with `docker build -f bitnet.Dockerfile -t aiapp-bitnet .`. Then:

```bash
bash run.sh      # quality and memory, about an hour on a laptop
bash speed.sh    # speed; run it with nothing else busy
```
