#!/usr/bin/env bash
# Dumps what the graph gives each question (for looking into misses).
set -u
PY=/opt/venv/bin/python
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
[ -d /out/aiappdata ] && cp -r /out/aiappdata/. $HOME/.aiapp/ && rm -f $HOME/.aiapp/admin.sock
aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done
E=${AZURE_OPENAI_ENDPOINT%/}
mkdir -p /tmp/kgraph/docs && cp /bench/set/docs/*.md /tmp/kgraph/docs/ && cd /tmp/kgraph
cat > handlers.py <<'PYH'
from aiapp import app
from aiapp.blueprints.knowledge_chat import graph_passages, TOP_K, MIN_SIMILARITY, MIN_KEYWORD
async def ctx(req):
    q = req.json()["question"]
    hits = [h for h in await app.vectors.search("sources", q, k=TOP_K, mode="hybrid") if h.similarity >= MIN_SIMILARITY or h.keyword >= MIN_KEYWORD]
    c = await app.graph.context(q, passages=[h.id for h in hits])
    return {"hits": [h.metadata.get("source") for h in hits], "named": [e["name"] for e in c.get("entities") or []], "top": [f["text"] for f in (c.get("facts") or [])[:12]],
            "facts": [f["text"] + " @" + f["source"] for f in c.get("facts") or []], "extra": await graph_passages(q, hits)}
async def stats(req):
    return await app.graph.stats()
PYH
cat > ai-app.yaml <<YAML
app: kgraph
version: "1"
models:
  chat: {provider: azure-openai, endpoint: "$E", deployment: gpt-5.4-mini, api_key_env: AZURE_OPENAI_API_KEY}
  embedding: {provider: azure-openai, endpoint: "$E", deployment: text-embedding-3-small, api_key_env: AZURE_OPENAI_API_KEY}
sources:
  - path: ./docs
routes:
  - {path: /ctx, handler: handlers:ctx}
  - {path: /stats, handler: handlers:stats}
graph: {model: chat}
YAML
aiapp deploy >/dev/null 2>&1
for i in $(seq 1 600); do r=$(curl -s -X POST 127.0.0.1:8080/apps/kgraph/stats); echo "$r" | grep -q '"documents": 54' && break; sleep 2; done
sleep 3
[ -d /out/aiappdata ] || cp -r /tmp/home/.aiapp /out/aiappdata 2>/dev/null
$PY - <<'PYD'
import json, time, urllib.error, urllib.request
qs = json.load(open("/bench/set/questions.json"))
out = []
for q in qs:
    req = urllib.request.Request("http://127.0.0.1:8080/apps/kgraph/ctx", data=json.dumps({"question": q["question"]}).encode(), headers={"Content-Type": "application/json"})
    for attempt in range(5):
        try:
            r = json.load(urllib.request.urlopen(req)); break
        except urllib.error.HTTPError:
            time.sleep(9)
    r["q"] = q; out.append(r)
json.dump(out, open("/out/debug.json", "w"), indent=1)
PYD
grep -iE "panic|error" /tmp/serve.log | grep -v "job finished" | tail -8
kill $S
