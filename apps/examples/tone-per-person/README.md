# A tone for each person

> **Needs AI App Server 4.4.0**, which isn't released yet.

A bank's help assistant. Every answer follows the bank's style guide; advisors get answers with internal terms; and each person chooses how answers are written to them: brief, step by step, or in plain words. The handler doesn't know about any of it: the server adds the guide and the tones to every chat call.

| | |
|---|---|
| `ai-app.yaml` | the app, with `style:` — the guide, a tone for the `advisor` role, and three tones people may choose (`people:`) |
| `handlers.py` | `/ask`; a page may also pass a tone for one answer |
| `tests/` | tests: `aiapp test` |

Guide: [Style guide and tone](https://sandaal.github.io/ai-app-server/build/style/#tone-per-person) (on the docs site from 4.4.0).

## Why a list, and not free text

People choose one of the tones the app wrote. Their own words never reach the model, so a person can't slip instructions into every answer they get, and every tone stays within the bank's guide.

## Run it

With a running server ([install](https://sandaal.github.io/ai-app-server/install/)) and a model key (`aiapp secret set OPENAI_API_KEY`):

```bash
aiapp deploy
aiapp key create tone-per-person --name ana     # one key per person here; with sign-in, people are their accounts
aiapp key create tone-per-person --name ben
```

Each person sees the tones and chooses one:

```bash
curl -H "Authorization: Bearer $ANA_KEY" http://127.0.0.1:8080/apps/tone-per-person/_tone
curl -X PUT -H "Authorization: Bearer $ANA_KEY" -d '{"tone":"brief"}' http://127.0.0.1:8080/apps/tone-per-person/_tone
curl -X PUT -H "Authorization: Bearer $BEN_KEY" -d '{"tone":"steps"}' http://127.0.0.1:8080/apps/tone-per-person/_tone
```

Then each asks the same question:

```bash
curl -X POST -H "Authorization: Bearer $ANA_KEY" -d '{"question":"I lost my debit card abroad. What should I do?"}' \
  http://127.0.0.1:8080/apps/tone-per-person/ask
```

What came back from gpt-5.4-mini when we tried it:

**Ana (brief):**

> Please lock or freeze your debit card in the app or by calling us right away, then review recent transactions for anything you do not recognise. If you think your card details may be at risk, request a replacement card and contact us so we can guide you through the next step.

**Ben (steps):**

> 1. Lock or freeze your debit card right away in the app or online banking, if that option is available to you.
> 2. Contact us using the number on the back of your card or through our official support channels so we can help review your account and next steps.
> 3. Check your recent transactions for anything you do not recognise and tell us about it as soon as possible.
> 4. If you need cash or a way to pay while you are abroad, ask us about the options available on your account.
> 5. Order a replacement card once your card is secured, and confirm the delivery details with us.
> 6. If you think your card was stolen, report it to the local police and keep a copy of the report for your records.

**Cleo (no tone chosen)** got the bank's guide only: a short opening, then four bold-headed steps.

## See who chose what

```
$ aiapp style tones tone-per-person
brief              1 chose it  Answer in at most two sentences.
plain              0 chose it  Use everyday words a twelve-year-old knows; explain any banking term you must use.
steps              1 chose it  Answer in numbered steps, one action each.

PERSON            ORGANIZATION  TONE
key:2cf50fd85500  -             brief
key:c7edcd197680  -             steps
```

- `aiapp style tone-per-person --tone plain` shows what the model gets for that tone.
- `aiapp style tone tone-per-person PERSON steps` chooses for someone.
- Admin shows the same on the app's **Answer quality** page, under *How answers are written*.
- Each answer's audit record names the tone it was written in.
