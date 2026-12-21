"""Asks every question of both apps and scores the answers.

An answer is right when it names the expected person or city, or states the
expected number of years (a digit or a word). The names are made up, so they
can only come from the documents.

    python score.py questions.json OUT_DIR [REPS]     # the apps at 127.0.0.1:8080/apps/{kbase,kgraph}
"""

import json
import re
import sys
import time
import unicodedata
import urllib.request

WORDS = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7}


def plain(s: str) -> str:
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()


def right(answer: str, want: str) -> bool:
    a = plain(answer)
    if want.isdigit():
        nums = [int(n) for n in re.findall(r"\b(\d+)\b", a)] + [v for w, v in WORDS.items() if re.search(r"\b" + w + r"\b", a)]
        return int(want) in nums
    return plain(want) in a


def ask(app: str, question: str) -> tuple[dict, float]:
    req = urllib.request.Request(f"http://127.0.0.1:8080/apps/{app}/ask", data=json.dumps({"question": question}).encode(),
                                 headers={"Content-Type": "application/json"})
    began = time.time()
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.load(r), time.time() - began
        except urllib.error.HTTPError as e:
            if e.code in (429, 502) and attempt < 2:
                time.sleep(9)
                continue
            return {"answer": f"HTTP {e.code}: {e.read()[:200]!r}"}, time.time() - began
    return {"answer": ""}, time.time() - began


def main():
    qs = json.load(open(sys.argv[1], encoding="utf-8"))
    out, reps = sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 3
    rows, summary = [], {}
    for rep in range(1, reps + 1):
        for q in qs:
            for app in ("kbase", "kgraph"):
                got, secs = ask(app, q["question"])
                ans = got.get("answer", "")
                ok = right(ans, q["answer"][0])
                given = right(got.get("facts", ""), q["answer"][0]) if app == "kgraph" and q["steps"] > 1 else None
                rows.append({"rep": rep, "app": app, "id": q["id"], "steps": q["steps"], "right": ok, "in_facts": given, "seconds": round(secs, 2), "answer": ans})
                s = summary.setdefault(app, {}).setdefault(f"rep{rep}", {"1": 0, "2": 0, "3": 0, "all": 0})
                s[str(q["steps"])] += ok
                s["all"] += ok
        summary["kgraph"][f"rep{rep}"]["answer_in_facts"] = sum(1 for r in rows if r["rep"] == rep and r["app"] == "kgraph" and r["in_facts"])
        print("rep", rep, {a: summary[a][f"rep{rep}"] for a in summary}, flush=True)
    for app in summary:
        secs = sorted(r["seconds"] for r in rows if r["app"] == app)
        summary[app]["median_seconds"] = secs[len(secs) // 2]
    json.dump({"summary": summary, "rows": rows}, open(f"{out}/results.json", "w", encoding="utf-8"), indent=1)
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
