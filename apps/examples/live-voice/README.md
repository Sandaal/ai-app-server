# Live voice: a clinic front desk

> **Needs AI App Server 4.5.0** or later.

People talk with the front desk in the browser, and it talks back. The server sits between them and the speech model:

- **It checks the words.** The person's words pass the guardrails before the answer starts: ask about a lawsuit, and you get no answer. The spoken answer is checked sentence by sentence too.
- **It stops when interrupted.** Talk over the answer and it stops. The model's copy is cut where you stopped hearing it.
- **It runs your tools.** The model calls the app's Python tool `opening_hours`.
- **It keeps a record.** Each session is audited, and its transcript is kept (`keep: transcript`).

Guide: [Live voice](https://sandaal.github.io/ai-app-server/build/voice/).

## Run it

```bash
export OPENAI_API_KEY=...            # or use the Azure lines in ai-app.yaml
aiapp deploy
aiapp key create live-voice --name try
```

Open `http://localhost:8080/apps/live-voice/`, paste the key (or, on the server's own machine, choose **A visitor** under **Try as**; new after v4.5.0), connect, agree to the notice, and talk.

From the command line, one turn:

```bash
aiapp voice live-voice --text "Are you open on Wednesday evening?" --yes --key KEY --out answer.wav
aiapp voice sessions live-voice
```

## Change it

- **`check: during`** starts answers faster: we measured 242 ms against 672 ms with Azure `gpt-realtime-mini`. The cost is that an answer to blocked words may start and then be cut.
- **`translate: Spanish`** turns it into an interpreter.
- **`roles: [patient]`** lets only signed-in callers with that role talk.
- **`video:`** lets people show a picture too: see [live-video](../live-video/).
