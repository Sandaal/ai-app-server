#!/usr/bin/env bash
# Runs in the dev container (run.sh starts it): a real server runs the
# insights blueprint over the set's CSV files with a real model, and every
# question is asked. BASELINE=1: the same app without metrics, its rules in
# instructions only. Needs AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY.
set -u
PY=/opt/venv/bin/python
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done

mkdir -p /tmp/bench/data && cp /bench/set/data/*.csv /tmp/bench/data/ && cd /tmp/bench
E=${AZURE_OPENAI_ENDPOINT%/}
cat > ai-app.yaml <<YAML
app: insightsbench
version: "1"
blueprint: insights
models:
  chat: {provider: azure-openai, endpoint: "$E", deployment: ${CHAT:-gpt-5.4-mini}, api_key_env: AZURE_OPENAI_API_KEY}
insights:
  files: [./data/]
  max_steps: 8
  instructions: >-
    Revenue is total minus discount, on paid orders only: refunded and cancelled orders don't count.
    An order counts only when it is paid. Average order value is revenue divided by paid orders.
    Active customers are customers with at least one paid order in the period.
    The refund rate is refunded orders divided by paid and refunded orders, as a percentage.
    Fiscal years start on 1 July: fiscal year 2026 runs from 2025-07-01 to 2026-06-30.
    Amounts are in EUR. Countries are ISO codes: DE, FR, NL, SE.
YAML
[ "${BASELINE:-}" = 1 ] || cat /bench/metrics.yaml >> ai-app.yaml
aiapp deploy >/tmp/deploy.log 2>&1 || { cat /tmp/deploy.log; exit 1; }
$PY /bench/score.py /bench/set/questions.json /out
aiapp usage insightsbench 2>/dev/null | tee /out/usage.txt | tail -12
grep -iE "error|warn" /tmp/serve.log | grep -iv "deprecat" | tail -5
kill $S
