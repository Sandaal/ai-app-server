# Knowledge graph

Some questions need more than one document. "In which city is the company that supplies the maker of the Lumen lamp?" needs the product sheet (who makes Lumen), the maker's profile (who supplies it) and the supplier's profile (where it is). Search finds the first one, because it names Lumen. The other two don't name Lumen, so search rarely finds them.

With `graph:` in ai-app.yaml, a model reads the app's documents as they are indexed. It lists the people, organizations, products, places and other things they name, and how those relate: *Lumen is made by Acme Corp*, *Acme Corp buys glass from Borealis Glass*, *Borealis Glass is based in Tromso*. The server keeps these relations with the passages they were read in. Knowledge chat follows them from what a question names, and adds them to its passages, with their sources.

## Set it up

```yaml
models:
  chat: { provider: azure-openai, deployment: gpt-5.4-mini }
  embedding: { provider: azure-openai, deployment: text-embedding-3-small }
sources:
  - path: ./docs
graph:
  model: chat                    # the model that reads the documents
```

That's all it needs. Deploy, and each document is read once as it is indexed. A document is read again only when it changes, and its relations are replaced. A removed document takes its relations with it.

In Admin, select the app, then **Knowledge graph**.

| Key | | Default |
|---|---|---|
| `model` | One of the app's `models:` | (needed) |
| `types` | The kinds of things to list | `person`, `organization`, `product`, `place`, `project`, `event`, `document`, `other` |
| `relations` | Only these relations, such as `made_by`, `ceo_of`, `located_in` | any the model reads |
| `instructions` | What matters in your documents | |
| `max_passages` | Passages read per document, 1 to 900 | 90 |
| `hops` | Steps an answer follows from what a question names, 1 to 3 | 3 |

The reading uses the app's model, and counts in its use, budget and audit log like the app's own calls. It reads about 9,000 characters of passages per call. Reading a document can fail, for example on a rate limit. The document is then indexed again later, as on any indexing error.

## How answers use it

[Knowledge chat](blueprints.md) does this by itself when the app has `graph:`:

1. It searches, as always.
2. It finds the entities the question names, and those in the passages found.
3. It follows their relations, up to `hops` steps, and ranks them (see below).
4. It adds the best 36 relations from passages search didn't find, grouped by the passage they were read in, as passages of their own.

Relations are ranked by the paths that lead to them:

- Each relation is scored on whether it is the kind of fact the question asks about. "Borealis is based in Tromso" matches "in which city". This uses the app's embedding model, or shared words when the app has none.
- The names the question contains are taken out before scoring. The walk already starts from them.
- A relation that doesn't match counts half, one that matches best counts fully. A path's score is its relations' scores multiplied, so a fact three steps away ranks high only if the steps on the way matched.
- Entities the question names start the walk with the full score. Entities named in the passages search found start with a quarter.
- An entity with more than 27 relations ("Europe", "ISO 9001") links too much to be a useful step. The walk reaches it but doesn't go through it, unless the question names it.

The model cites them like any passage. Their citations carry `"graph": true`, with the source, page and link of the passage the relation was read in:

```text
[3] (supplier-borealis.md; related facts)
Borealis Glass based in Tromso.
"Borealis Glass is based in Tromso, where it runs its main plant."
```

## Who sees what

Each relation keeps the passages it was read in, with their search metadata: source, page, link and any metadata your documents carry. Give a `filter`, the same as search's, and only relations read in passages that pass it come back. A relation the filter hides is not followed either, so it can't lead to others. Use the same filter you pass to search for that user.

Entity names are listed for the whole app. A name alone (*Acme Corp*) shows no relation; relations and their quotes follow the filter.

## From your own code

```python
ctx = await app.graph.context(question, passages=[h.id for h in hits], filter={"team": "sales"})
for f in ctx["facts"]:
    f["text"], f["quote"], f["source"], f["page"], f["link"]

await app.graph.find("Who makes the Lumen lamp?")     # the entities a text names
await app.graph.lookup("Acme")                        # one entity, by any of its names
await app.graph.search("glass")                       # entities whose name contains it
await app.graph.neighbors("Acme Corp", hops=2, relations=["made_by"])
await app.graph.stats()                               # {"entities", "relations", "documents"}
```

```javascript
const ctx = await app.graph.context(question, { passages: hits.map((h) => h.id), hops: 2 });
const acme = await app.graph.lookup("Acme");
```

`neighbors` returns `entities`, `edges` (each with all its `sources`) and `facts`: each relation as a line of text, with the first passage it was read in. `context` returns the entities the question names, and the facts, at most 36 unless you give a `limit`. An app without `graph:` gets a `ValueError` in Python, and an error in JavaScript, saying so.

From the command line:

```bash
aiapp graph parts                                     # size, and the entities named most
aiapp graph parts glass                               # entities whose name contains "glass"
aiapp graph show parts Lumen --hops 3                 # what Lumen relates to, and where each was read
aiapp graph show parts Lumen --where source=lumen.md  # only relations read in those passages
aiapp graph ask parts "Who makes Lumen?"              # the facts an answer would get
```

Over the API, as Admin calls it: `GET /admin/apps/APP/graph`, `GET /admin/apps/APP/graph/entities?q=`, `GET /admin/apps/APP/graph/entities/ID?hops=&relation=&FIELD=VALUE`, and `POST /admin/apps/APP/graph/ask` with `{question, passages, hops, filter}`. Relations quote your documents, so these need an Admin, in the console on the server machine, or the CLI there.

## How accurate

On a made-up set of 54 documents and 27 questions, 9 each needing one, two or three documents, with gpt-5.4-mini and text-embedding-3-small, three runs:

| Steps | Search only | With `graph:` |
|---|---|---|
| 1 | 9 of 9 each time | 9 of 9 each time |
| 2 | 3 of 9 each time | 9 of 9 each time |
| 3 | 0 of 9 each time | 9, 8 and 8 of 9 |

Answers took a median of 2.4 s with the graph, 0.8 s without. Reading the documents took one model call each. The set and its search settings were worked out together, so this is the best case for chains of facts like these. See the [benchmark](https://github.com/Sandaal/ai-app-server/tree/main/bench/graph) for the set, how to run it, and what didn't work.

## Limits

- Names are matched after lower-casing, removing accents and punctuation, and dropping a leading "the" and company forms (Inc, Ltd, GmbH, Corp). "Acme" and "Acme Corp" are one entity. "IBM" and "International Business Machines" are one only when a document says so and the model lists the other name as an alias.
- At most 9 passages are kept per relation and 9 other names per entity. A question considers at most 360 relations, 3 steps away, and gets at most 36 unless it asks for more, up to 180.
- The graph is only as good as the model's reading. Each fact shows the quote it came from, so a reader can check it.
- Questions that need counting across many documents ("how many products does Acme make?") get the relations, at most 180. Exact figures over structured data are what [approved metrics](insights.md) are for.
