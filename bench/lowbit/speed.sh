#!/usr/bin/env bash
# R1 speed, on a quiet CPU: each model writes 128 tokens after the same short
# prompt, five times; prints the median tokens per second (prompt and output)
# from the server's own timings. Run it with nothing else busy.
set -u
cd "$(dirname "$0")"
NET=aiapp-r1; docker network create $NET >/dev/null 2>&1
LLAMA=ghcr.io/ggml-org/llama.cpp:server
THREADS=${THREADS:-6}
PROMPT="Write a short paragraph about why the sky is blue, for a curious ten-year-old."
speed() { # label image modelpath
  docker rm -f aiapp-r1-speed >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 docker run -d --name aiapp-r1-speed --network $NET -v aiapp-r1-models:/m $2 \
    -m $3 -c 2048 -t $THREADS --host 0.0.0.0 --port 8080 -np 1 >/dev/null
  for i in $(seq 1 180); do MSYS_NO_PATHCONV=1 docker run --rm --network $NET curlimages/curl -s aiapp-r1-speed:8080/health 2>/dev/null | grep -q '"ok"' && break; sleep 2; done
  MSYS_NO_PATHCONV=1 docker run --rm --network $NET python:3.12-slim python -c '
import json, statistics, sys, urllib.request
gen, pr = [], []
for i in range(6):
    body = json.dumps({"prompt": sys.argv[1], "n_predict": 128, "temperature": 0, "ignore_eos": True, "cache_prompt": False}).encode()
    t = json.load(urllib.request.urlopen(urllib.request.Request("http://aiapp-r1-speed:8080/completion", body, {"Content-Type": "application/json"}), timeout=600))["timings"]
    if i:  # the first warms up
        gen.append(t["predicted_per_second"]); pr.append(t["prompt_per_second"])
print(f"| {sys.argv[2]} | {statistics.median(gen):.1f} | {statistics.median(pr):.1f} |")
' "$PROMPT" "$1"
  docker rm -f aiapp-r1-speed >/dev/null 2>&1
}
echo "| Model | Tokens/s out | Prompt tokens/s |"
echo "|---|---|---|"
for q in Q8_0 Q4_K_M Q3_K_M IQ3_XS IQ2_M Q2_K; do
  speed qwen2.5-3b-$q $LLAMA /m/qwen/Qwen2.5-3B-Instruct-$q.gguf
done
speed bitnet-2b-tq2_0-llamacpp $LLAMA /m/bitnet-tq2/bitnet-b1.58-2B-4T-TQ2_0.gguf
docker image inspect aiapp-bitnet >/dev/null 2>&1 && speed bitnet-2b-i2_s-bitnetcpp aiapp-bitnet /m/bitnet-i2s/ggml-model-i2_s.gguf
