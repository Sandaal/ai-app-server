# Live voice

People talk with your app, and it talks back. The server sits between the person and a speech model. It checks who is talking on every turn, runs the app's [guardrails](guardrails.md) on what is said in both directions, stops the answer when the person interrupts, runs the app's tools, and records cost and delay.

```yaml
realtime: {}
models:
  speech: {provider: azure-openai, model: gpt-realtime-mini,
           price: {input: 0.6, output: 2.4, audio_input: 10, audio_output: 20}}
voice:
  model: speech
  instructions: You are the front desk of a small clinic. Answer in one short sentence.
  tools: [opening_hours]
```

Voice runs on the [realtime connection](../operate/realtime.md), so the app needs `realtime:` too.

## The speech model

Any model that speaks the OpenAI Realtime API:

| | `provider` | `model` |
|---|---|---|
| Azure OpenAI | `azure-openai` | the deployment name, such as `gpt-realtime-mini` |
| OpenAI | `openai` | `gpt-realtime-mini`, `gpt-realtime` |
| A server on your own machines | `openai-compatible`, with `endpoint` | the model the server runs |

Azure also needs a deployment of the transcription model (`transcribe`, `gpt-4o-mini-transcribe` by default). The model hears the person's speech itself. The transcription is what the server checks and keeps.

## Settings

| Key | | Default |
|---|---|---|
| `model` | The app's speech model | required |
| `instructions` | Who the model is and what it does | none |
| `voice` | The model's voice, such as `alloy` or `marin` | the model's |
| `translate` | Makes the model an interpreter: it says everything again in this language, and nothing else | off |
| `check` | `before`: the answer starts once the person's words pass the input guardrails. `during`: it starts at once, and is cut if they fail | `before` |
| `tools` | The app's `@app.tool` functions the model may call. Tools that need an approval can't be used | none |
| `roles` | Roles a caller needs (any one) | anyone who may call the app |
| `notice` | What the person is told, and agrees to, before talking | "You are talking with an AI assistant…" |
| `keep` | `none`, `transcript`, or `audio` (the transcript and both sides' audio) | `none` |
| `max_minutes` | A session ends after this long | 9 |
| `transcribe` | The model that writes down the person's words | `gpt-4o-mini-transcribe` |

An app with [zero retention](../operate/data-lifecycle.md#zero-retention) can't keep transcripts or audio.

## What the server does on each turn

1. **Checks the caller again.** A revoked key or an expired sign-in ends the session, and a spent [budget](../operate/quotas.md) ends it too.
2. **Checks the person's words** with the input guardrails. With `check: before`, nothing is answered until they pass. Blocked words get no answer.
3. **Checks the answer as it is spoken**, one sentence at a time, with the output guardrails. Its audio is held until the first sentence passes. A later sentence that fails cuts the answer at once, and the rest is never sent.
4. **Stops when the person interrupts.** The client stops playing. The model's copy of the answer is cut where the person stopped hearing it, so it doesn't think it said more.
5. **Runs tools** through the same path as [MCP](mcp-server.md) tool calls, with guardrails and tracing.
6. **Records the cost** of audio and text tokens against the app's and the caller's budgets.

## Delay

Measured with Azure's `gpt-realtime-mini` on 2026-12-19, five turns each. The delay runs from the end of the person's turn (when the model noticed they stopped) to the first sound the server sent:

| `check` | Delay (median) |
|---|---|
| `before` | 672 ms |
| `during` | 242 ms |

Waiting for the person's words to pass the guardrails costs about 0.4 s. Network time to the person comes on top.

## In a browser

```javascript
import { AIAppClient, startMicrophone, VoicePlayer } from "@sandaal/ai-app-server-client";

const rt = await client.realtime();
if (!confirm(rt.voice.notice)) return;          // show the notice; open only once they agree
const player = new VoicePlayer();
const voice = await rt.talk({
  consent: true,
  onAudio: (pcm, item) => player.play(pcm, item),
  onStop: (_, item) => voice.played(item, player.stop(item)),   // they interrupted: say what was heard
  onTranscript: (t) => show(t),
});
const mic = await startMicrophone(voice);
// later
mic.stop(); voice.end();
const summary = await voice.ended;              // turns, delay, cost
```

`voice.say(text)` sends a typed turn instead of speech. Audio is 16-bit mono PCM at 24 kHz both ways.

## From the command line

```bash
aiapp voice frontdesk --wav question.wav --yes --out answer.wav    # one spoken turn
aiapp voice frontdesk --text "When are you open?" --yes            # one typed turn
```

```text
Heard:   What are your opening hours on Monday?
Delay:   242 ms from the end of your turn to the first sound
Answer:  We're open from 8 to 5 on Monday.
Wrote the spoken answer to answer.wav (2.9 s)
```

`--yes` says you agree to the notice. The key is an API key of the app (`--key` or `AIAPP_KEY`).

## Sessions, transcripts and recordings

```bash
aiapp voice sessions frontdesk                                      # recent sessions: turns, delay, cost, what was kept
aiapp voice get frontdesk voice/2026-12-19-c1-ab12cd34/transcript.json --reason "complaint 7"
```

Admin shows the same on the app's **Live voice** tab. Opening a transcript or recording needs a reason, and is recorded in the [audit log](../operate/audit.md) (`voice_file_read`). Kept files follow the app's file retention.

Every session is audited: `voice_start` with the notice the person agreed to, and `voice_end` with its turns, blocks, delay, tokens and cost.

## Limits

- **Pictures:** with [`video:`](video.md), the newest picture from the person's camera or screen goes with each turn.
- **Speech the model hears can't be redacted.** A guardrail that redacts changes what is kept and shown, not what the model heard.
- **One speech model per session.** A session can't move to another deployment halfway through.
