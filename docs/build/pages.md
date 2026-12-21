# Generated pages

A route can answer with a page: charts, tables, forms, calculators and text, built by the model from your data. People can save a page, share it, and change it together, block by block, seeing who else is on it.

A page is **data, not HTML**. It is a list of blocks from a fixed set of components. The server checks every page before it leaves and drops anything that is not one of them. The browser builds it with DOM calls only, never `innerHTML`. Nothing in a page runs as script, whoever wrote it: the model, a prompt injection in a document, or a person who saved it.

## Ask the model for a page

```python
from aiapp import app, ui_page

async def report(req):
    sales = await app.sql.query("sales", "SELECT region, month, SUM(total) AS total FROM orders GROUP BY region, month")
    page = await app.models.chat.ui("A one-page sales report by region", data=sales)
    return ui_page(page)
```

```javascript
import { app, uiPage } from "@aiapp-server/server";

export async function report(req) {
  const sales = await app.sql.query("sales", "SELECT region, month, SUM(total) AS total FROM orders GROUP BY region, month");
  return uiPage(await app.models.chat.ui("A one-page sales report by region", { data: sales }));
}
```

`ui` gives the model:

- the components and how to use them;
- your data, as JSON;
- the app's routes that a form or button may call.

The model answers in the page's JSON Schema. The host cleans the answer before your handler gets it: a block it can't show is dropped, not the page. If nothing usable is left, the model is asked once more; if that fails too, the call raises `ModelError` with code `invalid_output`. `ui` can't be combined with tools.

`ui_page` (`uiPage` in JavaScript) returns the page with the content type `application/vnd.aiapp.ui+json`. A handler can also build a page itself and return it the same way. The server cleans every response with that content type, whoever built it:

- The `X-AIApp-Page-Dropped` header counts the parts it drops; the server log names them.
- An answer with nothing usable left becomes a 502 with the code `bad_page`.

## The components

| Block | Fields |
|---|---|
| `heading` | `text`, `level` 1 to 3 |
| `text` | `text`: plain text, line breaks kept |
| `callout` | `text`, `tone`: `info`, `success`, `warning` or `error` |
| `list` | `items`, `ordered` |
| `table` | `caption`, `columns`, `rows` |
| `chart` | `kind`: `bar`, `line` or `pie`; `title`, `labels`, `series: [{name, values}]`, `unit` |
| `stat` | `label`, `value`, `unit`, `note` |
| `link` | `text`, `href` |
| `divider` | |
| `form` | `title`, `fields: [{name, label, kind, options, required}]`, `submit`, `route` |
| `button` | `label`, `route`, `body` |
| `columns` | `cells`: up to 4 lists of blocks, one level deep |
| `calc` | `title`, `inputs`, `outputs`, `repeat`, `route`, `submit`: a [calculator](#calculators) |

A field's `kind` is `text`, `textarea`, `number`, `date`, `email`, `select` or `checkbox`.

Every block can have an `id`: letters, digits, `_` and `-`, up to 32 characters, used once in a page. Saved pages give each block without one an id, which [edits](#together) use to name it.

### Calculators { #calculators }

!!! note "Needs AI App Server 4.5.0"

A `calc` block is a small app inside the page: people change its inputs and its results are worked out in their browser at once. The logic is **formulas, not code**: arithmetic over the inputs' names. The server checks every formula when it cleans the page, so a page from the model can carry one safely.

```json
{"type": "calc", "title": "Staff costs",
 "inputs": [
   {"name": "staff", "label": "Staff", "kind": "number", "value": 16},
   {"name": "hours", "label": "Hours a week", "kind": "range", "value": 34, "min": 9, "max": 45, "step": 1},
   {"name": "wage", "label": "Wage per hour", "kind": "number", "value": 18, "unit": "$"}],
 "outputs": [
   {"name": "weekly", "label": "A week", "expr": "staff * hours * wage", "format": "money", "unit": "$"},
   {"label": "A quarter", "expr": "weekly * 13", "format": "money", "unit": "$"}],
 "route": "/save", "submit": "Save the plan"}
```

This shows **A week: $9,792** and **A quarter: $127,296**, and both change as someone moves the hours slider.

- **Inputs:** `kind` is `number`, `range` (needs `min` and `max`), `select` (`options: [{label, value}]`, each value a number) or `checkbox` (1 when ticked, 0 when not). `value` is where it starts.
- **Results:** `expr` is the formula. A result with a `name` can be used by the formulas after it. `format` is `number`, `money` (two decimals) or `percent`; `digits` sets the decimals, from 0 to 6; `unit` is shown with the number.
- **A table:** `repeat: {count, caption, columns}` works out `count` rows, at most 540. Its columns' formulas can also use `row` (1, 2, 3, …) and the named columns before them. Use it for a schedule, such as payments month by month.
- **A button:** with `route`, a button calls that app route with the inputs and `results`, as the person.

Formulas use numbers, the inputs' and earlier results' names, and:

| | |
|---|---|
| Arithmetic | `+ - * / %`, `^` for powers, parentheses |
| Comparisons | `< <= > >= == !=`, giving 1 or 0 |
| Logic | `&&` (and), <code>&#124;&#124;</code> (or), `!` (not), and `a ? b : c` |
| Functions | `min`, `max`, `sum`, `round(x, digits)`, `floor`, `ceil`, `abs`, `sqrt`, `pow`, `log`, `exp`, `if(test, a, b)`, `clamp(x, low, high)` |
| Constant | `pi` |

A result that has no value, such as a division by zero, shows as a dash. A formula that doesn't parse, or uses a name that isn't an input or an earlier result, is dropped when the page is cleaned. The response says which one and why. A formula has at most 540 characters.

### What the server enforces

- **Text stays text.** No HTML or Markdown is read. `<b>` shows as the characters `<b>`.
- **Links** go to `https:` or `mailto:` addresses, or to a path on the same server. Any other link is dropped, including `javascript:` and `data:` links and `//other.host`.
- **Forms and buttons** call only the app's own routes. They can't call `/_…` built-in paths, paths with `..`, or other apps. The call goes with the signed-in person's own access, so a page can't do anything that person couldn't.
- **Size limits:**

    | Limit | Value |
    |---|---|
    | Blocks | 270 |
    | Text in one block | 18,000 characters |
    | Table rows | 540 |
    | Table columns | 27 |
    | Chart series | 9 |
    | Points in a series | 540 |
    | Form fields | 45 |
    | Options in a field | 90 |
    | Formula | 540 characters |
    | Page size | 2 MiB |

    Anything over a limit is cut off, and the response says what was cut.

## Show a page

```html
<script type="module" src="https://YOUR-SERVER/_sdk/aiapp.js"></script>

<aiapp-view app="sales" route="/report"></aiapp-view>
```

`<aiapp-view>` calls the route and shows the page. To POST a body, set the element's `body` property.

A page's forms and buttons call their routes. If the answer is another page, it is shown in place; any other answer is shown as text.

To show a page you already have, set the `page` property. To render one yourself, use `renderPage(page, { call })`. It returns a DOM element.

Pages are built to be read by everyone:

- Tables have header cells and captions.
- Every chart has a text description for screen readers and a **Data** table with its numbers.
- Form fields have labels and required marks, and work from the keyboard.
- Results are announced as they arrive.

Theme pages with the same CSS variables as the other components (`--aiapp-accent`, `--aiapp-fg`, …), and style the page through `::part(page)`.

## Saved and shared pages

Add `pages:` to let people save pages:

```yaml
pages:
  editors: [analyst]      # roles that may save pages; empty: anyone signed in
  max: 900                # pages the app keeps
```

| Request | Does |
|---|---|
| `GET /apps/APP/_pages` | Lists the pages you can see, and whether you may save |
| `POST /apps/APP/_pages` | Saves a new page: `{title, page, shared}` |
| `GET /apps/APP/_pages/ID` | Returns the page as JSON. A browser gets a viewer page instead |
| `PUT /apps/APP/_pages/ID` | Saves the whole page. Send the `version` you read |
| `PATCH /apps/APP/_pages/ID` | Changes blocks: `{version, ops}`. See [Change a page together](#together) |
| `DELETE /apps/APP/_pages/ID` | Deletes the page. Owner or admin only |
| `GET /apps/APP/_pages/ID/events` | Server-Sent Events: `hello` (who you are, whether you may change it), each new version (`page`), who is on it (`presence`), then `deleted` |
| `POST /apps/APP/_pages/ID/presence` | Says you have the page open: `{block, editing}`. Repeat within 30 seconds. `DELETE` says you left |

How saved pages behave:

- **Sharing.** A page is shared by default: everyone who may call the app can see it. Only its owner or an admin can change `shared`. In an app that keeps tenants apart, each tenant has its own pages.
- **Conflicts.** A whole-page save (`PUT`) that started from an old version gets a 409. The answer carries the `current` page, so the person can see what changed and save again. Block changes (`PATCH`) conflict only when two people change the same block.
- **Audit.** Creating, changing and deleting a page are written to the audit log, and so is each block edit (`page_edit`), with how many changes landed.

In the browser client:

```javascript
const client = new AIApp.AIAppClient({ app: "sales" });
const { page } = await client.pages.create({ title: "Q3 North", page: report });
await client.pages.update(page.id, { version: page.version, title: "Q3 North (final)" });
```

To follow a page live in a web page, use `<aiapp-view app="sales" page="ID" live>`. It updates as people save, and says so when the page is deleted.

## Change a page together { #together }

!!! note "Needs AI App Server 4.5.0"

People change a saved page block by block. Each change names the block it changes and the version it started from:

```http
PATCH /apps/plans/_pages/feaeb632e795da1bd177d003
{"version": 1, "ops": [
  {"op": "set", "id": "b3", "block": {"type": "list", "items": ["Open the second till on Saturdays", "Two more staff in December"]}},
  {"op": "set", "id": "b1", "block": {"type": "text", "text": "Ben checked the staffing."}}
]}
```

| Change | Does |
|---|---|
| `{"op": "set", "id", "block"}` | Replaces a block, also one inside `columns` |
| `{"op": "insert", "after", "block"}` | Adds a block after the block `after`; `after: ""` puts it first |
| `{"op": "remove", "id"}` | Removes a block |
| `{"op": "move", "id", "after"}` | Moves a block at the top of the page |
| `{"op": "title", "text"}` | Renames the page |

One edit carries up to 90 changes. The server makes each one unless it touches a block, or the title, that someone else changed after `version`. So two people changing different blocks never get in each other's way. A change to a block someone changed in the meantime is refused, and the answer carries that block as it is now.

Here Ana and Ben both started from version 1. Ana's change to `b1` landed first, so Ben's change to `b3` landed and his change to `b1` came back:

```json
{
  "applied": 1,
  "conflicts": [
    {
      "op": 1,
      "id": "b1",
      "reason": "changed",
      "block": {
        "id": "b1",
        "type": "text",
        "text": "Ana drafted the numbers on Monday."
      }
    }
  ],
  "version": 3
}
```

When no change lands, the answer is a 409 with the same body. Who may change blocks is the same as who may save (`pages.editors`, or the page's owner). Every new version reaches everyone watching the page.

**In a web page,** add `editable`:

```html
<aiapp-view app="plans" page="feaeb632e795da1bd177d003" live editable></aiapp-view>
```

For people who may change the page, each block gets **Edit**, **Up**, **Down**, **Remove** and **Add below**:

- Text blocks open as plain fields. Other blocks open as JSON, which the server checks.
- The page lists who else is on it, and marks a block someone is changing with their name.
- If someone changes a block while you edit it, their version shows on the page and yours stays in the editor. Save again to replace theirs.
- The buttons have names a screen reader reads out, such as "Edit heading: Budget for next quarter". Escape closes the editor.

The viewer page a browser gets at `GET /apps/APP/_pages/ID` is editable this way.

**In the browser client:**

```javascript
const res = await client.pages.edit(id, { version: 1, ops: [{ op: "set", id: "b1", block: { type: "text", text: "Checked." } }] });
if (res.conflicts.length) console.log("Changed by someone else first:", res.conflicts);
await client.pages.here(id, { block: "b1", editing: true }); // others see you on b1
client.pages.watch(id, showPage, { onPresence: (here) => showWho(here) });
```

In a cluster, every request for one page goes to the same node, so changes to it are made one at a time.

## In Admin and the CLI

In Admin, select the app, then **Generated pages**. It lists every saved page, private ones too, with its owner, its version and who has it open now. **Show** displays a page as people see it; its calculators work there, but its forms and buttons don't call anything. An admin at the server machine can delete a page from there.

```console
$ aiapp pages plans
ID                       TITLE                          SHARED  VERSION OWNER                CHANGED          ON IT NOW
feaeb632e795da1bd177d003 Store 16 budget                yes     3       key:edb33fb272da     2026-12-19 22:13 ben

$ aiapp pages show plans feaeb632e795da1bd177d003
Store 16 budget · version 3 · last changed by key:a22a8acf05ee
  b0           heading   Budget for next quarter
  b1           text      Ana drafted the numbers on Monday.
  budget       calc      Staff costs (3 inputs, 2 results)
  b3           list      Open the second till on Saturdays; Two more staff in December
```

`aiapp pages edit` makes block changes from a file, as the administrator. It says which changes it couldn't make:

```console
$ cat changes.json
{"version": 2, "ops": [
  {"op": "set", "id": "b3", "block": {"type": "list", "items": ["Open the second till on Saturdays"]}},
  {"op": "move", "id": "budget", "after": ""},
  {"op": "title", "text": "Store 16 budget (final)"}
]}
$ aiapp pages edit plans feaeb632e795da1bd177d003 changes.json
Made 2 of 3 changes: feaeb632e795da1bd177d003 is now version 4; people who have it open see them.
  not made: change 1 (block b3): someone changed it after version 2
```

`aiapp pages rm plans ID` deletes a page.
