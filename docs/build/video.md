# Live video

People share a camera or a screen with your app, and a model that reads pictures looks at it. The server sits in the middle, as it does for [live voice](voice.md). It checks who is sharing, runs the app's [guardrails](guardrails.md) on what is asked and answered, keeps only what you say it keeps, and records cost and delay.

```yaml
realtime: {}
models:
  vision: {provider: azure-openai, model: gpt-5.4-mini}
video:
  model: vision
  instructions: You help at a road-safety desk. Answer in one short sentence.
  watch: a red stop sign
```

There are two ways to use it.

- **A video session**, with `video.model`. The person's pictures go to that model. They can ask about what it shows, and with `watch:` the model also speaks up on its own when it sees what it watches for.
- **Voice with pictures**, with [`voice:`](voice.md) too. In a voice session the person agreed to share video in, the newest picture goes to the speech model with each turn, so they can say "what am I holding?"

Video runs on the [realtime connection](../operate/realtime.md), so the app needs `realtime:` too.

## The model

For video sessions, any chat model of the app that reads pictures: `gpt-5.4-mini` or `gpt-4o` on Azure OpenAI and OpenAI, Claude, Gemini, or a local vision model through `openai-compatible`. For voice with pictures, the speech model reads them itself. Azure's `gpt-realtime-mini` does.

## Settings

| Key | | Default |
|---|---|---|
| `model` | The app's model that reads pictures, for video sessions. Without it, pictures go only to voice sessions | none |
| `instructions` | Who the model is and what it does | none |
| `watch` | What the model looks out for. It looks at the newest picture and raises an alert when this comes into view | none |
| `every` | Seconds between looks (1 to 60). Each look is a model call | 3 |
| `roles` | Roles a caller needs (any one) | anyone who may call the app |
| `notice` | What the person is told, and agrees to, before sharing | "You are sharing your camera or screen…" |
| `keep` | `none`, or `transcript`: questions, answers and alerts, with the pictures alerts were raised on | `none` |
| `max_minutes` | A session ends after this long | 9 |
| `max_frame_kb` | The largest picture the server takes (up to 4096) | 512 |

Pictures are JPEG, PNG or WebP. The server checks their first bytes and keeps only the newest one; pictures sent faster than five a second are dropped. An app with [zero retention](../operate/data-lifecycle.md#zero-retention) can't keep anything.

## What the server does

- **Questions** go through the input guardrails first; blocked ones never reach the model. Each one is sent with the newest picture and the last three questions and answers. The answer goes through the output guardrails before it is sent.
- **Watching:** the model looks at the newest picture it hasn't seen, at most once every `every` seconds. An alert is raised when what it watches for comes into view, not on every look while it stays there. Alerts go through the output guardrails too.
- **Each question** checks the caller's sign-in and budget again. Every model call is charged to the app's and the caller's budgets.
- **Guardrails read text, not pictures.** What a picture shows reaches the model unchecked. What the model says about it is checked.

## Delay

Measured with Azure's `gpt-5.4-mini` on 2026-12-19, five times each:

| | Delay (median) |
|---|---|
| From a question to its answer | 789 ms |
| From a picture arriving to the alert it raised | 738 ms |

A picture can wait up to `every` seconds for its look, on top of this. Network time to the person comes on top too. The list of AI features asks for under 200 ms. That depends on the model and the network more than on the server, so we publish what we measured.

## In a browser

```javascript
import { AIAppClient, startCamera } from "@sandaal/ai-app-server-client";

const rt = await client.realtime();
if (!confirm(rt.video.notice)) return;          // show the notice; share only once they agree
const video = await rt.watch({
  consent: true,
  onAnswer: (text, ms) => show(text),
  onAlert: (text) => alarm(text),
});
const camera = await startCamera(video, { every: 1000 });  // { screen: true } shares the screen
video.ask("Is the exit clear?");
// later
camera.stop(); video.end();
const summary = await video.ended;              // questions, alerts, delay, cost
```

`startCamera` scales pictures to 768 pixels on the longest side, as JPEG. With voice, open the session with `rt.talk({ consent: true, video: true, ... })` once the person agreed to both notices, and pass it to `startCamera`. `video.frame(bytes)` sends a picture you made yourself.

## From the command line

```bash
aiapp video desk --frame photo.jpg --ask "What is in the picture?" --yes
aiapp video desk --frame street1.jpg --frame street2.jpg --every 2s --yes    # waits for alerts
aiapp voice desk --text "What number is this?" --frame number.jpg --yes      # voice with a picture
```

```text
Answer:  The picture shows a red stop sign.
Delay:   789 ms from the question to the answer
```

Sessions and kept files are listed with `aiapp voice sessions APP`, and opened with `aiapp voice get APP video/... --reason WHY`. Admin shows them on the app's **Live voice and video** tab. Opening one is recorded in the [audit log](../operate/audit.md), and every session is audited (`video_start`, `video_end`).

## Limits

- **Pictures, not a video stream.** The model sees one picture at a time, so motion between pictures is missed.
- **Guardrails don't read pictures.** See above.
- **Each look is a model call.** A session that watches with `every: 3` makes about 20 calls a minute while the picture changes.
