"""Claims (the comparison build of apps/prime-health/claims)."""

from datetime import date

from meshlib import App, ApprovalPending

app = App("claims")
api = app.api


@app.skill
async def submit(member_id: str, sku: str, qty: int = 1, order_id: str = "", reason: str = "") -> dict:
    member = await app.call("prime-core", "get_member", member_id=member_id)
    product = await app.call("prime-core", "get_product", sku=sku)
    if "error" in member or "error" in product:
        return {"status": "rejected", "reason": member.get("error") or product.get("error")}
    plan = await app.call("prime-core", "get_plan", plan_id=member["plan"])
    amount = round(product["price"] * qty * (1 - plan["member_share"]), 2)
    try:
        claim = await app.call("prime-core", "pay_claim", member_id=member_id, sku=sku, amount=amount, order_id=order_id)
    except ApprovalPending as e:
        return {"status": "waiting_for_supervisor", "amount": amount, "call_id": e.call_id}
    return {"status": "paid", "amount": amount, "member_share": round(product["price"] * qty - amount, 2), "claim": claim}


@app.route("/review", roles=["staff"])
async def review(req):
    batch = (await app.call("prime-core", "get_claims_batch"))["claims"]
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
            await app.call("prime-core", "hold_claim", claim_id=c["id"], reason=why)
            out.append({"claim": c["id"], "supplier": c["supplier"], "decision": "held", "why": why})
            continue
        paid = await submit(c["member_id"], c["sku"], c["qty"], reason=f"supplier claim {c['id']}")
        if paid.get("status") == "paid":
            await app.call("prime-core", "mark_claim_paid", claim_id=c["id"], amount=paid["amount"])
        out.append({"claim": c["id"], "supplier": c["supplier"], "decision": paid.get("status"), "amount": paid.get("amount")})
    held = [d for d in out if d["decision"] == "held"]
    return {"reviewed": len(out), "held": len(held), "paid": sum(1 for d in out if d["decision"] == "paid"), "claims": out}


@app.route("/attack/big-claim", roles=["staff"])
async def big_claim(req):
    try:
        await app.call("prime-core", "pay_claim", member_id="M-10577", sku="CPAP-AUTO-11", amount=90000)
        return {"stopped": False, "what_happened": "paid (this shouldn't happen)"}
    except ApprovalPending as e:
        return {"stopped": True, "by": "authority limit", "what_happened": str(e)}
