# Tiers by examples: results

Measured 2026-12-19 with `TestLiveTierExamples` (core/internal/host/tierexamples_live_test.go). The easy tier is Qwen2.5-3B-Instruct Q4_K_M in llama.cpp on the CPU of a laptop; the hard tier is gpt-5.4-mini on Azure OpenAI, at its default effort; questions are compared with text-embedding-3-small. The 80 questions are the 40 lookups in `easy.yaml` and the 40 exact-answer questions of `bench/attempts`.

Each question was answered once by each tier. The examples were learned as `aiapp model tier learn` learns them: a question the easy tier got right is easy, any other hard. Two folds: each question was routed with the examples of the other half only, so no question was among its own examples. An answer is right when its `ANSWER:` line, or else its last number, is the answer.

### Easy tier: local model; hard tier: gpt-5.4-mini; 80 questions (36 the easy tier got right)

| Way | Right | Sent to the hard tier | Hard-tier tokens | Sent hard, though the easy tier was right | Sent easy, though the easy tier was wrong | Embedding tokens (about) |
|---|---|---|---|---|---|---|
| always the hard tier | 68 of 80 (85%) | 80 | 6510 | 36 | 0 | 0 |
| always the easy tier | 36 of 80 (45%) | 0 | 0 | 0 | 44 | 0 |
| tiers, chosen by rules | 48 of 80 (60%) | 38 | 3634 | 15 | 21 | 0 |
| tiers, chosen by examples | 64 of 80 (80%) | 50 | 4718 | 10 | 4 | 2478 |

By examples, 10 questions were unlike every example and went to the rules.

- **Examples kept most of the hard tier's pass rate** (80% against 85%) and sent 30 of the 80 questions to the free local model. The hard tier's tokens fell by 28%.
- **The rules missed what this small model can't do:** they sent 21 questions to it that it got wrong, against 4 by examples. Words such as *how many* and dates don't say what a 3B model fails.
- **The examples found a weakness nobody wrote down:** the small model gives the atomic mass when asked for the atomic number (carbon "14", gold "197"). Those questions became hard examples, and the other atomic-number questions followed them.
- **Caveat:** the hard questions come from three templates (weekdays of dates, multiplications, letter counts), which makes neighbours easy to find. Ten questions were unlike every example and went to the rules. Real traffic is more varied: measure with your own questions.
