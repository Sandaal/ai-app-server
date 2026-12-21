"""Asks each question of the running benchmark app and scores it:

- found: one of the top three hits is from the right document, on the
  right page (PDFs) or covering the right time (recordings);
- in the index: the right document's indexed text holds the answer (the
  description or transcript got the fact);
- answered: the model's answer holds the right value.

    python score.py questions.json OUT_DIR
"""
import json
import sys
import urllib.request

BASE = "http://127.0.0.1:8080/apps/mediabench"


def post(path, body):
    req = urllib.request.Request(BASE + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.load(r)


def norm(s):
    return " ".join(str(s).lower().replace("’", "'").split())


def has(text, answers):
    t = norm(text)
    return any(norm(a) in t for a in answers)


def right_hit(h, q):
    if h.get("source") != q["source"]:
        return False
    if q["page"] and str(h.get("page")) != str(q["page"]):
        return False
    if q["at"] is not None:
        try:
            return int(h["start"]) - 5 <= q["at"] <= int(h["end"]) + 5
        except (KeyError, ValueError):
            return False
    return True


questions = json.load(open(sys.argv[1]))
out = sys.argv[2]
rows, kinds = [], {}
for q in questions:
    r = post("/ask", {"q": q["q"]})
    indexed = " ".join(h["text"] for h in post("/dump", {"q": q["q"]})["hits"] if h.get("source") == q["source"])
    kind = "recording" if q["at"] is not None else "chart"
    found = any(right_hit(h, q) for h in r["hits"])
    link = next((h.get("link", "") for h in r["hits"] if right_hit(h, q)), "")
    row = {"q": q["q"], "kind": kind, "source": q["source"], "found": found, "indexed": has(indexed, q["answers"]),
           "answered": has(r["answer"], q["answers"]), "answer": r["answer"].strip().replace("\n", " ")[:160], "link": link}
    rows.append(row)
    k = kinds.setdefault(kind, {"n": 0, "found": 0, "indexed": 0, "answered": 0})
    k["n"] += 1
    for m in ("found", "indexed", "answered"):
        k[m] += row[m]
    print(("ok  " if row["answered"] and row["found"] else "MISS"), q["q"], "->", row["answer"][:90], flush=True)

with open(f"{out}/report.md", "w") as f:
    f.write("| Set | Questions | Right passage in the top 3 | Fact in the index | Right answer |\n|---|---|---|---|---|\n")
    tot = {"n": 0, "found": 0, "indexed": 0, "answered": 0}
    for kind, k in kinds.items():
        f.write(f"| {kind}s | {k['n']} | {k['found']} | {k['indexed']} | {k['answered']} |\n")
        for m in tot:
            tot[m] += k[m]
    f.write(f"| all | {tot['n']} | {tot['found']} | {tot['indexed']} | {tot['answered']} |\n\n")
    f.write("| Question | Source | Found | Indexed | Answered | Answer | Link |\n|---|---|---|---|---|---|---|\n")
    for r in rows:
        f.write(f"| {r['q']} | {r['source']} | {'yes' if r['found'] else 'no'} | {'yes' if r['indexed'] else 'no'} | "
                f"{'yes' if r['answered'] else 'no'} | {r['answer'].replace('|', '/')} | {r['link']} |\n")
json.dump(rows, open(f"{out}/rows.json", "w"), indent=1)
print(open(f"{out}/report.md").read().split("\n\n")[0])
