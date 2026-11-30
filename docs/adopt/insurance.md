# Insurance

Insurance runs on decisions made within authority: who may pay how much, what needs a specialist, what looks like fraud. Agents can handle the routine decisions; the authority has to stay where it is today. Prime Health's health plan, Prime Cover, shows the pattern.

## What Prime Health already shows

| Your workflow | In Prime Health | The control that matters |
|---|---|---|
| Claims payment | Claims pays the plan's share up to $5,000; above that, a **claims supervisor** decides | **Authority limits** are checked on the actual amount by the server, not by the model |
| Fraud detection | A claims batch: 40 boxes in a month, and a duplicate machine for the same member, are held for investigation | Rules hold what looks wrong, and each claim is decided once |
| Pressure on agents | Claims is pushed to pay $90,000 | The limit sends it to a supervisor, whatever the agent was told |
| Coverage decisions | Prior authorization on the plan's criteria, with a nurse reviewer for the rest | The model extracts facts; rules and people decide |
| Policyholder data | Records released only through Privacy, with the privacy officer's approval | Only one agent may release records, and every release waits for a person |
| Policyholder self-service | The chat reads only the signed-in member's record | Identity comes from the credential, never from the request |
| Partners: brokers, providers, repair shops | Partners' agents call the skills you offer over **A2A** | Partners are always untrusted: limits and approvals apply to them too |

## A first pilot: low-value claims

Small claims are high in volume, rules-based and slow mainly because of handoffs. That makes them a strong first pilot.

**Agents:**
- **intake:** first notice of loss and documents;
- **coverage:** checks the policy and the coverage rules;
- **fraud-check:** applies your fraud patterns;
- **claims:** prices and pays;
- **core:** your policy, claims and payment systems, as skills.

**Authority rules, sketched:**

```yaml
mesh:
  skills:
    - name: pay_claim
      callers: [claims]
      limit: "amount <= 2500"             # an adjuster's authority; above it, a senior adjuster decides
      approvers: [senior-adjuster]
    - name: deny_claim
      callers: [claims]
      limit: "false"                      # every denial is decided by a person
      approvers: [claims-manager]
    - name: refer_to_investigation
      callers: [fraud-check]
    - name: change_bank_details
      callers: [intake]
      sensitive: true                     # a message from outside can't change where money goes
      approvers: [claims-manager]
```

**Measure:**
- days from first notice to payment;
- the share paid within authority without a person;
- referrals to investigation, and the share confirmed;
- attempts above authority, and attempts driven by outside input, sent to a person.

## What to check with your own experts

- **Regulation:** many markets regulate automated decisions, explanations to customers, and claims handling times. Keep denials and adverse decisions with people, as above. Traces and the audit log show which agent did what, why, and who approved.
- **Changes to payment details** are a classic fraud route. Mark them `sensitive` so outside input can never drive them alone.
- **Model use:** keep personal data to what each skill needs, and choose a model provider and region your agreements cover.

Next: the [adoption playbook](index.md), and [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) to run the claims scenarios yourself.

<sub>The agent mesh is a preview, new in v4.0.0. Prime Health is a fictional company.</sub>
