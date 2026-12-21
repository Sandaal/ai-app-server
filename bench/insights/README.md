# Questions to charts: approved metrics

Measures how often the `insights` blueprint answers questions about data correctly, with approved metrics and without them.

`set/` holds a shop's data as CSV files and 27 questions whose answers are computed from the rows (`make_set.py` makes it again):

- **`orders.csv`:** 1,800 orders over a year, from July 2025: date, customer, region, channel, status (paid, refunded or cancelled), total and discount.
- **`customers.csv`:** 180 customers, with segment and country.

The figures follow business rules that SQL gets wrong unless it applies them:

- **Revenue** is total minus discount, on paid orders only.
- **An order** counts only when it's paid.
- **Average order value** is revenue over paid orders.
- **Active customers** have a paid order in the period.
- **The refund rate** is refunded orders over paid and refunded orders.
- **Fiscal years** start on 1 July.

The questions ask for these figures by month, quarter, half year and fiscal year, for regions, channels, segments and countries. Some ask which one was highest or lowest.

`run.sh` deploys the insights app on a real server with a real model, and asks every question. Two setups:

| | The model has | The rules are in |
|---|---|---|
| **With metrics** | `run_sql` and `query_metric` | `insights.metrics` (`metrics.yaml`), and the same instructions |
| **Without** (`BASELINE=1`) | `run_sql` | `insights.instructions` only, in plain words |

An answer is right when it names the expected region, month, channel, country or segment, and states the number: money within 0.5% or 1 EUR, counts exactly, rates within 0.05 points.

```bash
AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/insights/run.sh
BASELINE=1 ...     # without metrics
```

## Results, 2026-12-18

Model: Azure OpenAI gpt-5.4-mini. Each setup was run three times. With metrics it ran a fourth time, after a change to how charts are picked, with the same results; the chart counts are from that run.

| | With metrics | Without |
|---|---|---|
| Right answers | **27 of 27**, each time | 23 of 27, each time |
| Answers showing their SQL | 27 of 27 | 27 of 27 |
| Answers from an approved metric | 27 of 27 | none |
| Answers with a chart | 6 | 1 |
| Median time per question | 1.3–1.4 s | 1.4–1.5 s |

**Without metrics, the same four questions went wrong in every run:**

- **Three order counts** ("How many orders in January 2026?") counted refunded and cancelled orders too, although the instructions say an order counts only when paid. They gave 128, 228 and 42 against 114, 186 and 34.
- **The first half of fiscal year 2026** was summed over July to September only: the first quarter.

The other rules (net of discount, active customers, the refund rate) were applied from the instructions alone. With metrics, the model didn't write SQL for any of the 27 questions: it chose a metric, its filters and dates, and the server wrote the SQL.

**Read these numbers with care:**

- The set is small, and made by the same team as the feature.
- It measures whether agreed definitions are applied, which is what metrics are for. Questions that no metric covers are answered with `run_sql` as before, and aren't measured here.
- Charts are drawn when an answer has rows to compare. Most of these questions ask for one figure, so most answers have no chart, as intended.

`results/` (not kept in the repository) has every answer with its SQL.
