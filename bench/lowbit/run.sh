#!/usr/bin/env bash
# Research R1: run each low-bit model in llama.cpp (and the official BitNet
# file in bitnet.cpp), on CPU, and measure it with driver.py.
#
#   bash bench/lowbit/run.sh            # models in the docker volume aiapp-r1-models
#
# Writes results/LABEL.json and results/LABEL.mem (peak memory in MiB).
set -u
cd "$(dirname "$0")"
mkdir -p results
NET=aiapp-r1; docker network create $NET >/dev/null 2>&1
LLAMA=ghcr.io/ggml-org/llama.cpp:server
THREADS=${THREADS:-6}
run() { # label image modelpath [extra args]
  local label=$1 image=$2 model=$3; shift 3
  [ -f results/$label.json ] && { echo "skip $label"; return; }
  docker rm -f aiapp-r1-llm >/dev/null 2>&1
  MSYS_NO_PATHCONV=1 docker run -d --name aiapp-r1-llm --network $NET -v aiapp-r1-models:/m $image \
    -m $model -c 4096 -t $THREADS --host 0.0.0.0 --port 8080 -np 1 "$@" >/dev/null
  for i in $(seq 1 180); do MSYS_NO_PATHCONV=1 docker run --rm --network $NET curlimages/curl -s aiapp-r1-llm:8080/health 2>/dev/null | grep -q '"ok"' && break; sleep 2; done
  peak=0
  ( while docker inspect aiapp-r1-llm >/dev/null 2>&1; do
      m=$(docker stats --no-stream --format '{{.MemUsage}}' aiapp-r1-llm 2>/dev/null | awk '{print $1}')
      v=$(echo "$m" | awk '/GiB/{sub("GiB","");printf "%d", $1*1024} /MiB/{sub("MiB","");printf "%d", $1}')
      [ -n "$v" ] && [ "$v" -gt "$peak" ] && { peak=$v; echo $peak > results/$label.mem; }
      sleep 3; done ) &
  mon=$!
  MSYS_NO_PATHCONV=1 docker run --rm --network $NET -v "$(cd .. && (pwd -W 2>/dev/null || pwd)):/bench" python:3.12-slim \
    python /bench/lowbit/driver.py http://aiapp-r1-llm:8080 $label /bench/lowbit/results/$label.json ${DRIVER_ARGS:-}
  docker rm -f aiapp-r1-llm >/dev/null 2>&1; kill $mon 2>/dev/null; wait $mon 2>/dev/null
}
for q in Q8_0 Q4_K_M Q3_K_M IQ3_XS IQ2_M Q2_K; do
  run qwen2.5-3b-$q $LLAMA /m/qwen/Qwen2.5-3B-Instruct-$q.gguf
done
run bitnet-2b-tq2_0-llamacpp $LLAMA /m/bitnet-tq2/bitnet-b1.58-2B-4T-TQ2_0.gguf
if docker image inspect aiapp-bitnet >/dev/null 2>&1; then
  run bitnet-2b-i2_s-bitnetcpp aiapp-bitnet /m/bitnet-i2s/ggml-model-i2_s.gguf
  # The same file, with the prompt in the model's own template (see driver.py)
  DRIVER_ARGS=--bitnet-template run bitnet-2b-i2_s-bitnetcpp-template aiapp-bitnet /m/bitnet-i2s/ggml-model-i2_s.gguf
fi
echo LOWBIT-DONE
