# Commands

`aiapp help` lists them all. Commands other than `serve` talk to the server on the same machine through `DATA_DIR/admin.sock`; pass `--data-dir` (or set `AIAPP_DATA_DIR`) when the server uses another data folder. In an app folder, the app name is optional.

## Server

```
aiapp serve [--addr 127.0.0.1:8080] [--data-dir ~/.aiapp] [--apps-dir DIR] [--env prod]
            [--public-url https://ai.example.com] [--metrics-addr 127.0.0.1:9464]
            [--root-page welcome|off|APP] [--local-console auto|off|PORT] [--no-open]
            [--worker-memory 2GB] [--worker-max-file 1GB] [--vector-quantization auto|int8|none]
            [--data-plane auto|host|dpu] [--vector-cold-after 24h] [--key-broker URL]
            [--python PATH] [--wheelhouse DIR] [--log-level info]
            [--gateway FILE] [--console-config FILE] [--audit-export FILE] [--kv-sync always|1s]
aiapp health                          check the server answers
aiapp version
```

## Apps

| Command | What it does |
|---|---|
| `aiapp new BLUEPRINT NAME [--provider P]` | create an app from a [blueprint](../build/blueprints.md); providers `openai`, `azure-openai`, `anthropic`, `gemini`, `bedrock`, `ollama` |
| `aiapp new node-app NAME [--provider P]` | a [JavaScript app](../build/node.md) (`runtime: node`) |
| `aiapp deploy [DIR] [--env prod]` | deploy a new version (zero downtime) |
| `aiapp dev [DIR]` | serve the folder and redeploy on every save |
| `aiapp apps [--json]` | list deployed apps |
| `aiapp remove APP` | remove an app |
| `aiapp versions [APP]` · `aiapp rollback [APP] [--to N\|VERSION]` | [versions](../operate/versions.md) |
| `aiapp schema` | JSON Schema for `ai-app.yaml` |

## Documents

| Command | |
|---|---|
| `aiapp source add PATH` | add a file or folder to the app and index it |
| `aiapp sources [APP]` | connector status |
| `aiapp source sync APP [NAME]` | sync connectors now |

## Test and inspect

| Command | |
|---|---|
| `aiapp test [DIR] [-k NAME] [--pytest] [-v]` | run `tests/` with scripted models |
| `aiapp eval [DIR] [--min-pass 0.9] [--no-regress] [--history]` | golden cases with real models |
| `aiapp eval --deployed [APP]` | the same, with the cases of the deployed version, run by the server |
| `aiapp logs [APP] [--limit 20]` | recent model calls: tokens, cost, latency |
| `aiapp trace [APP]` · `aiapp trace ID` | recent requests and jobs; one as a tree |
| `aiapp admin [--addr 127.0.0.1:PORT] [--no-open]` | [Admin](../operate/console.md) on this machine: see and manage the server and its apps |
| `aiapp mcp [APP]` | what the app publishes to MCP clients, and client config |

## Jobs, events, approvals

| Command | |
|---|---|
| `aiapp jobs [APP] [--state dead]` · `aiapp jobs show\|retry\|cancel APP ID` | background jobs |
| `aiapp cron [APP]` · `aiapp cron run APP NAME` | schedules |
| `aiapp topics [APP] [TOPIC]` · `aiapp publish APP TOPIC JSON` | event topics and lag |
| `aiapp dead [APP]` · `aiapp dead show\|replay\|purge APP TOPIC.dead` | dead letters |
| `aiapp approvals [APP]` · `aiapp approve\|reject APP ID` | workflow approvals |

## Security and limits

| Command | |
|---|---|
| `aiapp secret set\|list\|delete NAME` · `aiapp secret test REF` | [secrets](../operate/secrets.md) |
| `aiapp key create APP [--name N] [--role R]...` · `list APP` · `revoke APP ID` | [API keys](../operate/keys.md) |
| `aiapp usage [APP] [--by person,team,model] [--days 30] [--csv]` | [usage and cost](../operate/usage.md) |
| `aiapp tenants [APP] [--json]` · `aiapp tenants name APP ID NAME` | [customer organizations](../operate/sign-in.md#several-organizations): use, limits and names |
| `aiapp quota [APP]` · `aiapp quota set APP\|--default ...` | [quotas](../operate/quotas.md) |
| `aiapp audit [--app A] [--type T] [--subject S] [--since 24h] [--json]` · `aiapp audit export` | [audit log](../operate/audit.md) |
| `aiapp register [--app A] [--json\|--markdown]` | [the AI system register](../operate/ai-governance.md#the-ai-system-register) |
| `aiapp concerns APP [--state open\|resolved\|all] [--json]` · `aiapp concerns resolve APP ID --note TEXT` | [concerns](../operate/ai-governance.md#concerns-let-people-report-problems) |
| `aiapp capture APP [--invocation ID] [--id CAPTURE] [--limit 20] [--json]` · `aiapp capture purge APP` | [content capture](../operate/ai-governance.md#content-capture-keep-what-the-model-saw) |
| `aiapp quality APP [--json]` | [quality monitoring](../operate/ai-governance.md#quality-monitoring-grade-live-answers) |
| `aiapp evidence [--since 720h] [--until T] [--app A] [--out DIR] [--no-audit]` · `aiapp evidence key` · `aiapp evidence verify DIR --key KEY` | [evidence bundles](../operate/ai-governance.md#evidence-bundles) |
| `aiapp gateway [reload]` | model deployments, health, cache, governance and model cards; re-read `gateway.yaml` |
| `aiapp cluster status\|init\|token\|join ADDR --token T\|leave\|remove NODE\|step-down` | the [cluster](../operate/cluster.md): members, leader, health, versions; `step-down` before upgrading the leader |
| `aiapp hardware [--profile P] [--save F] [--json]` | the machine's capabilities and the [placement plan](../operate/hardware.md) |
| `aiapp bench [--scenarios chat,kv,table,search] [-c 1,9,36,72] [-d 18s] [--out F]` | [load-test this server](../operate/sizing.md#measure-your-own-hardware-aiapp-bench) against a fake model, with a report per hardware profile |
| `aiapp kafka [APP]` | the app's [Kafka bridges](../build/kafka.md): state, records moved, last error |
| `aiapp model list [--catalog]` · `pull NAME [--url U --sha256 H]` · `import NAME PATH` · `rm NAME` | [local models](../install/local-models.md): engines, stored models, GPUs |

## Backups and offline

| Command | |
|---|---|
| `aiapp backup DIR [--include-key]` | consistent copy of a running server |
| `aiapp restore BACKUP_DIR --data-dir DIR` | into an empty data folder, server stopped |
| `aiapp wheelhouse DIR [APP_DIR...]` | download Python packages for [offline servers](../install/offline.md) |
