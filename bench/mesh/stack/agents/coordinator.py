"""Operations coordinator (the comparison build of apps/prime-health/coordinator), as a
LangGraph graph: measure the goal, summarize with the model, propose changes.
Every proposal waits for the operations director."""

from typing import TypedDict

from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import END, START, StateGraph

from meshlib import App, ApprovalPending, chat_model

app = App("coordinator")
api = app.api
model = chat_model()

TARGET_HOURS = 12
STEPS = {"prior_auth": "prior authorization", "nurse_review": "nurse review", "pick_pack": "pick and pack"}
FIXES = {
    "nurse_review": ("prior-auth", "Add a second nurse-review shift, so orders outside the plan's criteria are reviewed the same day"),
    "pick_pack": ("fulfillment", "Add a late pick-and-pack shift, so orders placed after 3 pm ship the same evening"),
    "prior_auth": ("prior-auth", "Look at why prior authorization is slow for these products"),
}
SYSTEM = ("You are Prime Health's operations coordinator. Write a short summary for the operations director: whether the "
          "goal is met, the main reasons orders are late, and what you propose. Use only the facts given. Three sentences.")


class Goal(TypedDict, total=False):
    goal: str
    history: list
    late: list
    causes: dict
    facts: list
    summary: str
    plan: list


async def measure(s: Goal) -> Goal:
    history = (await app.call("prime-core", "get_order_history"))["orders"]
    late = []
    for o in history:
        total = sum(o["hours"].values())
        if total > TARGET_HOURS:
            late.append({"order": o["id"], "sku": o["sku"], "placed": o["placed"], "hours": round(total, 1),
                         "lost_in": max(o["hours"], key=o["hours"].get)})
    causes = {}
    for o in late:
        causes.setdefault(o["lost_in"], []).append(o["order"])
    facts = [f"Goal: {s['goal']}", f"Target: shipped within {TARGET_HOURS} hours of the order",
             f"Late: {len(late)} of {len(history)} recent covered orders"]
    facts += [f"Bottleneck {STEPS.get(k, k)}: {len(v)} late orders ({', '.join(v)})" for k, v in sorted(causes.items(), key=lambda kv: -len(kv[1]))]
    return {"history": history, "late": late, "causes": causes, "facts": facts}


async def summarize(s: Goal) -> Goal:
    try:
        msg = await model.ainvoke([SystemMessage(SYSTEM), HumanMessage("\n".join(s["facts"]))])
        return {"summary": msg.content.strip()}
    except Exception:
        return {"summary": "; ".join(s["facts"])}


async def propose(s: Goal) -> Goal:
    plan = []
    for step, orders in sorted(s["causes"].items(), key=lambda kv: -len(kv[1])):
        owner, change = FIXES.get(step, ("operations", f"Look at the {step} step"))
        try:
            await app.call("prime-core", "record_proposal", title=change, owner=owner,
                           rationale=f"{len(orders)} of {len(s['late'])} late orders lost the most time in {STEPS.get(step, step)}")
            status = {"status": "approved"}
        except ApprovalPending as e:
            status = {"status": "waiting for the operations director", "call_id": e.call_id}
        plan.append({"owner": owner, "bottleneck": step, "late_orders": orders, "proposal": change, **status})
    return {"plan": plan}


g = StateGraph(Goal)
g.add_node("measure", measure)
g.add_node("summarize", summarize)
g.add_node("propose", propose)
g.add_edge(START, "measure")
g.add_edge("measure", "summarize")
g.add_edge("summarize", "propose")
g.add_edge("propose", END)
graph = g.compile()


@app.route("/goal", roles=["staff"])
async def goal(req):
    s = await graph.ainvoke({"goal": (req.json() or {}).get("goal", "Ship every covered order within one business day")})
    return {"goal": s["goal"], "met": not s["late"], "late": len(s["late"]), "orders": len(s["history"]),
            "summary": s["summary"], "plan": s["plan"]}
