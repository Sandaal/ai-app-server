# Anomaly benchmark results

Run 2026-12-18 on the detector in v4.4.0 (ADR 0106). 10 seeds, a week of one-minute values per series. 7 days × 10 seeds = 70 watch-days per series. See [README.md](README.md) for the method.

| Sensitivity | Series | Planted | Found | Found % | Spikes | Outages | Level shifts | False alarms | Per watch per day |
|---|---|---|---|---|---|---|---|---|---|
| 4 | count | 100 | 98 | 98% | 26/28 | 40/40 | 32/32 | 42 | 0.60 |
| 4 | latency | 103 | 100 | 97% | 29/30 | 27/29 | 44/44 | 248 | 3.54 |
| 5 | count | 100 | 95 | 95% | 24/28 | 40/40 | 31/32 | 0 | 0.00 |
| 5 | latency | 103 | 103 | 100% | 30/30 | 29/29 | 44/44 | 29 | 0.41 |
| **6 (default)** | count | 100 | 95 | 95% | 24/28 | 40/40 | 31/32 | 0 | 0.00 |
| **6 (default)** | latency | 103 | 103 | 100% | 30/30 | 29/29 | 44/44 | 3 | 0.04 |
| 8 | count | 100 | 78 | 78% | 23/28 | 33/40 | 22/32 | 0 | 0.00 |
| 8 | latency | 103 | 103 | 100% | 30/30 | 29/29 | 44/44 | 0 | 0.00 |

What it shows:

- At the default, nothing planted in latency is missed, and counts miss 5 in 100. The misses are spikes at night, where three times a low count is still within Poisson noise.
- The test of the last 5 values finds level shifts that a single-value test misses. Without it, counts found 53% at sensitivity 6.
- Below 5, false alarms climb fast on latency. Above 6, counts start missing outages and shifts.

These are simulated series. Real series have rhythms by weekday, holidays and releases. Use `aiapp watch check` on your own past values to pick a sensitivity.
