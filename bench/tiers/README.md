# Tiers benchmark

Does sending easy questions to a cheaper tier lower the cost without lowering the pass rate? 40 easy lookups (`easy.yaml`) and the 40 hard exact-answer questions of `bench/attempts` (dates to weekdays, multiplications, letter counts), each answered four ways:

1. always the hard tier;
2. always the easy tier;
3. tiers chosen by the server's rules;
4. tiers chosen by a grading model.

Run it with a real Azure OpenAI deployment:

```bash
AIAPP_LIVE_AOAI_ENDPOINT=... AIAPP_LIVE_AOAI_KEY=... AIAPP_LIVE_AOAI_DEPLOYMENT=gpt-5.4-mini \
AIAPP_TIERS_REPORT=results.md go test ./internal/host -run TestLiveTiers -v
```

The results are in [results.md](results.md). In short, on gpt-5.4-mini (low effort for easy, high for hard):

- **Rules:** the same pass rate as always using the hard tier (98%), with 36% fewer tokens.
- **A grading model** cost more than it saved: grading used more tokens than the answers, and it sent almost everything to the easy tier.
- **Here the gap between tiers is small:** the easy tier alone got 95%. Tiers pay off more when the easy model is much cheaper than the hard one, such as a small model against a frontier model.

## Tiers learned from examples

`TestLiveTierExamples` compares `by: examples` with the rules where tiers matter most: a small local model (Qwen2.5-3B in llama.cpp) as the easy tier and a hosted model as the hard one. Results in [results-examples.md](results-examples.md): examples got 80% right against 60% for the rules and 85% for the hard tier alone, sending 30 of 80 questions to the local model.

```bash
AIAPP_LIVE_AOAI_ENDPOINT=... AIAPP_LIVE_AOAI_KEY=... AIAPP_LIVE_AOAI_DEPLOYMENT=gpt-5.4-mini \
AIAPP_LIVE_AOAI_EMBEDDING=text-embedding-3-small AIAPP_LIVE_LOCAL_URL=http://127.0.0.1:8081/v1 \
AIAPP_TIERS_REPORT=results-examples.md go test ./internal/host -run TestLiveTierExamples -v -timeout 90m
```
