# Questions about data

The `insights` blueprint answers plain-language questions about your data. The model queries PostgreSQL, SQL Server or CSV files, read-only, and answers with the figures it found. Every answer shows the SQL that ran, and a chart when the rows suit one.

**Approved metrics** make the answers agree with how your organization counts. You define a figure once, such as what revenue adds up and which orders it leaves out. The model then asks for that figure, and the server writes the SQL from the definition.

## Set it up

```yaml
blueprint: insights
ui: insights-widget                   # ask at /apps/NAME/
models:
  chat: { provider: azure-openai, deployment: gpt-5.4-mini }
insights:
  files: [./data/]                    # CSV files become SQLite tables named after the files
  databases:                          # use a login that can only read
    - { name: sales, driver: postgres, dsn: "${SALES_DB}", tables: [orders, customers], max_rows: 200 }
  instructions: "Fiscal years start on 1 July."
  metrics:
    - name: revenue
      description: Total minus discount, on paid orders
      database: sales
      from: orders o JOIN customers c ON c.id = o.customer_id
      measure: SUM(o.total - o.discount)
      filter: "o.status = 'paid'"
      time: o.ordered_at
      dimensions: { region: o.region, segment: c.segment }
      unit: EUR
```

Ask with `POST /apps/NAME/ask` and `{"question": "Which region had the most revenue last quarter?"}`, or on the app's page.

In Admin, select the app, then **Approved metrics**.

## Approved metrics

| Key | | |
|---|---|---|
| `name` | Lower-case letters, digits and `_` | `revenue` |
| `description` | What the figure means; the model reads it | `Total minus discount, on paid orders` |
| `database` | A name under `databases:`, or `files` for the CSV files | `sales` |
| `from` | The table, or tables with their joins | `orders o JOIN customers c ON c.id = o.customer_id` |
| `measure` | The SQL that adds it up | `SUM(o.total - o.discount)` |
| `filter` | Rows always left out or kept | `o.status = 'paid'` |
| `time` | The date column, for date ranges and for grouping by time | `o.ordered_at` |
| `dimensions` | What it can be grouped and filtered by: a name, and its SQL | `{ region: o.region }` |
| `unit` | Shown with the values | `EUR`, `%` |

A question asks for one or more metrics, and can add:

- **Group by** dimensions, and at most one time grain: `day`, `week`, `month`, `quarter` or `year`. Rows grouped by time come in time order. Weeks are numbered by each database's own rule.
- **Filters** on dimensions: a value, or a list of values.
- **A date range:** `from` (the first day) and `to` (the day after the last), as `YYYY-MM-DD`.
- **Order and limit:** by the first metric, highest first unless `asc`; up to 180 rows unless a limit is given.

Metrics asked for together must come from the same rows: the same `database`, `from`, `filter` and `time`.

The server writes the SQL, so the same question always gets the same SQL. Filter values are quoted by the server, never pasted in by the model. Metrics are checked on deploy, and so is their SQL: a single read-only `SELECT`, on the tables the database allows.

**Only metrics.** With `only_metrics: true`, the model has no `run_sql`: it answers with metrics or says it can't. Use it when every figure must follow an agreed definition.

## Charts

When the rows suit a chart, the answer carries one:

```json
"chart": {"type": "bar", "query": 0, "x": "region", "y": ["revenue"], "title": "Revenue by region"}
```

`query` is the index of the query in `queries` whose rows it draws. The model picks the chart with its `show_chart` tool: `line` for time, `bar` to compare, `pie` for shares. When it doesn't, the server picks one from the last result: a line for time, bars for anything else. Single values aren't charted.

The app's page draws the chart above the SQL and the rows. Queries from an approved metric are marked.

## Answers

```json
{
  "answer": "East had the most revenue in Q1 2026: 63,554.80 EUR.",
  "queries": [{"metrics": ["revenue"], "database": "sales", "sql": "SELECT o.region AS \"region\", ...",
               "columns": ["region", "revenue"], "rows": [["East", "63554.8"]], "truncated": false}],
  "chart": {"type": "bar", "query": 0, "x": "region", "y": ["revenue"], "title": ""}
}
```

Every query has its `sql`, whether the model wrote it or a metric did.

## From your own code

`app.metrics` works in any app with `insights.metrics`:

```python
ms = await app.metrics.list()                         # names, dimensions, units
r = await app.metrics.query("revenue", by=["region", "quarter"], where={"segment": "Enterprise"},
                            from_="2026-01-01", to="2027-01-01")
r["sql"], r["columns"], r["rows"]
s = await app.metrics.sql("revenue", by=["month"])    # the SQL only
```

```javascript
const r = await app.metrics.query({ metrics: ["revenue"], by: ["region"], from: "2026-01-01" });
```

A mistake, such as a dimension the metric doesn't have, raises `SQLError` naming the ones it has. Metrics on the CSV files come back with their SQL and `ran: false`: the app runs those itself, as the blueprint does.

From the command line:

```bash
aiapp metrics shop                                    # the metrics
aiapp metrics query shop revenue --by region,quarter --where segment=Enterprise --from 2026-01-01
aiapp metrics query shop revenue --by month --sql     # the SQL only
```

Over the API, as Admin calls it: `GET /admin/apps/APP/metrics`, and `POST /admin/apps/APP/metrics/query` with the question's fields, plus `tenant` and `run`. Viewers can see the metrics. Running a query needs an Admin, in the console on the server machine, or the CLI there; each run is written to the audit log.

## How accurate

On a set of 27 questions about a shop's orders, whose figures follow business rules (net of discount, paid orders only, refunds, fiscal years starting in July), with gpt-5.4-mini, three runs each:

| | Right answers | Answers showing their SQL |
|---|---|---|
| With approved metrics | 27 of 27 each time | 27 of 27 |
| The same rules in `instructions` only | 23 of 27 each time | 27 of 27 |

Without metrics, the model counted refunded and cancelled orders as orders three times, and took the first half of the fiscal year to be its first quarter, in every run. See the [benchmark](https://github.com/Sandaal/ai-app-server/tree/main/bench/insights) for the set and how to run it.

## Limits

- One time column per metric. A metric over a second date (shipped, not ordered) is a metric of its own.
- No calculations across metrics in one query, such as revenue this year over last year. Ask for both, and the model compares them.
- Filters are equality and lists. Ranges of values other than dates go in the metric's `filter`, or in a metric of their own.
