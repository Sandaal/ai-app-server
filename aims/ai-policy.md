# AI policy — [Organization]

*Version [1] · Owner: [role] · Approved by: [top management] on [date] · Next review: [date, at most 9 months later]*

## 1. Purpose

[Organization] develops and uses AI systems to [business purpose]. This policy sets how we do that responsibly: what we commit to, who is accountable, and how we check that we keep our commitments.

## 2. Scope

This policy covers every AI system we [develop / provide / use], listed in the AI system register (`aiapp register`). Our roles: for the AI systems we build on AI App Server we are their **producer and provider**; for the model providers we use we are an **AI customer**. [Add other roles, such as a data provider or a partner.]

## 3. Commitments

We commit to:

1. **Meet applicable requirements**, including [laws and regulations that apply, e.g. data protection law, sector rules, the EU AI Act where relevant], and our contracts.
2. **Know our AI systems:** every one is described (owner, purpose, risk, intended and out-of-scope uses, people affected) before it runs.
3. **Assess impacts before use** and whenever a system changes significantly, and act on what we find.
4. **Keep people in control:** decisions above an agreed authority, or influenced by outside input, are made by a named person.
5. **Be able to explain what happened:** AI activity is logged, and logs are kept for [retention period].
6. **Listen:** users and people affected can report concerns, and every concern gets an answer.
7. **Improve continually**, through monitoring, internal audit and management review.

## 4. Roles

| Role | Accountable for |
|---|---|
| [Top management] | This policy, resources, and the management review |
| AI management system owner [role] | Running the AI management system and reporting on it |
| AI system owner (`ai_system.owner`) | One AI system: its description, impact assessment, objectives and reviews |
| Approvers (by role) | Decisions an AI system may not take alone |
| [Privacy / security / legal] | Their areas in every impact assessment |

## 5. How we enforce it

| Commitment | Setting in AI App Server |
|---|---|
| Every AI system is described | `governance.require_ai_system: true` in `gateway.yaml`: undescribed apps don't deploy |
| Impacts assessed and approved for high-risk systems | `impact-assessment.yaml` per system; approval enforced for high-risk and restricted use |
| Only approved models | `governance.approved` and `pinned` in `gateway.yaml` |
| Changes are tested | evals and `governance.eval_gate` |
| People decide what is above authority | approvals, mesh authority limits and approvers, the kill switch |
| Personal data protected | `pii-redaction` guardrail, field and row policies, retention rules |
| Activity logged | the audit log, exported to [SIEM] |
| Concerns heard | `feedback:` on every app with users or people affected |
| Quality watched | `quality:` on [systems that answer people] |

## 6. Related policies

[Information security policy], [privacy policy], [procurement / supplier policy], [code of conduct]. Where they conflict with this policy, [which prevails, and who decides].

## 7. Review

This policy is reviewed at least every [9 months], and after a significant incident, a change in law, or a change in our use of AI.
