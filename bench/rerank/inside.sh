#!/usr/bin/env bash
# Runs inside the server image (see run.sh): starts a server with an
# embedding model and two re-rankers, deploys the benchmark app, loads
# SciFact and runs the questions.
set -euo pipefail
export HOME=/tmp/home AIAPP_DATA_DIR=/tmp/home/.aiapp
mkdir -p "$AIAPP_DATA_DIR" /cache/models
ln -sfn /cache/models "$AIAPP_DATA_DIR/models"
T=${THREADS:-8}
cat > "$AIAPP_DATA_DIR/gateway.yaml" <<EOF
local:
  embed: { engine: llama.cpp, model: nomic-embed-text-v1.5, embeddings: true, threads: $T, context: 8192, parallel: 4 }
  bge:   { engine: llama.cpp, model: bge-reranker-v2-m3, rerank: true, threads: $T, context: 8192, parallel: 4 }
  tiny:  { engine: llama.cpp, model: jina-reranker-v1-tiny-en, rerank: true, threads: $T, context: 8192, parallel: 4 }
EOF
aiapp serve --addr 127.0.0.1:8080 >/out/serve.log 2>&1 &
for i in $(seq 1 100); do [ -S "$AIAPP_DATA_DIR/admin.sock" ] && break; sleep 0.2; done
for m in nomic-embed-text-v1.5 bge-reranker-v2-m3 jina-reranker-v1-tiny-en; do
  aiapp model pull "$m" >/dev/null
done
for i in $(seq 1 300); do aiapp model list 2>/dev/null | grep -E "^(embed|bge|tiny) " | grep -vq ready || break; sleep 1; done
aiapp model list | tee /out/models.txt
aiapp version > /out/version.txt
mkdir -p /tmp/app && cp /bench/app/* /tmp/app/ && (cd /tmp/app && aiapp deploy . >/out/deploy.log 2>&1)
python /bench/driver.py
