# Live video: a site-safety camera

> **Needs AI App Server 4.5.0** or later.

Share a camera or a screen from the browser. A model that reads pictures looks at it, about once a second:

- **Alerts:** it raises one when someone without a hard hat comes into view (`watch:`), not one for every picture while they stay.
- **Questions:** ask about what the camera shows ("Is the gate closed?"), and the answer is based on the newest picture.
- **Guardrails:** questions and answers pass them. This example refuses to identify people.
- **Records:** each session is audited. Questions, answers and alerts are kept, with the picture each alert was raised on (`keep: transcript`).

Guide: [Live video](https://sandaal.github.io/ai-app-server/build/video/).

## Run it

```bash
export OPENAI_API_KEY=...            # or use the Azure line in ai-app.yaml
aiapp deploy
aiapp key create live-video --name try
```

Open `http://localhost:8080/apps/live-video/`, paste the key (or, on the server's own machine, choose **A visitor** under **Try as**; new after v4.5.0), connect, agree to the notice, and share the camera or the screen.

From the command line, with pictures you have:

```bash
aiapp video live-video --frame gate.jpg --ask "Is the gate closed?" --yes --key KEY
aiapp video live-video --frame empty.jpg --frame worker.jpg --every 2s --yes --key KEY   # prints alerts
aiapp voice sessions live-video
```

## Change it

- **`watch:`** says what to look for, in plain words.
- **`every:`** sets how often the model looks. Each look is a model call, so a longer gap costs less.
- **With voice:** add `voice:` as in [live-voice](../live-voice/). People can then talk about what they show: open the session with `rt.talk({ consent: true, video: true })`, and pass it to `startCamera`.
- **Delay:** we measured 789 ms from a question to its answer, and 738 ms from a picture to its alert, with Azure `gpt-5.4-mini`.
