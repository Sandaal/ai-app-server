# The console

A web view of the server: **mission control** for the [agent mesh](../build/mesh.md), apps, versions, recent requests (with step-by-step traces), model calls and cost, jobs, topics, dead letters, cron, sources, evals, quotas, the model gateway and the audit log.

## On the server machine

```bash
aiapp console
```

It opens a browser at a private local address (`http://127.0.0.1:PORT/RANDOM-TOKEN/`). Only this machine can open it. From it you can also **replay or purge dead letters, retry or cancel jobs, run cron entries and sync sources**, and **freeze or unfreeze agents**.

## Mission control

When agents are deployed (apps with `mesh:`), the console opens on **Mission control**: the whole mesh on one page, refreshed every 5 seconds, over the last hour, 24 hours or 7 days.

- **The graph:** agents, with the calls between them as solid arrows, labelled with how many were refused or sent to a person, and events as dashed arrows, labelled with the topic. A frozen agent has a red ring, and the number in a node is its jobs running (and waiting).
- **Waiting for a person:** every call above an agent's authority or driven by untrusted input, with who asked, why it waits and which role decides. **Decide** opens the agent's approvals page.
- **Agents:** each agent's calls out and in, refusals, jobs running and waiting, model calls and cost, with **Freeze** and **Unfreeze** buttons. A freeze asks for the reason, which everyone it stops sees and which the audit log records with your name.
- **Latest calls between agents:** click one to see **why**: the request's whole trace across agents, with each hop, model call and refusal.

The same data is `GET /admin/mesh?since=24h` on the admin API.

## Hosted console with sign-in

For your team, the server can host the console at `https://YOUR-HOST/_console/` with sign-in through Entra ID or any OIDC provider.

1. **Register an app** in Entra ID with the **Web** redirect URI `https://YOUR-HOST/_console/callback`, and create app roles `AIApp.Viewers`, `AIApp.Auditors`, `AIApp.Operators`, `AIApp.Admins`. Assign people or groups.
2. **Create `console.yaml`** in the data folder (or pass `--console-config FILE`; on Kubernetes set `console:` in the Helm values):

    ```yaml
    public_url: https://ai.example.com
    oidc:
      issuer: https://login.microsoftonline.com/TENANT_ID/v2.0
      client_id: APP_REGISTRATION_CLIENT_ID
      client_secret_env: CONSOLE_CLIENT_SECRET    # aiapp secret set CONSOLE_CLIENT_SECRET
    roles:                                        # app roles (or groups with roles_claim: groups)
      AIApp.Viewers: viewer
      AIApp.Auditors: auditor
      AIApp.Operators: operator
      AIApp.Admins: admin
    session: 8h
    ```

3. **Restart the server** and open `https://ai.example.com/_console/`.

| Role | Can |
|---|---|
| `viewer` | see everything the local console shows, including mission control |
| `auditor` | viewer, plus the server-wide audit log and export status |
| `operator` | viewer, plus replay/purge dead letters, retry/cancel jobs, run cron, sync sources, freeze/unfreeze agents |
| `admin` | all of the above |

**Never reachable from the console**, whatever the role: keys, secrets, deploys, backups and quota changes. They stay on the CLI. Every sign-in and action is recorded in the [audit log](audit.md).

## Script the console API

The console's API is also available to scripts through `ConsoleClient` in the JS SDK (`@sandaal/ai-app-server-client`).
