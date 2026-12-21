#!/usr/bin/env bash
# Runs in the dev container (run.sh starts it): two apps over the same
# documents, kbase (hybrid search) and kgraph (the same with graph:), answer
# every question with knowledge chat's own code. Needs AZURE_OPENAI_ENDPOINT
# and AZURE_OPENAI_API_KEY.
set -u
PY=/opt/venv/bin/python
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done
E=${AZURE_OPENAI_ENDPOINT%/}
for name in kbase kgraph; do
  mkdir -p /tmp/$name/docs && cp /bench/set/docs/*.md /tmp/$name/docs/ && cd /tmp/$name
  cat > handlers.py <<'PYH'
import aiapp.blueprints.knowledge_chat as kc
from aiapp import app

given = {}  # what the graph added, by question
_passages = kc.graph_passages

async def _keep(question, hits, filter=None):
    given[question] = out = await _passages(question, hits, filter)
    return out

kc.graph_passages = _keep

async def ask(req):
    q = req.json()["question"]
    text = "".join([t async for t in kc.answer(q, "", [])])
    return {"answer": text, "facts": " ".join(" ".join(g["facts"] + g["quotes"]) for g in given.pop(q, []))}

async def stats(req):
    return await app.graph.stats() if app.manifest.get("graph") else {}
PYH
  cat > ai-app.yaml <<YAML
app: $name
version: "1"
models:
  chat: {provider: azure-openai, endpoint: "$E", deployment: ${CHAT:-gpt-5.4-mini}, api_key_env: AZURE_OPENAI_API_KEY}
  embedding: {provider: azure-openai, endpoint: "$E", deployment: ${EMBED:-text-embedding-3-small}, api_key_env: AZURE_OPENAI_API_KEY}
sources:
  - path: ./docs
routes:
  - {path: /ask, handler: handlers:ask}
  - {path: /stats, handler: handlers:stats}
YAML
  [ $name = kgraph ] && echo "graph: {model: chat}" >> ai-app.yaml
  aiapp deploy >/tmp/deploy-$name.log 2>&1 || { cat /tmp/deploy-$name.log; exit 1; }
done
began=$(date +%s)
for i in $(seq 1 600); do r=$(curl -s -X POST 127.0.0.1:8080/apps/kgraph/stats); echo "$r" | grep -q '"documents": 54' && break; sleep 2; done
echo "graph: $r after $(( $(date +%s) - began ))s"; echo "$r" > /out/graph-stats.json
sleep 5
cp -r /tmp/home/.aiapp /out/aiappdata 2>/dev/null
$PY /bench/score.py /bench/set/questions.json /out "${REPS:-3}"
for name in kbase kgraph; do aiapp usage $name 2>/dev/null | tee /out/usage-$name.txt | tail -6; done
grep -iE "error|warn" /tmp/serve.log | grep -iv "deprecat" | tail -5
kill $S
