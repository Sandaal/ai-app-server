#!/usr/bin/env bash
# Measures the knowledge graph (ADR 0112) on questions whose answer spans
# documents: knowledge chat's hybrid search alone, and with graph:, on the
# same 54 documents and 27 questions (9 that need one document, 9 two, 9
# three). Needs Docker, the dev image (aiapp-dev) and an Azure OpenAI resource
# with a chat and an embedding deployment:
#
#   AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/graph/run.sh
#   CHAT=gpt-5.4-mini EMBED=text-embedding-3-small   the deployments (the defaults)
#   REPS=3                                           times each question is asked
#
# The set is in set/; make_set.py makes it again. Results go to
# bench/graph/results/TIMESTAMP/results.json.
set -euo pipefail
cd "$(dirname "$0")"
: "${AZURE_OPENAI_ENDPOINT:?set AZURE_OPENAI_ENDPOINT}" "${AZURE_OPENAI_API_KEY:?set AZURE_OPENAI_API_KEY}"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
OUT=results/$(date +%Y%m%d-%H%M%S); mkdir -p "$OUT"
docker run --rm -e AZURE_OPENAI_ENDPOINT -e AZURE_OPENAI_API_KEY -e CHAT="${CHAT:-gpt-5.4-mini}" -e EMBED="${EMBED:-text-embedding-3-small}" -e REPS="${REPS:-3}" \
  -v aiapp-gomod:/go/pkg/mod -v "$(host ../..):/src" -v "$(host .):/bench:ro" -v "$(host "$OUT"):/out" \
  aiapp-dev bash /bench/inside.sh
echo "results: bench/graph/$OUT/results.json"
