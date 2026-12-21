# Guardrails

Guardrails check requests before your app sees them (**input**) and answers before the caller sees them (**output**). They can **allow**, **redact** (change the text) or **block** (refuse with a message). Every decision is logged and recorded in the audit log, without the text itself.

```yaml
guardrails:
  - pii-redaction                      # emails, phone and card numbers never reach the model
  - prompt-injection                   # refuses "ignore your instructions…"
  - output-pii                         # redacts them in answers too
  - citations-required: { routes: [/chat] }
  - blocked-topics:
      topics: [{ name: legal advice, keywords: [lawsuit, sue] }]
      message: "I can't give legal advice. Please contact Legal."
```

## Built-in guardrails

!!! tip "In Admin"
    Select the app, then **Guardrails**, to turn them on and off or only record. Other settings in the table are set in `ai-app.yaml`. See [Admin](../operate/console.md#manage-an-app).

| Guardrail | Stage | What it does | Settings |
|---|---|---|---|
| `pii-redaction` | model calls | redacts emails, phone numbers, card numbers (Luhn-checked), US SSNs and IP addresses in everything sent to a model provider. To put values back for some roles, use [tokens](../operate/data-lifecycle.md#tokens) instead | |
| `output-pii` | output | redacts the same in answers, also while streaming | |
| `prompt-injection` | input | refuses attempts to override the instructions | `threshold` (default 3; lower is stricter) |
| `blocked-topics` | input (or `stage: output` / `both`) | refuses subjects by keyword or pattern | `topics: [{name, keywords, patterns}]` |
| `max-input` | input | refuses requests with too much text | `chars` |
| `citations-required` | output | withholds answers that cite no document | `routes` |
| `presidio` | input (or `output` / `both`) | redacts **names, places** and other entities with Microsoft Presidio | `entities`, `score`, `language`, `model` |
| `toxicity` | input and output | blocks hate, harassment and threats (and, if asked, sexual content, self-harm and swearing) with a built-in check; no outside service ([below](#toxicity)) | `categories`, `model`, `severity` |
| `azure-content-safety` | input and output | blocks hate, self-harm, sexual and violent content with Azure AI Content Safety; optional Prompt Shields | `severity`, `categories`, `prompt_shields`, `blocklists`, `endpoint`, `api_key_env` |

**Common settings on any guardrail:** `routes: [/chat]` (only these routes), `message:` (what the caller sees when blocked), `stage: input|output|both`, `dry_run: true`, `on_error: allow` (default is to refuse when a guardrail itself fails).

## Presidio (names and addresses)

Install it once in the server's Python:

```bash
pip install presidio-analyzer presidio-anonymizer
python -m spacy download en_core_web_sm
```

```yaml
guardrails:
  - presidio: { entities: [PERSON, LOCATION, EMAIL_ADDRESS, PHONE_NUMBER], score: 0.6, stage: both }
```

"Please ask Maria Garcia in Seattle to call back" becomes "Please ask [PERSON] in [LOCATION] to call back".

## Toxicity, without an outside service { #toxicity }

```yaml
guardrails:
  - toxicity                                    # hate, harassment and threats
  - toxicity:
      categories: [hate, harassment, threat, sexual, self_harm, profanity]
      model: judge                              # optional: one of the app's models also grades the text
      severity: 2                               # with model: block at this grade or above (1 to 3, default 2)
      message: "Let's keep it kind."
```

- **The word check** runs on every request and costs nothing. It finds slurs, swearing, insults aimed at the reader ("you are an idiot"), threats ("I will hurt you") and talk of self-harm, also when letters are swapped for digits or symbols, repeated, or spaced out (`k1ll`, `fuuuck`, `f.u.c.k`). Its slurs and swear words are stored as hashes, not as text. It knows **English** only. It doesn't understand context: a quote of an insult is blocked like the insult, and a polite put-down gets through.
- **With `model:`**, text that passes the word check goes to one of the app's models with a fixed rubric. The model grades each category from 0 to 3, and a grade at `severity` or above blocks. Any model works, including a [local one](../install/local-models.md), so nothing has to leave your servers. That's one more model call for each request and answer checked. Its tokens show in the model metrics, not in the app's budget.
- **Self-harm** isn't checked unless you list it. An app that does may want to answer with help rather than refuse: set `message:` to point people to it.
- Every block is in the audit log with its category (`toxicity (word check): harassment`), never with the text.

For many languages, or images, use Azure AI Content Safety (below) or your own [guardrail in Python](#write-your-own-in-python).

## Azure AI Content Safety

Create a Content Safety resource in Azure, then set `AZURE_CONTENT_SAFETY_ENDPOINT` and either `AZURE_CONTENT_SAFETY_KEY` or give the server a managed identity with the *Cognitive Services User* role.

```yaml
guardrails:
  - azure-content-safety:
      prompt_shields: true          # also stop jailbreak and indirect prompt attacks on input
      severity: 4                   # block at this severity or above (default 4)
      categories: [Hate, Violence]  # default: all four
      blocklists: [brand-terms]     # your custom lists in the resource
```

- **When the service throttles** (HTTP 429, or 503), the server waits for its `Retry-After` (at most 2 seconds) and tries again, three times in all. The free F0 tier allows only a few calls a second, and Prompt Shields counts as a call. If it is still throttled, the request is refused like any other guardrail failure, unless `on_error: allow`. For real traffic, use the S0 tier.
- **Calls per request:** one analysis per 10,000 characters of each text checked, plus, with `prompt_shields`, one Prompt Shields call per 10,000 characters of input.

## Job results and published events

Output guardrails can also check what your background jobs return and what your app publishes to topics:

```yaml
guardrails:
  - presidio: { entities: [PERSON, LOCATION], jobs: ["*"] }
  - azure-content-safety: { events: [public-posts] }
```

A redaction changes what is stored; a block fails the job (without retries) or refuses the publish.

## Tune without breaking users: dry run

```yaml
guardrail_mode: dry-run      # all guardrails only log what they would do
```

Then look at `aiapp audit --type guardrail` and `aiapp trace`, adjust, and remove the line.

## Write your own in Python

```yaml
guardrails:
  - no-competitors: { handler: "guards:competitors", stage: both }
```

```python
from aiapp import guardrails

async def competitors(req):
    check = guardrails.Check.from_request(req)     # check.texts, check.stage, check.metadata
    if any("fabrikam" in t.lower() for t in check.texts):
        return guardrails.block("mentions a competitor", message="I can only talk about Contoso.")
    return guardrails.allow()
    # or: return guardrails.redact([t.replace("secret", "[redacted]") for t in check.texts], "removed secrets")
```

A plugin can call `app.models` too, to use a model as a classifier. It must answer within 10 seconds.
