"""Insights: questions about data, answered by querying it.

Route ``POST /ask`` ``{"question": "..."}`` → ``{"answer", "queries": [{database,
sql, columns, rows, truncated, metrics?}], "chart"?: {type, query, x, y, title},
"error"?}``.

Manifest::

    insights:
      databases:
        - { name: sales, driver: postgres, dsn: "${SALES_DB}", tables: [orders, customers], max_rows: 200 }
      files: [./data/]          # CSV files, queried as SQLite tables named after the files
      instructions: "Fiscal years start in April."
      metrics:                  # approved figures, compiled to SQL by the server (ADR 0111)
        - name: revenue
          description: "Paid orders, after refunds, in EUR"
          database: sales
          from: orders
          measure: SUM(total)
          filter: "status = 'paid'"
          time: ordered_at
          dimensions: { region: region, product: product }
      only_metrics: false       # true: the model may not write SQL of its own

The model sees the tables and their columns, writes SQL through a
``run_sql`` tool, reads the rows and answers. Database queries run in the
core (read-only checks, row and time limits, PostgreSQL read-only
transactions); CSV files are loaded into an in-memory SQLite database in
the worker, opened read-only. Use database logins that can only read.

With metrics, the model also has ``query_metric``: it names a metric, what
to group by and filter on, and the server writes the SQL from the agreed
definition. Answers carry a chart when the rows suit one: the model picks it
with ``show_chart``, or one is chosen from the last result.
"""

from __future__ import annotations

import csv
import io
import json
import os
import re
import sqlite3

from aiapp import ModelError, Request, Response, SQLError, app

FILES = "files"
MAX_STEPS = 6
SHOW_ROWS = 50

SYSTEM = (
    "You answer questions about the user's data by querying it with SQL. Look at the tables and columns, call "
    "run_sql with one SELECT query at a time, read the rows, and answer in plain language with the key numbers. "
    "If a query fails, fix it and try again. Never invent numbers: every figure must come from a query result. "
    "Use the SQL dialect of the database you query (SQLite for 'files'). Text values go in single quotes "
    "('North'); double quotes are only for column names."
)

METRICS_NOTE = (
    "Approved metrics are the organization's agreed definitions. When a question asks for one of these figures, "
    "use query_metric, not run_sql: the server writes the SQL from the definition, with its filters. Group by "
    "the listed dimensions or a time grain (day, week, month, quarter, year); filter with where; limit dates with "
    "from (inclusive) and to (exclusive), as YYYY-MM-DD."
)
ONLY_METRICS_NOTE = "Answer only with query_metric. If no metric fits the question, say which figures you can answer."
CHART_NOTE = (
    "When a chart helps (several values to compare, or a trend over time), call show_chart once with the query "
    "number, the column for the x axis and the columns to plot: line for time, bar to compare, pie for shares of "
    "a whole. Don't chart a single value."
)


def _calls_in_text(text: str) -> list[dict]:
    """Small local models sometimes write the tool call as JSON text instead of
    calling it; accept {"name": "run_sql", "parameters"|"arguments": {...}}."""
    calls = []
    for m in re.finditer(r'\{\s*"name"\s*:\s*"run_sql"', text):
        depth, end = 0, None
        for i in range(m.start(), len(text)):
            depth += {"{": 1, "}": -1}.get(text[i], 0)
            if depth == 0:
                end = i + 1
                break
        try:
            obj = json.loads(text[m.start():end]) if end else None
        except json.JSONDecodeError:
            obj = None
        args = (obj or {}).get("parameters") or (obj or {}).get("arguments")
        if isinstance(args, dict) and args.get("query"):
            calls.append({"id": f"text-{len(calls)}", "name": "run_sql", "arguments": args})
    return calls

_csv_db: sqlite3.Connection | None = None
_csv_tables: list[dict] = []


def _json(obj, status=200) -> Response:
    return Response(json.dumps(obj, default=str), status=status, content_type="application/json")


def _config() -> dict:
    return app.manifest.get("insights") or {}


def _number(v: str):
    try:
        return int(v)
    except ValueError:
        try:
            return float(v)
        except ValueError:
            return v


def _load_csv() -> None:
    """Load the configured CSV files into an in-memory SQLite database (once)."""
    global _csv_db, _csv_tables
    if _csv_db is not None:
        return
    db = sqlite3.connect(":memory:", check_same_thread=False)
    tables = []
    paths = []
    for entry in _config().get("files") or []:
        p = os.path.join(os.getcwd(), entry)
        if os.path.isdir(p):
            paths += [os.path.join(p, f) for f in sorted(os.listdir(p)) if f.lower().endswith(".csv")]
        elif p.lower().endswith(".csv"):
            paths.append(p)
    for path in paths:
        name = re.sub(r"\W+", "_", os.path.splitext(os.path.basename(path))[0]).strip("_").lower() or "data"
        with open(path, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        if not rows:
            continue
        cols = [re.sub(r"\W+", "_", c).strip("_").lower() or f"col{i}" for i, c in enumerate(rows[0])]
        db.execute(f'CREATE TABLE "{name}" ({", ".join(chr(34) + c + chr(34) for c in cols)})')
        db.executemany(f'INSERT INTO "{name}" VALUES ({", ".join("?" for _ in cols)})',
                       [[_number(v) for v in (r + [""] * len(cols))[:len(cols)]] for r in rows[1:200_001]])
        tables.append({"name": name, "columns": cols, "rows": len(rows) - 1})
    db.commit()
    db.execute("PRAGMA query_only = ON")  # the model can only read
    _csv_db, _csv_tables = db, tables


def _query_files(sql: str) -> dict:
    q = sql.strip().rstrip(";")
    if ";" in re.sub(r"'(?:[^']|'')*'", "", q) or not re.match(r"(?is)^\s*(select|with)\b", q):
        raise SQLError("one SELECT query at a time")
    cur = _csv_db.execute(q)
    cols = [d[0] for d in cur.description or []]
    rows = cur.fetchmany(201)
    return {"columns": cols, "rows": [[str(v) for v in r] for r in rows[:200]], "truncated": len(rows) > 200}


_metrics_cache: list | None = None


async def _metrics() -> list[dict]:
    global _metrics_cache
    if _metrics_cache is None:
        _metrics_cache = await app.metrics.list() if _config().get("metrics") else []
    return _metrics_cache


def _metrics_text(ms: list[dict]) -> str:
    lines = []
    for m in ms:
        by = list(m.get("dimensions") or []) + (["day", "week", "month", "quarter", "year"] if m.get("time") else [])
        line = f"  {m['name']}"
        if m.get("description"):
            line += f": {m['description']}"
        if m.get("unit"):
            line += f" ({m['unit']})"
        line += f". By: {', '.join(by) or 'nothing'}."
        if m.get("time"):
            line += " Takes from and to."
        lines.append(line)
    return "\n".join(lines)


async def _schema() -> str:
    lines = []
    for d in _config().get("databases") or []:
        try:
            tables = await app.sql.tables(d["name"])
        except Exception as e:  # unreachable database: say so, keep the others
            lines.append(f"Database {d['name']} ({d['driver']}): unavailable ({e})")
            continue
        lines.append(f"Database {d['name']} ({d['driver']}):")
        lines += [f"  {t['name']}({', '.join(t['columns'])})" for t in tables]
    if _config().get("files"):
        _load_csv()
        lines.append("Database files (SQLite, from CSV files):")
        lines += [f"  {t['name']}({', '.join(t['columns'])})  -- {t['rows']} rows" for t in _csv_tables]
    return "\n".join(lines)


RUN_SQL = {
    "name": "run_sql",
    "description": "Run one read-only SELECT query and get the rows back.",
    "parameters": {
        "type": "object",
        "properties": {
            "database": {"type": "string", "description": "Which database: one of the names listed"},
            "query": {"type": "string", "description": "A single SELECT statement"},
        },
        "required": ["database", "query"],
    },
}


QUERY_METRIC = {
    "name": "query_metric",
    "description": "Get approved metrics, grouped and filtered. The server writes and runs the SQL.",
    "parameters": {
        "type": "object",
        "properties": {
            "metrics": {"type": "array", "items": {"type": "string"}, "description": "Metric names, from the list"},
            "by": {"type": "array", "items": {"type": "string"}, "description": "Dimensions, and at most one of day, week, month, quarter, year"},
            "where": {"type": "object", "description": "Dimension: a value, or a list of values"},
            "from": {"type": "string", "description": "First day, YYYY-MM-DD"},
            "to": {"type": "string", "description": "The day after the last, YYYY-MM-DD"},
            "order": {"type": "string", "enum": ["desc", "asc"]},
            "limit": {"type": "integer"},
        },
        "required": ["metrics"],
    },
}

SHOW_CHART = {
    "name": "show_chart",
    "description": "Show a query's rows as a chart with the answer.",
    "parameters": {
        "type": "object",
        "properties": {
            "type": {"type": "string", "enum": ["bar", "line", "pie"]},
            "query": {"type": "integer", "description": "Which query, counting from 1"},
            "x": {"type": "string", "description": "The column for the x axis (or the slices)"},
            "y": {"type": "array", "items": {"type": "string"}, "description": "The columns to plot"},
            "title": {"type": "string"},
        },
        "required": ["type", "query", "x", "y"],
    },
}

TIME_COLUMNS = {"day", "week", "month", "quarter", "year", "date"}


def _numeric(v) -> bool:
    try:
        float(str(v).replace(",", ""))
        return True
    except ValueError:
        return False


def _chart_from(queries: list[dict], spec: dict) -> dict | str:
    """Checks a show_chart call; returns the chart, or why it can't be drawn."""
    try:
        i = int(spec.get("query")) - 1
    except (TypeError, ValueError):
        return "query: a number"
    if not 0 <= i < len(queries) or queries[i].get("error"):
        return f"query: one of 1 to {len(queries)}, and one that worked"
    q = queries[i]
    cols = q.get("columns") or []
    x, ys = spec.get("x"), [y for y in (spec.get("y") or []) if y in cols and y != spec.get("x")]
    kind = spec.get("type")
    if kind not in ("bar", "line", "pie") or x not in cols or not ys:
        return f"type: bar, line or pie; x and y: columns of query {i + 1} ({', '.join(cols)})"
    if kind == "pie":
        ys = ys[:1]
    rows = q.get("rows") or []
    for y in ys:
        j = cols.index(y)
        if not all(_numeric(r[j]) for r in rows if r[j] not in (None, "", "None")):
            return f"{y} isn't a number in every row"
    return {"type": kind, "query": i, "x": x, "y": ys, "title": str(spec.get("title") or "")[:180]}


def _auto_chart(queries: list[dict]) -> dict | None:
    """A chart for the last result that suits one: a label or time column
    and at least one number column, over 2 to 180 rows."""
    for i in range(len(queries) - 1, -1, -1):
        q = queries[i]
        rows, cols = q.get("rows") or [], q.get("columns") or []
        if q.get("error") or not 2 <= len(rows) <= 180 or len(cols) < 2:
            continue
        nums = [c for j, c in enumerate(cols) if all(_numeric(r[j]) for r in rows if r[j] not in (None, "", "None"))]
        if q.get("time") in nums:
            nums.remove(q["time"])  # years read as numbers, but are labels
        # Chart along the one label column whose values vary; with none
        # (one value) or several (a table), there's no simple chart.
        varying = [c for c in cols if c not in nums and len({r[cols.index(c)] for r in rows}) > 1]
        if len(varying) != 1 or not nums:
            continue
        x, ys = varying[0], nums[:3]
        line = x in TIME_COLUMNS or x == q.get("time")
        return {"type": "line" if line else "bar", "query": i, "x": x, "y": ys[:3], "title": ""}
    return None


async def ask(req: Request):
    try:
        body = req.json() if req.body.lstrip().startswith(b"{") else {"question": req.text}
    except json.JSONDecodeError:
        return _json({"error": "invalid JSON"}, 400)
    question = str(body.get("question") or "").strip()
    if not question:
        return _json({"error": 'send {"question": "..."}'}, 400)
    cfg = _config()
    only = bool(cfg.get("only_metrics"))
    ms = await _metrics()
    system = SYSTEM if not only else SYSTEM.split(". Look at")[0] + "."
    if not only:
        system += "\n\nTables:\n" + await _schema()
    if ms:
        system += "\n\n" + METRICS_NOTE + (" " + ONLY_METRICS_NOTE if only else "") + "\n\nApproved metrics:\n" + _metrics_text(ms)
    system += "\n\n" + CHART_NOTE
    if cfg.get("instructions"):
        system += "\n\nNotes about the data:\n" + str(cfg["instructions"])
    tools = ([] if only else [RUN_SQL]) + ([QUERY_METRIC] if ms else []) + [SHOW_CHART]
    convo = [{"role": "user", "content": question}]
    queries = []
    chart = None

    def done(answer):
        out = {"answer": answer, "queries": queries}
        c = chart or _auto_chart(queries)
        if c:
            out["chart"] = c
        return _json(out)

    try:
        for _ in range(int(cfg.get("max_steps") or MAX_STEPS)):
            reply = await app.models.chat.turn(convo, tools=tools, system=system, temperature=0)
            if not reply["calls"]:
                reply["calls"] = _calls_in_text(reply["text"])
                if reply["calls"]:
                    reply["text"] = ""
            if not reply["calls"]:
                return done(reply["text"])
            convo.append({"role": "assistant", "content": reply["text"], "tool_calls": reply["calls"]})
            for call in reply["calls"]:
                args = call.get("arguments") or {}
                if call["name"] == "show_chart":
                    c = _chart_from(queries, args)
                    if isinstance(c, dict):
                        chart = c
                    convo.append({"role": "tool", "tool_call_id": call["id"], "content": "shown" if isinstance(c, dict) else f"Error: {c}"})
                    continue
                if call["name"] == "query_metric":
                    names = args.get("metrics") or []
                    names = [names] if isinstance(names, str) else [str(n) for n in names]
                    entry = {"metrics": names, "database": "", "sql": ""}
                    try:
                        m = await app.metrics.query(names, by=args.get("by"), where=args.get("where") if isinstance(args.get("where"), dict) else None,
                                                    from_=args.get("from"), to=args.get("to"), order=args.get("order"), limit=args.get("limit"))
                        entry.update(database=m["database"], sql=m["sql"])
                        if m.get("time"):
                            entry["time"] = m["time"]
                        if not m["ran"]:
                            _load_csv()
                        res = m if m["ran"] else _query_files(m["sql"])
                        entry.update(columns=res["columns"], rows=res["rows"][:SHOW_ROWS], truncated=res["truncated"] or len(res["rows"]) > SHOW_ROWS)
                        content = json.dumps({"sql": m["sql"], "columns": res["columns"], "rows": res["rows"], "truncated": res["truncated"]})[:12_000]
                    except (SQLError, sqlite3.Error) as e:
                        entry["error"] = str(e)
                        content = f"Error: {e}"
                    queries.append(entry)
                    convo.append({"role": "tool", "tool_call_id": call["id"], "content": content})
                    continue
                db, sql = str(args.get("database", "")), str(args.get("query", ""))
                entry = {"database": db, "sql": sql}
                try:
                    if only:
                        raise SQLError("this app answers with query_metric only")
                    res = _query_files(sql) if db == FILES and cfg.get("files") else await app.sql.query(db, sql)
                    entry.update(columns=res["columns"], rows=res["rows"][:SHOW_ROWS], truncated=res["truncated"] or len(res["rows"]) > SHOW_ROWS)
                    out = {"columns": res["columns"], "rows": res["rows"], "truncated": res["truncated"]}
                    content = json.dumps(out)[:12_000]
                except (SQLError, sqlite3.Error) as e:
                    entry["error"] = str(e)
                    content = f"Error: {e}"
                queries.append(entry)
                convo.append({"role": "tool", "tool_call_id": call["id"], "content": content})
    except ModelError as e:
        return _json({"error": str(e), "code": e.code, "queries": queries}, 429 if e.code == "budget_exceeded" else 502)
    out = {"answer": None, "error": "stopped before reaching an answer", "queries": queries}
    if chart:
        out["chart"] = chart
    return _json(out)
