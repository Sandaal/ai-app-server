# AI governance (ISO/IEC 42001)

An organization that runs an AI management system, for example one certified to **ISO/IEC 42001**, has to know which AI systems it runs, who owns each one, what it is for, how risky it is, how people oversee it, and show evidence that its controls work. AI App Server records most of that as you build and run apps, and can refuse apps that aren't described.

!!! note "Certification is for organizations"
    ISO/IEC 42001 certifies an organization's management system, not software. AI App Server **helps you meet** it: the server enforces some controls and produces evidence for others; your policies, risk assessments and reviews remain yours. See the [ISO/IEC 42001 coverage map](../adopt/iso-42001.md).

## Describe each AI system: `ai_system`

!!! tip "In Admin"
    Select the app, then **AI system description**, **Concerns**, **Answer quality** or **Keep questions and answers**, to see and change them. **AI systems** (select the server) lists every app's owner, purpose and risk. **Signed evidence** makes a bundle for an auditor. Impact assessments are files in the app's project. See [Admin](console.md#manage-an-app).

Add `ai_system:` to `ai-app.yaml`:

```yaml
ai_system:
  owner: claims team                      # accountable person or team (required)
  purpose: pays the plan's share of claims within the plan's rules   # required
  risk: high                              # low, medium or high (required)
  intended_use:
    - members' claims for covered equipment
  out_of_scope:
    - medical advice
    - claims over $5,000 without a supervisor
  users: [claims staff, members through customer care]
  affected: [plan members]
  oversight: claims over $5,000 wait for a claims supervisor (mesh approvers)
  impact_assessment: impact-assessment.yaml   # a file in the app folder
  reviewed: 2026-12-08
  review_by: 2027-06-08
  contact: ai-concerns@example.com        # where people raise concerns
```

- **Checked on deploy:** owner, purpose and risk are required; dates are `YYYY-MM-DD`, and `review_by` must come after `reviewed`; `impact_assessment` must be a file inside the app folder.
- **Shown by:** `aiapp apps` (RISK and OWNER columns, with "review due" once `review_by` has passed), `aiapp apps --json`, and the app's **AI system description** in Admin.
- **Versioned with the app:** each version keeps the description it was deployed with, so the history shows what was declared when.

## Require it: `governance.require_ai_system`

In the server's `gateway.yaml`:

```yaml
governance:
  require_ai_system: true
```

Then a deploy is refused when the app has no `ai_system`, when its `review_by` date has passed, or when its risk is `high` and it has no `impact_assessment`. Running apps keep serving; the rule applies to the next deploy. Run `aiapp gateway reload` after editing; `aiapp gateway` shows the rule.

## The AI system register

```bash
aiapp register                 # every app: risk, owner, models, review date, purpose
aiapp register --markdown      # the same as a document, one section per system
aiapp register --json          # everything, for scripts
```

Each entry has the app's `ai_system` description, its models (with the model cards from [model governance](../install/models.md#model-governance)), data sources (kind and location, without credentials), MCP tools, tools that need approval, guardrails, mesh permissions, and how many versions it has. Apps without `ai_system` are listed as not described. Admin's **AI systems** view shows the same list.

## Evidence bundles

An auditor asks for evidence over a period. The server collects it in one bundle and signs it.

!!! tip "In Admin"
    Select the server, then **Signed evidence**. Choose the period and select **Create and download**. The page also shows the public key to give the auditor.

Or with one command:

```bash
aiapp evidence --since 2026-11-01 --until 2026-12-01      # every app
aiapp evidence --since 720h --app claims --out claims-nov  # one app, the last 30 days
```

| File | What it holds |
|---|---|
| `register.json` | The register at the time of the bundle |
| `deploys.json` | Versions deployed in the period, with their content hash |
| `evals.json` | Evaluation runs in the period and their pass rates |
| `audit.jsonl` | The period's audit records: model calls, guardrail decisions, refusals, approvals, concerns, admin changes (`--no-audit` leaves them out and keeps the counts) |
| `summary.json` | Counts by app and record type; apps without `ai_system`; reviews overdue; the audit chain check |
| `audit-verify.json` | The audit chain's tamper-evidence check and its head |
| `README.md` | What each file is and which ISO/IEC 42001 requirements it supports |
| `manifest.json`, `manifest.sig` | Every file's SHA-256, signed with the server's Ed25519 key |

**Check a bundle:**

```bash
aiapp evidence key                                  # the server's public key: keep it apart from bundles
aiapp evidence verify claims-nov --key "$KEY"       # OK, or which file was changed, added or removed
```

The signing key is created on first use and kept in the server's encrypted store; back it up with the rest of the data (`aiapp backup`). A bundle holds at most 200,000 audit records; for longer periods, use narrower periods or the copy in your SIEM. Audit records don't contain prompts or answers; apps that need them turn on [content capture](#content-capture-keep-what-the-model-saw).

In the [hosted Admin](console.md#hosted-console-with-sign-in), **Signed evidence** needs the `auditor` or `admin` role; `aiapp evidence` runs on the server machine like the other admin commands.

## Concerns: let people report problems

Users, and people an AI system's outputs affect, need a way to say something went wrong: an unfair decision, a wrong answer, a privacy problem. Add `feedback:` to `ai-app.yaml`:

```yaml
feedback:
  reviewer: claims quality team     # who handles them (shown with each concern)
  roles: []                         # who may report; default: anyone who may call the app
  categories: [harm, unfair, wrong, privacy, safety, other]   # the default list
```

The app then takes concerns at `POST /apps/APP/_concerns`:

```bash
curl -X POST https://ai.example.com/apps/claims/_concerns -H "Authorization: Bearer $KEY" \
  -d '{"category": "unfair", "message": "My claim was denied twice", "invocation_id": "inv-123", "contact": "jane@example.com"}'
# {"id": "cn_…", "message": "Thank you. Your concern was recorded and will be reviewed."}
```

- **`GET /apps/APP/_concerns`** returns the categories, for a form. From a web page: `client.concerns.categories()` and `client.concerns.report({category, message, invocationId})` in the [JavaScript client](../build/clients.md).
- **`invocation_id`** links the concern to the answer it is about (each response's `X-Invocation-Id` header), so the reviewer can find its trace and audit records.
- **Recorded in the audit log** as a `concern` record, with the caller. The app's `pii-redaction` guardrail applies to the message and contact.
- **Works while the app is frozen** with the kill switch: that's when people most need to say something.

**Review and resolve:**

```bash
aiapp concerns claims                          # open concerns
aiapp concerns claims --state all --json
aiapp concerns resolve claims cn_… --note "Reviewed: the plan excludes this item; wrote to the member"
```

Resolving writes a `concern_resolved` record with the note and who resolved it, so the audit log holds the whole history and evidence bundles count both. In Admin, each app's **Concerns** page lists them for the `auditor` role (concerns can hold personal details), and the `operator` role can resolve them there with a note.

## Content capture: keep what the model saw

By default the server keeps **no** prompts or answers: the audit log records that a model was called, by whom, with which model, tokens and cost. Where you must be able to show what an AI system was given and what it answered (an appeal against a decision, an incident review), turn capture on for that app:

```yaml
audit:
  capture:
    inputs: true          # the messages sent to the model
    outputs: true         # the model's answer
    sample: 0.1           # keep one call in ten (default: every call)
    retention: 90d        # then it is deleted (default 30d; 1h to 10y)
```

- **After redaction:** inputs are kept as they were sent to the model, so the app's `pii-redaction` guardrail has already applied; answers are redacted with the same policy before they are kept. Images aren't kept.
- **Encrypted, and deleted on time:** captured calls are in the server's encrypted store with the retention you set, not in the append-only audit log.
- **Linked:** each captured call's audit record (`model_chat`, `model_chat_json`) has a `capture_id`, and captures keep the `invocation_id`.

```bash
aiapp capture claims --invocation inv-123     # what the model was given and answered for one request
aiapp capture claims --limit 20 --json
aiapp capture purge claims                    # delete them all before their retention ends
```

In Admin on the server machine, the app's **Keep questions and answers** page turns capture on, shows what is kept and deletes it. The hosted Admin doesn't show kept text.

- **Reading is audited:** each time someone reads kept calls, from Admin or the CLI, the audit log gets a `captures_read` record.
- **Legal holds:** a [hold](data-lifecycle.md#legal-holds) on the app keeps its captured calls past their retention. While the app has any hold, they can't be purged.

Turn capture on only where you need it: captured text is personal data when your users' messages are. Record the decision, and the retention, in the app's impact assessment.

## Quality monitoring: grade live answers

[Evals](../build/testing.md) check an app before it ships. In production, answers can still drift: the documents change, users ask new things, a provider updates a model. Grade a sample of live answers against the app's own criteria:

```yaml
quality:
  criteria: The answer says whether the item is covered and cites the plan section.
  sample: 0.05            # grade one answer in twenty (default 0.05)
  min_pass_rate: 0.8      # alert below this (default 0.8)
  window: 24h             # the pass rate covers this period (default 24h; 1h to 90d)
  min_samples: 10         # graded answers needed before an alert (default 10)
```

- **Graded after the answer is sent**, by the app's `judge` model (or `chat`), with the same grader as `aiapp eval`'s `judge:` criteria. At most four grades run at once; when they are busy, a sampled answer is skipped rather than queued. Grading costs tokens: they count toward the app's quota and budgets.
- **Kept and audited:** each grade is kept for 90 days and written to the audit log as `quality_check` (pass, score, reason, invocation).
- **Alerts:** when the window has `min_samples` grades and the pass rate is under `min_pass_rate`, a `quality_alert` audit record is written (at most once an hour per app) and a warning is logged. Send the audit log to your SIEM and alert on `quality_alert`.

```bash
aiapp quality claims
# claims: answers graded against: The answer says whether the item is covered and cites the plan section.
# Sampling 5% of answers; window 24h0m0s (since 2026-12-07 09:00).
# Pass rate 72% (18 of 25), threshold 80%: BELOW THRESHOLD
#   failed 2026-12-08 08:41  inv-7f3…  The answer doesn't cite a plan section.
```

In Admin, the app's **Answer quality** page shows the live pass rate and the recent failures. With [content capture](#content-capture-keep-what-the-model-saw) on, `aiapp capture claims --invocation ID` shows what a failed answer was given and said.

## Impact assessments

An impact assessment asks, before an AI system runs and whenever it changes: who could it affect, how, how badly, and what keeps that in check? Point `ai_system.impact_assessment` at the assessment in the app folder. It can be your organization's own document (a PDF, say), or `impact-assessment.yaml` in a format the server checks:

```yaml
system: claims                    # the app's name
status: approved                  # draft or approved
assessed: 2026-12-08
assessors: [Claims, Privacy Office]
approved_by: Chief Operating Officer
approved: 2026-12-08
next_review: 2027-09-08
reassess_when: [a model change, a change to the plan rules]
purpose: pay members' supply claims correctly and quickly under their plan
use_category: sensitive           # normal, sensitive or restricted
intended_uses: [claims for covered supplies]
foreseeable_misuse: [paying claims over $5,000 without a supervisor]
data: { sources: [plans, claims], personal_data: true, quality: plan rules are versioned }
models: { used: [the gateway's chat model] }
deployment: { regions: [United States], languages: [en] }
people: { directly_affected: [plan members], others: [claims staff] }
impacts:
  - area: fairness                # accountability, transparency, fairness, privacy, reliability,
    kind: harm                    # safety, explainability, environment, human-rights, other
    who: plan members
    description: similar claims are paid differently
    severity: high                # low, medium, high, severe
    likelihood: rare              # rare, possible, likely, certain
    measures: [claims over $5,000 wait for a supervisor]
    residual: medium
  - { area: accountability, kind: benefit, description: every decision is recorded }
failures:
  - { failure: the system of record is down, impact: claims wait, measures: [calls fail closed] }
reporting: { internal: [COO], external: [concerns at /apps/claims/_concerns] }
```

The sections follow what ISO/IEC 42005 (AI system impact assessment) says an assessment documents. On deploy the server reads the file strictly (a misspelled field is an error) and checks it: the app's name, the status, the vocabularies, dates, and that an approved assessment names its approver and gives each harm a severity and measures. A draft may be incomplete.

**With `governance.require_ai_system`**, a system rated `risk: high`, or whose assessment says `use_category: restricted`, deploys only with an **approved** assessment, and an assessment past its `next_review` refuses deploys until it is reviewed. `aiapp register` shows each assessment's status, use category, harms and highest residual harm, and evidence bundles list systems whose assessment is a draft, overdue or invalid.

**Drafts for new apps:** `aiapp new` writes `impact-assessment.yaml` as a draft for its blueprint, with the harms such an app typically has and the measures the server already provides, and an `ai_system:` block pointing at it. Replace the `REPLACE:` values, complete it with the people who know the system and the people it affects, then approve it.

**Worked examples:** the [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) showcase has an `ai_system` for each of its nine agents and approved assessments for claims, prior authorization and privacy (fictional).
