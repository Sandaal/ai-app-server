# Autoscaling

An app's workers can follow demand. With `scale:` in `ai-app.yaml`, the pool starts with `workers:` workers, grows when calls wait for a free worker, and shrinks again when the calls are gone.

```yaml
workers: 2              # the least
scale:
  max: 8                # the most
  calls_per_worker: 9   # calls one worker takes at once (default 9)
  target_wait: 450ms    # grow when a call has waited this long for a free worker (default 450ms)
  idle: 90s             # shrink by one worker after this long with room to spare (default 90s)
```

## How it works

- **A worker takes `calls_per_worker` calls at once.** Further calls wait for a free worker, up to 30 seconds, instead of piling up on busy ones.
- **Growing.** The pool is checked every second. When a call has waited longer than `target_wait`, the pool adds enough workers for the calls waiting, up to `max`. Workers that are still starting are counted, so a spike doesn't overshoot. A Python worker is ready in about a second.
- **Shrinking.** When the calls being answered would fit in one worker fewer at half its capacity, and that has lasted `idle`, the pool removes one worker. It removes one more for each further `idle` period, down to `workers:`.
- **No dropped answers.** A worker being removed takes no new calls and finishes the ones it has before it stops. A deploy swaps versions the same way.
- **Limits:** `max` counts against the app's worker quota (`aiapp quota`), and is at most 64. Each worker gets the app's memory limit.

Without `scale:`, nothing changes. The app runs `workers:` workers, and each takes every call it is given.

`calls_per_worker` is the lever. Handlers that mostly wait for models and services can take many calls at once (the default 9, or more). Handlers that use the CPU (parsing, numbers, images) should take few, so more workers share the load.

## Watching it

```bash
aiapp workers hr-bot
# hr-bot: 5 workers (5 ready), following demand from 2 to 8
#   calls: 38 being answered, 2 waiting; p95 wait for a worker 120 ms (last minute); 50% of its most capacity in use
#   grown 3, shrunk 0 since it started; 0 restarts
```

In Admin, the app's **Details** page shows the workers, the calls answered and waiting, and the p95 wait. The API is `GET /admin/apps/APP/workers` (Viewer); in the browser client, it is `workers(app)`.

The Prometheus metrics (`--metrics-addr`, or `GET /admin/metrics`) have, per app:

| Metric | What it is |
|---|---|
| `aiapp_workers`, `aiapp_workers_ready` | workers running (ready or starting), and ready |
| `aiapp_workers_min`, `aiapp_workers_max` | the bounds from `workers:` and `scale.max` |
| `aiapp_calls_in_flight`, `aiapp_calls_waiting` | calls being answered, and waiting for a free worker |
| `aiapp_call_wait_p95_seconds` | p95 time calls waited for a worker, over the last minute |
| `aiapp_capacity_used` | calls being answered or waiting, over what the app takes at `max` workers |

`aiapp_capacity_used` above 1 means the app is at its most workers and calls still wait: the server itself needs more room. Alert on it:

```yaml
- alert: AIAppNeedsCapacity
  expr: max_over_time(aiapp_capacity_used[5m]) > 0.9
  for: 9m
  annotations: { summary: "{{ $labels.app }} is at scale.max and calls wait for workers" }
```

## On Kubernetes

The workers run inside the server's pod, so give the pod room for `scale.max` workers. The chart's `resources.limits.memory` should cover the server plus `max` workers at their memory limit. The pod then grows and shrinks its own workers. HPA and KEDA can read the metrics above through the Prometheus adapter, or KEDA's `prometheus` trigger.

The chart runs one server per data volume. A cluster's servers are added with `aiapp cluster join`, which a person runs. So an HPA or KEDA can't yet add and remove servers by itself. Until servers can join a cluster on their own, use `aiapp_capacity_used` to tell you when to add one.
