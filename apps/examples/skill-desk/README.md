# An order desk that learns skills

> **Needs AI App Server 4.4.0**, which isn't released yet.

The first time someone asks to cancel an order, a model works it out with your tools. The app proposes the run as a **skill**. Once a person approves it, later requests make the same tool calls without a model: at once, at no cost, and the same way each time.

- **Branches:** when a run goes another way, for example a shipped order that gets a return label instead, the server adds a branch on the order's status. The branch waits for approval and is tested on both paths.
- **Free text:** `/ask` takes requests such as "Hi, I ordered the wrong size, can you cancel order C-3?". A model chooses the skill and takes the order from the text. When no skill fits, the model answers instead.

| | |
|---|---|
| `ai-app.yaml` | the app: `/cancel` and `/ask`, a chat model, learned skills on |
| `handlers.py` | the tools, the run-or-solve-and-propose pattern, and `app.skills.handle` for free text |
| `tests/` | tests: `aiapp test` |

Guide: [Learned skills](https://sandaal.github.io/ai-app-server/build/skills/), with [Branches](https://sandaal.github.io/ai-app-server/build/skills/#branches) and [Choose a skill for a request](https://sandaal.github.io/ai-app-server/build/skills/#choose-a-skill-for-a-request) (on the docs site from 4.4.0).

## Run it

```bash
aiapp secret set AZURE_OPENAI_API_KEY
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
curl -s localhost:8080/apps/skill-desk/cancel -d '{"order": "A-1"}'               # a model solves it; version 1 is proposed
aiapp skills show skill-desk cancel-order                                       # check the steps and placeholders
aiapp skills approve skill-desk cancel-order
curl -s localhost:8080/apps/skill-desk/cancel -d '{"order": "B-2", "solve": true}' # a shipped order: version 2, with a branch
aiapp skills approve skill-desk cancel-order
curl -s localhost:8080/apps/skill-desk/ask -d '{"text": "Can you cancel order C-3? Wrong size."}'
```

Admin's *Learned skills* page shows the same, with buttons to approve, reject, roll back and retire.

## What we saw

On Azure OpenAI with `gpt-5.4-mini`:

- Order A-1 (pending): the model looked it up and cancelled it. Version 1 became `lookup_order {"order": "{{inputs.order}}"}`, then `cancel {"order": "{{inputs.order}}"}`.
- Order B-2 (shipped), solved again: the model made a return label instead. Version 2 added "after step 1, when `{{steps.1.status}}` is shipped: `return_label`", and kept version 1's run as a test.
- With version 2 approved, C-3 (shipped) got label RL-C-3 and D-4 (pending) was cancelled, with no model.
- "Hi, I ordered the wrong size, can you cancel order C-3?" and "please cancel A-1" chose the skill. "Change the address on order D-4" chose none, so the model answered.

## Test it

```bash
aiapp test
```

The tests use scripted model answers, so they need no key.
