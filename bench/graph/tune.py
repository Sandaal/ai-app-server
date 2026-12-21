"""Tries ways to walk the graph offline, on dump.sh's graph.json: for each
question, is the fact that holds the answer among the passages knowledge chat
would add? Not part of the benchmark."""
import json, math, statistics, sys
from collections import defaultdict
g = json.load(open(sys.argv[1]))
E = g["edges"]; V = g["edge_vec"]; names = {e["id"]: e["name"] for e in g["entities"]}
def cos(a, b): return sum(x*y for x, y in zip(a, b)) / math.sqrt(sum(x*x for x in a) * sum(y*y for y in b))
adj = defaultdict(list)
for i, e in enumerate(E):
    adj[e["from"]].append(i); adj[e["to"]].append(i)
deg = {k: len(v) for k, v in adj.items()}
print("degrees (top):", sorted(((d, names.get(k)) for k, d in deg.items()), reverse=True)[:14])
print("median degree:", statistics.median(deg.values()))

def embed(texts):
    import os, time, urllib.request, urllib.error
    E_ = os.environ["AZURE_OPENAI_ENDPOINT"].rstrip("/")
    req = urllib.request.Request(f"{E_}/openai/deployments/text-embedding-3-small/embeddings?api-version=2024-10-21",
          data=json.dumps({"input": texts}).encode(), headers={"Content-Type": "application/json", "api-key": os.environ["AZURE_OPENAI_API_KEY"]})
    for t in range(6):
        try:
            return [d["embedding"] for d in json.load(urllib.request.urlopen(req))["data"]]
        except urllib.error.HTTPError:
            time.sleep(9)

def stripped(q):
    t = q["question"]
    for n in q["named"]:
        t = t.replace(names.get(n, "\0"), "")
    return t

def run(q, qv, hub=27, width=9, hops=3, norm="first", passage_seed=0.5, degpen=0.0, later=None):
    sims_all = {}
    score, asked = {}, set(q["named"])
    for n in q["named"]: score[n] = 1.0
    hitset = set(q["hits"])
    found = {x for i, e in enumerate(E) for s in e["sources"] for x in (e["from"], e["to"]) if f'{s["doc"]}#{s["chunk"]}' in hitset}
    for n in found: score.setdefault(n, passage_seed)
    frontier = sorted(score, key=lambda k: (-score[k], k)); done = set(); seen = set(); out = []
    lo = hi = None
    for step in range(hops):
        batch = []
        for n in frontier:
            done.add(n)
            if n not in asked and deg.get(n, 0) > hub: continue
            for i in adj[n]:
                if i not in seen: seen.add(i); batch.append((i, n))
        if not batch: break
        sims = [cos(later if (later is not None and step > 0) else qv, V[i]) for i, _ in batch]
        if norm == "first" and step == 0 or norm == "each" or lo is None:
            ss = sorted(sims); lo, hi = ss[len(ss)//2], ss[-1]
        reached = {}
        for (i, via), s in zip(batch, sims):
            sp = 0.02 if hi <= lo or s <= lo else min(1, max(0.02, (s-lo)/(hi-lo)))
            e = E[i]; other = e["to"] if e["from"] == via else e["from"]
            sc = score[via] * sp / (1 + degpen * math.log(1 + deg.get(other, 1)))
            out.append((sc, i))
            if sc > score.get(other, 0): score[other] = sc
            if other not in done and sc > reached.get(other, 0): reached[other] = sc
        frontier = sorted(reached, key=lambda k: -reached[k])[:width]
    out.sort(key=lambda x: -x[0])
    return [i for _, i in out]

def best_first(q, qv, hub=27, hops=3, passage_seed=0.5, cap=300, lo_q=0.5, floor=0.02):
    import heapq
    score, asked = {}, set(q["named"])
    for n in q["named"]: score[n] = 1.0
    hitset = set(q["hits"])
    found = {x for e in E for s in e["sources"] for x in (e["from"], e["to"]) if f'{s["doc"]}#{s["chunk"]}' in hitset}
    for n in found: score.setdefault(n, passage_seed)
    # candidates: up to hops steps from every seed, not through hubs
    depth = {n: 0 for n in score}; cand = []; seen = set(); frontier = list(score)
    for d in range(hops):
        nxt = []
        for n in frontier:
            if n not in asked and deg.get(n, 0) > hub: continue
            for i in adj[n]:
                if i in seen: continue
                seen.add(i); cand.append(i)
                e = E[i]
                for o in (e["from"], e["to"]):
                    if o not in depth: depth[o] = d + 1; nxt.append(o)
        frontier = nxt
        if len(cand) >= cap: break
    sims = {i: cos(qv, V[i]) for i in cand}
    vals = sorted(sims.values()) or [0]
    lo, hi = vals[int(len(vals) * lo_q)] if vals else 0, vals[-1]
    sp = {i: (floor if hi <= lo or s <= lo else min(1, max(floor, floor + (1 - floor) * (s - lo) / (hi - lo)))) for i, s in sims.items()}
    cset = set(cand)
    best = dict(score); escore = {}
    heap = [(-v, n) for n, v in best.items()]; heapq.heapify(heap); popped = set()
    while heap:
        v, n = heapq.heappop(heap); v = -v
        if n in popped or v < best.get(n, 0): continue
        popped.add(n)
        if n not in asked and deg.get(n, 0) > hub: continue
        for i in adj[n]:
            if i not in cset: continue
            sc = v * sp[i]
            if sc > escore.get(i, 0): escore[i] = sc
            e = E[i]; o = e["to"] if e["from"] == n else e["from"]
            if o not in popped and sc > best.get(o, 0):
                best[o] = sc; heapq.heappush(heap, (-sc, o))
    return sorted(escore, key=lambda i: -escore[i])

def groups(q, order, limit=90, cap=6):
    hitset = set(q["hits"]); gs = []
    for i in order[:limit]:
        s = E[i]["sources"][0]; pid = f'{s["doc"]}#{s["chunk"]}'
        if pid in hitset: continue
        if pid not in gs:
            if len(gs) >= cap: continue
            gs.append(pid)
    return gs

def answer_pids(q):
    a = q["answer"][0].lower()
    return {f'{s["doc"]}#{s["chunk"]}' for e in E if a in (e["from_name"] + " " + e["to_name"] + " " + e["sources"][0].get("quote", "")).lower() for s in e["sources"]}

def evaluate(strip=False, **kw):
    ok = []
    for k, (q, qv) in enumerate(zip(g["questions"], g["q_vec"])):
        need = answer_pids(q)
        have = set(groups(q, run(q, qv, later=SV[k] if strip else None, **kw))) | set(q["hits"])
        ok.append(bool(need & have))
    by = defaultdict(int)
    for q, o in zip(g["questions"], ok): by[q["steps"]] += o
    return sum(ok), dict(by)

if __name__ == "__main__":
    print("named per question:", [len(q["named"]) for q in g["questions"]])
    global SV
    SV = embed([stripped(q) for q in g["questions"]])
    for kw in [{"strip": True}, {"strip": True, "norm": "each"}, {"strip": True, "hub": 12}, {}, {"norm": "each"}, {"hub": 18}, {"hub": 12}, {"width": 3}, {"width": 5}, {"passage_seed": 0.1}, {"passage_seed": 0}, {"degpen": 0.5}, {"hub": 18, "width": 5, "passage_seed": 0.1}]:
        print(kw, evaluate(**kw))
