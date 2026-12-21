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
| `aiapp workers [APP] [--json]` | [autoscaling](../operate/autoscaling.md) |
| `aiapp rollout [DIR] [--shadow] [--steps 9,27,54] [--manual] [--wait]` · `rollout status\|promote\|withdraw APP` | [safe rollouts](../operate/rollouts.md) |
| `aiapp fleet [status]` · `fleet site add\|rm NAME` · `fleet publish [--note]` · `fleet export DIR [--models]` · `fleet join TOKEN [--hub URL]` · `fleet sync\|import PATH\|leave` · `fleet app add APP [--sites a,b]` · `fleet app rm APP` · `fleet apps` | [many sites, one view](../operate/fleet.md) |
| `aiapp residency [--json]` · `residency check APP MODEL "TEXT"` | [keep data home, burst the rest](../operate/residency.md) |
| `aiapp realtime [--json]` · `realtime close ID` | [realtime connections](../operate/realtime.md): the apps that take them and the sessions open now |
| `aiapp pages APP [--json]` · `pages show APP ID` · `pages edit APP ID CHANGES.json` · `pages rm APP ID` | an app's saved [generated pages](../build/pages.md) and who has each open; a page's blocks with their ids; [block changes](../build/pages.md#together) from a file, saying which couldn't be made; deleting one |
| `aiapp tune APP PROMPT [--wait]` · `tune list\|show APP` · `tune approve\|reject APP ID [--note]` · `tune trial APP ID --share N` · `tune end-trial APP ID` | [prompt tuning](../build/tuning.md): better versions of a prompt, checked on eval cases kept apart |
| `aiapp provenance` · `provenance verify FILE [--record TOKEN]` | the certificate [marked content](../operate/provenance.md) is signed with; was a file made here? |
| `aiapp failures APP [--status S]` · `failures show\|approve\|reject APP ID` · `failures export APP [--jsonl]` | [failed answers kept as test data](../build/failures.md): review, approve with edits, export |
| `aiapp loops APP [--status S] [--kind K] [--owner ROLE]` · `loops show\|hand\|extend\|cancel\|retract APP ID` | [promises](../build/loops.md): who has each, by when, and the proof it waits for |
| `aiapp corrections APP [--status S]` · `corrections approve\|reject\|retire APP ID [--note]` | [corrections](../build/corrections.md) people made to answers, and deciding on one |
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
| `aiapp dryrun APP ROUTE [--body JSON] [--method M] [--role R]... [--json]` | [dry run](../build/dry-runs.md): what a call would change and do, with nothing changed |
| `aiapp voice APP (--wav F \| --text T) --yes [--out F]` · `voice sessions APP` · `voice get APP NAME --reason WHY` | [live voice](../build/voice.md): one turn with the delay (`--frame` sends a picture with it); voice and video sessions; a kept transcript, recording or picture (audited) |
| `aiapp video APP --frame F... --yes [--ask TEXT] [--every 1s] [--linger 9s]` | [live video](../build/video.md): share pictures; the answer and its delay, or the alerts raised |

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
| `aiapp try APP [--base URL]` | A one-time link to try an app as its demo people ([Try as](../operate/keys.md#try-as)) |
| `aiapp usage [APP] [--by person,team,model] [--days 30] [--csv]` | [usage and cost](../operate/usage.md) |
| `aiapp tenants [APP] [--json]` · `aiapp tenants name APP ID NAME` | [customer organizations](../operate/sign-in.md#several-organizations): use, limits and names |
| `aiapp quota [APP]` · `aiapp quota set APP\|--default ...` | [quotas](../operate/quotas.md) |
| `aiapp proofs [--all] [--json] [--smt DIR]` | [policy proofs](../operate/proofs.md): can authority limits, grants and routing conflict? Exits with an error when they can |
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
| `aiapp model list [--catalog]` · `pull NAME [--url U --sha256 H] [--base M] [--version V]` · `import NAME PATH` · `label NAME [--base M] [--version V]` · `hash PATH` · `rm NAME` | [local models](../install/local-models.md): engines, stored models, GPUs; [from cloud buckets](../install/local-models.md#buckets) (`s3://`, `azblob://`); [versions and adapters](../install/local-models.md#adapters) |
| `aiapp model tier APP MODEL "QUESTION"` · `tier learn APP MODEL QUESTIONS.yaml [--out tiers.yaml]` · `context APP MODEL [--max N]` | [tiers](../install/models.md#tiers): which way a question goes, and [learning examples](../install/models.md#tier-examples); the [context check](../install/models.md#context-check) |

## Backups and offline

| Command | |
|---|---|
| `aiapp backup DIR [--include-key]` | consistent copy of a running server |
| `aiapp restore BACKUP_DIR --data-dir DIR` | into an empty data folder, server stopped |
| `aiapp wheelhouse DIR [APP_DIR...]` | download Python packages for [offline servers](../install/offline.md) |
