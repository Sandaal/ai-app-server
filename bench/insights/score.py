"""Asks every question of the insights app and scores the answers.

An answer is right when it names the expected label (a region, month,
channel, country or segment) and states the expected number: money within
0.5% or 1 EUR, counts exactly, rates within 0.05 points. Numbers may be
written 1,234.56, 1 234,56 is not expected, and 1.2M, 76k are read.

    python score.py questions.json OUT_DIR      # the app at 127.0.0.1:8080/apps/insightsbench
"""

import json
import re
import sys
import time
import urllib.request

URL = "http://127.0.0.1:8080/apps/insightsbench/ask"
NUM = re.compile(r"(?<![\w.])-?\d[\d,]*(?:\.\d+)?\s*(?:[kKmM](?:illion)?\b|bn\b)?")


def numbers(text: str) -> list[float]:
    out = []
    for m in NUM.finditer(text or ""):
        s = m.group(0).strip()
        mult = 1.0
        low = s.lower()
        if low.endswith(("million", "m")):
            mult, s = 1e6, re.sub(r"(?i)\s*m(illion)?$", "", s)
        elif low.endswith("bn"):
            mult, s = 1e9, s[:-2]
        elif low.endswith("k"):
            mult, s = 1e3, s[:-1]
        try:
            out.append(float(s.replace(",", "").strip()) * mult)
        except ValueError:
            pass
    return out


def has_number(text: str, want: float, kind: str) -> bool:
    for n in numbers(text):
        if kind == "count" and abs(n - want) < 0.5:
            return True
        if kind == "percent" and abs(n - want) <= 0.05:
            return True
        if kind == "money" and abs(n - want) <= max(1.0, abs(want) * 0.005):
            return True
    return False


def ask(question: str) -> tuple[dict, float]:
    req = urllib.request.Request(URL, data=json.dumps({"question": question}).encode(), headers={"Content-Type": "application/json"})
    began = time.time()
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return json.load(r), time.time() - began
        except urllib.error.HTTPError as e:
            body = json.loads(e.read() or b"{}")
            if e.code in (429, 502) and attempt < 2:
                time.sleep(20)
                continue
            return body, time.time() - began
    return {}, time.time() - began


def main() -> None:
    questions = json.load(open(sys.argv[1], encoding="utf-8"))
    out = sys.argv[2]
    rows, right = [], 0
    for q in questions:
        r, secs = ask(q["question"])
        answer = r.get("answer") or r.get("error") or ""
        ok = True
        if q["label"]:
            ok = any(lab.lower() in answer.lower() for lab in q["label"].split("|"))
        if q["number"] is not None:
            ok = ok and has_number(answer, q["number"], q["kind"])
        right += ok
        queries = r.get("queries") or []
        rows.append({"id": q["id"], "question": q["question"], "want": [q["label"], q["number"]], "right": ok, "answer": answer,
                     "queries": len(queries), "metric_queries": sum(1 for x in queries if x.get("metrics")),
                     "sql_shown": bool(queries) and all(x.get("sql") for x in queries), "chart": r.get("chart"), "seconds": round(secs, 1),
                     "sql": [x.get("sql") for x in queries]})
        print(f"{q['id']:>2} {'RIGHT' if ok else 'wrong'} {secs:5.1f}s  {answer[:110]!r}", flush=True)
    n = len(rows)
    summary = {
        "questions": n, "right": right,
        "answered_with_sql_shown": sum(1 for x in rows if x["sql_shown"]),
        "used_a_metric": sum(1 for x in rows if x["metric_queries"]),
        "with_chart": sum(1 for x in rows if x["chart"]),
        "median_seconds": sorted(x["seconds"] for x in rows)[n // 2],
    }
    json.dump({"summary": summary, "rows": rows}, open(f"{out}/results.json", "w", encoding="utf-8"), indent=1)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
