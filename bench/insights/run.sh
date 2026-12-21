#!/usr/bin/env bash
# Measures questions to charts (ADR 0111) with a real model: the insights
# blueprint over a shop's orders and customers (CSV files), 27 questions whose
# answers follow business rules (refunds, discounts, fiscal years, active
# customers). Needs Docker, the dev image (aiapp-dev) and an Azure OpenAI
# resource with a chat deployment:
#
#   AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/insights/run.sh
#   CHAT=gpt-5.4-mini   the deployment (the default)
#   BASELINE=1          the same app without metrics: its rules only as instructions
#
# The set is in set/; make_set.py makes it again. Results go to
# bench/insights/results/TIMESTAMP/results.json.
set -euo pipefail
cd "$(dirname "$0")"
: "${AZURE_OPENAI_ENDPOINT:?set AZURE_OPENAI_ENDPOINT}" "${AZURE_OPENAI_API_KEY:?set AZURE_OPENAI_API_KEY}"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
OUT=results/$(date +%Y%m%d-%H%M%S)${BASELINE:+-baseline}; mkdir -p "$OUT"
docker run --rm -e AZURE_OPENAI_ENDPOINT -e AZURE_OPENAI_API_KEY -e BASELINE="${BASELINE:-}" -e CHAT="${CHAT:-gpt-5.4-mini}" \
  -v aiapp-gomod:/go/pkg/mod -v "$(host ../..):/src" -v "$(host .):/bench:ro" -v "$(host "$OUT"):/out" \
  aiapp-dev bash /bench/inside.sh
echo "results: bench/insights/$OUT/results.json"
