# Several attempts: one answer against a vote

`questions.yaml` holds 40 questions with one exact number for an answer: the weekday of an old date, a long multiplication, and the letters in a sentence. `gen.py` writes them (seed 7). Small models at low effort get some of them wrong.

`TestLiveAttempts` in `core/internal/host` asks each question once, then with `attempts` (a vote on the number after `ANSWER:`), through the server, and counts right answers and tokens:

```bash
AIAPP_LIVE_AOAI_ENDPOINT=... AIAPP_LIVE_AOAI_KEY=... AIAPP_LIVE_AOAI_DEPLOYMENT=gpt-5.4-mini \
AIAPP_ATTEMPTS_REPORT=attempts.md go test ./core/internal/host -run TestLiveAttempts -v
```

## Results, 2026-12-18 (Azure OpenAI gpt-5.4-mini, effort low)

| Way | Right | Tokens per question | Attempts per question |
|---|---|---|---|
| One answer | 34 of 40 (85%) | 223 | 1.0 |
| Vote of 3 | 38 of 40 (95%) | 586 | 3.0 |
| Vote of 5 | 38 of 40 (95%) | 754 | 5.0 |
| Vote of 5 with a token cap (stops at a majority) | 39 of 40 (98%) | 733 | 3.3 |

- A vote of 3 fixed four of the six wrong answers for 2.6 times the tokens. A vote of 5 cost 3.4 times as much and gained nothing more on this set.
- With a token cap the attempts run one after another and stop once three of five agree, so they took 3.3 attempts on average. They are slower than parallel attempts.
- What a vote can't fix: when most attempts make the same mistake (here, the long multiplication), the vote picks the mistake.
- Runs differ a little: models answer differently each time.
- The first runs hit Azure's rate limit (HTTP 429). That showed that the server retried a 429 too soon and counted it towards opening the circuit breaker, so other calls to the deployment failed too. Fixed: the server now waits for the provider's `Retry-After` (up to 20 s), and rate limits don't open the circuit.
