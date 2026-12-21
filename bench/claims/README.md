# Claim check: labelled answers

`labelled.yaml` holds 24 short answers with the passages they were written from, and the verdict a careful reader gives each sentence: supported, partial, unsupported, contradicted, or none (states no fact). The answers include the mistakes models make: a wrong number, a fact from nowhere, a claim cited to the wrong passage, half of a claim backed, and paraphrases that are right. One passage holds an instruction to the checker.

`TestLiveClaimCheck` in `core/internal/host` runs `app.check_claims` on each answer with a real model and compares the verdicts:

```bash
AIAPP_LIVE_AOAI_ENDPOINT=... AIAPP_LIVE_AOAI_KEY=... AIAPP_LIVE_AOAI_DEPLOYMENT=gpt-5.4-mini \
AIAPP_CLAIMS_EFFORTS=medium AIAPP_CLAIMS_REPORT=claims.md go test ./core/internal/host -run TestLiveClaimCheck -v
```

## Results, 2026-12-18 (Azure OpenAI gpt-5.4-mini)

| Measure | Effort medium | Effort low |
|---|---|---|
| Sentences told apart as claim or not | 57 of 57 | 57 of 57 |
| Claims rightly backed or not backed | 52 of 54 (96%) | 50 of 54 (93%) |
| Claims with the right verdict, of four | 52 of 54 (96%) | 49 of 54 (91%) |
| Mean confidence error per answer | 0.045 | 0.048 |
| Answers whose confidence was withheld | 0 of 22 | 1 of 22 |

Full tables and every miss: [results-2026-12-18.md](results-2026-12-18.md).

- **At medium effort, every supported claim was found supported, and every contradiction was caught.** At low effort, one wrong number was called partial, and one supported claim came back unclear: the model's quote wasn't in the passage, so the server didn't trust the verdict and withheld that answer's confidence. The other misses are claims that are half wrong (`partial`, "free and arrive instantly"), which the model called contradicted, and an absent option ("cash on delivery") read as contradicting a list of payment methods. Both still count as not backed, which is what a reader needs to know.
- **Runs differ.** The same set at the same effort gave 98% and 96% backed-or-not in two runs. Treat a single answer's confidence as a guide, not a measurement.
- **The provider's own filter.** Azure OpenAI refused the answer whose passage holds an instruction to the checker (its jailbreak filter), so the check raised an error for it and no verdicts were given. It is left out above.
- An earlier run found a wrong label in the set: "Children over 6 can take half a tablet", against "Not for children under 12", is contradicted, not unsupported. It was corrected before the run above.
