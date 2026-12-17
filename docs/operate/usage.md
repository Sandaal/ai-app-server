# Usage and cost

See what model calls used and cost, by person, team, model, app or part of an app, and set budgets.

!!! tip "In Admin"
    Select the server, then **Usage and cost**, for all apps. For one app, select it, then **Model calls and cost**. Choose the grouping and the period, or download the rows as CSV. Operators and administrators can see these pages.

![Usage and cost in Admin: cost, calls and tokens, then a table by person](../assets/console/costs.png)

```bash
aiapp usage                                   # cost of each app, last 30 days
aiapp usage hr-bot --by person                # who uses it
aiapp usage hr-bot --by team,model --days 90
aiapp usage --by day,app --from 2026-12-01 --to 2026-12-16 --csv > december.csv
```

| Group by | Shows |
|---|---|
| `app` | each app |
| `person` | the signed-in person (`oidc:...`) or the API key (`key:...`) |
| `team` | the person's or key's team |
| `model` | the provider and model that answered |
| `route` | the app's route, job or workflow |
| `tenant` | the customer organization, in multi-tenant apps |
| `day` | each day, in UTC |

Give several with commas. Calls without a signed-in person, such as background jobs, are listed as `(none)`.

## What is counted

- **Every paid call:** chat, embeddings and evaluations. Answers from the cache, and calls that failed, cost nothing and aren't counted.
- **The cost** is tokens times the model's price. Set [prices](../install/models.md#in-an-app) for models the server doesn't know; without one, the cost is 0 and the tokens still count. Your provider's invoice is the final word: it has discounts and rounding the server can't see.
- **Since version 4.3:** earlier calls are in the [audit log](audit.md), not in these reports.
- **Kept for 400 days.**

## Teams

A person's team comes from their sign-in token. By default that is the claim `team`; name another in `ai-app.yaml`, or in Admin under the app's **Quotas and budgets**:

```yaml
usage:
  team_claim: department     # default: team
  names: true                # also keep people's names with the costs; default: only ids
```

- **Microsoft Entra ID:** add `department` as an optional or mapped claim to the app registration's token.
- **A claim with a list** (such as groups) counts for its first value.
- **API keys:** give the key its team when you create it: `aiapp key create hr-bot --claim team=Finance`.

## Budgets for people and teams

![Budgets in Admin: each person, one person and a team, with what they have used](../assets/console/budgets.png)

In Admin: the app's **Quotas and budgets**, then **Budgets for people and teams**. With the command line:

```bash
aiapp quota set hr-bot --person '*' --daily-usd 7          # each person
aiapp quota set hr-bot --person oidc:7f3c... --daily-usd 16  # one person, instead of the line above
aiapp quota set hr-bot --team Finance --monthly-usd 250
aiapp quota hr-bot --team Finance                           # its limit and what it spent
```

- **They add to the app's own budget.** A call must be within all of them: the app's, the key's, the person's and the team's.
- **At the limit,** the model call answers `budget_exceeded`, and the message says whose budget it was and when it starts again (UTC). Other people aren't affected.
- **A budget can be passed slightly,** because a call that has started always finishes.
- **`'*'`** is for everyone without a budget of their own. Each person (or team) gets the whole amount.

## Privacy

Reports show ids. Names are kept only with `names: true`. [Erasing a person's data](data-lifecycle.md#erasing-a-person-or-a-tenant) keeps their costs in the totals under `erased`, without saying whose they were.

## For programs

| Request | Answer |
|---|---|
| `GET /admin/usage?by=person,model&app=hr-bot&days=30` | JSON with `rows` and `total`; `from` and `to` instead of `days`; `format=csv` for a file |
| `GET /admin/apps/hr-bot/budgets` | the budgets of its keys, people and teams, with what each spent |
| `PUT /admin/apps/hr-bot/budgets` | `{"kind": "team", "id": "Finance", "monthly_usd": 250}`; without limits, it removes the budget |

The admin API listens only on a local socket; see [Admin](console.md) for access from elsewhere. In JavaScript, `ConsoleClient.usage({ by: "person", app: "hr-bot" })` reads the report.
