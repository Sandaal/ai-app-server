# A document vault several companies share

> **Needs AI App Server 4.4.0**, which isn't released yet.

People sign in with their own company's Microsoft Entra ID. Each company's notes, files and search entries are kept apart, and each company's are encrypted with its own key. The app's code never mentions companies: the server takes the company from the sign-in.

- **`tenant_isolation`** keeps each company's data, files and search entries apart.
- **`tenant_keys`** gives each company its own encryption key, over its data, file contents and search entries. Erasing a company destroys its key, so no copy can be read again: not on disk, in a backup taken after the erase, or on another server of a cluster.

| | |
|---|---|
| `ai-app.yaml` | the app: sign-in with any company's Entra ID, kept apart under their own keys, an embedding model |
| `handlers.py` | `/upload` keeps a note as a file and makes it searchable; `/search` finds notes by meaning; `/file` reads one |
| `tests/` | tests: `aiapp test` |

Guide: [Sign-in → A separate encryption key for each](https://sandaal.github.io/ai-app-server/operate/sign-in/#tenant-keys) (on the docs site from 4.4.0).

## Run it

Register the app in Entra ID as multi-tenant, with the application ID URI `api://org-vault` and an `invoke` app role. Then:

```bash
aiapp secret set AZURE_OPENAI_API_KEY
aiapp secret set AZURE_OPENAI_ENDPOINT
aiapp deploy .
curl -s localhost:8080/apps/org-vault/upload -H "Authorization: Bearer $TOKEN" -d '{"name": "payroll.txt", "text": "We pay salaries on the 27th."}'
curl -s localhost:8080/apps/org-vault/search -H "Authorization: Bearer $TOKEN" -d '{"q": "when do we get paid?"}'
aiapp tenants org-vault                         # each company, with its own key
aiapp data erase org-vault --tenant TENANT_ID   # a company leaves: its data goes, and its key
```

Admin's *Customer organizations* page shows the same.

## What we saw

With `text-embedding-3-small` on Azure OpenAI, and two companies signed in through a test sign-in provider:

- Asked "when do we get paid?", Acme found "Acme pays salaries on the 27th of each month" (0.525). Globex found only its own note, "Globex pays wages every second Friday" (0.502). Globex asking for Acme's `parking.txt` got nothing.
- `aiapp tenants` listed both companies, each with its own key. Each company's search entries were in a file of their own, and both read back after a restart.
- Erasing Acme removed its 2 files, its 2 search entries and its key. Acme's search then found nothing, and Globex still found its own note and file.

## Test it

```bash
aiapp test
```

The tests call with an API key, so they use the app's own data rather than a company's, with scripted embeddings. Keeping companies apart needs their sign-in.
