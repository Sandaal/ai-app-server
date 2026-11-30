# E-commerce

Online retail runs on handoffs: order, payment, warehouse, carrier, returns, customer service, suppliers. Agents can take the routine handoffs. The risks are the ones a fooled agent creates: refunds, discounts, prices and shipping addresses.

Prime Health's supply side is an online store selling to hospitals, clinics and people at home. Its scenarios map directly onto e-commerce.

## What Prime Health already shows

| Your workflow | In Prime Health | The control that matters |
|---|---|---|
| Order to delivery | A member's order: look up the product, approve, ship to the address on file, bill | Each step is a skill with its own callers; nobody needs to touch a routine order |
| Address changes and reshipping | A doctor's order that hides a new shipping address | Outside input marks the work as **untrusted**, and shipping to a new address is **sensitive**: it waits for the fulfillment lead |
| Discounts and price changes | Customer care talked into a 100% discount; supply chain trying to raise prices in a shortage | The agents were **never given** pricing skills, so the server refuses (`not_granted`) |
| Inventory in a shortage | Saline split by contract priority, with a reorder within authority | Allocation is atomic: two allocations at once can't oversell; purchase orders above a limit wait for a director |
| Product recalls | A glove lot traced to every customer, stock held, notices sent | **Events** tell other departments; the regulator report waits for a person |
| Suppliers' and marketplaces' agents | A hospital's purchasing agent asks for availability over **A2A** | Outside agents get only the skills you offer, and are always untrusted |
| Returns and refund fraud | The claims review holds suspicious patterns | Rules hold what looks wrong, and a person decides |

## A first pilot: returns and refunds

Returns cross customer service, the warehouse and finance, and the rules are usually written down. It's a good place to start.

**Agents:**
- **customer-care:** takes return requests and answers customers;
- **returns:** checks eligibility against the policy and the order history;
- **warehouse:** confirms what arrived and its condition;
- **finance:** issues the refund;
- **commerce-core:** your order and payment systems, as skills.

**Authority rules, sketched:**

```yaml
mesh:
  skills:
    - name: issue_refund
      callers: [finance]
      limit: "amount <= 150"              # above this, the refunds lead decides
      approvers: [refunds-lead]
    - name: refund_without_return
      callers: [finance]
      limit: "false"                      # always a person
      approvers: [refunds-lead]
    - name: ship_to_other_address
      callers: [warehouse]
      sensitive: true                     # a customer's message can't redirect a package alone
      approvers: [fulfillment-lead]
    - name: change_price
      callers: [pricing]                  # customer-facing agents don't get this skill at all
```

**Measure:**
- days from return request to refund;
- the share of returns decided without a person;
- refunds refused or sent to a person, and why;
- refund fraud caught.

## What to check with your own experts

- **Payment data:** keep card data in your payment provider. Agents call skills such as "refund order 123"; they never see card numbers.
- **Customer-facing chat:** members and customers get only their own records. Prime Health's chat reads only the signed-in member's record, whatever the chat says. Use the same pattern.
- **Consumer protection and pricing rules** in your markets. Write them as limits and approvals, and test them.

Next: the [adoption playbook](index.md) for the 90-day path, and [Prime Health](https://github.com/Sandaal/ai-app-server/tree/main/apps/prime-health) to run the patterns yourself.

<sub>The agent mesh is a preview, new in v4.0.0. Prime Health is a fictional company.</sub>
