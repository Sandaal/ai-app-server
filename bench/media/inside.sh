#!/usr/bin/env bash
# Runs in the dev container (run.sh starts it): a real server indexes the set
# with media: on and the real models, then each question is searched and
# answered. Needs AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY.
# BASELINE=1: the same app without media:, for comparison.
set -u
PY=/opt/venv/bin/python
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done

mkdir -p /tmp/bench/docs && cp /bench/set/docs/* /tmp/bench/docs/ && cd /tmp/bench
E=${AZURE_OPENAI_ENDPOINT%/}
cat > ai-app.yaml <<YAML
app: mediabench
version: "1"
models:
  chat: {provider: azure-openai, endpoint: "$E", deployment: ${CHAT:-gpt-5.4-mini}, api_key_env: AZURE_OPENAI_API_KEY}
  embedding: {provider: azure-openai, endpoint: "$E", deployment: text-embedding-3-small, api_key_env: AZURE_OPENAI_API_KEY}
  speech: {provider: azure-openai, endpoint: "$E", deployment: ${SPEECH:-whisper}, api_key_env: AZURE_OPENAI_API_KEY}
$([ "${BASELINE:-}" = 1 ] || echo "media: {pictures: chat, recordings: speech}")
sources:
  - path: ./docs
routes:
  - {path: /ask, handler: handlers:ask}
  - {path: /dump, handler: handlers:dump}
YAML
cat > handlers.py <<'PYH'
from aiapp import app
from aiapp.blueprints.knowledge_chat import SYSTEM_PROMPT, context_block

async def ask(req):
    q = req.json()["q"]
    hits = await app.vectors.search("sources", q, k=3, mode="hybrid")
    context, cites = context_block(hits)
    answer = await app.models.chat.complete(q, system=SYSTEM_PROMPT + context)
    return {"answer": answer, "hits": [{"text": h.text, **h.metadata} for h in hits], "citations": cites}

async def dump(req):
    hits = await app.vectors.search("sources", req.json()["q"], k=100, mode="keyword")
    return {"hits": [{"text": h.text, **h.metadata} for h in hits]}
PYH
began=$(date +%s)
aiapp deploy >/tmp/deploy.log 2>&1 || { cat /tmp/deploy.log; exit 1; }
# Indexing runs in the background: wait until every document is in.
for i in $(seq 1 600); do
  n=$(curl -s -X POST 127.0.0.1:8080/apps/mediabench/dump -H 'Content-Type: application/json' \
      -d '{"q": "chart recording picture report review call briefing standup"}' |
      $PY -c 'import json,sys; print(len({h["source"] for h in json.load(sys.stdin)["hits"]}))' 2>/dev/null || echo 0)
  [ "$n" -ge "$( [ "${BASELINE:-}" = 1 ] && ls docs | grep -cE 'pdf|docx' || ls docs | wc -l)" ] && break; sleep 1
done
echo "indexed $n documents in $(( $(date +%s) - began ))s"
$PY /bench/score.py /bench/set/questions.json /out
aiapp usage mediabench 2>/dev/null | tee /out/usage.txt | tail -12
grep -iE "error|warn" /tmp/serve.log | grep -iv "deprecat" | tail -5
kill $S
