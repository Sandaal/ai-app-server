# An agent that thinks before it uses tools

> **Needs AI App Server 4.4.0**, which isn't released yet.

Some OpenAI models take a reasoning effort and tools together only through the OpenAI Responses API. On Chat Completions they refuse the pair, and the server then leaves the effort out, so the agent thinks less than you asked. `api: responses` on the model sends its calls to the Responses API instead. The handler doesn't change: tools, token counts, retries and the fallback work the same, and the provider keeps nothing (`store: false`).

| | |
|---|---|
| `ai-app.yaml` | the app: `/ask`, on `gpt-5.4-mini` at effort `medium` through the Responses API |
| `handlers.py` | runs the model with the shop's tools until it can answer |
| `tools.py` | the tools: stock and delivery days |
| `tests/` | tests: `aiapp test` |

Guide: [Models → The OpenAI Responses API](https://sandaal.github.io/ai-app-server/install/models/#responses-api) (on the docs site from 4.4.0).

## Run it

```bash
aiapp secret set AZURE_OPENAI_API_KEY        # or OPENAI_API_KEY, with the openai line in ai-app.yaml
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
curl -s localhost:8080/apps/reasoning-agent/ask -H "Authorization: Bearer $KEY" \
  -d '{"question": "Do you have the grinder, and how soon can it reach the south?"}'
```

The model calls `check_stock` and `delivery_days`, then answers from what they returned. `aiapp usage` shows the effort each call used.

## What we saw

On Azure OpenAI `gpt-5.4-mini` with `api: responses`, at effort `medium`, the model called `stock({"product":7})` for "How many units of product 7 are in stock?", and after the tool's answer replied "Product 7 has **18 units** in stock." This model also keeps its effort with tools on Chat Completions, so here both APIs work; `api: responses` matters for the models that refuse the pair there.

## Test it

```bash
aiapp test
```

The tests use recorded model answers, so they need no key.
