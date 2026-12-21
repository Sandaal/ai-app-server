# Agents, tools and MCP

A **tool** is a Python function the model may call. An **agent** is a model that calls tools until it can answer.

## Tools

Write them in `tools.py` with `@app.tool`. The description comes from the docstring and the parameters from the type hints:

```python
from aiapp import app

@app.tool
def lookup_order(order_id: str) -> dict:
    """Look up an order by id (e.g. A-1001): item, total, customer and shipping status."""
    return ORDERS.get(order_id, {"error": "no such order"})

@app.tool
async def refund_order(order_id: str, reason: str) -> str:
    """Refund an order in full."""
    ...
```

Good docstrings matter: they are what the model reads to decide when to use a tool.

## Run an agent from a handler

```python
from tools import lookup_order, refund_order

async def run(req):
    result = await app.models.chat.run(
        req.json()["task"],
        tools=[lookup_order, refund_order],
        system="You are the shop's support agent. Check the facts with tools first.",
        max_steps=8,
    )
    return {"answer": result.text, "steps": len(result.steps)}
```

With `mcp=True` (the default), the tools of the app's MCP servers are offered too. A failing tool is reported to the model as an error instead of crashing the handler.

The **workflow-agent** blueprint does this for you, with a task page, durable runs and approvals:

```yaml
agent:
  instructions: "You are the support agent for an online shop."
  max_steps: 10
  approval_required: [refund_order]    # these tools wait for a person
  approval_timeout: 24h
```

When the same kind of task comes up again and again, keep a solved run as a [learned skill](skills.md). Once a person approves it, later requests make the same tool calls without a model.

## When an agent repeats itself

A model can get stuck: it calls the same tool with the same arguments, gets the same result, and tries again. The server notices, for every agent, in Python, JavaScript and the blueprints:

- **After two identical calls,** it tells the model that another try won't help.
- **After three,** it stops the next one. The call fails with `ModelError` and the code `repeated_tool_call`, so your handler can answer with what it has.

```python
try:
    result = await app.models.chat.run(task, tools=[lookup_order])
except ModelError as e:
    if e.code == "repeated_tool_call":
        return {"answer": "I couldn't find that. Please check the order number."}
    raise
```

Calls count as identical only with the same result, since the last user message. A tool that reports progress can be called again and again. Some loops look new each time but aren't, and they count too:

- **Arguments** that differ only in case or spacing (`"Refund policy"`, `"refund  policy"`) are the same call.
- **Results** that differ only in times, UUIDs, long hex ids, Unix timestamps or fields such as `request_id`, `trace_id`, `etag` and `updated_at` are the same result.
- **Two or more tools called in turn** are counted per call, so a cycle such as `list`, `read`, `list`, `read` stops the same way.
- **A result that only goes back and forth** between two answers (a toggle: `on`, `off`, `on` ...) is stopped after twice the limit, six calls by default.

Loops where every call is really new, such as a search with a new query each time, stop at `max_steps`. To allow more repeats, or turn the check off:

```yaml
agent_limits:
  repeated_calls: 9     # default 3; 0 never stops it
```

In Admin, it is on the app's **Speed limits and workers** page. Each stop is in the audit log (`agent_stopped`) and in the metric `aiapp_agents_stopped_total`.

## Who may use which tools { #tool-sets }

By default, every caller's model gets every tool your code offers. Tool sets give each role only its own:

```yaml
tools:
  sets:
    everyone: { tools: [lookup_order, wiki__search] }                    # no roles: every caller
    billing:  { roles: [billing], tools: [refund_order, "crm__invoice_*"] }
    nightly:  { roles: ["@background"], tools: [export_report] }         # schedules, subscriptions, jobs
```

A tool is named as the model sees it: your code's tools by function name, MCP tools as `server__tool`, other agents' skills as `agent__skill`. `*` matches any letters. A caller may use a tool when one of the sets open to its roles lists it; admin may use them all. Tools in no set are for admin only.

The server applies the sets to every model call, from Python, JavaScript and the blueprints, so your code doesn't change:

- **Before the model sees the tools,** it removes those the caller may not use. The model can't choose what it doesn't know.
- **If the model calls one anyway,** the server stops the call: `ModelError` with the code `tool_not_allowed`. The audit log records `tool_refused`.
- **`app.mcp_tools()`** lists only the caller's MCP tools, and **`app.call_mcp_tool()`** refuses the others.

Work no person started has the role `@background`: schedules, subscriptions, and jobs (a job doesn't keep the roles of whoever started it). Callers of routes never have it, signed in or not.

### Many tools: tool search { #tool-search }

Every tool's description is sent with every model call. With dozens of tools, that costs tokens, and models choose worse. Turn on tool search:

```yaml
tools:
  search: { above: 20, offer: 8 }
```

When a caller may use more than `above` tools, the model gets the `offer` (default 8) that best match the question, the tools the conversation has already used, and `find_tools`. When none fits, the model calls `find_tools` with what it needs; the server answers it, offers the tools it found and asks the model again, within the same call from your code. Your loop never sees `find_tools`. Matching uses the tools' names and descriptions, so describe each tool well.

In Admin, select the app, then **AI agents (MCP and A2A)**, then **Who may use which tools**: edit the sets and tool search, see every tool with its sets, and check what a role may use. Or on the server:

```bash
aiapp tools my-app --role billing
```

The server lists the tools of MCP servers at once, and your code's tools once a model call has sent them.

## Use tools from MCP servers

!!! tip "In Admin"
    Select the app, then **AI agents (MCP and A2A)**, to see whether each MCP server answers and what it offers, and to choose which of its tools the app may use. Add the server in the app's project first, as below.

Any [Model Context Protocol](https://modelcontextprotocol.io) server can give your app tools:

```yaml
mcp:
  - name: files                         # a local server, started by the app
    command: [npx, -y, "@modelcontextprotocol/server-filesystem", ./data]
  - name: crm                           # a remote server
    url: "https://crm.example.com/mcp"
    headers: { Authorization: "Bearer ${CRM_TOKEN}" }
    allow: [find_customer, list_orders] # only these tools (default: all)
```

From code:

```python
tools = await app.mcp_tools()                                  # [{"name", "description", "parameters"}]
text, is_error = await app.call_mcp_tool("find_customer", {"email": "ada@example.com"})
```

## Human approval

Sensitive tools (refunds, emails, changes) can wait for a person. See [Workflows and approvals](workflows.md).

## The other direction

To let outside agents (Claude, Copilot, IDEs) use **your** app's tools, see [Publish apps to AI agents](mcp-server.md).
