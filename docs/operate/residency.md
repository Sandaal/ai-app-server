# Keep data home, burst the rest

With `residency:` in `gateway.yaml`, the server looks at every model call before it leaves. A call with personal data, or one it can't clear, goes only to models on your own machines. The rest may also go to another site or a hosted model, for example when your own model is full.

```yaml
residency:
  home_endpoints: ["http://10.*", "http://ollama:11434/*"]   # openai-compatible servers on your own machines
  sensitive:
    project-falcon: "(?i)\\bproject falcon\\b"               # your own rules (regular expressions)
deployments:
  qwen-here: { provider: local, model: qwen, max_in_flight: 9 }
  gpt-cloud: { provider: azure-openai, deployment: gpt-5.4-mini, endpoint: "https://…", api_key_env: AZURE_KEY }
models:
  chat: { targets: [qwen-here], burst: [gpt-cloud] }
```

Apps that `use: chat` now answer from `qwen-here`. When it already has 9 calls, public calls go to `gpt-cloud`. Sensitive and unsure calls wait for `qwen-here`, and never go to the cloud.

## Where a model runs

Each deployment has a **place**:

| Place | Means | Default for |
|---|---|---|
| `home` | Your own machines | Local models (`provider: local`), and endpoints matching `home_endpoints` |
| `site` | Another site of your organization, such as a [fleet](fleet.md) site | Endpoints matching `site_endpoints` |
| `cloud` | A hosted provider | Everything else |

Set it yourself with `place:` on a deployment. Sensitive and unsure calls go only to `home`. With `sensitive_may_use: [home, site]`, they may also go to your other sites.

Models that apps name themselves (`provider:` in ai-app.yaml) are placed the same way. A hosted model is `cloud`, so with residency on, an app that only has a hosted model can't send sensitive calls at all. It gets a clear error instead.

## How a call is classified

Each call is one of three levels:

| Level | When | Where it may go |
|---|---|---|
| **sensitive** | It holds an email address, card number (checked with Luhn), US SSN, phone number, IP address or IBAN (checked), or matches one of your `sensitive:` rules | Home only |
| **unsure** | No identifier, but a word that often comes with regulated data (patient, diagnosis, salary, payroll, password, confidential…), a long number that may be an identifier, or images or audio | Home only: when unsure, it stays |
| **public** | None of these | Anywhere the model's deployments are |

Every message is checked: system, user and assistant, and tool call arguments. Embeddings, re-ranking and transcription are checked the same way, so documents being indexed stay home too.

Classification takes well under a millisecond for an ordinary prompt, and about 9 ms for 30 KB. Nothing is sent anywhere to classify.

What's checked can be tuned:

```yaml
residency:
  detect: [email, card, ssn, iban]        # default: email, card, ssn, phone, ip, iban
  unsure_words: [patient, diagnosis]      # your own list; [] for none
  media: public                           # images and audio: unsure (default), public or sensitive
  sensitive_may_use: [home, site]
```

The patterns find identifiers and words, not meaning. Use `sensitive:` rules for your own terms, or keep an app home entirely (below).

### Names and addresses

Add `person` and `location` to `detect:` to find people's names, and places and addresses, with [Microsoft Presidio](https://microsoft.github.io/presidio/):

```yaml
residency:
  detect: [email, card, ssn, phone, ip, iban, person, location]
```

- **Sensitive:** a call with a name or an address is sensitive, and its reasons say `PERSON` or `LOCATION`.
- **What is checked:** only what people and tools sent, and only when the patterns found nothing. The app's own system prompt isn't checked, so "You are Ava" doesn't keep every call home.
- **Speed:** a check took about 40 ms in our tests. The first one loads the spaCy model, which takes a few seconds.
- **Fails closed:** if Presidio isn't installed, or a check fails, the call is unsure and stays home. Install it with `pip install presidio-analyzer presidio-anonymizer` and `python -m spacy download en_core_web_sm` in the server's Python, as for the [Presidio guardrail](../build/guardrails.md). The container image doesn't include them.
- **Mistakes:** a model finds names and places, so it misses some and flags some that aren't. Words such as a city in a plain question ("the Lisbon office") count as a location.

## Keep a whole app, or one call, home

In ai-app.yaml, every call of the app stays home:

```yaml
data:
  residency: home     # default auto: each call is classified
```

In code, for one call or a block of calls:

```python
answer = await app.models.chat.complete(question, residency="home")

with aiapp.keep_home():
    summary = await app.models.chat.complete(record_text)
```

```javascript
const answer = await app.models.chat.complete(question, { residency: "home" });
```

## Bursting

`burst:` lists deployments that take **public** calls in two cases: when every target is at its `max_in_flight`, and when the targets and fallbacks have failed. A model with `burst:` needs `max_in_flight` on at least one target. Sensitive and unsure calls queue at home instead.

Bursting works without `residency:` too: then every call may burst.

When home can't answer a sensitive call (it is down, or every home deployment is failing), the call fails with the error code `stays_home`, rather than going elsewhere. In Python that is `ModelError` with `code == "stays_home"`.

Batches at a provider where sensitive data may not go run on the server instead, one call at a time, each classified.

## Seeing it

```bash
aiapp residency
# Data residency is on: sensitive and unsure requests may only go to home.
#
# DEPLOYMENT               PLACE  CALLS NOW
# gpt-cloud                cloud  0
# qwen-here                home   3 of 9 (then public calls burst)
#
# APP                   PUBLIC  UNSURE SENSITIVE   HOME   SITE  CLOUD  BURST REFUSED
# helpdesk                 180      27         9    207      0      9      9       0

aiapp residency check helpdesk chat "Send the offer to anna.berg@example.com"
# Sensitive (EMAIL): it stays where sensitive data may go.
#   qwen-here                home   primary   may take it
#   gpt-cloud                cloud  burst     may not
```

Admin has the same view under **Governance → Data residency**, with a box to check a text. The API is `GET /admin/residency` and `POST /admin/residency/check {app, model, text}`. The browser client has `residency()` and `checkResidency()`. Reasons are labels such as `EMAIL` or your rule's name, never the text that matched.

Prometheus has `aiapp_residency_calls_total{app,level}`, `aiapp_residency_answered_total{app,place}`, `aiapp_residency_burst_total{app}` and `aiapp_residency_refused_total{app}`.

## Limits

- Bursting sends calls to deployments that are already running. It doesn't start cloud machines.
- The classifier works on text patterns, plus a names model when you turn it on. It is a safety net for what people type, not a replacement for keeping regulated apps on `data.residency: home`.
