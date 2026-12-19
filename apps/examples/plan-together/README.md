# Plan a budget together

> **Needs AI App Server 4.4.0**, which isn't released yet.

The model drafts a store's budget for next quarter as a page: a heading, what to decide, a calculator for staff costs, and open questions. The team saves it and changes it together in the browser:

- **Each person changes their own blocks.** Changes to different blocks all land, even when people start from the same version.
- **The page shows who else is on it,** and the block each person is changing.
- **If someone changed a block first,** their version shows and yours stays in the editor, so nothing is lost without anyone knowing.
- **The calculator works the numbers out in the browser** as people move its sliders. Its logic is formulas the server checks, never code, so a page from the model can carry it safely.

| | |
|---|---|
| `ai-app.yaml` | the app: `/draft`, `/save`, and `pages:` with the `planner` role as editors |
| `handlers.py` | asks the model for the page from the store's numbers; keeps the plan the calculator's button sends |
| `tests/` | tests: `aiapp test` |

Guide: [Generated pages → Calculators](https://sandaal.github.io/ai-app-server/build/pages/#calculators) and [Change a page together](https://sandaal.github.io/ai-app-server/build/pages/#together) (on the docs site from 4.4.0).

## Run it

```bash
aiapp deploy
ANA=$(aiapp key create plan-together --name ana --role planner | head -1)
BEN=$(aiapp key create plan-together --name ben --role planner | head -1)

# The model drafts the page; Ana saves it.
curl -s -X POST -H "Authorization: Bearer $ANA" -d '{"store":"16"}' http://127.0.0.1:8080/apps/plan-together/draft > page.json
curl -s -X POST -H "Authorization: Bearer $ANA" -H 'Content-Type: application/json' \
  -d "{\"title\":\"Store 16 budget\",\"page\":$(cat page.json)}" http://127.0.0.1:8080/apps/plan-together/_pages
```

Open `http://127.0.0.1:8080/apps/plan-together/_pages/ID` in two browsers, signed in as Ana and as Ben. The page is editable for both of them. Or put the page in your own site:

```html
<script type="module" src="http://127.0.0.1:8080/_sdk/aiapp.js"></script>
<aiapp-view app="plan-together" page="ID" live editable></aiapp-view>
```

## What we saw

We tried it on a test server, with an app like this one named `plans`, and two keys, Ana's and Ben's. Both changed the page from version 1 at the same time. Ana changed the text block `b1`. Ben changed the list `b3`, and `b1` too. Ben's change to the list landed. His change to `b1` came back with Ana's words, so he could see them before saving over them:

```json
{
  "applied": 1,
  "conflicts": [
    {"op": 1, "id": "b1", "reason": "changed",
     "block": {"id": "b1", "type": "text", "text": "Ana drafted the numbers on Monday."}}
  ],
  "version": 3
}
```

While Ben had the calculator open, `aiapp pages` showed him on the page:

```console
$ aiapp pages plans
ID                       TITLE                          SHARED  VERSION OWNER                CHANGED          ON IT NOW
feaeb632e795da1bd177d003 Store 16 budget                yes     3       key:edb33fb272da     2026-12-19 22:13 ben
```

The calculator in this example shows **A week: $9,792** and **A quarter: $127,296** for 16 staff, 34 hours and $18 an hour, and changes as the hours slider moves.

## Change it

- **Other numbers:** change `STORES` in `handlers.py`, or read them from your own database with `app.sql`.
- **Who may change pages:** `pages.editors` in `ai-app.yaml`. Everyone else with a key can read the page, and is never shown as editing it.
- **A schedule:** add `repeat: {count, columns}` to the calculator, for a table worked out row by row, such as costs week by week.
