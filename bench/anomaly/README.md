# Anomaly benchmark

How well watches (ADR 0106, `watch:` in ai-app.yaml) find unusual values, and how often they raise a false alarm.

The benchmark runs with the server's own tests, on the same detector code the server uses. For each of 10 seeds, it makes two series of a week of one-minute values with a daily rhythm:

- **count**: Poisson counts, like orders per minute, between about 20 at night and 60 by day;
- **latency**: Gaussian values around a mean that follows the same rhythm, like response times.

Into each it plants, at random times:

- **spikes**: one value three times the usual;
- **outages**: five values at a tenth of the usual;
- **level shifts**: thirty values at 1.8 times the usual.

Each series runs through the detector with the watch's defaults (learn 60, cooldown 15 values) at several sensitivities. A planted change counts as found when a trigger falls inside it or within 5 values after it. Any other trigger is a false alarm.

In CI it asserts that the default finds at least 90% with at most one false alarm per watch per day. The results are in [results.md](results.md).

To try the detector on your own series, deploy an app with a watch and replay the values with `aiapp watch check APP WATCH values.txt`, or send them to `POST /admin/apps/APP/watch/WATCH/check`. It judges them exactly as the running watch would, starting with no history.
