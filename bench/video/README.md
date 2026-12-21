# Live video: delay

`scripts/e2e-video.sh` with `MODEL=azure` makes its pictures with Pillow: a blue wall, a red stop sign, and the number 7319. It then runs them through live video sessions.

- **Answer delay:** from the question arriving at the server to the checked answer going out. A question goes with the newest picture (`stop.jpg`) and is answered in one sentence.
- **Alert delay:** from the picture arriving at the server to the alert going out, with `watch: a red stop sign` and `every: 1`. The blue wall comes first, then the stop sign 1.5 s later.

Both include the guardrails, the model call and the server. They leave out the network to the person and, for alerts, the wait for the next look.

## 2026-12-19, Azure OpenAI `gpt-5.4-mini` (2026-03-17), Global Standard

The server ran in Docker on a Windows laptop, and the model ran in Azure's region.

| | Five runs (ms) | Median |
|---|---|---|
| Answer | 908, 810, 718, 789, 705 | 789 ms |
| Alert | 730, 1366, 738, 745, 691 | 738 ms |

In every run, the stop sign raised exactly one alert and the blue wall none. `gpt-5.4-mini` read the number 7319. In a voice session with the picture, `gpt-realtime-mini` read it too and said it.
