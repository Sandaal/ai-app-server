# Test data from failures

The answers your app gets wrong are the best test cases it will ever have. With `failures:`, the server keeps them, takes personal data out, and puts them in front of a person. Once someone approves one, it becomes an [evaluation case](testing.md#evaluations-aiapp-eval), and a training example when it has a good answer.

## Set it up

```yaml
failures: {}              # keep failures from every source, with the defaults
```

```yaml
failures:
  from: [quality, corrections, reports]   # which failures to keep (default: all three)
  names: true             # also take out people's names and places, with Presidio
  max: 900                # how many the app keeps, in every state
  evals: true             # approved ones join evaluation runs on the server (default true)
```

| Key | | Default |
|---|---|---|
| `from` | `quality`: live answers that failed the [quality check](../operate/ai-governance.md). `corrections`: answers a person [corrected](corrections.md), once the correction is approved. `reports`: failures the app's handler reports | all three |
| `names` | Take out names and places too, with Presidio in the system worker. Presidio must be installed in the server's Python (`pip install presidio-analyzer presidio-anonymizer` and a spaCy model) | `false` |
| `max` | Failures kept, in every state. When it is full, the oldest decided ones go first | 900 |
| `evals` | Approved ones join evaluation runs started in Admin and [prompt tuning](tuning.md) | `true` |

An app with [zero retention](../operate/data-lifecycle.md#zero-retention) keeps no failures: nothing people send is kept.

## Where failures come from

- **The quality check.** With [`quality:`](../operate/ai-governance.md), the judge grades a sample of live answers. Each answer it fails is kept with the question, the answer, the judge's reason, and the app's criteria as what a good answer must do.
- **Corrections.** When a correction is approved, the question, the wrong answer and the correction are kept. The case checks that a later answer says what the correction says.
- **The app's own reports.** A handler reports a failure it saw. For example, a person marked the answer as wrong in your page, or the answer failed a check in your code:

=== "Python"

    ```python
    await app.failures.report(question, answer,
                              reason="the caller marked it as wrong",
                              expect="Names the 26 weeks of parental leave.")
    ```

=== "JavaScript"

    ```javascript
    await app.failures.report(question, answer, {
      reason: "the caller marked it as wrong",
      expect: "Names the 26 weeks of parental leave.",
    });
    ```

`report` returns `{id, status, redacted}`, where `redacted` counts what was taken out, by kind. It also takes `ideal`, a good answer. It raises an error when the app keeps no failures.

## Personal data

Before a failure is kept, the server takes out:

- e-mail addresses, card, phone and US social security numbers, and IP addresses, always;
- with `names: true`, people's names, places, and nationalities, religious and political groups, found by Presidio. When Presidio fails, the failure isn't kept.

What was taken out is replaced by its kind, such as `[EMAIL]` or `[PERSON]`. The count of each kind stays with the failure. Pattern matching and Presidio miss some things, so a person reads every failure before it is used.

The reviewer can edit the input, what a good answer must do, and a good answer. When they approve, the server checks the edited text again. **Approval is refused while it finds personal data**, with the kind and the field, such as `email in ideal`.

## Review

Admin's **Test data from failures** page (in Governance) lists the failures, newest first:

- where each came from, what was taken out, why it failed, and the answer that failed;
- fields for the input, what a good answer must do (the judge grades the case against it), and a good answer (needed for a training example);
- **Approve** and **Reject**, with a note.

A failure needs what a good answer must do, or a good answer, before it can be approved. Viewers see the failures. Operators approve and reject them. Every step is in the audit log: `failure_kept`, `failure_approve`, `failure_reject` and `failure_export`.

## Use the approved ones

**In evaluations on the server.** Approved failures join the evaluation runs started from Admin or the API, and prompt tuning, as cases named `failure ID` and tagged `failure`. Run only them with *Only some cases*: `failure`.

**In your project.** Export them as an `evals/*.yaml` file and commit it, so `aiapp eval` and CI run them too:

```bash
aiapp failures export my-app > evals/from-failures.yaml
```

```yaml
cases:
  - name: failure 3f9c0d6a1b2e4f5a6b7c8d9e
    route: /chat
    input: '[EMAIL] asks how long parental leave is'
    tags: [failure, quality]
    expect:
      judge: Names the 26 weeks of parental leave.
```

**As training data.** The ones with a good answer export as chat fine-tuning lines, in the format OpenAI, Azure OpenAI and most tools read:

```bash
aiapp failures export my-app --jsonl > failures.jsonl
```

```json
{"messages":[{"role":"user","content":"How long is parental leave?"},{"role":"assistant","content":"Parental leave is 26 weeks."}]}
```

## From the command line

```bash
aiapp failures my-app                          # the proposed ones
aiapp failures my-app --status approved
aiapp failures show my-app ID                  # one, in full
aiapp failures approve my-app ID --expect "Names the 26 weeks" --ideal "Parental leave is 26 weeks."
aiapp failures reject my-app ID --note "the answer was right"
aiapp failures export my-app [--jsonl] [--tenant T]
```

The same through the API, as an Admin key:

| | |
|---|---|
| `GET /admin/apps/{app}/failures?status=S&tenant=T` | The failures, newest first, and how many in each state |
| `GET /admin/apps/{app}/failures/{id}` | One |
| `POST /admin/apps/{app}/failures/{id}/approve` or `/reject` `{"note", "input", "expect", "ideal"}` | Decide, with edits |
| `GET /admin/apps/{app}/failures/export?format=evals` or `jsonl` | The approved ones |

From JavaScript, `ConsoleClient` has `failures`, `decideFailure` and `exportFailures`.

For apps that keep [tenants apart](../operate/sign-in.md#several-organizations), each failure records its tenant, and the list and export take `tenant` to keep to one.

## Good to know

- **A person decides.** Nothing becomes a test case or training data by itself.
- **Not yet:** writing similar new questions from a failure (synthetic data), and training on the exported examples on the server. Small models trained from the app's data are planned.
