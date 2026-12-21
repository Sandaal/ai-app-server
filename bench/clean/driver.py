"""Feeds a Febrl dataset through app.table("people").clean on a running
server, plays the person who decides the records held for review (from the
known truth), and scores the result.

    python driver.py febrl3|febrl4 OUT_DIR
"""
import json
import random
import subprocess
import sys
import time
import urllib.request

from recordlinkage.datasets import load_febrl3, load_febrl4

which, out = sys.argv[1], sys.argv[2]  # out: a folder with / at the end, or a file prefix
BASE = "http://127.0.0.1:8080/apps/people"


def post(path, body):
    req = urllib.request.Request(BASE + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.load(r)


def entity(rec_id):  # rec-552-dup-3 and rec-552-org are one person
    return rec_id.split("-")[1]


if which == "febrl3":
    d = load_febrl3()
    rows = [(i, r) for i, r in d.to_dict("index").items()]
    random.Random(7).shuffle(rows)
else:
    a, b = load_febrl4()
    ra, rb = list(a.to_dict("index").items()), list(b.to_dict("index").items())
    random.Random(7).shuffle(ra)
    random.Random(9).shuffle(rb)
    rows = ra + rb  # every B record has its one match in A

seen = {}        # stored record id -> entity
entities = set()  # entities stored so far
counts = {"new": 0, "duplicate": 0, "review": 0, "invalid": 0}
auto_tp = auto_fp = auto_fn_new = 0
review_same = review_new = 0
final_tp = final_fp = final_fn = 0
began = time.time()
BATCH = 100
scores = []
for start in range(0, len(rows), BATCH):
    chunk = rows[start:start + BATCH]
    recs = [{**{k: (v if isinstance(v, str) else None) for k, v in r.items()}, "rec_id": i} for i, r in chunk]
    results = post("/ingest", {"records": recs})["results"]
    for (rec_id, _), res in zip(chunk, results):
        e = entity(rec_id)
        before = e in entities
        st = res["status"]
        best = res.get("score") or 0
        truth = None
        if st == "duplicate" or (st == "review" and res.get("candidates")):
            cid = res["id"] if st == "duplicate" else res["candidates"][0]["id"]
            truth = seen.get(cid) == e
        scores.append({"score": best, "status": st, "already": before, "best_is_same": truth})
        counts[st] += 1
        if st == "new":
            seen[res["id"]] = e
            if before:
                auto_fn_new += 1
                final_fn += 1
        elif st == "duplicate":
            if seen.get(res["id"]) == e:
                auto_tp += 1
                final_tp += 1
            else:
                auto_fp += 1
                final_fp += 1
        elif st == "review":
            cands = res.get("candidates") or []
            same = next((c["id"] for c in cands if seen.get(c["id"]) == e), "")
            decision = "same" if same else "new"
            r = subprocess.run(["aiapp", "clean", "decide", "people", res["review"], decision] + (["--match", same] if same else []),
                               capture_output=True, text=True)
            if r.returncode != 0:
                sys.exit("decide failed: " + r.stderr)
            if same:
                review_same += 1
                final_tp += 1
            else:
                review_new += 1
                rid = r.stdout.strip().rstrip(".").split()[-1]
                seen[rid] = e
                if before:
                    final_fn += 1  # the candidates shown didn't include the person's record
        entities.add(e)
elapsed = time.time() - began

dups = sum(1 for i, _ in rows) - len({entity(i) for i, _ in rows})  # records whose person was already stored
P = lambda tp, fp: tp / (tp + fp) if tp + fp else 1.0
R = lambda tp, fn: tp / (tp + fn) if tp + fn else 1.0
auto_fn = dups - auto_tp  # every duplicate not merged automatically
res = {
    "dataset": which, "records": len(rows), "duplicates": dups, "statuses": counts, "seconds": round(elapsed, 1),
    "automatic": {"precision": round(P(auto_tp, auto_fp), 4), "recall": round(R(auto_tp, auto_fn), 4), "tp": auto_tp, "fp": auto_fp,
                  "missed_as_new": auto_fn_new},
    "review": {"held": counts["review"], "share": round(counts["review"] / len(rows), 4), "same": review_same, "new": review_new},
    "after_review": {"precision": round(P(final_tp, final_fp), 4), "recall": round(R(final_tp, final_fn), 4), "tp": final_tp, "fp": final_fp, "fn": final_fn},
}
buckets = {}
for x in scores:
    k = round(int(x["score"] * 20) / 20, 2)
    b = buckets.setdefault(k, {"already": 0, "not_already": 0})
    b["already" if x["already"] else "not_already"] += 1
res["best_score_by_truth"] = dict(sorted(buckets.items()))
json.dump(res, open(f"{out}{which}.json", "w"), indent=1)
json.dump(scores, open(f"{out}{which}-scores.json", "w"))
print(json.dumps(res, indent=1))
