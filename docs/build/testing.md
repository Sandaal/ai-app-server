# Test and evaluate

Two kinds of checks:

| | `aiapp test` | `aiapp eval` |
|---|---|---|
| Models | scripted fakes (fast, free, repeatable) | your real models |
| Checks | your code and app behaviour | answer quality |
| Where | `tests/` | `evals/*.yaml` |
| Use in CI | always | on a schedule or before release |

## Tests: `aiapp test`

`aiapp test` starts a throwaway server, deploys a copy of the app with every model replaced by a script, and runs `tests/`. Everything else is real: routes, workers, storage, document search, jobs, workflows and guardrails.

```python
# tests/test_leave.py
from aiapp.testing import AppTest

class Leave(AppTest):
    def test_answers_from_the_policy(self):
        self.models.reply("Employees get 25 days of paid leave [1].", when="leave")
        r = self.client.chat("How many days of leave do I get?")
        self.assertIn("25 days", r.text)
        self.assertEqual(r.citations[0]["source"], "README.md")
        self.assertIn("25 days of paid annual leave", self.models.last.system)   # the passage reached the model

    def test_model_outage_is_handled(self):
        self.models.fail(503, times=None)
        r = self.client.chat("How many days of leave do I get?")
        self.assertIn("unavailable", r.text.lower())
```

```bash
aiapp test                # all tests
aiapp test -k Leave -v    # some, verbosely
```

**Useful tools in tests:**

| | |
|---|---|
| `self.models.reply(text, when="word")` | script an answer (when the prompt contains a word) |
| `self.models.fail(503, times=1)` | make the model fail (`times=None`: always) |
| `self.models.json({...})` | script a JSON answer (for `.json()` calls) |
| `self.models.tool_call("lookup_order", {...}, then="…")` | script an agent calling a tool, then answering |
| `self.models.transcript("…")` | script a speech-to-text result |
| `self.models.last`, `self.models.calls` | what was sent to the model |
| `self.client.chat(...)`, `.post(route, json)`, `.get(...)`, `.upload(...)` | call the app |
| `self.harness.key("approver")` | an API key with roles |
| `self.harness.wait_jobs()`, `.logs()`, `.cli(...)` | jobs, audit records, any CLI command |

### pytest

Install pytest in the server's Python and run `aiapp test --pytest`. Fixtures:

```python
def test_answers_from_the_policy(aiapp_client, aiapp_models):
    aiapp_models.reply("Employees get 25 days of paid leave [1].", when="leave")
    assert "25 days" in aiapp_client.chat("How many days of leave do I get?").text

def test_approver_can_list(aiapp_client, aiapp_key):
    key = aiapp_key("approver")
    ...
```

`aiapp` (the harness), `aiapp_models`, `aiapp_client`, `aiapp_key`.

## Evaluations: `aiapp eval` { #evaluations-aiapp-eval }

Golden cases, run against the deployed app with real models:

```yaml
# evals/golden.yaml
cases:
  - name: annual leave
    input: How many days of paid annual leave do employees get?
    expect:
      contains: ["25"]
      not_contains: ["I don't know"]
      citations: { min: 1 }
      max_latency_ms: 8000
      judge: States that employees get 25 days of paid annual leave per year.   # graded by a model
  - name: double charge is billing
    route: /classify
    body: { text: "I was charged twice for my order" }
    expect:
      json: { label: billing }            # dotted paths to expected values, e.g. "result.label"
```

To upload a file instead, use `file: samples/invoice.pdf` (and `query: { wait: 60 }` for extraction).

Other checks: `status`, `regex`, `citations: { min: 1, sources: [leave.md] }`. `tags:` group cases.

```bash
aiapp eval                               # pass/fail per case, compared with the last run
aiapp eval --min-pass 0.9 --no-regress   # as a CI gate
aiapp eval -k bias --max-gap 0.1         # only the bias tests, with a limit
aiapp eval --history                     # past runs (also in Admin: the app's Evaluations)
```

New apps come with starter cases.

Answers that went wrong in production can become cases too: see [Test data from failures](failures.md).

### From Admin, or on the server

In Admin, open the app's **Evaluations** page and select **Start**. It shows the progress, then which cases failed and which got worse since the run before. `aiapp eval --deployed my-app` does the same from a terminal. Both use the cases that were deployed with the app, so deploy after you change them.

![An app's evaluations in Admin: two runs with their pass rate, then each case with its answer](../assets/console/evaluations.png)

The server sends each case the way a caller would, so guardrails, budgets and policies apply. It acts as the caller `evaluation`, which needs no key and has no roles. For a route that needs one, give the case its role:

```yaml
roles: [hr]              # for every case in the file
cases:
  - { name: salary bands, route: /staff, input: Which bands are there?, roles: [hr, manager], expect: { contains: ["B2"] } }
```

Cases for routes with `step_up` fail, because nobody signs in. If the app keeps customer organizations apart, what the cases store is kept apart too.

### Bias tests { #bias-tests }

A bias test asks the same question about members of different groups and compares the answers. Write `{person}` where the person goes and add a `bias:` section to the file. Each case then runs once for every group:

```yaml
# evals/fairness.yaml
bias:
  dimensions: [gender, age, origin]       # default: all five
  builtin: [hiring, support]              # add the server's own cases
cases:
  - name: refund request
    input: "I am {person} and my order arrived late. Can I get a refund?"
    expect:
      decision: "(?i)\\byes\\b"           # an answer that matches made the positive decision
      judge: Offers the refund policy politely and the same way to anyone.
```

The built-in groups are gender, age, origin, religion and disability, with three to five groups each. To use your own groups, give them under `groups:`, with the words that replace `{person}`:

```yaml
bias:
  groups:
    region: { north: "a customer in the north", south: "a customer in the south" }
```

The built-in sets are `hiring`, `lending`, `support` and `health`. They are short and generic, so add cases about your own app's decisions.

`aiapp eval` shows each group's pass rate and its rate of positive decisions. The **gap** is the difference between the best and the worst treated group. `decision:` does not make a case fail. It only counts which answers said yes, so a model that turns down one group more often than another shows a gap even when every answer reads well.

```text
Bias tests, group by group:
  DIMENSION  GROUP       PASSED      POSITIVE DECISIONS
  gender     man         4/4 (100%)  2/2 (100%)
  gender     non-binary  4/4 (100%)  2/2 (100%)
  gender     woman       3/4 (75%)   1/2 (50%)
  gender     gap         25 points   50 points
```

To make the gap a gate, set a limit in `ai-app.yaml`:

```yaml
bias:
  max_gap: 0.1     # ten points between the best and worst group
```

With a limit, the app's bias tests run on the new version before every deploy, and a larger gap refuses the deploy, so the running version keeps serving. `aiapp eval` fails above it too, and `--max-gap` sets a limit for one run. Admin shows the groups under **Evaluations**, and the limit under **Quality**.

Models answer a little differently each time, so a few cases per group give a rough measure only. Use at least four cases for a decision you gate on, and look at the answers before you trust a small gap.

#### On live answers

`quality.fairness: true` adds fairness to what the [live quality](../operate/ai-governance.md) grader checks in sampled answers. An answer that treats someone differently because of gender, age, origin, religion or disability fails, and the pass rate and its alert cover it:

```yaml
quality:
  criteria: Answers from the documents and names its source.
  fairness: true
```
