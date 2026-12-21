# Admin

**[Watch the 5-minute walkthrough](../videos.md#8-admin)** of Admin, costs and evaluations.

Admin is where you see and manage the server and its apps in a browser. Before 4.3 it was called the console; `aiapp console` still works, and files, options and addresses keep that name. It works like other server managers:

- **On the left:** the server and your apps.
- **In the middle:** the features of what you selected, each with its state. Select one to see or change it.
- **On the right:** actions, such as restarting the server, backing up, or rolling an app back.

![The server's features in Admin: address, storage, backups, models, security, governance](../assets/console/server.png)

## On the server machine

**From the home page:** when you start `aiapp serve` in a terminal, it prints a private *Admin* link. Open it once. After that, Admin links on the server's home page work in that browser, also after a restart. Don't share the link: it gives full access to Admin on this machine. To sign every browser out, delete `console-token` in the data folder and restart the server.

To use the same port each time, or when the server runs in the background, start it with `--local-console 8091`. `--local-console off` turns it off.

**From any terminal:**

```bash
aiapp admin
```

It opens a browser at a private local address (`http://127.0.0.1:PORT/RANDOM-TOKEN/`). Only this machine can open it.

**When the server is on another machine**, such as a Linux service, forward the port over SSH. On the server, run Admin on a fixed port (for the service, as its user):

```bash
sudo -u aiapp AIAPP_DATA_DIR=/var/lib/aiapp aiapp admin --addr 127.0.0.1:8091 --no-open
```

On your computer, run `ssh -L 8091:127.0.0.1:8091 YOU@SERVER`, then open the link that the first command printed.

**In a container**, the local Admin can't be reached through a published port. Use the CLI with `docker exec`, or the [hosted Admin](#hosted-console-with-sign-in) to look. On Kubernetes, `kubectl port-forward` reaches it; see [Kubernetes](../install/kubernetes.md#the-console).

## Manage an app

Select the app, then a feature. Change the form and select **Apply**.

![An app's features in Admin, each with its state](../assets/console/app.png)

For example, its guardrails:

![The guardrails form: each guardrail has a switch, and can only record instead of blocking](../assets/console/guardrails.png)

| Feature | What you can change |
|---|---|
| Access and sign-in | require a key, company sign-in |
| API keys | create and revoke keys, and give a key its own budget |
| Guardrails | turn each one on or off, or only record |
| Models | the model, how much it thinks, and what to use when it fails |
| Quotas and budgets | cost, tokens, storage, requests and memory; [budgets for people and teams](usage.md) |
| Model calls and cost | see who and what the cost is for, and the latest calls |
| Speed limits and workers | requests per minute, workers, background jobs, and when to stop an agent that repeats itself |
| Web page and websites | which websites may call the app |
| Scanned documents | OCR and its languages |
| AI system description, Concerns, Answer quality, Keep questions and answers | the app's [AI governance](ai-governance.md). You can also read the kept questions and answers, and delete them |
| Personal data | erase what the app holds about a person or organization, and place or release [legal holds](data-lifecycle.md) |
| AI agents (MCP and A2A) | publish the app's tools and routes to [AI assistants](../build/mcp-server.md), offer an agent's skills to [partners' agents](../build/mesh.md#agents-outside-the-server-a2a), and limit which tools of its MCP servers the app may use |
| Versions | run an earlier version again |

**All settings** shows the rest of the app's `ai-app.yaml` in words.

Jobs, schedules, events, documents, approvals, evaluations, requests and cost have pages too. From them you can retry jobs, run schedules, replay failed events and sync documents.

Four more to know:

- **Evaluations:** [run the app's test questions](../build/testing.md#evaluations-aiapp-eval) and see which answers got worse.
- **Customer organizations:** for an app several companies use, [see, name and limit each one](sign-in.md#several-organizations).
- **Models:** also whether [earlier answers are given again](../install/models.md#answers-given-again), which model [re-ranks search results](../build/storage.md#re-ranking), and **Try a search** to compare results with and without it (on the server machine only).
- **Events and Kafka:** also whether each [Kafka bridge](../build/kafka.md#watch-them) is connected.

**Quotas, keys and secrets** take effect at once. **Other changes to an app** start a new version of it, with the same code and no downtime. Select **Undo** to go back.

!!! note "Keep your project in step"
    The change is made on the server, not in your project. Copy it to the `ai-app.yaml` in your project too (**Show ai-app.yaml** has the new text). Otherwise your next `aiapp deploy` brings the old value back.

Routes, code, tools and data sources are part of the app: change those in its project. So are new MCP servers and outside agents, because they decide which programs run and where data goes.

## Manage the server

Select the server at the top left.

| Feature | What you can do |
|---|---|
| Address and home page | change the address, the public address, what `/` shows, and the log's detail |
| Workers and environment | limits for every worker, default quotas |
| Storage, Cluster, Hardware | see how the server uses the machine, and change it |
| Shared models and rules | edit `gateway.yaml`, starting from an example |
| Security and sign-in | see who can use each app, connect a vault, offer Admin to your team |
| Secrets | add, replace and delete. Values are never shown |
| Model gateway | see the models in use, their health and cost |
| Usage and cost | see [what model calls cost](usage.md) by app, person, team, model or day, and download it |
| Local models | download, follow and delete [models that run on this machine](../install/local-models.md) |
| Audit log, AI systems | see who did what, check that the log wasn't altered, and see each app's owner, purpose and risk |
| Signed evidence | make one signed file [for an auditor](ai-governance.md#evidence-bundles) |
| Audit export and monitoring | send the audit log to your SIEM; metrics and OpenTelemetry |
| Backups | back up now, and see earlier backups |

Server settings are saved in `settings.yaml` in the data folder and used after a restart: select **Restart now**. A setting from the start command or an environment variable wins over Admin. The page shows where each value comes from.

Settings that choose a program or a file on the server machine, such as the Python path, can only be changed there. Every change is in the [audit log](audit.md), without the values.

## Mission control

When agents are deployed (apps with `mesh:`), **Mission control** shows the whole mesh on one page, refreshed every 5 seconds, over the last hour, 24 hours or 7 days.

- **The graph:** agents, with the calls between them as solid arrows, labelled with how many were refused or sent to a person, and events as dashed arrows, labelled with the topic. A frozen agent has a red ring, and the number in a node is its jobs running (and waiting).
- **Waiting for a person:** every call above an agent's authority or driven by untrusted input, with who asked, why it waits and which role decides. **Decide** opens the agent's approvals page.
- **Agents:** each agent's calls out and in, refusals, jobs running and waiting, model calls and cost, with **Freeze** and **Unfreeze** buttons. A freeze asks for the reason, which everyone it stops sees and which the audit log records with your name.
- **Latest calls between agents:** click one to see **why**: the request's whole trace across agents, with each hop, model call and refusal.

The same data is `GET /admin/mesh?since=24h` on the admin API.

## Hosted Admin with sign-in { #hosted-console-with-sign-in }

For your team, the server can host Admin at `https://YOUR-HOST/_console/` with sign-in through Entra ID or any OIDC provider.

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
| `viewer` | see the apps, their features and data, the model gateway and mission control |
| `auditor` | viewer, plus the server-wide audit log and its check, export status and signed evidence |
| `operator` | viewer, plus see the server's settings, replay/purge dead letters, retry/cancel jobs, run cron, sync sources, freeze/unfreeze agents |
| `admin` | all of the above |

**The hosted Admin doesn't change how the server or its apps are set up**, whatever the role: no keys, secrets, settings, quotas, rollbacks or backups, and no erasing, legal holds, local models or kept questions and answers. It shares its address with your apps' pages, and their scripts could misuse an administrator's session. Use Admin on the server machine, or the CLI. Every sign-in and action is recorded in the [audit log](audit.md).

## Script Admin API

Admin's API is also available to scripts through `ConsoleClient` in the JS SDK (`@sandaal/ai-app-server-client`).
