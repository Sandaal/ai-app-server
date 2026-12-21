# Knowledge graph benchmark

Measures what `graph:` (ADR 0112) adds to knowledge chat on questions whose answer is spread over several documents.

**The set** (`make_set.py`, in `set/`) is a made-up industry, so a model can't know the answers:

- 54 documents:
  - 27 product sheets, each naming its maker;
  - 9 maker profiles, each naming its chief executive and the supplier it buys a part from;
  - 9 supplier profiles, each naming the city the supplier is based in;
  - 9 trade-fair notes that name the same cities and people in other roles.
- 27 questions, 9 of each kind:

| Steps | Example | Documents needed |
|---|---|---|
| 1 | How many years of warranty does the Varford Max8 have? | The product sheet |
| 2 | Who is the chief executive of the company that makes the Brenford One3? | Product sheet, maker profile |
| 3 | In which city is the company that supplies the maker of the Istvale Pro2 based? | Product sheet, maker profile, supplier profile |

**The two apps** use the same documents, models and code (knowledge chat's own `answer`):

- `kbase`: hybrid search, top 5 passages.
- `kgraph`: the same, with `graph: {model: chat}`.

An answer is right when it names the expected person or city, or states the number of years.

## Run it

```bash
AZURE_OPENAI_ENDPOINT=https://... AZURE_OPENAI_API_KEY=... bash bench/graph/run.sh
```

It needs Docker, the dev image (`aiapp-dev`), and chat and embedding deployments: `CHAT`, default `gpt-5.4-mini`, and `EMBED`, default `text-embedding-3-small`. `REPS` sets the number of runs, default 3. Results go to `results/TIMESTAMP/results.json`. For each question with more than one step, it records whether the answer was among the facts the graph gave the model (`in_facts`).

`debug.sh` prints what the graph gives each question. `dump.sh` and `tune.py` try ways of walking the graph offline, on a stored run.

## Results

See [results-2026-12-18.md](results-2026-12-18.md).
