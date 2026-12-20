# Reports marked as made by AI

> **Needs AI App Server 4.4.0**, which isn't released yet.

A sales assistant that answers in three ways. Every answer is marked as made by AI, and nothing in the code does the marking: `provenance: {}` in `ai-app.yaml` does.

- **`/ask`** streams its answer as the model writes it. Once the answer has gone, the `end` event carries a signed record over its text.
- **`/summary`** returns a page the model laid out. It is marked after the server cleans it.
- **`/report`** returns a PDF. It carries a C2PA manifest saying it was made by AI, which any C2PA tool can read, and the signed record.

An app that sends photos can add `watermark: true`. Photos then also carry a watermark hidden in their pixels, which survives being resized or saved as JPEG. The manifest and record don't survive that ([Watermarks in pictures](https://sandaal.github.io/ai-app-server/operate/provenance/#watermarks)). Charts and other flat pictures are too smooth to keep one.

Anyone can check content at `POST /provenance/verify`, in Admin, or with `aiapp provenance verify FILE`. Exactly the text or file that was sent checks as made here. A copy with one character changed doesn't.

| | |
|---|---|
| `ai-app.yaml` | the app: three routes, a chat model, `provenance: {}` |
| `handlers.py` | a streamed answer, a generated page, and a one-page PDF |
| `tests/` | tests: `aiapp test` |

Guide: [Content provenance](https://sandaal.github.io/ai-app-server/operate/provenance/), with [Streamed answers](https://sandaal.github.io/ai-app-server/operate/provenance/#streams) (on the docs site from 4.4.0).

## Run it

```bash
aiapp secret set AZURE_OPENAI_API_KEY
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
curl -s -X POST localhost:8080/apps/marked-reports/report -H "Authorization: Bearer $KEY" -o report.pdf
aiapp provenance verify report.pdf
curl -s -N -X POST localhost:8080/apps/marked-reports/ask -H "Authorization: Bearer $KEY" -d '{"question": "Which region sold most?"}'
```

The server's container image has the C2PA library. Elsewhere, `pip install c2pa-python` in the server's Python.

## What we saw

With `gpt-5.4-mini` on Azure OpenAI:

- The PDF came back with `X-AIApp-Provenance-C2PA: embedded`. The server's check found it made here, with a C2PA manifest it trusts that says the content is AI-made. An outside C2PA reader found the manifest valid, with the `c2pa.actions` and `org.aiapp.origin` assertions.
- The streamed answer, "North sold the most with 1,840. It sold 310 more than West, the next highest at 1,530.", had a record in its `end` event. Its text alone checked as made here, by the `/ask` route. With one space added, it didn't.
- The summary page checked as made here.

## Test it

```bash
aiapp test
```

The tests use scripted model answers, so they need no key. They check the PDF, the page and the stream carry their records. C2PA manifests need the C2PA library in the server's Python.
