# Clean records: finding duplicates

Measures how well `app.table(...).clean` finds duplicates, on the Febrl test sets (Christen, 2008). They ship with the `recordlinkage` package. Each record is a person: name, address, date of birth and an ID number. The duplicates have typing mistakes, swapped fields and missing values, and which records are duplicates is known.

| Set | Records | Duplicates |
|---|---|---|
| Febrl 3 | 5,000 records of 2,000 people | 3,000 |
| Febrl 4 | 5,000 people, then a duplicate of each | 5,000 |

`run.sh` deploys the app in `ai-app.yaml` on a real server in the dev image, and sends every record through `app.table("people").clean` in batches of 100. The `people` table normalizes each field and compares ten of them, weighted. Records are found by the Soundex of the names, the postcode, the date of birth and the ID. No model is used.

Records held for review are then decided with `aiapp clean decide`, from the truth, as a careful person would.

```bash
bash bench/clean/run.sh                           # the default thresholds
SAME=0.72 REVIEW=0.54 bash bench/clean/run.sh     # other thresholds
```

**What's measured:**

| Measure | |
|---|---|
| Precision | Of the records merged as duplicates, the share that were |
| Recall without review | Of the duplicates, the share merged automatically |
| Held for review | Records a person was asked about |
| Recall after review | Of the duplicates, the share merged automatically or by the person |

A record held for review that the person decides is new isn't counted as a mistake. A duplicate stored as new is.

## Results, 2026-12-18

**Default thresholds** (`same: 0.9`, `review: 0.72`):

| | Febrl 3 | Febrl 4 |
|---|---|---|
| Precision | 1.0 | 1.0 |
| Recall without review | 0.627 | 0.751 |
| Held for review | 980 (19.6%) | 1,112 (11.1%) |
| Recall after review | 0.954 | 0.974 |
| Duplicates stored as new | 139 | 132 |

Every record held was a duplicate. No record that was new scored 0.6 or more on either set, so the defaults leave room.

**Tuned thresholds** (`same: 0.72`, `review: 0.54`), chosen on Febrl 3 from where its scores fall, then run on Febrl 4 unchanged:

| | Febrl 3 (chosen on it) | Febrl 4 (held out) |
|---|---|---|
| Precision | 1.0 | 1.0 |
| Recall without review | 0.943 | 0.974 |
| Held for review | 159 (3.2%) | 148 (1.5%) |
| Recall after review | 0.996 | 0.999 |
| Duplicates stored as new | 13 | 5 |

The server keeps the defaults: other data has other scores, and a record merged by mistake is harder to find than one held. Run *Try a record* in Admin, or `aiapp clean try` on a sample, to see where your records score before lowering them.

Every duplicate stored as new had candidates, and its best score was just below `review`: most from 0.6 to 0.72 with the defaults, and at most 0.52 with the tuned thresholds. Several of their fields differ, or are missing.

**Speed:** the whole of Febrl 4, 10,000 records, took 36 s with the tuned thresholds and 100 s with the defaults, on one laptop in Docker. The default run is slower because each review is written and then decided over the CLI.

`results-2026-12-18.md` has the score distributions.
