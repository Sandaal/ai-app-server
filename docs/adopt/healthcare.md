# Healthcare

Healthcare is where AI spending is large and control isn't optional. Patient data, coverage decisions and supply safety all need rules that hold even when an agent is fooled. Prime Health was built for this: it's a fictional medical-supply company and health plan run by nine agents.

## What Prime Health already shows

| Your workflow | In Prime Health | The control that matters |
|---|---|---|
| Prior authorization | The model reads the doctor's order into facts; the plan's rules decide; outside the criteria, a **nurse reviewer** decides | The model never decides coverage alone: **authority limits** run on the facts, and a role-checked person handles the rest |
| Durable medical equipment orders | A covered CPAP order through four agents in seconds | Each step is a checked call between agents, and every call is audited |
| Release of patient records | A request for a member's records goes to the **Privacy** agent; every release waits for the **privacy officer** | Only Privacy may call the release skill; no other agent can, whatever it's told |
| Recalls | A lot traced to every recipient, stock held, notices written, replacements covered | The regulator report always waits for the quality lead |
| Patient-facing chat | The chat reads only the signed-in member's own record | Identity comes from the sign-in or the member's own key, never from the request |
| Untrusted documents | A doctor's order hiding a new shipping address | Outside content marks the work as **untrusted**; sensitive skills wait for a person |

## A first pilot: prior authorization for equipment

Prior authorization crosses intake, clinical review and fulfillment, and it follows written criteria. Most requests are routine, and a few need a clinician.

**Agents:**
- **intake:** receives requests and documents;
- **prior-auth:** reads the documents with the model and applies the coverage rules;
- **fulfillment:** ships once a request is approved;
- **core:** your eligibility, plan and order systems, as skills.

**Authority rules, sketched:**

```yaml
mesh:
  skills:
    - name: record_authorization
      callers: [prior-auth]
      limit: "criteria_met == true"       # outside the criteria, a nurse reviewer decides
      approvers: [nurse-reviewer]
    - name: deny_authorization
      callers: [prior-auth]
      limit: "false"                      # every denial is decided by a clinician
      approvers: [medical-director]
    - name: release_records
      callers: [privacy]
      limit: "false"                      # every release waits for the privacy officer
      approvers: [privacy-officer]
```

**Measure:**
- hours from request to decision;
- the share approved within the criteria without a person;
- how long cases wait for a reviewer;
- untrusted-document events sent to a person.

## What to check with your own experts

- **Compliance:** AI App Server encrypts data at rest, signs people in with your identity provider, and keeps an audit log you can send to your SIEM. HIPAA, or your local equivalent, is a property of your whole deployment and processes. Your compliance team decides; Prime Health hasn't been through such a review.
- **Clinical decisions:** keep adverse decisions, such as denials, with clinicians, as in the rules above. The model extracts facts; the rules and the people decide.
- **Where models run:** choose a model provider and region your agreements cover, or run local models on your own servers.

Next: the [adoption playbook](index.md), and [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) to run and deploy the showcase.

<sub>The agent mesh is a preview, new in v4.0.0. Prime Health is a fictional company and gives no medical advice.</sub>
