# Safe rollouts

A plain deploy switches every call to the new version at once. A **rollout** runs the new version beside the live one instead. It sends the new version shadow copies of calls first, then a growing share of real calls, and compares the two versions all along. If the new version does worse, the server withdraws it by itself. Otherwise it is promoted.

```bash
aiapp rollout ./hr-bot --shadow          # copies first, then 9%, 27% and 54% of calls, then promote
aiapp rollout status hr-bot              # where it is, and both versions' numbers
aiapp rollout promote hr-bot             # make it live now, skipping the steps left
aiapp rollout withdraw hr-bot --reason "wrong prices"
aiapp rollout hr-bot --to 3 --manual     # roll out a version from aiapp versions; wait for a person at the end
```

In Admin, select the app, then **Versions**. **Roll out** starts a rollout of a stored version, with shadow copies first. The card at the top shows its progress, both versions' numbers, **Promote now** and **Withdraw**.

## How it moves

1. **The new version starts** beside the live one, and must pass its health check. If the app has a deploy gate (evals or bias tests), the gate runs on the new version before it gets any calls.
2. **Shadow step** (with `--shadow`). The live version answers every call. A copy of each call (`--shadow-share`, default 100%) also goes to the new version, and its answer is thrown away.
3. **Canary steps.** The new version answers a share of calls: by default 9%, then 27%, then 54% (`--steps`). It stays at each step for at least `--every` (default 9 minutes) and until it has answered `--min-calls` calls (default 36).
4. **Promotion.** After the last step, the new version gets every call and the old workers drain. It is recorded as the serving version, just as a deploy would record it. With `--manual`, it waits at its last step until someone promotes it.

At every check, the new version is compared with the live one over the same step. It is **withdrawn by itself** when:

| Signal | Default limit | Flag |
|---|---|---|
| Failed calls (errors and 5xx answers) | more than 4.5 points above the live version's share | `--max-error-rise 0.045` |
| Slower answers (p95 time) | more than 1.8 times the live version's, and at least 450 ms more | `--max-slower 1.8` |
| Lower quality (with `quality:` grading) | a pass rate more than 9 points below the live version's, once each has 9 graded answers | `--max-quality-drop 0.09` |

Failed calls and slow answers are only judged once the new version has `--min-calls` calls in the step.

When the new version is withdrawn, it stops, and the live version answers every call again. A version folder that the rollout created is removed. The history (`aiapp versions`) still shows the live version as serving.

The audit log records `rollout_started`, `rollout_withdrawn` (with the reason, and `automatic: true` when the server did it) and `rollout_promoted`, with both versions' numbers.

## Shadow calls change nothing

A shadow copy's answer is thrown away, so nothing it does may last. The server keeps shadow calls from changing data:

- **Skipped:** these writes get an empty answer, and nothing is written: KV writes and deletes, vector writes and deletes, file deletes, forgetting memories, audit records, event publishes and commits.
- **Refused:** these side effects fail with an error that names the shadow call, because the handler needs their answer: tool calls, table transactions, jobs, file uploads, remembering memories, skills, clean-record steps, provider batches, approvals, mesh calls, and counters, sets, lists and leases (`KVOp` writes).
- **Allowed:** reads and model calls. A shadow copy does call models, so it costs what the calls cost.

The server cannot see what your code does by itself, such as sending email, charging a card or calling an outside API. A shadow copy carries a flag, so you can skip those:

=== "Python"

    ```python
    async def order(req):
        ...
        if not req.shadow:
            await send_confirmation_email(order)
    ```

=== "Node"

    ```js
    export async function order(req) {
      // ...
      if (!req.shadow) await sendConfirmationEmail(order);
    }
    ```

Only calls a person or program made are copied. Jobs, schedules and subscriptions are not.

## What the new version uses

- **Its own code and models.** The new version's `models:` are built under their own names, so a rollout can try a new model or prompt in code while the live version keeps its own. Grades from the quality monitor are counted for each version.
- **The live version's server-side settings.** Tools, storage, guardrails, sign-in and the other `ai-app.yaml` sections the server applies take effect when the new version is promoted. Prompt files are recorded at promotion too.
- **The same data.** Both versions read and write the same data. That is why a version with data migrations can't be rolled out: deploy it directly (see [Versions and rollback](versions.md#data-migrations)).

## Limits

- One rollout per app at a time. A deploy or rollback during a rollout is refused until it is promoted or withdrawn.
- **A restart doesn't end a rollout.** The server keeps the rollout's version, plan and step. After a restart it starts the new version again beside the live one, at the step it had reached. That step starts over: its time and calls count again. The audit log records `rollout_resumed`. If the new version can't start again, it is withdrawn and the live version keeps serving.
- **In a cluster**, the rollout runs on the node that started it, and the other nodes switch to the new version when it is promoted. If that node restarts, the rollout ends and the live version keeps serving.
- A dev deploy (`aiapp dev`) can't be rolled out.

## API

| Call | What it does | Who |
|---|---|---|
| `GET /admin/apps/APP/rollout` | the rollout in progress, or how the last one ended | Viewer |
| `POST /admin/apps/APP/rollout` | start one: `{"dir": "/srv/apps/hr-bot"}` or `{"to": "3"}`, with `shadow`, `shadow_share`, `steps`, `every`, `min_calls`, `max_error_rise`, `max_slower`, `max_quality_drop`, `min_graded`, `manual` | local Admin |
| `POST /admin/apps/APP/rollout/promote` | make it live now | local Admin |
| `POST /admin/apps/APP/rollout/withdraw` | stop it: `{"reason": "..."}` | Operator |

In the browser client (`@sandaal/ai-app-server-client`), these are `rollout`, `startRollout`, `promoteRollout` and `withdrawRollout`.
