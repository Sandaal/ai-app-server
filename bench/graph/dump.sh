#!/usr/bin/env bash
# Dumps the stored graph and embeddings of its facts and the questions, for
# trying ways to walk it offline (tune.py).
set -u
PY=/opt/venv/bin/python
cd /src && go build -buildvcs=false -o /usr/local/bin/aiapp ./core/cmd/aiapp || exit 1
export AIAPP_PYTHON=$PY HOME=/tmp/home; mkdir -p $HOME/.aiapp
cp -r /out/aiappdata/. $HOME/.aiapp/ && rm -f $HOME/.aiapp/admin.sock
aiapp serve --python-sdk /src/sdk/python 2>>/tmp/serve.log & S=$!
for i in $(seq 1 100); do curl -s 127.0.0.1:8080/healthz >/dev/null && [ -S "$HOME/.aiapp/admin.sock" ] && break; sleep 0.1; done
E=${AZURE_OPENAI_ENDPOINT%/}
mkdir -p /tmp/kgraph/docs && cp /bench/set/docs/*.md /tmp/kgraph/docs/ && cd /tmp/kgraph
cat > handlers.py <<'PYH'
from aiapp import app
async def dump(req):
    ents = await app.graph.search("", limit=0)
    edges, seen = [], set()
    for e in ents:
        w = await app.graph.neighbors(e["id"], hops=1, limit=180)
        for ed in w["edges"]:
            k = (ed["from"], ed["relation"], ed["to"])
            if k not in seen:
                seen.add(k); edges.append(ed)
    return {"entities": [{"id": e["id"], "name": e["name"], "type": e["type"], "aliases": e.get("aliases") or []} for e in ents], "edges": edges}
async def hits(req):
    from aiapp.blueprints.knowledge_chat import TOP_K, MIN_SIMILARITY, MIN_KEYWORD
    q = req.json()["question"]
    hs = [h for h in await app.vectors.search("sources", q, k=TOP_K, mode="hybrid") if h.similarity >= MIN_SIMILARITY or h.keyword >= MIN_KEYWORD]
    return {"hits": [h.id for h in hs], "sources": [h.metadata.get("source") for h in hs], "named": [e["id"] for e in await app.graph.find(q)]}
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
  - {path: /dump, handler: handlers:dump}
  - {path: /hits, handler: handlers:hits}
graph: {model: chat}
YAML
aiapp deploy >/dev/null 2>&1; sleep 3
$PY - <<'PYD'
import json, os, time, urllib.request
post = lambda p, b: json.load(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8080/apps/kgraph" + p, data=json.dumps(b).encode(), headers={"Content-Type": "application/json"})))
g = post("/dump", {})
qs = json.load(open("/bench/set/questions.json"))
for q in qs:
    q.update(post("/hits", {"question": q["question"]}))
E = os.environ["AZURE_OPENAI_ENDPOINT"].rstrip("/")
def embed(texts):
    out = []
    for i in range(0, len(texts), 300):
        req = urllib.request.Request(f"{E}/openai/deployments/text-embedding-3-small/embeddings?api-version=2024-10-21",
              data=json.dumps({"input": texts[i:i+300]}).encode(), headers={"Content-Type": "application/json", "api-key": os.environ["AZURE_OPENAI_API_KEY"]})
        for t in range(6):
            try:
                out += [d["embedding"] for d in json.load(urllib.request.urlopen(req))["data"]]; break
            except urllib.error.HTTPError:
                time.sleep(9)
    return out
texts = [f'{e["from_name"]} {e["relation"].replace("_", " ")} {e["to_name"]}. {e["sources"][0].get("quote", "")}' for e in g["edges"]]
g["edge_vec"] = embed(texts)
g["q_vec"] = embed([q["question"] for q in qs])
g["questions"] = qs
json.dump(g, open("/out/graph.json", "w"))
print(len(g["entities"]), "entities", len(g["edges"]), "edges")
PYD
grep -iE "panic|error|Traceback" /tmp/serve.log | grep -v "job finished" | tail -6
kill $S
