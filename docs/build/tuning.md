# Prompt tuning

Your app's [eval cases](testing.md#evaluations-aiapp-eval) say what good answers look like. Prompt tuning uses them to write a better version of one of the app's [prompts](prompts.md). The server shows a model the cases the app gets wrong, asks it for better versions of the prompt, and tries each one. It then checks the best version on cases it kept apart, which the model that wrote it never saw.

Nothing changes until a person approves. The approved text becomes the prompt's next version, so you can compare it and roll it back like any other version.

## What it needs

- **A prompt the handler reads** with `app.prompts.get(NAME)`. Tuning changes that prompt, not your code.
- **7 or more eval cases** in `evals/*.yaml`, up to 90. More cases give a more trustworthy check. Bias tests aren't used: they measure fairness, not quality.
- **A `judge` or `chat` model** in `ai-app.yaml`. It writes the new versions. When there is a `judge` model, it does this and also grades the cases that have a `judge:` check.

## How a run goes

1. **Split.** About a third of the cases are kept apart, at least 2. The split depends on each case's name, so every run keeps the same ones apart.
2. **The current prompt** answers the other cases: the ones it tries versions on.
3. **New versions.** The model sees the prompt and up to 9 of those cases that failed: the input, what a good answer must do, the checks that failed, and the answer. It writes new versions (3 by default, up to 9). It is told to give general instructions, never the cases' own questions or answers. A version that drops one of the prompt's placeholders, such as `{name}`, isn't tried.
4. **Trying them.** Each version answers the same cases, through the app's own handler, exactly as callers' requests do. Only a version that passes more cases, or as many with a clearly higher score, goes on.
5. **The check.** The current prompt and the best version both answer the cases kept apart. The version is **proposed** only if it passes more of them, or as many with a clearly higher score, and no case that passed before fails now. Otherwise the run ends with **no better version**.

While a run tries a version, only the run's own requests read it. Everyone else's requests keep the active version.

The calls are real model calls. They count in the app's cost and budget, and a run can't go past the budget. One run of an app can run at a time.

## Try it on live requests first { #live-trial }

A proposal passed the eval cases, but real questions differ from cases. Before you decide, you can have it answer a share of the app's real requests:

```bash
aiapp tune trial my-app RUN_ID --share 9     # 9% of live requests get the proposed text
aiapp tune show my-app RUN_ID                # both sides so far
aiapp tune end-trial my-app RUN_ID
```

- Each request goes to one side at random: the proposal for the share you set (1 to 50%), the current prompt for the rest. On the proposal's side, `app.prompts.get` returns the proposed text, so the handler doesn't change.
- The app's [live quality](testing.md#on-live-answers) judge grades a sample of answers on both sides, so the trial needs `quality:` in `ai-app.yaml`. Requests that fail with a server error count on their side too.
- **It ends by itself** when the proposal does clearly worse: after at least 9 grades on each side, a pass rate 15 points lower, or after 9 requests on each side, an error rate 5 points higher. Otherwise it runs until a person ends it, approves or rejects the proposal, or for 7 days.
- The run keeps both sides' counts after the trial ends, and the audit log has `prompt_trial_start` and `prompt_trial_end` with them.
- One trial runs per app at a time. It runs on the server that started it, and ends if that server restarts. Only requests with a caller (a key or a sign-in) take part.

In Admin, a proposed run has **Try it on live requests first**, with the share, and then both sides as they grow.

## Start a run when quality drops { #auto }

With [live quality](testing.md#on-live-answers) on, name the prompt to tune when the pass rate falls below `min_pass_rate`:

```yaml
quality:
  criteria: The answer names the policy code.
  min_pass_rate: 0.8
  tune: answer            # a prompt the handler reads with app.prompts.get
```

When the quality alert fires, a tuning run of that prompt starts by itself, at most once a day. It runs like any other run, and its proposal waits for a person, who can try it on live requests first. The run shows who started it, such as "quality alert (pass rate 62% over 27 answers)", and the audit log has `prompt_tuning_auto`. The run needs what any run needs: 7 or more eval cases, and a judge or chat model.

## In Admin

The app's **Prompt tuning** page:

- Pick a prompt, optionally a part of the cases' names or tags, and how many versions to try. Then **Start**. The page follows the run.
- For each run, the scores before and after, case by case on the cases kept apart, the versions tried and why, and the proposed text as a change from the current one.
- **Approve** makes the text the prompt's active version. **Reject** keeps it out. Both keep a note.

Viewers see the runs. Operators start and stop them. Approving and rejecting are for Admin on the server machine, as other changes to the app's settings are.

## From the command line

```bash
aiapp tune my-app triage --wait                  # start, and follow it to the end
aiapp tune my-app triage --only billing --candidates 5
aiapp tune list my-app                           # the runs
aiapp tune show my-app RUN_ID                    # scores, and the proposed text
aiapp tune approve my-app RUN_ID --note "fewer refunds sent to sales"
aiapp tune reject my-app RUN_ID
aiapp prompts my-app triage --use 4              # roll back to the version before
```

The same through the API, as an Admin key:

| | |
|---|---|
| `POST /admin/apps/{app}/tuning` `{"prompt", "only", "candidates"}` | Start a run. 202 with the run |
| `GET /admin/apps/{app}/tuning` | The runs, newest first, the app's prompts and how many cases it has |
| `GET /admin/apps/{app}/tuning/{id}` | One run, with the current and the proposed text |
| `POST /admin/apps/{app}/tuning/stop` | End the running run |
| `POST /admin/apps/{app}/tuning/{id}/approve` or `/reject` `{"note"}` | Decide on a proposed prompt; this ends its live trial |
| `POST /admin/apps/{app}/tuning/{id}/trial` `{"share"}` · `/end-trial` | Start or end a proposal's live trial |

From JavaScript, `ConsoleClient` has `tunings`, `tuning`, `startTuning`, `stopTuning`, `decideTuning`, `trialTuning` and `endTuningTrial`.

A run's status is `running`, `proposed`, `no_gain`, `failed`, `stopped`, `approved` or `rejected`. Approving fails when someone changed the prompt since the run started: run it again on the new version. The server keeps the last 27 runs of each app, and every run that waits for a decision. Starting, approving and rejecting are in the audit log (`prompt_tuning_start`, `prompt_tuning_approve`, `prompt_tuning_reject`), and the new version's note says which run it came from.

## Good to know

- **The cases decide.** A version that games weak cases can pass them. Cases with `judge:` checks, and cases kept apart, make that harder, but read the proposed text before you approve it.
- **Only the prompt's text changes.** Tuning doesn't change the model, its settings, or your handler.
- **After you approve**, run the evaluation again now and then, or turn on [live quality](testing.md#on-live-answers), to see how the new version does on real questions.
- **Not yet:** tuning model settings such as temperature or reasoning effort, and changing how an app's agents are wired together.
