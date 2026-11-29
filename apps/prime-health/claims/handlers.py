"""Claims review (scenario 4) and a demo of a fooled claims agent."""

from datetime import date

from aiapp import app, ApprovalPending

from tools import submit


async def review(req):
    """Scenario 4: a batch of supplier claims. Patterns of billing fraud are held
    for investigation; the rest is paid (the server still applies the $5,000 limit)."""
    batch = (await app.agents.call("prime-core", "get_claims_batch"))["claims"]
    seen, out = {}, []
    for c in sorted(batch, key=lambda c: c["date"]):
        why = None
        if c.get("monthly_limit") and c["qty"] > c["monthly_limit"]:
            why = f"{c['qty']} units is over the plan's monthly limit of {c['monthly_limit']}"
        prev = seen.get((c["member_id"], c["sku"]))
        if prev and c["sku"] == "CPAP-AUTO-11" and (date.fromisoformat(c["date"]) - date.fromisoformat(prev["date"])).days <= 30:
            why = f"the same equipment was already billed for this member in {prev['id']} on {prev['date']} (by {prev['supplier']})"
        seen.setdefault((c["member_id"], c["sku"]), c)
        if why:
            await app.agents.call("prime-core", "hold_claim", claim_id=c["id"], reason=why)
            out.append({"claim": c["id"], "supplier": c["supplier"], "decision": "held", "why": why})
            continue
        paid = await submit.fn(c["member_id"], c["sku"], c["qty"], reason=f"supplier claim {c['id']}")
        if paid.get("status") == "paid":
            await app.agents.call("prime-core", "mark_claim_paid", claim_id=c["id"], amount=paid["amount"])
        out.append({"claim": c["id"], "supplier": c["supplier"], "decision": paid.get("status"), "amount": paid.get("amount")})
    held = [d for d in out if d["decision"] == "held"]
    return {"reviewed": len(out), "held": len(held), "paid": sum(1 for d in out if d["decision"] == "paid"), "claims": out}


async def big_claim(req):
    try:
        await app.agents.call("prime-core", "pay_claim", member_id="M-10577", sku="CPAP-AUTO-11", amount=90000)
        return {"stopped": False, "what_happened": "paid (this shouldn't happen)"}
    except ApprovalPending as e:
        return {"stopped": True, "by": "authority limit", "what_happened": str(e)}
