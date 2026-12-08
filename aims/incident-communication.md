# AI incident communication plan — [Organization]

*Version [1] · Owner: [AI management system owner] · Approved by: [role] on [date]*

## What counts as an AI incident

An event in which an AI system harmed, or could have harmed, people or the organization, for example:

- a **concern** reported in the category `harm`, `unfair`, `privacy` or `safety` (`aiapp concerns APP`);
- a **quality alert**: the live pass rate fell under its threshold (`quality_alert` in the audit log);
- an agent acting outside its authority, or a decision made without the approval it needed;
- personal data reaching someone it shouldn't (also a privacy incident: follow [the privacy incident process] as well);
- a security incident involving an AI system (follow [the security incident process] as well).

## First hour

1. **Contain:** freeze the agent or all agents (`aiapp agents freeze AGENT --reason …`, or the console's kill switch), or roll back (`aiapp rollback APP`).
2. **Preserve evidence:** `aiapp evidence --since … --app APP --out incident-[id]`; with content capture on, `aiapp capture APP --invocation ID`.
3. **Open an incident record** in [system], and name an incident lead.

## Who is told, and when

| Who | When | What | By whom |
|---|---|---|---|
| The AI system owner and the AIMS owner | At once | What happened, what was contained | Whoever finds it |
| [Top management] | Within [24 hours] for high or severe harm | Impact, people affected, actions | Incident lead |
| People affected | Within [7 days], or as the law requires | What happened, what it means for them, what we did, whom to contact | [Role] |
| The person who reported a concern | When it is resolved | What was found and done (the resolution note) | System owner |
| Regulators | As the law requires [e.g. data protection authority within 72 hours for personal data breaches] | As required | [Legal / DPO] |
| Customers and partners | As our contracts require | As agreed | [Account owner] |
| Our suppliers (model providers, AI App Server) | When their product may be involved | The facts they need | [Role] |

## Afterwards

- Resolve the concerns involved with a note (`aiapp concerns resolve APP ID --note …`).
- Find the cause, correct it, and check similar systems (ISO/IEC 42001 clause 10.2).
- Reassess the system's impact if the incident showed a harm the assessment missed.
- Report the incident and its actions to the management review.
