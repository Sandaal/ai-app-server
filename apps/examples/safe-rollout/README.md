# Roll out a new version safely

> **Needs AI App Server 4.4.0**, which isn't released yet.

A new prompt or model can pass every evaluation and still do worse on real traffic. `aiapp rollout` runs the new version beside the live one. It first gets shadow copies of real calls, whose answers are thrown away. Then it answers 9%, 27% and 54% of calls, and is promoted. It is withdrawn by itself when it fails more, answers slower or, with `quality:`, grades lower than the live version.

| | |
|---|---|
| `ai-app.yaml` | the app: `/reply`, with a quality judge that grades a sample of each version's answers |
| `handlers.py` | drafts a reply and emails it, but not for a shadow copy (`req.shadow`) |
| `tests/` | tests: `aiapp test` |

Guide: [Safe rollouts](https://sandaal.github.io/ai-app-server/operate/rollouts/) (on the docs site from 4.4.0).

## Run it

```bash
aiapp secret set OPENAI_API_KEY
aiapp deploy .                       # version 1 serves every call
# change the system prompt or the model in handlers.py / ai-app.yaml, then:
aiapp rollout --shadow               # shadow copies, then 9%, 27%, 54%, then promoted
aiapp rollout status safe-rollout    # each version's calls, failures, p95 and grades
```

`aiapp rollout withdraw safe-rollout` stops the new version at any time, and `aiapp rollout promote safe-rollout` makes it live at once. Admin shows the same on the app's **Versions** page.

## Side effects in shadow copies

The server keeps shadow copies from changing anything it can see. Writes whose answer the handler doesn't need, such as storing a key, are skipped. Side effects whose answer it needs, such as tool calls, are refused. An outside service, like the email API here, is invisible to the server, so the handler checks `req.shadow` and sends nothing.

## A restart doesn't end it

A single server keeps the rollout's version, plan and step. After a restart, the new version starts again beside the live one, at the step it had reached, and `aiapp rollout status` says it went on after a restart. In our end-to-end check, the server was stopped during a rollout and started again. The rollout came back at the same step with the same start time, and shadow copies reached the new version again. In a cluster, a rollout runs on the node that started it, and a restart of that node ends it.

## Test it

```bash
aiapp test
```

The tests use recorded model answers, so they need no key.
