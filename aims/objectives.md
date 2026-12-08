# AI objectives — [Organization], [year]

*Owner: [AI management system owner] · Reviewed: [quarterly] · Results to the management review*

Each objective is measurable, has an owner and a date, and names how it is measured. The targets below are examples: set your own.

| # | Objective | Target | Measured by | Owner | By |
|---|---|---|---|---|---|
| 1 | Every AI system is described and assessed | 100% of systems have `ai_system`; every high-risk system has an approved assessment | `aiapp register` (no "not described"; ASSESSMENT approved) | [AIMS owner] | [date] |
| 2 | Reviews happen on time | No system or assessment overdue for review | `aiapp register` (no "overdue"); evidence `summary.json` | System owners | continuous |
| 3 | Answers stay good in production | Live pass rate at or above 90% on each system with `quality:` | `aiapp quality APP`; `quality_alert` records | System owners | continuous |
| 4 | Changes are tested | Every model change passes the eval gate | deploy history; `evals.json` in evidence bundles | [platform owner] | continuous |
| 5 | Concerns are answered | Every concern resolved within 7 days, with a note | `aiapp concerns APP --state all` | System owners | continuous |
| 6 | People stay in control | No decision above authority taken without an approver | audit log: approvals and refusals | [AIMS owner] | continuous |
| 7 | The audit trail is intact | Audit chain verified every month | `aiapp audit verify --all`; `audit-verify.json` | [security] | monthly |

## Planning

For each objective: what will be done [actions], what resources it needs [people, budget], who is responsible [owner], when it will be done [date], and how results are evaluated [the measure above, reviewed at the management review].
