# AI risk criteria — [Organization]

*Version [1] · Owner: [AI management system owner] · Approved by: [role] on [date]*

These criteria make risk and impact assessments consistent: two people assessing the same system should reach the same level.

## Severity of a harm

| Level | Meaning (adapt to your context) |
|---|---|
| low | Inconvenience; easily put right; no lasting effect |
| medium | A real loss or unfair treatment of a person, put right within [days] |
| high | Significant harm to a person's money, health, rights or access to a service; hard to put right |
| severe | Lasting or irreversible harm to people, or harm to many people at once |

## Likelihood

| Level | Meaning |
|---|---|
| rare | Not expected in a year of normal use |
| possible | Could happen a few times a year |
| likely | Expected to happen regularly |
| certain | Happens in normal use |

## Risk level

| Severity \ Likelihood | rare | possible | likely | certain |
|---|---|---|---|---|
| low | low | low | medium | medium |
| medium | low | medium | medium | high |
| high | medium | high | high | high |
| severe | high | high | high | high |

## Use categories

| Category | When | What it requires |
|---|---|---|
| normal | No significant effect on people's rights, money, health or access | An impact assessment (a draft may suffice) |
| sensitive | Significant effects on people (decisions about money, health, employment, access) | An approved impact assessment before use; human oversight of the decisions |
| restricted | Uses our policy or the law limits (e.g. [list]) | Approval by [top management] before it runs at all; reviewed every [9 months] |

## Acceptance

| Residual risk | Who may accept it |
|---|---|
| low | The AI system owner |
| medium | The AI management system owner |
| high | [Top management] |
| severe | Not accepted: the system doesn't run until the risk is reduced |

## In AI App Server

- `ai_system.risk` (low, medium, high) is the system's overall risk level from these criteria.
- `impact-assessment.yaml` uses the same scales: `severity`, `likelihood`, `residual`, and `use_category`.
- With `governance.require_ai_system`, high-risk and restricted systems deploy only with an approved assessment.
