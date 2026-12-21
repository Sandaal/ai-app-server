# API keys and roles

## Keys

!!! tip "In Admin"
    Select the app, then **API keys**, to create and revoke keys, give them roles, and set a budget for one key. **Access and sign-in** has the switch to always require one. See [Admin](console.md#manage-an-app).

```bash
aiapp key create hr-bot --name website          # prints the key once: store it safely
aiapp key list hr-bot
aiapp key revoke hr-bot KEY_ID
```

**Once an app has a key, every caller needs one** (or a sign-in token): `Authorization: Bearer KEY` (or `X-API-Key: KEY`). Keys are stored hashed; a lost key can't be shown again, only replaced.

To require credentials before you have created any key:

```yaml
auth:
  required: true
```

## Roles

Give keys roles, and require roles on routes:

```bash
aiapp key create support --name agents --role refunds --role approver
```

```yaml
routes:
  - { path: /refund, handler: "handlers:refund", roles: [refunds] }
```

| Built-in role | Allows |
|---|---|
| `admin` | everything, including routes that require other roles |
| `approver` | deciding workflow approvals (`/apps/APP/_approvals/`) |
| `read-logs` | the app's model-call log at `/apps/APP/_logs` |
| `kv` | signing in to the [Redis protocol](../build/redis.md) to use the app's key-value data |
| `mcp` (by convention) | the app's MCP endpoint, when `mcp_server.roles: [mcp]` |

Any other name works as your own role. In handlers: `req.principal.has_role("refunds")`.

A key can also carry fixed claims for [row policies](policies.md#row-policies), for a service that works for one region or department: `aiapp key create clinic --role staff --claim region=eu`.

## Try as: demo people instead of keys { #try-as }

!!! note "New after v4.5.0, in the next release"

An example or blueprint is for trying things quickly, so on the server's own machine its pages don't ask for a key. They offer the app's demo people instead: choose **Rosa · front desk** in the **Try as** panel, and the page acts as Rosa, with her roles.

The people are in the app's `ai-app.yaml`, with the roles and claims an API key would have:

```yaml
try_as:
  - { name: rosa, label: "Rosa · front desk", roles: [front-desk] }
  - { name: "member:M-10234", label: "A member", roles: [member], claims: { member_id: M-10234 } }
```

An app that asks a person to approve things (the workflow-agent, customer-support and content blueprints) and lists nobody gets one person, **You · approver**, so its approvals page opens without an approver key.

**How it works.** The page sends `Authorization: Bearer try:rosa` where it would send a key. The server accepts it only from a browser it has allowed, and gives the request that person's roles and claims from the app's settings; `key_name` is the name, and the audit log shows `try:rosa`. Route roles, approvals and every other check apply as for a key. No key is made or shown.

**Which browsers are allowed:**

- **On the server's own machine,** when the server was started in a desktop's terminal (the usual way to try it out): the page allows itself.
- **Anywhere else,** such as a server in a container or reached through a tunnel, with a one-time link, from Admin (**Try as a person**, on the server machine) or the command line:

    ```bash
    aiapp try nine-oaks            # prints a link that works once, within 10 minutes
    ```

Allowing lasts 8 hours, or until **Stop** in the panel. To use it in your own page, add `<script src="/_try/picker.js"></script>` and use `window.aiappTry.key`, or listen for the `aiapp-try` event.

**Choose who may use it** with `aiapp serve --try-as` (or `AIAPP_TRY_AS`):

| Value | Who may try apps as their demo people |
|---|---|
| `auto` (default) | `local` when the server was started in a desktop's terminal, otherwise `links` |
| `local` | a browser on this machine, and one-time links |
| `links` | only one-time links from `aiapp try` or Admin |
| `off` | nobody: every caller needs a key or sign-in |

A reverse proxy on the same machine passes on callers from anywhere, so requests with proxy headers never count as this machine. On a shared machine, or a server in production, use `links` or `off`.

## Budgets per key

Model budgets can be set per app, key, person and team; see [Quotas](quotas.md). To count a key's cost for a team, add `--claim team=NAME`; see [Usage and cost](usage.md#teams).
