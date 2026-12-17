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

Calls count as identical only with the same result, since the last user message. A tool that reports progress can be called again and again. To allow more, or turn it off:

```yaml
agent_limits:
  repeated_calls: 9     # default 3; 0 never stops it
```

In Admin, it is on the app's **Speed limits and workers** page. Each stop is in the audit log (`agent_stopped`) and in the metric `aiapp_agents_stopped_total`.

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
