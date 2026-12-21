# Tiers: results

Measured 2026-12-18 with `TestLiveTiers` (core/internal/host/tiers_live_test.go) on Azure OpenAI. The easy tier is the deployment at low effort, the hard tier the same deployment at high effort; the grading model is the deployment at low effort. Tokens are input and output, the grading calls included.

### gpt-5.4-mini, 40 easy and 40 hard questions

| Way | Right | Easy right | Hard right | Tokens | Of which grading | Sent to the hard tier | Time |
|---|---|---|---|---|---|---|---|
| always the hard tier (high effort) | 78 of 80 (98%) | 40 of 40 | 38 of 40 | 22068 | 0 | 80 | 1m9s |
| always the easy tier (low effort) | 76 of 80 (95%) | 40 of 40 | 36 of 40 | 11288 | 0 | 0 | 31s |
| tiers, chosen by rules | 78 of 80 (98%) | 40 of 40 | 38 of 40 | 14112 | 0 | 38 | 35s |
| tiers, chosen by a grading model | 74 of 80 (92%) | 40 of 40 | 34 of 40 | 34468 | 20681 | 6 | 1m13s |

By the set's own labels, the rules sent 28 of the 80 questions to the other tier than their label: *how many* lookups to the hard tier, and day-of-week questions to the easy one. The grading model called almost every question easy, including most of the hard ones.
