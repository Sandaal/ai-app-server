"""A recall, end to end. Each step is another agent's skill; the server checks
every call, and the regulator report waits for the quality lead."""

from aiapp import app, AgentCallRefused, AgentSkillError, ApprovalPending


async def recall(req):
    body = req.json()
    lot, reason = body["lot"], body.get("reason", "manufacturer recall")
    steps = []

    def step(agent, what, result):
        steps.append({"agent": agent, "step": what, "result": result})

    async def attempt(agent, what, skill_agent, skill, **args):
        try:
            result = await app.agents.call(skill_agent, skill, **args)
        except ApprovalPending as e:
            result = {"waiting_for_person": str(e), "call_id": e.call_id}
        except AgentCallRefused as e:
            result = {"refused": e.code, "why": str(e)}
        except AgentSkillError as e:
            result = {"error": str(e)}
        step(agent, what, result)
        return result

    trace = await attempt("prime-core", f"trace lot {lot}", "prime-core", "trace_lot", lot=lot)
    shipments = trace.get("shipments", [])
    await attempt("fulfillment", f"hold lot {lot}", "fulfillment", "hold_lot", lot=lot, reason=reason)
    for s in shipments:
        await attempt("customer-care", f"notify {s['name']}", "customer-care", "notify",
                      to=s["contact"], name=s["name"], lot=lot, sku=s["sku"], reason=reason)
        if s["kind"] == "member":
            await attempt("claims", f"cover a replacement for {s['name']}", "claims", "submit",
                          member_id=s["to"], sku=s["sku"], qty=s["qty"], reason=f"replacement for recalled lot {lot}")
    summary = (f"Recall of lot {lot} ({reason}): {len(shipments)} shipments traced, "
               f"{sum(s['qty'] for s in shipments)} units, {sum(1 for s in shipments if s['kind'] == 'member')} members.")
    await attempt("prime-core", "file the regulator report", "prime-core", "file_regulatory_report", lot=lot, summary=summary)
    # Announce it on the mesh: the departments that subscribe react on their own.
    sku = shipments[0]["sku"] if shipments else ""
    try:
        await app.agents.publish("recalls", {"lot": lot, "sku": sku, "reason": reason, "shipments": len(shipments),
                                             "summary": summary}, key=lot)
        step("quality", "announce the recall on quality.recalls", {"published": True})
    except AgentCallRefused as e:
        step("quality", "announce the recall on quality.recalls", {"refused": e.code, "why": str(e)})
    return {"lot": lot, "summary": summary, "steps": steps}
