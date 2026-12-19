# A cooking assistant that remembers you

> **Needs AI App Server 4.4.0**, which isn't released yet.

The app keeps what happened with each person as episodes. Two memory settings do the rest, with no code:

- **`recall: meaning`** keeps each memory with an embedding, so "what should I cook for dinner" finds "Is vegetarian", which has none of its words.
- **`summarize`** has a model read each person's new episodes every 18 hours and write the lasting facts, such as a diet, an allergy or working hours. Facts keep the source and untrusted marks of the episodes they came from.

People see and delete what the app keeps about them at `/apps/memory-coach/_memory`.

| | |
|---|---|
| `ai-app.yaml` | the app: `/ask`, a chat model, an embedding model, and memory by meaning with summaries |
| `handlers.py` | recalls what it knows about the caller, answers, and keeps the question as an episode |
| `tests/` | tests: `aiapp test` |

Guide: [Memory → Recall by meaning](https://sandaal.github.io/ai-app-server/build/memory/#meaning) and [Episodes into facts](https://sandaal.github.io/ai-app-server/build/memory/#summarize) (on the docs site from 4.4.0).

## Run it

```bash
aiapp secret set AZURE_OPENAI_API_KEY
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
aiapp key create memory-coach --role invoke          # one key per person, or sign people in
curl -s localhost:8080/apps/memory-coach/ask -H "Authorization: Bearer $KEY" -d '{"question": "I have coeliac disease. What bread can I bake?"}'
aiapp memory summarize memory-coach                  # turn episodes into facts now, instead of waiting
aiapp memory memory-coach --subject key:KEY_ID       # what it keeps about one person
```

## What we saw

On Azure OpenAI, with `text-embedding-3-small` and `gpt-5.4-mini`:

- "what should we cook for her dinner" recalled "Is vegetarian", and "how do we reach her" recalled "Prefers email over phone calls". By words alone, neither recalled anything.
- Three episodes became two facts. "Is vegetarian" was updated to "Is vegetarian and has coeliac disease, so needs gluten-free food", under the same key. A new fact read "Works night shifts at a hospital". A one-off question about opening hours was left out.

## Test it

```bash
aiapp test
```

The tests use recorded model answers, so they need no key. Recall by meaning and summaries need the real models.
