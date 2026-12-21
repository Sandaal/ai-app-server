# Style guide and tone

Give an app a style guide, and every answer its models write follows it. Callers with some roles can get their own tone, and each person can choose one of the tones the app offers. The judge can grade answers for it, in evaluations and in a sample of live answers.

```yaml
style:
  file: style.md            # a Markdown file in the app folder; or guide: "..." inline
  roles:
    - { role: clinician, tone: "Clinical terms. Lead with the finding." }
    - { role: member,    tone: "Warm and plain. No jargon. Say what to do next." }
  check: true               # grade answers for the style
```

A `style.md` is short and concrete:

```markdown
- Plain words, short sentences. One idea per sentence.
- Start with the answer, then the reason.
- Write dates as 3 March 2027. Write amounts with the currency: EUR 1,200.
- Never promise an outcome. Say "usually" or "in most cases".
- No exclamation marks.
```

The guide is part of the app, so each version of the app has its own, and `aiapp rollback` brings an earlier one back. It is sent with every chat call, so keep it short: at most 16 KB.

## What the server does

- **Every chat call gets it.** Before the app's own instructions, the model gets the guide and, when the caller has one of the roles, its tone. The first role in the list that the caller has wins. This works for Python, JavaScript and the blueprints, without changing your code.
- **Structured output is left alone.** Calls that ask for JSON (`app.models.chat.json`, extraction) don't get the guide.
- **A call can leave it out** with the option `style: false`, for example a classification that answers with one word.
- **Each call records which guide it got.** The audit record of the call has `style`, a short version of the text the model got (guide and tone).
- `apply: false` keeps the guide out of model calls and only grades answers for it.

## A tone each person chooses { #tone-per-person }

!!! note "Needs AI App Server 4.5.0"

Roles set a tone for groups. With `people:`, each person can also choose how answers are written to them, from tones the app offers:

```yaml
style:
  file: style.md
  people:
    brief: Answer in at most two sentences.
    steps: Answer in numbered steps, one action each.
    plain: Use everyday words a twelve-year-old knows; explain any banking term you must use.
```

- **People choose at `/apps/APP/_tone`.** `GET` lists the tones and the one they chose; `PUT {"tone": "brief"}` chooses one, and `{"tone": ""}` none. They must be signed in (an account or a key): the choice is kept for that person, and for their organization when the app keeps organizations apart.
- **The server adds it to every chat call,** after the tone for their role. A tone the app no longer offers is ignored.
- **One call can choose instead:** `tone="steps"` in Python, `{ tone: "steps" }` in JavaScript, for example when a page has a button for step-by-step answers. A name the app doesn't offer is refused.
- **Only the app's own texts reach the model.** A person picks a name; their words are never added to the instructions. So nobody can add instructions to every answer they get, and every tone stays within your guide.
- **Each answer's audit record names its tone** (`tone`), next to the version of the guide (`style`).
- Up to 16 tones, each at most 500 bytes. Names are lower-case letters, digits and dashes.

Evaluations grade with the tone of each case's roles, not a person's tone.

## Grading the style

With `check: true`:

- **`aiapp eval`**, evaluations from Admin, and the deploy gate check each case's answer against the guide, with the tone of the case's `roles`. A case whose answer doesn't follow the guide fails, and its `style` check says why. Leave a case out with `expect: { style: false }`.
- **Live answers:** a sample is graded like [quality checks](../operate/ai-governance.md), with the guide added to the criteria. Without a `quality:` section, 5% of answers are graded for style alone.

The judge grades only how an answer is written, not whether it is right. Each grade is a model call.

## See and change it

In Admin, select the app, then **Answer quality**: edit the guide (or see which file it comes from and its version), the tones, and whether answers are graded, and see the exact message a role's callers get. Changes start a new version of the app.

On the server:

```bash
aiapp style my-app --role clinician
aiapp style my-app --tone plain          # what the model gets with a tone people may choose
aiapp style tones my-app                 # how many chose each tone, and who
aiapp style tone my-app PERSON steps     # choose for someone ("" for none)
```

Admin shows who chose which tone, and can choose for someone, under *Tones people chose* (operators).
