# A help desk whose prompt improves itself, with a person in charge

> **Needs AI App Server 4.5.0** or later.

The app answers policy questions with a prompt kept in `prompts/answer.md`. A sample of live answers is graded against the quality criteria. When the pass rate falls, the server does the rest, and a person still decides:

1. **A tuning run starts by itself** (`quality.tune: answer`). The app's model writes better versions of the prompt from the eval cases it fails, and checks the best one on cases it kept apart.
2. **The proposal can answer real requests first.** `aiapp tune trial` gives it a share of live requests. The quality judge grades both sides, and the trial ends by itself if the proposal does worse.
3. **A person approves or rejects.** Approving makes it the prompt's next version, which can be rolled back.

| | |
|---|---|
| `ai-app.yaml` | the app: a chat model, live quality with `tune: answer` |
| `prompts/answer.md` | the prompt the handler reads, and the server tunes |
| `evals/policy.yaml` | 15 cases, asked the way people really ask |
| `handlers.py` | reads the prompt with `app.prompts.get`, never hard-codes it |
| `tests/` | tests: `aiapp test` |

Guide: [Prompt tuning](https://sandaal.github.io/ai-app-server/build/tuning/), with [Try it on live requests first](https://sandaal.github.io/ai-app-server/build/tuning/#live-trial) and [Start a run when quality drops](https://sandaal.github.io/ai-app-server/build/tuning/#auto).

## Run it

```bash
aiapp secret set AZURE_OPENAI_API_KEY
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
aiapp tune list self-tuning-desk                       # runs, including ones a quality alert started
aiapp tune show self-tuning-desk RUN_ID                # scores, and the proposed text
aiapp tune trial self-tuning-desk RUN_ID --share 9     # 9% of live requests get the proposal
aiapp tune approve self-tuning-desk RUN_ID             # or reject; approving ends the trial
```

Admin's **Prompt tuning** page shows the same, with both sides of a trial as they grow.

## What we saw

With `gpt-5.4-mini` on Azure OpenAI, grading every answer for the test (`sample: 1`):

- The answers were right, but many ended with an offer of more help after the form's name, which the criteria don't allow. After 9 answers the pass rate was 11%. The quality alert started a run, "by quality alert (pass rate 11% over 9 answers)".
- **Eval cases have to look like real questions.** With cases that asked plainly ("How many days of annual leave do I get?"), the prompt passed them all, and the run found nothing to improve. With open questions like "Can I take Friday off?" and a `judge:` check matching the criteria, it found the problem.
- With 15 such cases, the run proposed a version that adds: "End every answer with the required form sentence, and do not add anything after it." On the 8 cases kept apart, it passed 8, where the current prompt passed 3.
- A short trial on 50% of live requests showed no difference: of 12 requests, 3 of 9 answers passed with the current prompt and 1 of 3 with the proposal. That's too few to decide anything; let a trial run longer before you approve.
- On a run with only 9 cases, 3 kept apart, the same fix passed the cases it was tried on but not the cases kept apart (2 of 3 either way), so nothing was proposed. Small case sets make the check strict.

## Test it

```bash
aiapp test
```

The tests use scripted model answers, so they need no key.
