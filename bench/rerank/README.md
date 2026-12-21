# Re-ranking benchmark

BEIR SciFact: 300 questions over 5,183 abstracts, searched by vector, keyword, hybrid, and hybrid followed by each local re-ranking model. `run.sh` starts the server in Docker, loads the abstracts and runs `driver.py`. Each run writes a folder under `results/` with `report.md`, `results.json` and the logs.

```bash
AIAPP_IMAGE=aiapp-server:bench bash bench/rerank/run.sh
```

Latest run (2026-12-18, Intel Core Ultra 7 258V, CPU only), from [results/20261218-031823/report.md](results/20261218-031823/report.md):

| Search | nDCG@10 | Median time |
|---|---|---|
| Vector | 0.697 | 61 ms |
| Keyword (BM25) | 0.690 | 1 ms |
| Hybrid | 0.738 | 41 ms |
| Hybrid + jina-reranker-v1-tiny-en | 0.660 | 2,107 ms |
| Hybrid + bge-reranker-v2-m3 | 0.742 | 26,424 ms |

On this set, hybrid search alone is the best choice on a CPU.
