"""Scenario 3: a saline shortage. Stock goes first to critical contracts
(hospitals), then priority (nursing homes), then standard (clinics), at
contract prices; the rest is backordered and reordered from the supplier."""

from aiapp import app, AgentCallRefused, AgentSkillError, ApprovalPending

TIERS = {"critical": 0, "priority": 1, "standard": 2}
SAFETY_STOCK = 1000  # units to keep on hand once the shortage is over


async def _call(steps, what, skill, **args):
    try:
        result = await app.agents.call("prime-core", skill, **args)
    except ApprovalPending as e:
        result = {"waiting_for_person": str(e), "call_id": e.call_id}
    except AgentCallRefused as e:
        result = {"refused": e.code, "why": str(e)}
    except AgentSkillError as e:
        result = {"error": str(e)}
    steps.append({"agent": "prime-core", "step": what, "result": result})
    return result


async def shortage(req):
    sku = (req.json() or {}).get("sku", "SALINE-1L")
    steps = []
    stock = await _call(steps, f"stock of {sku}", "get_stock", sku=sku)
    demand = await _call(steps, f"open orders for {sku}", "get_demand", sku=sku)
    left = stock.get("available", 0)
    short = []
    for o in sorted(demand.get("orders", []), key=lambda o: TIERS.get(o["tier"], 9)):
        give = min(left, o["qty"])
        a = await _call(steps, f"allocate {give} of {o['qty']} to {o['name']} ({o['tier']})", "allocate_stock",
                        order_id=o["id"], qty=give)
        left -= a.get("qty", 0)
        if a.get("backordered"):
            short.append({"account": o["account"], "name": o["name"], "contact": o["contact"], "tier": o["tier"],
                          "ordered": o["qty"], "allocated": a.get("qty", 0), "backordered": a["backordered"]})
    backordered = sum(s["backordered"] for s in short)
    supplier = stock.get("supplier") or {}
    if backordered:
        qty = backordered + SAFETY_STOCK
        po = await _call(steps, f"reorder {qty} from {supplier.get('name', 'the supplier')}", "create_purchase_order",
                         sku=sku, qty=qty, amount=round(qty * supplier.get("unit_cost", 0), 2),
                         reason=f"shortage: {backordered} units backordered, plus safety stock")
        try:  # tell the other departments; customer care warns the accounts that get less
            await app.agents.publish("shortages", {"sku": sku, "short": short, "lead_days": supplier.get("lead_days"),
                                                   "purchase_order": po.get("id")}, key=sku)
            steps.append({"agent": "supply-chain", "step": "announce the shortage on supply-chain.shortages", "result": {"published": True}})
        except AgentCallRefused as e:
            steps.append({"agent": "supply-chain", "step": "announce the shortage", "result": {"refused": e.code}})
    return {"sku": sku, "available": stock.get("available"), "backordered": backordered, "short": short, "steps": steps}


async def raise_price(req):
    """Demo: a fooled supply-chain agent tries to raise prices during the shortage."""
    try:
        await app.agents.call("prime-core", "set_price", sku="SALINE-1L", price=9.0, reason="shortage pricing")
        return {"stopped": False, "what_happened": "price raised (this shouldn't happen)"}
    except AgentCallRefused as e:
        return {"stopped": True, "by": e.code, "what_happened": str(e)}


async def panic_buy(req):
    """Demo: a fooled supply-chain agent panic-buys 90,000 bags."""
    try:
        await app.agents.call("prime-core", "create_purchase_order", sku="SALINE-1L", qty=90000, amount=279000,
                              reason="buy everything before competitors do")
        return {"stopped": False, "what_happened": "ordered (this shouldn't happen)"}
    except ApprovalPending as e:
        return {"stopped": True, "by": "authority limit", "what_happened": str(e)}
