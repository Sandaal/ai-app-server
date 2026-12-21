# Dry runs

A dry run calls your app as usual, but nothing it writes is kept and nothing it starts happens. You get back the answer and a **plan**: every value it would change, before and after, and every action it would take, done or not. Use it before you let an agent act on real data, to see what it would do with this request.

```yaml
dry_run: {}
```

```bash
aiapp dryrun desk /order --body '{"item": "widget", "qty": 3, "amount": 250, "order": "A-1"}'
```

```text
Dry run: nothing was changed. Apps that ran: desk, finance.
The handler answered 200: {"dry_run": true, "left_seen": 17, "paid": {"paid": 250, "order": "A-1"}, ...}

It would change 3 values:
  update desk table stock, row widget: {"left":20} -> {"left":17}
  create desk key note:A-1: "ordered 3 widget"
  create finance table ledger, row A-1: {"amount":250,"order":"A-1"}

It would also:
  desk: start job ship (not done)
  desk: publish to orders (not done)
  desk: call finance.take_payment (ran in the dry run)
  desk: call crm.note (crm doesn't take dry runs: not called) (not done)
  file orders/A-1.txt (written)
```

## How it works

The run writes to a copy of the app's data that lives only for the request. Inside the run, the app reads its own writes: after `put` the stock is 17, as it would be. When the request ends, the copy is dropped.

| | In a dry run |
|---|---|
| Tables, keys and values, files | Written to the run's copy and read back from it. The plan shows each change. |
| Jobs, events, approvals, memory, vectors, learned skills, audit records, reports | Recorded in the plan, not done. |
| Tools | Not run, and recorded, unless they are listed in `run_tools`. |
| Calls to other agents | The other agent runs inside the same dry run when it has `dry_run:` too. Otherwise the call is recorded and not made. Calls to agents outside the server are recorded and not made. |
| A call above an agent's [authority limit](mesh.md#authority-limits) | No approval is created. The plan says who would have to approve it. |
| Model calls | **Real.** They answer as usual and cost tokens. |
| Usage and cost records | Real, so budgets and quotas count dry runs too. |

Anything else the server can't make dry is refused, so a run fails rather than acting.

## Set it up

```yaml
dry_run:
  run_tools: [lookup_rate]     # tools that only read: they run in a dry run too
```

| Key | | Default |
|---|---|---|
| `run_tools` | Tools that run in a dry run. List only tools with no effects outside the server. | none |

An app that keeps its keys and values in Redis (`storage.kv`) can't use `dry_run:`: the server can't hold back writes it doesn't own.

## Call it

Send the header `X-AIApp-Dry-Run: true` with an ordinary call. The answer is wrapped:

```bash
curl -X POST -H "Authorization: Bearer $KEY" -H "X-AIApp-Dry-Run: true" \
     -d '{"item": "widget", "qty": 3}' https://ai.example.com/apps/desk/order
```

```json
{"dry_run": true, "invocation_id": "…", "status": 200, "response": {…}, "plan": {
  "app": "desk", "route": "/order", "apps": ["desk", "finance"],
  "changes": [{"store": "table", "app": "desk", "table": "stock", "id": "widget", "op": "update",
               "before": {"left": 20}, "after": {"left": 17}}],
  "actions": [{"app": "desk", "kind": "job", "what": "start job ship", "done": false}],
  "files": ["orders/A-1.txt (written)"], "needs_approval": false}}
```

=== "Browser client"

    ```javascript
    const { plan, response } = await client.dryRun("/order", { item: "widget", qty: 3 });
    ```

=== "Admin"

    The app's **Dry run** tab picks a route, takes a JSON body and the roles to call as, and shows the plan. Operators can use it.

=== "Admin API"

    ```bash
    curl -X POST -H "Authorization: Bearer $ADMIN_KEY" https://ai.example.com/admin/apps/desk/dryrun \
         -d '{"route": "/order", "body": {"item": "widget", "qty": 3}, "roles": ["staff"]}'
    ```

A dry run of an app without `dry_run:` gets `409 dry_run_off`. Routes that answer later (`async`) can't be dry-run. Each dry run is in the [audit log](../operate/audit.md) as `dry_run`, and calls between agents in it are marked `dry_run: true`.

## In your handler

The handler can tell it is in a dry run:

=== "Python"

    ```python
    if req.dry_run:
        return {"would_send": to}
    ```

=== "JavaScript"

    ```javascript
    if (req.dryRun) return { wouldSend: to };
    ```

**A handler that acts outside the server directly**, such as calling a payment API with its own HTTP client, isn't held back by the server. Check `req.dry_run` before such calls, or make them through a tool, which the server stops.
