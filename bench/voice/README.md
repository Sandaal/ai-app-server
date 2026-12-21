# Live voice: delay

`scripts/e2e-voice.sh` with `MODEL=azure` runs the three questions here through a live voice session: `hours.wav` (answered with a tool), `capital.wav`, and `lawsuit.wav` (blocked by an input guardrail). It runs each check mode in turn.

The delay runs from the moment the speech model noticed the person stopped speaking (`speech_stopped`) to the first answer audio the server sent to the client. It includes guardrails, the model's first audio and the server's relay. It leaves out the network to the person.

## 2026-12-19, Azure OpenAI `gpt-realtime-mini` (2025-12-15), Global Standard

The server ran in Docker on a Windows laptop, and the model ran in Azure's region. There were five answered turns per mode.

| `check` | Turns (ms) | Median |
|---|---|---|
| `before` | 894, 672, 606, 603, 781 | 672 ms |
| `during` | 244, 242, 225, 224, 289 | 242 ms |

With `before`, the server waits for the transcription before asking for an answer. That accounts for about 0.4 s.

The input guardrail blocked the spoken question about a lawsuit.

`make_questions.py` makes the clips with the speech model itself, and checks each transcript word for word.
