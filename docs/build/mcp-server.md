# Publish apps to AI agents (MCP)

Your app can be an **MCP server**, so Claude, GitHub Copilot, VS Code agents and other [MCP](https://modelcontextprotocol.io) clients can use its tools and routes.

!!! tip "In Admin"
    Select the app, then **AI agents (MCP and A2A)**. Turn on **Publish this app**, choose its tools and routes, and select **Apply**. The page then shows the address and the setup for Claude Code and VS Code, ready to copy.

    ![The AI agents page in Admin: publish the app, choose its routes, and copy the setup for a client](../assets/console/agents.png)

```yaml
mcp_server:
  tools: [lookup_order, lookup_customer]       # @app.tool functions from tools.py, or ["*"]
  routes:                                      # routes offered as tools too
    - { route: /chat, name: ask_hr, description: "Ask the HR assistant about policies" }
  roles: [mcp]                                 # callers need this role
```

```bash
aiapp deploy
aiapp key create hr-bot --name claude --role mcp    # a key for the MCP client
aiapp mcp hr-bot                                    # the endpoint and ready-to-paste client config
```

The endpoint is `https://SERVER/apps/APP/mcp` (streamable HTTP).

## Connect a client

=== "VS Code (Copilot agent mode)"

    `.vscode/mcp.json`:

    ```json
    {
      "servers": {
        "hr-bot": {
          "type": "http",
          "url": "https://ai.contoso.com/apps/hr-bot/mcp",
          "headers": { "Authorization": "Bearer ${input:hrKey}" }
        }
      },
      "inputs": [{ "id": "hrKey", "type": "promptString", "description": "HR bot key", "password": true }]
    }
    ```

=== "Claude Desktop"

    Claude Desktop starts local servers, so it reaches a remote one through `mcp-remote`. In `claude_desktop_config.json`:

    ```json
    {
      "mcpServers": {
        "hr-bot": {
          "command": "npx",
          "args": ["-y", "mcp-remote", "https://ai.contoso.com/apps/hr-bot/mcp", "--header", "Authorization:Bearer ${HR_KEY}"],
          "env": { "HR_KEY": "aiapp_..." }
        }
      }
    }
    ```

=== "Python (MCP SDK, OpenAI Agents SDK)"

    ```python
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client, create_mcp_http_client

    http = create_mcp_http_client(headers={"Authorization": "Bearer " + key})
    async with streamable_http_client("https://ai.contoso.com/apps/hr-bot/mcp", http_client=http) as (read, write, *_):
        async with ClientSession(read, write) as s:
            await s.initialize()
            print(await s.list_tools())
    ```

    With version 1.x of `mcp`, use `streamablehttp_client(url, headers={...})`.

=== "Other clients"

    Use the URL and an `Authorization: Bearer KEY` header. `aiapp mcp APP` prints the config for common clients.

**Tested clients.** Every build is checked with these clients, which list the tools, call one, and get a tool error for bad arguments (`scripts/e2e-mcp-clients.sh`):

- the official Python SDK, 1.x and 2.x, which the OpenAI Agents SDK and LangChain's MCP adapters also use;
- the official TypeScript SDK over streamable HTTP, which VS Code, Cursor and the MCP Inspector use;
- the MCP Inspector's CLI;
- `mcp-remote` over stdio, the bridge Claude Desktop uses.

Desktop apps themselves (Claude Desktop, VS Code, Cursor) aren't driven by the tests; they use the SDKs above.

## What protects these calls

- The app's keys or sign-in, and `roles`.
- A published route's own `roles` still apply: the caller needs one of those too.
- Its quotas and guardrails, exactly like HTTP calls.
- Every call is audited (`aiapp audit --type mcp_call`), traced and counted.
- **Tools that need a person's approval are never published.**
