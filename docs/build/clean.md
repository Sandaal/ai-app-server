# Clean records

Records pulled from documents, forms and messages are untidy. The same vendor turns up as `ACME SUPPLY CO` and `Acme Supply Co.`, a phone number is written three ways, and a category is misspelled. A table with a `clean:` block tidies each record before it's stored:

- **Normalizes** values: names, emails, phone numbers, dates, amounts, countries and codes, each to one form.
- **Looks up** values in a reference table, and copies fields from the row it finds.
- **Finds duplicates** already in the table. A sure match is merged into the stored record. An unsure one is **held for a person** to decide in Admin.

## Turn it on

Add `clean:` to a table in `ai-app.yaml`:

```yaml
tables:
  categories: {}                       # a reference table, filled with app.table("categories").put(...)
  vendors:
    clean:
      fields:
        name:     { type: name, required: true }
        email:    { type: email }
        phone:    { type: phone, country: US }
        invoiced: { type: date, day_first: true }
        total:    { type: money, currency_field: currency }
        category:
          lookup: { table: categories, match: label, copy: { category: label, category_id: id } }
      duplicates:
        compare: { name: 2, email: 1, phone: 1 }
        block: [email, phone, "name:soundex"]
```

Then call `clean` in place of `put`:

```python
r = await app.table("vendors").clean({"name": "ACME SUPPLY CO", "email": " Sales@Acme.com",
                                       "phone": "(555) 010-2030", "category": "office suplies"})
r.status   # "new"
r.record   # {"name": "Acme Supply Co", "email": "sales@acme.com", "phone": "+15550102030",
           #  "category": "Office supplies", "category_id": "c1"}
```

```javascript
const r = await app.table("vendors").clean(record);            // { dryRun: true } stores nothing
```

In Admin, select the app, then **Clean records**.

## Field types

| `type` | Becomes | Options |
|---|---|---|
| `text` (the default) | Trimmed, with runs of spaces made one | `case: upper`, `lower` or `title` |
| `name` | Trimmed. A name written all in capitals or all in small letters is put in title case. | |
| `email` | Lower case; must have one `@` and a domain | |
| `phone` | E.164, such as `+15550102030` | `country`: the country of numbers written without `+` |
| `date` | `YYYY-MM-DD`, from ISO dates, `20250304`, `3/4/2025` and `4 March 2025` | `day_first: true`: `03/04/2025` is 3 April |
| `number` | A number, from `1,234.5`, `1.234,5`, `12k`, `1.5m` and `(90)` (negative) | |
| `money` | A number, as above; a currency sign or code in the value is taken off | `currency_field`: where the currency found goes, such as `USD` |
| `country` | Its two-letter ISO code, from names, codes and common other names | |
| `code` | Trimmed, upper case, with spaces, hyphens and dots taken out | |

A value that can't be read is left as it was and listed in `problems`. With `required: true`, a record without a usable value isn't stored: its status is `invalid`.

## Lookups

A `lookup` compares a field's value with one field of every row in a reference table, and allows spelling mistakes:

| Key | | Default |
|---|---|---|
| `table` | The reference table, declared under `tables:` | |
| `match` | Its field compared with the value | |
| `copy` | Fields to set from the row found: `{ field: its_field }`. `id` is the row's id. | |
| `min` | From this score the row is used | 0.9 |
| `review` | From this score up to `min` the row is used, and the record is held for a person | 0.81 |

A value that matches nothing well enough is listed in `problems`, and the record is stored as it is. Reference tables are read in full, up to 9000 rows, and kept in memory for a short while, so changes to them show after a moment.

## Duplicates

Each record is compared with the records already in the table that share one of its **block keys**. Records that share none aren't compared, which keeps a clean fast on large tables.

| Key | | Default |
|---|---|---|
| `compare` | Fields compared, each with its weight | Every field under `fields:`, weight 1 |
| `block` | Keys that find candidates: `field`, `field:soundex` (sounds alike), `field:prefix3` (first three letters) or `field:digits` (the digits only) | Each compared field's value |
| `same` | From this score a record is a duplicate | 0.9 |
| `review` | From this score up to `same`, a person decides | 0.72 |
| `on_duplicate` | `merge`: fill the stored record's empty fields. `keep`: leave it as it is. | `merge` |

The score is the weighted average of the fields both records have. Names and text are compared allowing spelling mistakes and words in another order. Numbers and amounts must be equal. Other types must be equal, or score 0.6 with one character different. A score from fewer than two fields is never sure: at most it's held for a person.

Block keys are stored as keyed hashes, not as the values themselves.

## What `clean` returns

| Field | |
|---|---|
| `status` | `new` (stored), `duplicate` (merged into `id`), `review` (held for a person) or `invalid` (not stored) |
| `id` | The stored record's id. Empty for `review`, `invalid` and dry runs. |
| `record` | The cleaned record |
| `score`, `match` | The best match: its `id`, `score`, the score of each field, and the stored record |
| `changes` | Each field changed: `field`, `from`, `to` |
| `problems` | Each value that couldn't be cleaned |
| `lookups` | Each lookup: the row found, its score, and `found`, `unsure` or `none` |
| `review` | The review's id, when held |
| `reasons` | Why it was held |

`dry_run=True` (`{ dryRun: true }`) cleans and compares but writes nothing.

A handler can read a review with `app.clean_review(id)` (`app.cleanReview(id)`), to tell the sender that a person is checking the record.

## Reviews

Admin's **Clean records** page lists the records held, waiting ones first. A review shows the record next to each candidate, field by field, with what was changed and why it was held. Three decisions:

| Decision | |
|---|---|
| **The same as this** | Merged into the chosen record, as `on_duplicate` says |
| **A record of its own** | Stored as a new record |
| **Discard** | Not stored |

Each decision is in the audit log with who made it and their note. Decided reviews are kept for a month.

The same from the command line:

```bash
aiapp clean vendors-app                         # reviews waiting (--all for decided ones too)
aiapp clean show vendors-app REVIEW
aiapp clean decide vendors-app REVIEW same --match RECORD --note "same tax id"
aiapp clean try vendors-app vendors record.json # a dry run; a .jsonl file tries each line
aiapp clean reindex vendors-app vendors         # after changing block: or compare:
```

And over the API, as Admin calls it:

| | |
|---|---|
| `GET /admin/apps/APP/clean` | The tables' settings and the reviews, waiting ones first |
| `GET /admin/apps/APP/clean/REVIEW` | One review |
| `POST /admin/apps/APP/clean/REVIEW/decide` | `{"decision": "same", "match": "ID", "note": "…"}` |
| `DELETE /admin/apps/APP/clean/REVIEW` | Deletes a review |
| `POST /admin/apps/APP/clean/try` | `{"table": "vendors", "record": {…}, "tenant": "…"}`: a dry run |
| `POST /admin/apps/APP/clean/reindex` | `{"table": "vendors"}`: rebuilds the block keys |

Viewers can read reviews. Deciding, trying and reindexing need an Admin, in the console on the server machine, or the CLI there.

## Records from documents

[Extracted fields](documents.md#extracting-fields-with-where-they-came-from) go straight into a cleaned table:

```python
x = await app.extract(pdf_bytes, schema=schema, filename="invoice.pdf")
r = await app.table("invoices").clean(x["data"])
```

## How well it finds duplicates

On the Febrl test sets, which hold people's records with typing mistakes, swapped fields and missing values:

| | Febrl 3 (5,000 records) | Febrl 4 (10,000 records) |
|---|---|---|
| Precision: duplicates found that were right | 1.0 | 1.0 |
| Recall without review | 0.627 | 0.751 |
| Records held for review | 19.6% | 11.1% |
| Recall after review | 0.954 | 0.974 |

All of these use the default `same` and `review`. No record that was new was merged. With `same: 0.72` and `review: 0.54`, chosen on Febrl 3, Febrl 4 kept precision 1.0 and found 0.974 of its duplicates without review, holding 1.5% of records. Check where your own records score before lowering them; see the [benchmark](https://github.com/Sandaal/ai-app-server/tree/main/bench/clean) for the numbers and how to run it.

## Limits

- Matching is by spelling and sound, not meaning: `IBM` and `International Business Machines` aren't found as one. Add a lookup table of other names for those.
- Records are compared with up to 180 candidates per block key.
- Two records cleaned at the same moment can both be stored as new. Each table's cleans are serialized on one server; with several servers, run `aiapp clean reindex` and check for duplicates now and then.
