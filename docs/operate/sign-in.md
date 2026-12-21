# Sign-in (Entra ID, OIDC)

Apps can accept users' sign-in tokens from Microsoft Entra ID or any OpenID Connect provider (Okta, Auth0, Keycloak, Google…), alongside API keys.

## 1. Accept access tokens (APIs and SPAs)

!!! tip "In Admin"
    Select the app, then **Access and sign-in**, to set the sign-in service, the accepted app IDs, the sign-in on the app's page and where roles come from. The role map, the client secret and the options in the later sections are set in `ai-app.yaml`. See [Admin](console.md#manage-an-app).

```yaml
auth:
  oidc:
    issuer: https://login.microsoftonline.com/TENANT_ID/v2.0
    audience: [api://hr-bot]              # your app registration's App ID URI and/or client id
    roles_claim: roles                    # default; "groups" also works
    role_map: { "HR.Approvers": approver, "HR.Agents": refunds }
```

Callers send `Authorization: Bearer ACCESS_TOKEN`. The server checks the signature (keys are fetched and rotated automatically), issuer, audience and expiry. Provider roles or groups become app roles through `role_map`; handlers see them in `req.principal`.

**Entra ID setup:** register an app, *Expose an API* (App ID URI `api://hr-bot`), create *App roles* such as `HR.Approvers`, and assign users or groups to them.

## 2. Sign-in on the app's pages

The built-in pages (chat, approvals, extraction…) can sign people in themselves:

```yaml
auth:
  oidc:
    issuer: https://login.microsoftonline.com/TENANT_ID/v2.0
    audience: [api://hr-bot]
    client_id: 11111111-2222-3333-4444-555555555555     # the app registration
    client_secret_env: HR_BOT_CLIENT_SECRET             # aiapp secret set HR_BOT_CLIENT_SECRET (confidential clients)
```

1. In the app registration, add a **Web** redirect URI: `https://YOUR-HOST/apps/APP/_auth/callback`.
2. Start the server with `--public-url https://YOUR-HOST` (or `AIAPP_PUBLIC_URL`).
3. Open `https://YOUR-HOST/apps/APP/`: people are sent to sign in and come back. The session lasts 8 hours in a sealed cookie for that app only.

Sign out at `/apps/APP/_auth/logout`; `/apps/APP/_auth/me` shows who is signed in. Requests made with the cookie must come from the app's own pages (cross-site requests are refused); scripts and other servers use tokens.

## 3. Opaque access tokens

Some providers issue tokens that aren't JWTs. Validate them with the provider's introspection endpoint (RFC 7662):

```yaml
auth:
  oidc:
    issuer: https://idp.example.com
    audience: [hr-bot]
    introspection:
      url: https://idp.example.com/oauth2/introspect
      client_id: hr-bot-resource
      client_secret_env: HR_BOT_INTROSPECTION_SECRET
```

Answers are cached for up to a minute, so a revoked token stops working within a minute.

## 4. Several customer organizations (multi-tenant) { #several-organizations }

For an Entra app used by several customer organisations:

```yaml
auth:
  oidc:
    issuer: https://login.microsoftonline.com/{tenantid}/v2.0
    audience: [api://hr-bot]
    client_id: 11111111-2222-3333-4444-555555555555
    tenants: [CUSTOMER_A_TENANT_ID, CUSTOMER_B_TENANT_ID]    # only these organisations
    tenant_isolation: true
```

With `tenant_isolation: true`, each tenant's data is kept apart automatically, including in background jobs a tenant starts:

- `app.kv`, `app.memory`, `app.vectors`, `app.files` and `app.tables`;
- **topics:** `app.events.publish` and `app.events.read` use the tenant's own topics, with their own positions. A subscription handles each tenant's records on that tenant's behalf, so its handler sees only that tenant's data. Records published outside any tenant's request, for example by a schedule, stay in the app's own topics;
- **SQL insights:** see below.

The indexed `sources` stay shared. Handlers see the tenant in `req.principal.tenant`.

### A separate encryption key for each { #tenant-keys }

All of an app's data is encrypted on disk with the app's own key. With `tenant_keys`, a tenant's `app.kv`, `app.memory`, `app.tables`, topic records, files and search entries get a key of its own:

```yaml
auth:
  oidc:
    tenant_isolation: true
    tenant_keys: true
```

- One tenant's key can't open another's data, even with access to the disk.
- [Erasing a tenant](data-lifecycle.md#erasing-a-person-or-a-tenant) destroys its key, so a copy left in a backup or replica can't be read either. A backup taken before the erase holds the key too: keep backups only as long as your agreements allow.
- **Files:** the content of a tenant's `app.files` is encrypted with its key, inside the file store's own encryption. Files an app keeps in its own S3 or Azure bucket are protected by that bucket's encryption instead, since links point at the bucket.
- **Search entries:** a tenant's `app.vectors` collections are saved in a file of their own, encrypted with its key, never in the index's shared snapshot. In a cluster, their writes travel between nodes under its key too. The ingested documents in `sources` are the app's, shared by every tenant, and stay under the app's key.
- A file or collection saved while `tenant_keys` was on stays readable if it is turned off, until it is saved again.
- The keys are made when a tenant first saves data, and are kept like the app's, wrapped by the server's master key.
- Turning it on keeps existing data readable: values saved earlier stay under the app's key until they are saved again.

`aiapp tenants APP` and the Admin page below show which tenants have their own key.

### SQL insights: a database for each

An [insights](../build/storage.md#sql-over-your-databases-appsql) database can point each tenant at its own database:

```yaml
insights:
  databases:
    - name: sales
      driver: postgres
      tenant_dsn: "postgres://reader:${SALES_PASSWORD}@db/sales_{tenant}"   # {tenant}: the tenant's id
      tenants:                                                             # or name each one; this wins
        72f988bf-...: "${CONTOSO_SALES_DB}"
```

A call serving a tenant uses only that tenant's database, and is refused if it has none. Set `dsn` too if calls that serve no tenant, such as schedules, need a database. For a real boundary, give each tenant's database its own read-only login, as `tenants` allows.

### See them, name them and limit them

In Admin, open the app's **Customer organizations** page. It lists each tenant the app has served since you installed this version: when it was last seen, what it stores, its requests now, and what its model calls cost. Sign-in tokens carry only an id, so you can give each one a name. The same page changes who may sign in, turns separate data and separate keys on or off, and shows what is kept apart.

![Customer organizations in Admin: who may sign in, and what each one costs and stores](../assets/console/customers.png)

```bash
aiapp tenants my-app
aiapp tenants name my-app 7d3f… "Contoso"
aiapp quota set my-app --tenant 7d3f… --monthly-usd 90 --storage 2GB
aiapp quota set my-app --tenant '*' --concurrency 9 --daily-usd 9      # each one without its own
```

| Limit on a tenant | At the limit |
|---|---|
| Model cost and tokens, per day and month | its model calls answer `budget_exceeded` |
| Storage and vectors | its writes fail with `QuotaExceeded`; reads work |
| Requests at once | `429 too_many_concurrent_requests` |

They apply on top of the app's own limits. Storage counts what the app keeps for the tenant, but not the contents of uploaded files. Vectors don't count the shared `sources`. To erase a tenant's data, see [Data lifecycle](data-lifecycle.md).

## 5. Step-up: a recent, strong sign-in for sensitive routes

Some routes, such as a payment, an approval or a data export, should need more than any valid token:

```yaml
routes:
  - path: /pay
    handler: "handlers:pay"
    step_up: { max_age: 15m, amr: [mfa] }      # signed in within 15 minutes, with MFA
  - path: /export
    handler: "handlers:export"
    step_up: { acr: [c1] }                      # an authentication level, or an Entra authentication context
```

Every condition you set must hold:

| Setting | The sign-in must... | Read from |
|---|---|---|
| `max_age` | have happened within this time | `auth_time` |
| `acr` | meet one of these levels | `acr`, or Entra's `acrs` |
| `amr` | have used one of these methods (`mfa`, `hwk`, `fido`...) | `amr` |

What happens when the sign-in doesn't qualify:

- **API keys never qualify.** A key can't do MFA, so it gets `403 step_up_required`.
- **A token that doesn't qualify** gets `401` with the standard challenge (RFC 9470). The client asks the identity provider for a new token with those parameters, then retries:

    ```
    WWW-Authenticate: Bearer error="insufficient_user_authentication", error_description="...", max_age=900, acr_values="c1"
    ```

- **A page signed in with a cookie** (section 2) is sent to sign in again. A page load is redirected; an API call from the page gets a `login` link in the 401 body. The server asks the provider for a fresh sign-in, using `prompt=login`, `max_age=0`, `acr_values`, and an essential `acr`/`acrs` claim.
- **MCP clients and agent-mesh calls can't step up.** A step-up route refuses them, so don't publish such a route as a tool.

!!! note "Microsoft Entra ID"
    Use an **authentication context**: a Conditional Access policy bound to `c1` that requires MFA and sets the sign-in frequency. Then use `step_up: { acr: [c1] }`. Entra's v2 access tokens carry the context in `acrs`. They carry no `amr`, and `auth_time` only if you add it as an optional claim. So `amr` and `max_age` work with providers that send those claims, and with Entra ID tokens when the optional claims are configured.

## Admin { #the-console }

Admin for your team has its own sign-in; see [Hosted Admin](console.md#hosted-console-with-sign-in).
