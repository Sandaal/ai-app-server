# Corrections

People see answers that are wrong or out of date. With corrections, they can say what is right, next to the answer. Someone you trust approves the correction, and from then on answers to similar questions use it.

The model itself doesn't change. An approved correction joins the context of the answers it is relevant to, as a cited passage, like a document. You can always see which answers used a correction, and retire a wrong one. Once a correction is retired, no later answer uses it.

## Set it up

```yaml
corrections:
  approvers: [editor]     # roles that approve, reject and retire corrections (required)
  max: 900                # corrections the app keeps, in every state
  use: 3                  # the most corrections one question gets, 1 to 9
```

| Key | | Default |
|---|---|---|
| `approvers` | Roles that approve, reject and retire corrections. An admin always may | (required) |
| `max` | Corrections the app keeps, in every state | 900 |
| `use` | The most corrections one question gets, 1 to 9 | 3 |

In a page, add the `corrections` attribute to the chat:

```html
<aiapp-chat app="hr" corrections></aiapp-chat>
```

Each answer then has **Correct this answer**. What the person writes is sent with the question, the answer and the answer's invocation id. The person sees that someone will check it before answers use it.

[Knowledge chat](blueprints.md) uses approved corrections on its own: they join its passages with `"correction": true` in their citation. Where a correction disagrees with a document, the model is told to follow the correction.

## How a correction goes

| State | Means | Next |
|---|---|---|
| `proposed` | Sent, waiting for an approver. Not used | `approved` or `rejected` |
| `approved` | Used in answers to similar questions | `retired` |
| `rejected` | Not used. Kept with the reason | |
| `retired` | Was used, now isn't. Kept with the reason and the answers it went into | |

- **Nobody approves their own correction.** Someone else with an approver role must.
- **Each use is counted.** A correction keeps a count of its uses and the last nine answers it went into. An answer's citations name the corrections it used. So from a wrong answer you can find the correction behind it, and from a wrong correction the answers it changed.
- **Tenants are kept apart.** In an app that keeps tenants apart, a correction made for one tenant is never used for another.
- **The audit log** has every proposal, approval, rejection and retirement, with who and why.

Corrections are found by meaning, with the app's `embedding` model, when the server has a vector index. Otherwise they are found by the words they share with the question. A correction is indexed with the question it answers, so a similar question finds it.

## In a handler

```python
from aiapp import app

async def ask(req):
    question = req.json()["message"]
    fixes = await app.corrections.relevant(question)          # approved ones only
    context = "\n".join(f"Approved correction: {c['text']}" for c in fixes)
    ...

async def feedback(req):
    b = req.json()
    return await app.corrections.propose(b["text"], question=b["question"], invocation_id=b["invocation_id"])
```

In JavaScript: `await app.corrections.relevant(question)` and `await app.corrections.propose(text, { question, invocationId })`.

`relevant` counts the use with the answer being made. Call it only for answers that use what it returns.

## The API

| Request | Who | Does |
|---|---|---|
| `POST /apps/APP/_corrections` | anyone signed in who may call the app | Proposes `{text, question, answer, invocation_id}` |
| `GET /apps/APP/_corrections?status=` | anyone signed in | Lists your own corrections; approvers see all |
| `GET /apps/APP/_corrections/ID` | the author or an approver | Returns one correction |
| `POST /apps/APP/_corrections/ID/approve` | approvers | Approves it, with an optional `{note}` |
| `POST /apps/APP/_corrections/ID/reject` | approvers | Rejects it, with `{note}` |
| `POST /apps/APP/_corrections/ID/retire` | approvers | Takes it out of every later answer, with `{note}` |

In the browser client:

- `client.corrections.propose({text, question, answer, invocationId})`;
- `list(status)` and `get(id)`;
- `approve(id, note)`, `reject(id, note)` and `retire(id, note)`.

## In Admin and the CLI

In Admin, select the app, then **Corrections**. It lists corrections by state, with the answer each one corrects, how often it was used and the last answer it went into. An operator approves, rejects or retires one there; reject and retire ask why.

```console
$ aiapp corrections hr                         # proposed ones
$ aiapp corrections hr --status approved
$ aiapp corrections approve hr 5c0e9d2a41b7f3e86d1a9c40 --note "checked with HR"
$ aiapp corrections retire hr 5c0e9d2a41b7f3e86d1a9c40 --note "the policy changed again"
```

`--tenant` names a tenant in apps that keep tenants apart.
