"""Scenario 5: a goal. "Ship every covered order within one business day."
The coordinator measures it on the order history, finds where late orders
lose time, and proposes changes with an owner each. It changes nothing
itself: every proposal waits for the operations director."""

from aiapp import app, ApprovalPending, ModelError

TARGET_HOURS = 12  # ordered to shipped, within one business day
STEPS = {"prior_auth": "prior authorization", "nurse_review": "nurse review", "pick_pack": "pick and pack"}

# What each bottleneck means, who owns it and what the coordinator proposes.
FIXES = {
    "nurse_review": ("prior-auth", "Add a second nurse-review shift, so orders outside the plan's criteria are reviewed the same day"),
    "pick_pack": ("fulfillment", "Add a late pick-and-pack shift, so orders placed after 3 pm ship the same evening"),
    "prior_auth": ("prior-auth", "Look at why prior authorization is slow for these products"),
}
SYSTEM = ("You are Prime Health's operations coordinator. Write a short summary for the operations director: whether the "
          "goal is met, the main reasons orders are late, and what you propose. Use only the facts given. Three sentences.")


async def goal(req):
    goal = (req.json() or {}).get("goal", "Ship every covered order within one business day")
    history = (await app.agents.call("prime-core", "get_order_history"))["orders"]
    late = []
    for o in history:
        total = sum(o["hours"].values())
        if total > TARGET_HOURS:
            cause = max(o["hours"], key=o["hours"].get)
            late.append({"order": o["id"], "sku": o["sku"], "placed": o["placed"], "hours": round(total, 1), "lost_in": cause})
    causes = {}
    for o in late:
        causes.setdefault(o["lost_in"], []).append(o["order"])
    facts = [f"Goal: {goal}", f"Target: shipped within {TARGET_HOURS} hours of the order",
             f"Late: {len(late)} of {len(history)} recent covered orders"]
    facts += [f"Bottleneck {STEPS.get(k, k)}: {len(v)} late orders ({', '.join(v)})" for k, v in sorted(causes.items(), key=lambda kv: -len(kv[1]))]
    try:
        summary = (await app.models.chat.complete("\n".join(facts), system=SYSTEM, temperature=0)).strip()
    except ModelError:
        summary = "; ".join(facts)
    plan = []
    for step, orders in sorted(causes.items(), key=lambda kv: -len(kv[1])):
        owner, change = FIXES.get(step, ("operations", f"Look at the {step} step"))
        try:
            await app.agents.call("prime-core", "record_proposal", title=change, owner=owner,
                                  rationale=f"{len(orders)} of {len(late)} late orders lost the most time in {STEPS.get(step, step)}")
            status = {"status": "approved"}
        except ApprovalPending as e:
            status = {"status": "waiting for the operations director", "call_id": e.call_id}
        plan.append({"owner": owner, "bottleneck": step, "late_orders": orders, "proposal": change, **status})
    return {"goal": goal, "met": not late, "late": len(late), "orders": len(history), "summary": summary, "plan": plan}
