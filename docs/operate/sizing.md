# Performance and sizing

These numbers come from the project's load test. A knowledge-chat app (retrieval plus a streamed answer) runs behind a **fake model**: 300 ms to the first token, then 60 tokens at 15 ms each, about 1.2 s per answer. The fake model is used so that the numbers show the server and not a provider. With a real model, add its latency, and expect its rate limits to cap throughput long before the server does.

## Measured
The tests ran in Docker containers on an 8-core desktop (Windows host, Linux containers), with CPU and memory capped as shown. A real VM of the same size will do at least as well.

| Setup | Documents (vectors) | Indexing | Memory after indexing | Concurrency | Requests/s | First token p50 / p95 | Whole answer p50 / p95 | Errors |
|---|---|---|---|---|---|---|---|---|
| 4 CPU, 8 GB, 4 workers | 2,000 (4,000) | 19 s | 293 MB | 1 | 0.9 | 310 / 314 ms | 1225 / 1230 ms | 0 |
| | | | | 8 | 6.4 | 322 / 331 ms | 1270 / 1299 ms | 0 |
| | | | | 32 | 25.8 | 317 / 420 ms | 1248 / 1414 ms | 0 |
| | | | | 64 | 49.0 | 401 / 509 ms | 1364 / 1598 ms | 0 |
| | | | | 128 | 74.7 | 673 / 1106 ms | 1757 / 2147 ms | 0 |
| 8 CPU, 12 GB, 8 workers | 20,000 (40,000) | 354 s | 1,529 MB | 64 | 47.0 | 388 / 609 ms | 1360 / 1631 ms | 0 |
| | | | | 128 | 73.0 | 700 / 1146 ms | 1783 / 2378 ms | 0 |
| | | | | 256 | 94.3 | 1388 / 2101 ms | 2839 / 3705 ms | 0 |

- **Overhead:** up to about 32 concurrent conversations, the server adds almost nothing to the model's own time (1.25 s versus 1.2 s). Beyond about 64 per app, first-token latency grows.
- **Errors:** none at any level.
- **Memory** is dominated by the documents (text, vectors, keyword index, graph) and by the workers, at about 60–80 MB each. Peak memory under load was 326 MB and 1,736 MB for the two runs.
- **Indexing** ran at about 100 documents/s for a small collection and about 56/s at 20,000 documents, as graph inserts cost more in a larger graph. Indexing runs in background jobs, so the app answers while it indexes.
- **Vector search:** on its own, at 20,000 vectors of 384 dimensions, it takes about 1.5 ms (float32) or 2.0 ms (int8), with recall@10 of 1.0.

**Where throughput stops.** Doubling the CPUs didn't raise throughput at 128 concurrent (74.7 vs 73.0 req/s). The limit for one app is its request pipeline (workers, retrieval and the model connection), not the core count. Because of that:
- For more throughput, run more apps on one server, give an app more workers, or run more servers.
- Most deployments will meet the model provider's rate limits first.

## Measure your own hardware: `aiapp bench`

`aiapp bench` load-tests a running server on the machine it runs on. It deploys a temporary app, serves it a **fake model** with a set time to first token and token rate, loads generated documents, and runs four scenarios at several concurrency levels:

| Scenario | Each request |
|---|---|
| `chat` | vector search, then a streamed answer (first token and whole answer measured) |
| `kv` | a key-value write, a read and a counter increment |
| `table` | a document write and an indexed query |
| `search` | hybrid vector and keyword search over the documents |

```bash
aiapp bench                                  # all scenarios at 1, 9, 36 and 72 concurrent, 18 s each
aiapp bench --scenarios chat -c 36,72,144 --workers 8 --out bench.md
aiapp bench --first 900ms --tokens 270       # model latencies closer to your provider's
```

- **The report:** it starts with the server's version and hardware profile (CPU, cores, memory, GPUs), then gives requests per second, p50, p95 and p99 latency, and errors for each level. `--out` writes it as Markdown, and `--json` prints one line per level.
- **When the server can't reach the bench's model:** for example, when the server runs in a container, set `--model-listen 0.0.0.0:9100` and `--model-url http://HOST:9100/v1`.
- **Afterwards:** the bench app is removed.
- **Where it runs:** on a test server, or outside business hours. The load is real, and it competes with other apps.

### Baseline (CPU, `aiapp bench` defaults)

Measured on 2026-12-07 with v4.1.0-dev, in Docker on an 8-core desktop (Intel Core Ultra 7 258V, Linux containers on Windows), with the container limits shown. Each level ran 18 seconds. The fake model takes 270 ms to the first token, then 54 tokens at 16 ms each (about 1.1 s per answer), and 900 documents were loaded.

| Scenario | Concurrency | 4 CPUs, 8 GB, 4 workers: req/s | p50 / p95 ms | 8 CPUs, 12 GB, 8 workers: req/s | p50 / p95 ms |
|---|---|---|---|---|---|
| chat (first token) | 9 | 7.6 | 290 / 302 | 7.2 | 297 / 346 |
| chat (first token) | 72 | 52.1 | 404 / 518 | 53.2 | 348 / 659 |
| chat (whole answer) | 72 | | 1378 / 1521 | | 1297 / 1714 |
| kv | 9 | 471.5 | 15.5 / 39.8 | 558.2 | 15.2 / 23.0 |
| kv | 72 | 1572.5 | 40.3 / 81.8 | 2327.6 | 28.3 / 50.4 |
| table | 9 | 872.5 | 7.5 / 32.5 | 1031.6 | 7.6 / 15.0 |
| table | 72 | 1574.7 | 40.8 / 85.7 | 2196.6 | 30.3 / 54.7 |
| search | 9 | 512.7 | 16.4 / 26.0 | 536.8 | 16.0 / 24.2 |
| search | 72 | 523.5 | 124.0 / 252.2 | 585.8 | 117.7 / 175.0 |

- **Errors:** none, in about 380,000 requests.
- **Chat:** the server adds about 20 ms to the first token at 9 concurrent conversations, and 80–130 ms at 72. Throughput follows the model's latency, so doubling the CPUs doesn't change it.
- **Key-value and table writes** scale with CPUs: 1.4 to 1.5 times the throughput with twice the CPUs at 72 concurrent.
- **Hybrid search** levels off at about 550 searches per second on both sizes, so more CPUs on one server don't raise it. For more search throughput, add servers.
- **Not measured yet: GPU servers.** A baseline on a GPU VM, with a local model instead of the fake one, will be added here.

## Memory per item
| Item | Approximate memory |
|---|---|
| Server, idle | about 40 MB |
| Worker (Python process) | 60–80 MB idle; capped by `--worker-memory` (default 2 GB) |
| Vector, 768 dims, float32 | 3 KB |
| Vector, 768 dims, int8 (`--vector-quantization int8`) | 0.8 KB |
| Graph (HNSW, M=24), per vector | about 0.5 KB |
| Chunk text plus keyword index | about 2× the text size |

**Quantization:** `--vector-quantization int8` halved the heap of a 10,000 × 768 collection (43 → 22 MB), with scores within 0.002 and recall@10 of 0.96 against float search. It makes vector search about 30% slower. It is worth it from about a million vectors, or on memory-limited VMs.

## On the target VM (16 vCPU, 64 GB)
These figures are extrapolated from the measurements, not measured on such a VM.

- **Apps:** 20 apps with 2–4 workers each come to about 4–6 GB of workers.
- **Documents:** a few million chunks fit in memory:
  - float32: about 4 KB each with text, so 1 M chunks ≈ 4 GB, plus the graph
  - int8: about 1.5 KB each, so 1 M chunks ≈ 1.5 GB
- **Concurrency:** several hundred concurrent conversations across apps, bounded by model providers.
- **Disk:** plan for 3–5× the size of the source documents (encrypted KV, the vector snapshot and graph, versions, Python environments), plus the audit log, which grows with traffic. Keep `/data` on SSD block storage; network file shares must be NFS, never SMB.

## Tuning
- **`workers:`** in an app's manifest: raise it for apps with heavy Python handlers.
- **Quotas:** `aiapp quota set APP --concurrency N` protects other apps from a burst, and `--worker-memory` caps a heavy app.
- **`--vector-quantization int8`** for large collections.
- **More than one server:** separate servers isolate whole teams. A [cluster](cluster.md) adds availability and capacity: every node serves, and data is replicated across nodes.
