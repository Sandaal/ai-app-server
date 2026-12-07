# Field and row policies

Route `roles:` decide who may call a route. Data policies go further: they decide which fields a caller sees, and which records they reach. The server enforces them itself, so a handler that forgets a check can't leak the data.

```yaml
policies:
  fields:
    - { paths: [ssn, "patients.*.dob"], except: [clinician] }   # masked for everyone else
    - { paths: [card], action: last4 }                          # ************1111
    - { paths: [internal_notes], action: remove, routes: [/patient] }
    - { paths: [metadata.ssn], except: [clinician] }            # in search results
  rows:
    - { claim: region, collections: [cases], namespaces: [notes], except: [auditor] }
```

## Field policies

**Where they apply:**

- in a route's **JSON answers**, including [async results](../build/handlers.md#long-running-requests), which are stored the way the caller may see them;
- in **vector search results**, where each hit is `{"id", "text", "metadata": {...}}`, so a path such as `metadata.ssn` reaches into it.

**Choosing fields:**

- **Paths** are dotted. `*` matches any key or list item, and a list is crossed automatically, so `visits.notes` means every visit's notes.
- **`except`** lists the roles that see the field. Admin always does.
- **`action`** is one of:
  - `mask` (the default): replaces the value with `***`;
  - `last4`: keeps the last 4 characters;
  - `remove`: drops the field.
- **`routes`** limits a policy to those routes' answers. A policy without routes also applies to search results.

**What they don't cover:** streamed answers (token by token) and answers that aren't JSON pass as they are. Use the [`pii-redaction` guardrail](../build/guardrails.md) for free text.

## Row policies

A row policy keeps callers to the records that match one of their claims, such as `region`, `department`, or the tenant in a multi-tenant app.

| Used on | What the server does |
|---|---|
| `collections` (vectors) | **Searches** only return records whose metadata `region` (or `field:`) equals the caller's claim. A filter naming another region finds nothing. **Writes** are stamped with the caller's region, and a record naming another region is refused. **Deletes**, including `all=True`, only touch the caller's records. |
| `namespaces` (key-value) | **Each region has its own copy of the namespace:** `app.kv.get("today", namespace="notes")` reads the caller's region's value. |

- **Roles in `except`** (and admin) search across every row. This applies to collections; key-value namespaces stay per region.
- **A caller without the claim** is refused on row-scoped collections. On row-scoped namespaces, they use a separate space named `_none`.
- **Jobs a caller starts** keep the caller's row claims, so they reach the same rows.
- **Schedules and subscriptions** act for the app and aren't narrowed.

### Where claims come from

- **Sign-in:** the claim comes from the token (an `extension_region` or `department` claim, for example).
- **API keys:** keys can carry fixed claims for services that work for one region:

    ```bash
    aiapp key create clinic --role staff --claim region=eu
    ```

    Keys can't carry claims the server or sign-in set: `aiapp_*`, `tid`, `oid`, `sub`, `auth_time`, `acr`, `amr` and the like.

!!! note "Policies and the model"
    The model sees what the handler gives it. With a field policy on search results, a masked field never reaches the prompt, unless the caller's role may see it.
