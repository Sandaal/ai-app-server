# Unusual values

A watch follows one number of your app: refunds per minute, the total of an order field, errors, latency, cost. It learns the number's usual level and starts a job when the number moves away from it. The job gets a sentence that says why, so whoever or whatever reads it knows what happened without opening a dashboard.

```yaml
watch:
  - name: refund_spike
    topic: payments            # count the records published to a topic
    handler: handlers:look_into_refunds
  - name: refund_total
    topic: payments
    field: amount              # a number in each record's JSON (a.b for nested)
    measure: sum
    direction: up
    cooldown: 45m
    handler: handlers:look_into_refunds
  - name: failing
    metric: errors             # the app's own errors (responses 500 and over)
    direction: up
    job: page_on_call          # a job from jobs:, instead of a handler
```

With a `handler`, the server adds the job `watch-NAME` for it. Records reach topics from the app's code, from `aiapp topics publish` and from [Kafka and Event Hubs bridges](kafka.md), so a watch can follow a stream that starts outside the server.

| Setting | What it does | Default |
|---|---|---|
| `topic` or `metric` | What to follow. Metrics: `requests`, `errors`, `latency_ms`, `model_calls`, `cost_usd`, `tool_errors` | |
| `field` | With `measure: sum` or `mean` on a topic: a number in each record | |
| `measure` | `count`, `sum` or `mean` per period | `count`; `mean` for `latency_ms`; `sum` for `cost_usd` |
| `every` | The period, from 10s to 24h | `1m` |
| `direction` | Which way is unusual: `up`, `down` or `both` | `both` |
| `sensitivity` | How many times the usual spread a value must be away | `6` |
| `learn` | How many past periods make the usual level, from 10 to 10000 | `60` |
| `min_change` | Ignore differences smaller than this | `0` |
| `cooldown` | Quiet time after a job starts | `15m` |

## How a value is judged

At the end of each period, the watch compares the value with the last `learn` values:

- **The usual level** is their median, and **the usual spread** is their median absolute deviation (times 1.4826, so it matches a standard deviation on normal data). A few odd values in the history don't move either much. For counts, the spread is at least the square root of the median, the noise a steady stream of events has anyway.
- **A spike or drop**: the value is more than `sensitivity` spreads from the usual level.
- **A lasting change**: the last 5 values together are as far off as one value would have to be. This finds a level that moved by a smaller amount and stayed there, which a single-value test misses. Each value counts at most `sensitivity` spreads, so one spike doesn't make the ordinary values after it look lasting.

The watch says nothing until it has half of `learn` values (at least 5). A period with no records counts as 0 for counts and sums. For means, a period without data is skipped. What the watch learned is kept in the server's store, so a restart or a new version of the app with the same watch continues from it. If you change what a watch follows or its period, it starts learning again.

## What the job gets

The job's payload is JSON:

```json
{
  "watch": "refund_spike",
  "explanation": "The number of records on topic payments was 342 in the minute to 14:07 UTC, where 0 to 63 was expected (median 27 over the last 60). That is 27.1 times the usual spread above the median.",
  "value": 342, "expected": 27, "usual_low": 0, "usual_high": 63, "score": 27.1,
  "sustained": false, "direction": "up",
  "bucket_start": "2026-12-18T14:06:00Z", "bucket_end": "2026-12-18T14:07:00Z", "every": "1m0s",
  "test": false
}
```

A handler can pass the explanation to a model, post it to a channel, open a ticket or start a [workflow](workflows.md):

```python
async def look_into_refunds(req):
    why = req.json()["explanation"]
    summary = await app.models.chat.complete("Refunds look unusual. " + why + " What should support check first?")
    await app.events.publish("alerts", {"text": why, "advice": summary})
    return {"ok": True}
```

Each job's idempotency key is the watch and the period, so a period starts at most one job. Each start is in the audit log as `anomaly`, with the explanation and the job id.

## See and tune watches

- **Admin**: the app's *Unusual values* page shows each watch's latest value, its usual range, and the recent triggers with their reasons. *Test* starts the job now with a made-up unusual value (three times the usual level). Its payload says `"test": true`.
- **CLI**: `aiapp watch APP` shows the same. `aiapp watch test APP WATCH` starts the job. `aiapp watch check APP WATCH values.txt --sensitivity 5` replays past values, one per line, oldest first. It says which of them would have started the job. It starts nothing, so you can pick a sensitivity on last month's numbers before you deploy.
- **API**: `GET /admin/apps/{name}/watch`, `POST /admin/apps/{name}/watch/{watch}/test` and `POST /admin/apps/{name}/watch/{watch}/check` with `{"values": [...], "sensitivity": 5}`. The browser client has `watch(app)` and `testWatch(app, name)`.

Watches run on the [leader](../operate/cluster.md), and see what passes through the leader: records published on it, Kafka bridges running on it, and its own requests. On a single server that is everything.

## How well it finds things

On a week of simulated data with a daily rhythm, with spikes, outages and level shifts planted at random, the default sensitivity 6 finds 95% of what was planted in counts and 100% in latency. It raises 0 false alarms per watch per day on counts and 0.04 on latency. Lower sensitivities find a little more for many more false alarms. The [benchmark](https://github.com/Sandaal/ai-app-server/tree/main/bench/anomaly) has the table and how to run it.

## Limits

- One number per watch. There's no grouping by a field such as the customer. Publish a topic per group, or one watch per group that matters.
- The usual level is the recent past, not the same hour last week. A daily rhythm slower than `learn` periods is learned as it happens, so the first busy hour of a day can start a job when `learn` is short. Raise `learn` or `sensitivity` for series with strong rhythms.
- In a cluster, a watch sees only the leader's records and traffic. Records published on other nodes, and their requests, aren't counted yet.
