#!/usr/bin/env bash
# Measures re-ranking on a public test set (BEIR SciFact: 5,183 abstracts,
# 300 questions with judged answers): hybrid search alone, then with each
# re-ranking model in the server's catalog. Everything runs on this machine's
# CPU, in the server image. Needs Docker and bash (Linux, macOS, or Git Bash).
#
#   bash bench/rerank/run.sh                  # results in bench/rerank/results/TIMESTAMP/
#   QUERIES=50 bash bench/rerank/run.sh       # a quicker, rougher run
#
#   AIAPP_IMAGE=...   the server image (default: built from this repo as aiapp-server:bench)
#   CANDIDATES=30     results each re-ranker reads (the server alone would use 4 x k, at least 20)
#   THREADS=8         CPU threads per engine
#
# The models (about 620 MB) and the dataset (about 3 MB) are kept in the
# Docker volume aiapp-rerank-cache between runs.
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
HERE=$(host .); ROOT=$(host ../..)
OUT=results/$(date +%Y%m%d-%H%M%S); mkdir -p "$OUT"; OUTH=$(host "$OUT")
IMAGE=${AIAPP_IMAGE:-aiapp-server:bench}
if [ -z "${AIAPP_IMAGE:-}" ]; then
  echo "building $IMAGE from this repository"
  docker build -q -t "$IMAGE" "$ROOT" >/dev/null
fi
docker run --rm --user 0 --entrypoint bash \
  -e QUERIES="${QUERIES:-0}" -e CANDIDATES="${CANDIDATES:-30}" -e THREADS="${THREADS:-8}" \
  -v aiapp-rerank-cache:/cache -v "$HERE:/bench:ro" -v "$OUTH:/out" \
  "$IMAGE" /bench/inside.sh
echo "report: bench/rerank/$OUT/report.md"
