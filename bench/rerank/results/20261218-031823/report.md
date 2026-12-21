# Re-ranking on BEIR SciFact

300 questions over 5,183 abstracts; the 10 best results of each search are scored. Re-rankers read the best 30 hybrid results. Embeddings: nomic-embed-text-v1.5 (Q8_0). All models ran on the CPU (Intel(R) Core(TM) Ultra 7 258V, 8 CPUs, 8 threads per engine), one search at a time. Server: aiapp 4.4.0-dev+0e1a782 (none).

| Search | nDCG@10 | MRR@10 | Recall@10 | Median time | 95th percentile |
|---|---|---|---|---|---|
| Vector | 0.697 | 0.656 | 0.844 | 61 ms | 1459 ms |
| Keyword (BM25) | 0.690 | 0.655 | 0.818 | 1 ms | 1 ms |
| Hybrid | 0.738 | 0.704 | 0.867 | 41 ms | 194 ms |
| Hybrid + jina-reranker-v1-tiny-en | 0.660 | 0.618 | 0.824 | 2107 ms | 8117 ms |
| Hybrid + bge-reranker-v2-m3 | 0.742 | 0.710 | 0.867 | 26424 ms | 47739 ms |

Compared with hybrid search alone:

- **jina-reranker-v1-tiny-en:** nDCG@10 -0.078 (-11%), +2066 ms per search at the median.
- **bge-reranker-v2-m3:** nDCG@10 +0.005 (+1%), +26383 ms per search at the median.

Loading the abstracts (embedding them) took 3273 s.
