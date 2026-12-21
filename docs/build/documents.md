# Documents and connectors

Apps answer from **sources**: folders on disk, or connectors that sync from other systems. Documents are split into chunks, embedded with the app's `embedding` model, and stored in the app's `sources` collection, encrypted.

**File types:** PDF, Word (`.docx`), PowerPoint (`.pptx`), Excel (`.xlsx`), HTML, Markdown, text, CSV and email (`.eml`). With [OCR](#scanned-documents-and-images-ocr), also scanned PDFs and images (PNG, JPEG, TIFF, BMP). With [`media:`](media.md), charts and pictures are described and recordings written down, with links to the page or the second. With [`graph:`](graph.md), a model lists who and what they name and how those relate, for questions that need several documents.

## Local folders

```bash
aiapp source add ./policies/      # adds it to ai-app.yaml and indexes it
aiapp deploy
```

```yaml
sources:
  - path: ./policies/
  - path: ./faq.md
    chunking: { size: 800, overlap: 100 }     # characters per chunk (optional)
```

Only new and changed files are re-indexed on each deploy. `aiapp jobs` shows indexing progress.

## Connectors { #connectors }

Connectors sync on a `schedule` (such as `1h` or `@daily`). `aiapp sources` shows their status; `aiapp source sync APP [NAME]` syncs now. So does the app's **Documents** page in Admin. Deleted documents are removed from the index.

For folders in your app, the next `aiapp deploy` removes the files you deleted from search, and those of a folder you took out of `sources:`.

=== "Git"

    ```yaml
    sources:
      - name: handbook
        git: { url: "https://github.com/contoso/handbook", branch: main, paths: [docs/], token: "${GITHUB_TOKEN}" }
        schedule: 1h
    ```

=== "Websites"

    ```yaml
    sources:
      - name: website
        http: { sitemap: "https://www.contoso.com/sitemap.xml", max_pages: 500 }
        # or: http: { urls: ["https://www.contoso.com/help", "https://www.contoso.com/faq"] }
        schedule: 24h
    ```

=== "SharePoint / OneDrive"

    Register an Entra ID app with the Microsoft Graph permission `Sites.Read.All` (or `Files.Read.All` for OneDrive), as an application permission with admin consent.

    ```yaml
    sources:
      - name: hr-site
        sharepoint:
          tenant: contoso.onmicrosoft.com
          client_id: 00000000-0000-0000-0000-000000000000
          client_secret: "${GRAPH_CLIENT_SECRET}"
          site: contoso.sharepoint.com:/sites/hr
          folder: Policies               # optional; drive: "Documents" picks the library
        schedule: 1h
    ```

    For OneDrive, use `user: someone@contoso.com` instead of `site:`.

=== "S3"

    ```yaml
    sources:
      - name: manuals
        s3: { bucket: product-manuals, prefix: en/, region: eu-west-1 }   # keys from AWS_* or access_key/secret_key
        schedule: 6h
    ```

    For S3-compatible storage (MinIO…), add `endpoint:` and `path_style: true`.

=== "Azure Blob"

    ```yaml
    sources:
      - name: contracts
        azure_blob: { account: contosodocs, container: contracts, prefix: 2026/, sas: "${AZURE_BLOB_SAS}" }
        schedule: 6h
    ```

    The SAS needs read and list permissions.

=== "SQL"

    Each row becomes a document:

    ```yaml
    sources:
      - name: kb-articles
        sql:
          driver: postgres          # or sqlserver
          dsn: "${KB_DATABASE_URL}"
          query: "SELECT id, title, body, updated_at FROM articles WHERE published"
          id: id
          text: body
          title: title              # shown in citations
          updated: updated_at       # only changed rows are re-indexed
        schedule: 30m
    ```

## Updates within seconds { #updates-within-seconds }

!!! note "New in 4.5"
    Needs AI App Server 4.5.0.

A schedule leaves search behind until the next sync. With `changes:`, a source hears about each edit or deletion and is updated within about a second. The schedule keeps running and catches anything a notice missed.

A notice only says *which* documents changed. The server then asks the source for each one: a changed document is indexed again, and one the source no longer has is removed. A wrong or forged notice can't delete anything.

=== "Storage events (S3, Azure Blob)"

    ```yaml
    sources:
      - name: manuals
        s3: { bucket: product-manuals, endpoint: "${S3_ENDPOINT}", path_style: true }
        changes: { webhook: true, secret: "${MANUALS_HOOK_SECRET}" }
        schedule: 24h                  # still runs, for anything missed
    ```

    Point the storage's events at `https://SERVER/apps/APP/_changes/manuals`:

    - **MinIO, Ceph and other S3-compatible stores:** a webhook target with the secret as its auth token (`mc admin config set ALIAS notify_webhook:aiapp endpoint=... auth_token=SECRET`), then `mc event add ALIAS/product-manuals arn:minio:sqs::aiapp:webhook --event put,delete`.
    - **Amazon S3:** an EventBridge rule for `Object Created` and `Object Deleted`, sent through an API destination with the header `X-AIApp-Webhook-Secret`.
    - **Azure Blob Storage:** an Event Grid subscription with a webhook endpoint of `https://SERVER/apps/APP/_changes/contracts?secret=SECRET`, for *Blob Created* and *Blob Deleted*. The server answers Event Grid's validation itself.

=== "PostgreSQL"

    The server listens on a channel; a trigger sends the changed row's id.

    ```yaml
    sources:
      - name: kb-articles
        sql: { driver: postgres, dsn: "${KB_DATABASE_URL}", query: "SELECT id, title, body, updated_at FROM articles WHERE published",
               id: id, text: body, title: title, updated: updated_at }
        changes: { listen: kb_changed }
    ```

    ```sql
    CREATE FUNCTION kb_notify() RETURNS trigger AS $$
    BEGIN
      PERFORM pg_notify('kb_changed', COALESCE(NEW.id, OLD.id)::text);
      RETURN NULL;
    END $$ LANGUAGE plpgsql;
    CREATE TRIGGER kb_changed AFTER INSERT OR UPDATE OR DELETE ON articles
      FOR EACH ROW EXECUTE FUNCTION kb_notify();
    ```

    Each changed row is read again with your query, narrowed to its id, so `WHERE published` still decides what's searchable: unpublishing a row removes it. Several ids can go in one notice, separated by commas; an empty notice syncs in full. When the connection drops, the server reconnects and syncs in full, in case it missed notices.

=== "SQL Server"

    The server reads SQL Server's change tracking every few seconds.

    ```yaml
    sources:
      - name: kb-articles
        sql: { driver: sqlserver, dsn: "${KB_DATABASE_URL}", query: "SELECT id, title, body FROM dbo.articles", id: id, text: body, title: title }
        changes: { track: dbo.articles, poll: 5s }      # key: the table's key column, if not sql.id
    ```

    ```sql
    ALTER DATABASE kb SET CHANGE_TRACKING = ON (CHANGE_RETENTION = 2 DAYS, AUTO_CLEANUP = ON);
    ALTER TABLE dbo.articles ENABLE CHANGE_TRACKING;
    ```

    The login needs `VIEW CHANGE TRACKING` on the table. If the server was away longer than the retention, it syncs in full.

=== "Git, websites, SharePoint"

    These can't look up one document, so a notice starts a sync at once. A sync fetches only what changed. For Git, send the repository's push webhook to `/apps/APP/_changes/NAME`: GitHub signs it with the secret (`X-Hub-Signature-256`), and GitLab sends it as `X-Gitlab-Token`.

    SharePoint and OneDrive notices (Microsoft Graph change notifications) aren't supported yet: those sources still wait for their schedule.

From your own systems, send the documents' names: object keys, blob names, or row ids for SQL.

```bash
curl -X POST https://SERVER/apps/helpdesk/_changes/manuals \
  -H "Authorization: Bearer $MANUALS_HOOK_SECRET" \
  -d '{"changed": ["en/router-x2.pdf"], "removed": ["en/router-x1.pdf"]}'
# {"full": true} syncs the whole source
```

The secret goes as a bearer token, `X-AIApp-Webhook-Secret`, `?secret=` or a GitHub signature. A notice without the right secret gets `401`. On the server, `aiapp source changed APP NAME REF...` does the same, and so does **Documents changed** on the app's **Documents** page in Admin.

`aiapp sources` and Admin show where each source hears about changes, the last change and how long it took to be searchable. They also show when a database feed is down; the schedule still syncs in the meantime.

Limits:

- A notice that names more than 500 documents becomes a full sync.
- In a cluster, connectors run on the leader. A notice that reaches another server gets `503` with `Retry-After: 5`. Storage services retry, so point them at an address that reaches the leader, or let them retry.

## Code repositories

For the `code-assistant` blueprint, set `code: true` on a source: code is split along functions and classes, and answers cite files and line numbers.

## Searching sources from your code

```python
hits = await app.vectors.search("sources", "parental leave", k=5, mode="hybrid")
for h in hits:
    print(h.score, h.metadata["source"], h.metadata.get("page"), h.text[:80])
```

See [Storage, memory and search](storage.md).

## Scanned documents and images (OCR)

Set it in `ai-app.yaml`, or in Admin: select the app, then **Scanned documents (OCR)**.

```yaml
ocr: { engine: tesseract, languages: [eng, deu] }      # on the server; the Docker image includes it
# or
ocr: { engine: azure_document_intelligence, endpoint: "https://NAME.cognitiveservices.azure.com", key: "${DI_KEY}" }
```

**During ingestion:**

- **Scanned PDFs:** PDF pages without a text layer are read with OCR. Pages that have text keep it.
- **Images:** PNG, JPEG, TIFF and BMP files in sources are indexed. Apps without `ocr:` skip images.
- **Charts and photos** have little text for OCR to read. [`media:`](media.md) has a model describe them.

**From a handler:** `app.ocr.read` returns the text, plus every line and word with its box and confidence. This works for checking a form field, or highlighting where a value came from:

```python
r = await app.ocr.read(pdf_bytes)
r["text"]                                  # the whole document
page = r["pages"][0]                       # {"page", "width", "height", "unit", "lines", "words"}
page["words"][0]                           # {"text": "INVOICE", "box": [0.12, 0.10, 0.31, 0.13], "confidence": 0.9}
```

- **Boxes** are `[x0, y0, x1, y1]` as fractions of the page, with the origin at the top left, whatever the engine. Multiply by the page's `width` and `height` to get its units: pixels for images and Tesseract, inches for PDFs with Document Intelligence.
- **Confidence** runs from 0 to 1. A line's confidence is the mean of its words'.
- **Limits:** up to 25 MB and 90 pages per document.

**Choosing an engine:**

- **Tesseract** runs on the server: no data leaves it, and it costs nothing per page. It reads clean scans well, but handwriting and photos poorly. Outside the Docker image, install `tesseract-ocr` and `poppler-utils`.
- **Azure Document Intelligence** (the `prebuilt-read` model) reads handwriting, photos and mixed layouts better. It sends the document to your Azure resource, and is billed per page.

## Extracting fields, with where they came from

`app.extract` pulls the fields of a JSON Schema out of a document, and says where on the page each value was found:

```python
schema = {"type": "object", "properties": {"invoice_number": {"type": "string"}, "total": {"type": "number"},
                                           "purchase_order": {"type": "string"}}}
r = await app.extract(pdf_bytes, schema=schema, filename="invoice.pdf")
r["data"]       # {"invoice_number": "A-1077", "total": 452.1, "purchase_order": None}
r["fields"]["invoice_number"]
# {"page": 1, "box": [0.12, 0.09, 0.46, 0.12], "confidence": 0.92, "quote": "INVOICE A-1077", "grounded": True}
```

**How it works:**

- **Reading:** the document is read with the app's `ocr:` engine when it has one; otherwise its text is parsed (PDF, DOCX, text).
- **Extracting:** the model returns each value with a short quote, and the server finds that quote on the page.

**What comes back:**

- **`box`** is where the quote is, as fractions of the page, so you can highlight it. Boxes need OCR; without it, `box` is `None` and `page` is still set.
- **`confidence`** combines the OCR's confidence in those words with how closely they match the quote. Words OCR misread slightly still match, with a lower confidence. Use it to send uncertain values to a person.
- **`grounded: False`** means the quote wasn't found on the page. Check those values before trusting them.
- **Missing values:** every field of the schema is in `data`. A missing value is a real `None`, never the string `"null"` or `"N/A"`.

**Also:**

- `text="..."` extracts from text you already have.
- `instructions=` adds guidance for the model.
- **The `document-extraction` blueprint** uses `app.extract`, so its results include `fields` with boxes when the app has `ocr:`.
- **JavaScript:** `await app.extract({ document, schema, filename })`.
- **Storing the results:** a table with `clean:` normalizes the values, looks them up and finds duplicates. See [Clean records](clean.md).

## Redacting scans and images

`app.redact` blacks out personal data in a scanned PDF or an image before you share or store it:

```yaml
ocr: { engine: tesseract }
policies:
  documents: { patterns: ["MRN-[0-9]{6}"], except: [reviewer] }   # your own identifiers; roles that see originals
```

```python
r = await app.redact(scan_bytes)
r["document"]         # a PNG for an image, an image-only PDF for a PDF
r["regions"]          # [{"page": 1, "box": [...], "label": "EMAIL"}, ...]
```

**What it covers:**

- **Personal data:** what the [`pii-redaction` guardrail](guardrails.md) finds in text, so the same rules apply to documents and prompts. That's emails, phone numbers, US social security numbers, payment card numbers and IP addresses.
- **Your own identifiers:** anything that matches `policies.documents.patterns`.

**How it works:**

- **Reading:** the document is read with OCR, and the matching words are covered with black boxes on the page images.
- **What comes back:** a PDF is returned as images only, so no hidden text layer survives under the boxes.
- **Roles:** callers with a role in `except`, and admins, get the original back, with `unredacted: True`.

**Limits:**

- It finds what OCR reads. Check samples of your documents.
- Names and addresses need [Presidio](guardrails.md) on text; they aren't found in images yet.
- Images must be PNG or JPEG.
- **JavaScript:** `await app.redact(bytes)`.
