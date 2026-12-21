"""Loads BEIR SciFact into the benchmark app and runs its test questions with
each search setup; writes report.md and results.json to /out.

SciFact (Wadden et al., 2020) is a public BEIR dataset: 5,183 scientific
abstracts and 300 test claims, each with the abstracts judged to support or
refute it. It is downloaded at run time and isn't redistributed here."""

import json
import math
import os
import platform
import statistics
import time
import urllib.request
import zipfile

URL = "https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip"
APP = "http://127.0.0.1:8080/apps/rerank-bench"
K = 10
CANDIDATES = int(os.environ.get("CANDIDATES", "30"))
QUERIES = int(os.environ.get("QUERIES", "0"))


def post(path, body, timeout=600):
    req = urllib.request.Request(APP + path, json.dumps(body).encode(), {"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def dataset():
    z = "/cache/scifact.zip"
    if not os.path.exists(z):
        urllib.request.urlretrieve(URL, z + ".part")
        os.replace(z + ".part", z)
    with zipfile.ZipFile(z) as f:
        corpus = [json.loads(line) for line in f.read("scifact/corpus.jsonl").decode().splitlines()]
        queries = {q["_id"]: q["text"] for q in map(json.loads, f.read("scifact/queries.jsonl").decode().splitlines())}
        qrels = {}
        for line in f.read("scifact/qrels/test.tsv").decode().splitlines()[1:]:
            qid, did, score = line.split("\t")
            if int(score) > 0:
                qrels.setdefault(qid, {})[did] = int(score)
    return corpus, queries, qrels


def ndcg(ids, rel):
    dcg = sum(rel.get(d, 0) / math.log2(i + 2) for i, d in enumerate(ids[:K]))
    ideal = sum(r / math.log2(i + 2) for i, r in enumerate(sorted(rel.values(), reverse=True)[:K]))
    return dcg / ideal if ideal else 0.0


def mrr(ids, rel):
    return next((1 / (i + 1) for i, d in enumerate(ids[:K]) if d in rel), 0.0)


def recall(ids, rel):
    return len(set(ids[:K]) & set(rel)) / len(rel)


def main():
    corpus, queries, qrels = dataset()
    began = time.time()
    for i in range(0, len(corpus), 32):
        batch = [{"id": d["_id"], "text": (d.get("title", "") + "\n" + d["text"]).strip()} for d in corpus[i:i + 32]]
        post("/load", {"docs": batch})
        if (i // 32) % 20 == 19:
            print(f"loaded {i + len(batch)} of {len(corpus)} abstracts, {time.time() - began:.0f} s", flush=True)
    load_s = time.time() - began
    qids = sorted(qrels)
    if QUERIES:
        qids = qids[:QUERIES]
    setups = [
        ("Vector", {"mode": "vector"}),
        ("Keyword (BM25)", {"mode": "keyword"}),
        ("Hybrid", {"mode": "hybrid"}),
        ("Hybrid + jina-reranker-v1-tiny-en", {"mode": "hybrid", "rerank": "tiny", "candidates": CANDIDATES}),
        ("Hybrid + bge-reranker-v2-m3", {"mode": "hybrid", "rerank": "bge", "candidates": CANDIDATES}),
    ]
    post("/search", {"q": "warm-up", "k": K, "mode": "hybrid", "rerank": "bge", "candidates": CANDIDATES})
    post("/search", {"q": "warm-up", "k": K, "mode": "hybrid", "rerank": "tiny", "candidates": CANDIDATES})
    rows = []
    for name, opts in setups:
        n, m, r, ms = [], [], [], []
        for q in qids:
            res = post("/search", {"q": queries[q], "k": K, **opts})
            if opts.get("rerank") and not res["reranked"]:
                raise SystemExit(f"{name}: a search wasn't re-ranked; see serve.log")
            n.append(ndcg(res["ids"], qrels[q]))
            m.append(mrr(res["ids"], qrels[q]))
            r.append(recall(res["ids"], qrels[q]))
            ms.append(res["ms"])
        ms.sort()
        rows.append({"setup": name, "ndcg@10": statistics.mean(n), "mrr@10": statistics.mean(m), "recall@10": statistics.mean(r),
                     "median_ms": statistics.median(ms), "p95_ms": ms[int(0.95 * (len(ms) - 1))]})
        print(f"{name}: nDCG@10 {rows[-1]['ndcg@10']:.3f}, median {rows[-1]['median_ms']:.0f} ms", flush=True)

    cpu = next((line.split(":", 1)[1].strip() for line in open("/proc/cpuinfo") if line.startswith("model name")), platform.machine())
    meta = {"dataset": "BEIR SciFact (test)", "documents": len(corpus), "questions": len(qids), "k": K, "candidates": CANDIDATES,
            "cpu": cpu, "cpus": os.cpu_count(), "threads_per_engine": int(os.environ.get("THREADS", "8")),
            "server": open("/out/version.txt").read().strip(), "load_seconds": round(load_s)}
    json.dump({"meta": meta, "results": rows}, open("/out/results.json", "w"), indent=2)
    base = rows[2]
    lines = [
        "# Re-ranking on BEIR SciFact", "",
        f"{meta['questions']} questions over {meta['documents']:,} abstracts; the {K} best results of each search are scored. "
        f"Re-rankers read the best {CANDIDATES} hybrid results. Embeddings: nomic-embed-text-v1.5 (Q8_0). "
        f"All models ran on the CPU ({cpu}, {meta['cpus']} CPUs, {meta['threads_per_engine']} threads per engine), one search at a time. "
        f"Server: {meta['server']}.", "",
        "| Search | nDCG@10 | MRR@10 | Recall@10 | Median time | 95th percentile |",
        "|---|---|---|---|---|---|",
    ]
    for row in rows:
        lines.append(f"| {row['setup']} | {row['ndcg@10']:.3f} | {row['mrr@10']:.3f} | {row['recall@10']:.3f} | "
                     f"{row['median_ms']:.0f} ms | {row['p95_ms']:.0f} ms |")
    lines += ["", "Compared with hybrid search alone:", ""]
    for row in rows[3:]:
        lines.append(f"- **{row['setup'].split(' + ')[1]}:** nDCG@10 {row['ndcg@10'] - base['ndcg@10']:+.3f} "
                     f"({(row['ndcg@10'] / base['ndcg@10'] - 1) * 100:+.0f}%), "
                     f"{row['median_ms'] - base['median_ms']:+.0f} ms per search at the median.")
    lines += ["", f"Loading the abstracts (embedding them) took {meta['load_seconds']} s.", ""]
    open("/out/report.md", "w").write("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
