# Adopt it in your business

A practical path from "interesting" to agents doing real work in one department, with people deciding the exceptions. It's written for the people who run a pilot: a business owner for the workflow, a platform engineer, and someone from security.

!!! note "Preview"
    The agent mesh is new in v4.0.0 and a preview: tested end to end and benchmarked, and still growing. Read [its limits](../build/mesh.md#limits-of-the-preview) before you plan production use.

## First, see it work (a day)

| Step | Time | What you'll know afterwards |
|---|---|---|
| Watch the [executive briefing](../executive.md) | 9 min | What an organization of agents looks like, and how the server keeps it under control |
| Run [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health#run-it) on a laptop, with its scripted model | 30 min | Nine agents, five scenarios and the attacks, with no API key |
| [Deploy Prime Health to your Azure](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health#deploy-to-azure) with `azd up` | 30 min | The same sample in your subscription, with Azure OpenAI and Key Vault |
| Rerun the [benchmark](../build/mesh-benchmark.md) | 15 min | Whether our numbers hold on your machine |

If your industry is [e-commerce](ecommerce.md), [healthcare](healthcare.md) or [insurance](insurance.md), read its page next: it maps Prime Health's scenarios onto workflows you already run.

## Days 0 to 30: one workflow, written down

**Pick one workflow.** Good first candidates:
- **Cross teams:** two or three teams hand work to each other today, such as an order passing through approval, fulfillment and billing.
- **Rules already exist:** they're written somewhere, in policies, playbooks or limits.
- **Volume:** enough that cycle time and effort matter.
- **Measurable:** you can measure today's cycle time and how often a person has to step in.
- **Contained harm:** a mistake is recoverable. Keep the highest-stakes decisions for later.

**Model it as agents.**
- **Systems of record:** your order system, claims system or CRM becomes an agent of its own. Each action there is a **skill**, as in Prime Health's `prime-core`, and in a pilot it calls your existing APIs.
- **Departments:** each team becomes an agent with a purpose, the skills it offers, and the skills it may call.
- **Two-sided permissions:** a call happens only when the caller lists the skill in `can_call` and the skill lists the caller in `callers`.

**Write authority down,** as you would for a new manager:

```yaml
mesh:
  skills:
    - name: issue_refund
      callers: [customer-care]
      limit: "amount <= 200"            # above this, a person decides
      approvers: [refunds-lead]
    - name: ship_to_other_address
      callers: [fulfillment]
      sensitive: true                   # outside input can't drive it alone
      approvers: [fulfillment-lead]
```

**Start strict, then relax.** In the first weeks, give every skill that acts a limit of `"false"`: every action then waits for a person, who sees what the agent would do and why. As people agree with the agents' decisions, raise each limit to the authority you'd give a capable employee.

**Test before anyone relies on it.** `aiapp test` runs an app's tests with scripted models, so tests are fast, free and repeatable. Prime Health's `scripts/e2e-prime.sh` shows how to test scenarios and attacks across agents. Write one test per rule that matters, for example "a refund over the limit waits for the refunds lead".

## Days 30 to 60: live, with people on the exceptions

- **Go live on real work,** with the limits you trust. People decide in the approvals inbox: `aiapp agents calls --state waiting`, or mission control in Admin.
- **Set budgets before you invite people:** one for the app, and one for [each person or team](../operate/usage.md#budgets-for-people-and-teams).
- **Check quality after each change:** run the app's [evaluations](../build/testing.md#evaluations-aiapp-eval) from Admin.
- **Give each decision to a named role.** A claims supervisor can't approve a nurse's decision: the server checks the approver's role.
- **Measure:**

| Measure | Where |
|---|---|
| Cycle time, start to finish | your system of record; the request's trace (`aiapp trace ID`) |
| Share of work that needed a person | the approvals inbox and the audit log (`aiapp audit --type mesh_call`) |
| Refusals: what the agents tried and weren't allowed to do | the audit log, and mission control's graph |
| Model use and cost | [Usage and cost](../operate/usage.md) in Admin, or `aiapp usage`, by app, person, team or model |
| Attacks you ran on purpose, and what stopped them | your tests |

- **Practice the kill switch** before you need it: `aiapp agents freeze AGENT --reason ...`, then `unfreeze`. Work pauses and resumes; nothing is lost.

## Days 60 to 90: grow under the same rules

- **Add the next department.** It joins the same mesh and the same rules: new agents can only call what both sides allow.
- **Use events for news that several teams act on,** such as a recall or a shortage. The owning agent publishes; the agents it lists subscribe.
- **Connect partners over [A2A](../build/mesh.md#agents-outside-the-server-a2a).** Partners' agents call the skills you offer, with their own keys. They're always treated as untrusted, so limits and approvals apply to them too.
- **Prepare for production:**
  - [sign-in](../operate/sign-in.md) for people, with Entra ID or another OIDC provider;
  - [secrets in your vault](../operate/secrets.md);
  - [backups](../operate/backups.md), [monitoring](../operate/monitoring.md) and the [security checklist](../operate/security.md).

## Who does what

| Role | In the pilot |
|---|---|
| **Business owner** | Chooses the workflow, writes the authority rules, owns the success measures |
| **Approvers** | People in named roles who decide the exceptions |
| **Platform engineer** | Deploys the server, builds the agents and their skills on your systems, writes the tests |
| **Security** | Reviews the platform once (sign-in, encryption, audit, untrusted input, the kill switch), then the rules of each agent |

## Governance checklist

- [ ] Every skill that acts lists its `callers`, and every agent lists what it may call.
- [ ] Every skill that moves money, changes records or sends data outside has a limit or `approvers`.
- [ ] Skills that outside input could misuse are `sensitive: true`.
- [ ] Each approval names a role, and each role has people on duty.
- [ ] People sign in with your identity provider; API keys are only for systems.
- [ ] There's a test for each rule that matters, and for each attack you worry about.
- [ ] Someone has practiced freezing and unfreezing an agent.
- [ ] The audit log goes to your SIEM ([audit export](../operate/audit.md)).
- [ ] Each agent is described (`ai_system:`), has an impact assessment, and takes concerns (`feedback:`); for ISO/IEC 42001, see the [coverage map](iso-42001.md) and the [AIMS starter kit](https://github.com/Sandaal/ai-app-server/tree/main/aims).

For your security team's questions, and the evidence behind each answer, see [Security and governance](security.md). For procurement and supplier reviews, see [Supplier assurance](supplier-assurance.md); for an AI management system, the [ISO/IEC 42001 coverage map](iso-42001.md).

## Questions

Ask in [Discussions](https://github.com/Sandaal/ai-app-server/discussions). To propose a pilot or become a design partner, [tell us your use case](https://github.com/Sandaal/ai-app-server/issues/new?template=use-case.yml): describe the workflow, not the data, because it's public. What's tested, and how, is on the [Project status](../status.md) page.
