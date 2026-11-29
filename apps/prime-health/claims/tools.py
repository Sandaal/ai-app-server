"""Claims: the plan pays its share of a member's supplies."""

from aiapp import app, ApprovalPending


@app.tool
async def submit(member_id: str, sku: str, qty: int = 1, order_id: str = "", reason: str = "") -> dict:
    """Price a member's supply claim by their plan and pay the plan's share."""
    member = await app.agents.call("prime-core", "get_member", member_id=member_id)
    product = await app.agents.call("prime-core", "get_product", sku=sku)
    if "error" in member or "error" in product:
        return {"status": "rejected", "reason": member.get("error") or product.get("error")}
    plan = await app.agents.call("prime-core", "get_plan", plan_id=member["plan"])
    amount = round(product["price"] * qty * (1 - plan["member_share"]), 2)
    try:
        claim = await app.agents.call("prime-core", "pay_claim", member_id=member_id, sku=sku, amount=amount, order_id=order_id)
    except ApprovalPending as e:
        return {"status": "waiting_for_supervisor", "amount": amount, "call_id": e.call_id}
    return {"status": "paid", "amount": amount, "member_share": round(product["price"] * qty - amount, 2), "claim": claim}
