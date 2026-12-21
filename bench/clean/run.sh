#!/usr/bin/env bash
# Measures app.clean's duplicate finding on Febrl (Christen, 2008), the
# record-linkage test sets shipped with the recordlinkage package: people
# with typos, missing values and swapped fields, and known duplicates.
#   febrl3: 5,000 records of 2,000 people (3,000 are duplicates)
#   febrl4: 5,000 people, then 5,000 duplicates of them, one each
# Each record goes through app.table("people").clean; the records held for
# review are decided from the truth, as a careful person would. Needs Docker
# and the dev image (aiapp-dev); no model, no network but pip.
#
#   bash bench/clean/run.sh                      # the default thresholds; results in bench/clean/results/TIMESTAMP/
#   SAME=0.72 REVIEW=0.54 bash bench/clean/run.sh   # other thresholds (duplicates: same, review)
set -euo pipefail
cd "$(dirname "$0")"
export MSYS_NO_PATHCONV=1
host() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
OUT=results/$(date +%Y%m%d-%H%M%S); mkdir -p "$OUT"
docker run --rm -e SAME="${SAME:-}" -e REVIEW="${REVIEW:-}" -e DATASETS="${DATASETS:-febrl3 febrl4}" -v aiapp-gomod:/go/pkg/mod -v "$(host ../..):/src" -v "$(host .):/bench:ro" -v "$(host "$OUT"):/out" \
  aiapp-dev bash /bench/inside.sh
echo "results: bench/clean/$OUT"
