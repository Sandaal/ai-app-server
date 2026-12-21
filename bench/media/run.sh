#!/usr/bin/env bash
# Measures charts, pictures and recordings in search (ADR 0109) with real
# models: a set of 9 charts (picture files, drawn charts in a PDF, a chart
# pictured in a Word file) and 3 recordings, with 27 questions whose answers
# are known. Needs Docker, the dev image (aiapp-dev) and an Azure OpenAI
# resource with a vision chat deployment, text-embedding-3-small and whisper:
#
#   AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/media/run.sh
#   CHAT=gpt-5.4-mini SPEECH=whisper   deployment names (these are the defaults)
#   BASELINE=1                          the same app without media:, for comparison
#
# The set is in set/; make_set.py remakes it (matplotlib, espeak-ng, ffmpeg).
# Results go to bench/media/results/TIMESTAMP/report.md.
set -euo pipefail
cd "$(dirname "$0")"
: "${AZURE_OPENAI_ENDPOINT:?set AZURE_OPENAI_ENDPOINT}" "${AZURE_OPENAI_API_KEY:?set AZURE_OPENAI_API_KEY}"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
OUT=results/$(date +%Y%m%d-%H%M%S); mkdir -p "$OUT"
docker run --rm -e AZURE_OPENAI_ENDPOINT -e AZURE_OPENAI_API_KEY -e BASELINE="${BASELINE:-}" -e CHAT="${CHAT:-gpt-5.4-mini}" -e SPEECH="${SPEECH:-whisper}" \
  -v aiapp-gomod:/go/pkg/mod -v "$(host ../..):/src" -v "$(host .):/bench:ro" -v "$(host "$OUT"):/out" \
  aiapp-dev bash /bench/inside.sh
echo "report: bench/media/$OUT/report.md"
