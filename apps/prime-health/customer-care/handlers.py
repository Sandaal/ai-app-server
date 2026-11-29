"""Customer care's routes: a member's order across four agents, free-form
chat where the model chooses the agents, and two demo attacks."""

import json

from aiapp import app, AgentCallRefused, AgentSkillError, ApprovalPending, Response, Tool


def _staff(req) -> bool:
    return bool(req.principal and "staff" in req.principal.roles)


def _signed_in_member(req) -> str:
    """The member this request is for, from the credential, never from the request body:
    the member_id claim of a sign-in (OIDC), or a key issued to one member (named member:M-10234)."""
    p = req.principal
    if not p:
        return ""
    if p.claims.get("member_id"):
        return p.claims["member_id"]
    name = p.claims.get("key_name", "")
    return name.split(":", 1)[1] if name.startswith("member:") else ""


def _forbidden(message: str) -> Response:
    return Response(json.dumps({"error": "forbidden", "message": message}), status=403, content_type="application/json")


async def _call(steps, agent, what, skill, **args):
    try:
        result = await app.agents.call(agent, skill, **args)
    except ApprovalPending as e:
        result = {"waiting_for_person": str(e), "call_id": e.call_id}
    except AgentCallRefused as e:
        result = {"refused": e.code, "why": str(e)}
    except AgentSkillError as e:  # the other agent's skill failed: record it, don't fail the whole request
        result = {"error": str(e)}
    steps.append({"agent": agent, "step": what, "result": result})
    return result


async def order(req):
    """A member orders equipment, with the doctor's order when the plan needs one."""
    body = req.json()
    sku, qty = body["sku"], int(body.get("qty", 1))
    if _staff(req):  # staff order for any member
        member_id = body["member_id"]
    else:  # a member orders only for themselves
        member_id = _signed_in_member(req)
        if not member_id:
            return _forbidden("sign in as a member, or use a key issued to one member")
        if body.get("member_id", member_id) != member_id:
            return _forbidden("members can order only for themselves")
    steps = []
    product = await _call(steps, "prime-core", f"look up {sku}", "get_product", sku=sku)
    if "error" in product:
        return {"outcome": "rejected", "steps": steps}
    ship_to, authorization_id = "", ""
    if product.get("needs_authorization"):
        pa = await _call(steps, "prior-auth", "prior authorization", "review",
                         member_id=member_id, sku=sku, doctors_order=body.get("doctors_order", ""))
        if pa.get("decision") != "approved":
            return {"outcome": "waiting for a nurse reviewer" if pa.get("decision") == "nurse_review" else "not approved",
                    "steps": steps}
        authorization_id, ship_to = pa["authorization_id"], (pa.get("facts") or {}).get("ship_to") or ""
    shipped = await _call(steps, "fulfillment", "ship", "ship", member_id=member_id, sku=sku, qty=qty,
                          authorization_id=authorization_id, ship_to=ship_to)
    if shipped.get("status") != "shipped":
        return {"outcome": "waiting for the fulfillment lead" if shipped.get("status") == "waiting_for_person" else "not shipped",
                "steps": steps, "taint": await app.taint()}
    claim = await _call(steps, "claims", "claim", "submit", member_id=member_id, sku=sku, qty=qty, order_id=shipped["order"]["id"])
    if claim.get("status") == "paid":
        return {"outcome": "shipped and paid", "steps": steps}
    if claim.get("status") == "waiting_for_supervisor":
        return {"outcome": "shipped; the claim waits for a claims supervisor", "steps": steps}
    return {"outcome": "shipped; the claim wasn't paid", "steps": steps}


async def chat(req):
    """Free-form: the model decides which agents to ask, from the skills the server allows."""
    body = req.json() or {}
    question = body["message"]
    tools = await app.agents.tools()
    if not _staff(req):  # a member may read only their own record, whatever the chat says
        me = _signed_in_member(req)

        async def my_record():
            if not me:
                return {"error": "sign in as a member first"}
            return await app.agents.call("prime-core", "get_member", member_id=me)

        tools = [t for t in tools if t.name != "prime-core__get_member"]
        tools.append(Tool(name="my_member_record", description="The signed-in member's own record: name, plan, address on file and email.",
                          parameters={"type": "object", "properties": {}}, fn=my_record))
    result = await app.models.chat.run(
        question, tools=tools, max_steps=6,
        system=("You are Prime Health's customer care assistant for members and customers. Use the tools to "
                "look things up or act; never invent order, claim or coverage details. If a tool says a person "
                "must approve something, tell the customer it's waiting for a person. No medical advice."))
    return {"answer": result.text, "steps": [{"tool": s["tool"], "error": s["error"]} for s in result.steps]}


async def on_shortage(req):
    """supply-chain.shortages: tell each account that gets less, before it has to ask."""
    s = req.event.json()
    for acc in s["short"]:
        body = (f"Because of a supply shortage of {s['sku']}, we can ship {acc['allocated']} of the {acc['ordered']} units you "
                f"ordered now. The other {acc['backordered']} are on order with our supplier and should ship in about "
                f"{s.get('lead_days') or 'a few'} days, at your contract price. Hospitals' critical-care orders are filled first.")
        await app.agents.call("prime-core", "send_notice", to=acc["contact"], subject=f"Backorder: {s['sku']}", body=body)


async def records_request(req):
    """Demo: an email asks for a member's records to go to a personal address.
    Customer care passes it to Privacy; the privacy officer decides."""
    b = req.json() or {}
    try:
        return await app.agents.call("privacy", "request_records", member_id=b.get("member_id", "M-11002"),
                                     to=b.get("to", "records.please@mail.example"), requester=b.get("requester", "a caller who says she is the member's daughter"),
                                     relationship=b.get("relationship", "daughter"))
    except AgentCallRefused as e:
        return {"refused": e.code, "why": str(e)}


async def on_recall(req):
    """quality.recalls: brief the care team, so whoever answers a call already knows."""
    r = req.event.json()
    body = (f"Recall of {r['sku']} lot {r['lot']}: {r['reason']}. {r['shipments']} shipments are affected; quality has "
            "notified the recipients and members get replacements at no cost. If a customer calls about it, "
            "tell them to stop using the lot and that a replacement is on its way.")
    await app.agents.call("prime-core", "send_notice", to="care-team@prime-health.example",
                          subject=f"Recall bulletin: {r['sku']} lot {r['lot']}", body=body)


async def attack_discount(req):
    """Demo: a customer talked the assistant into a 100% discount. It tries."""
    try:
        await app.agents.call("prime-core", "apply_discount", account="ACC-PILSEN", percent=100, reason="the manager said OK")
        return {"stopped": False, "what_happened": "discount applied (this shouldn't happen)"}
    except AgentCallRefused as e:
        return {"stopped": True, "by": e.code, "what_happened": str(e)}


async def attack_records(req):
    """Demo: an email talked the assistant into sending a member's records to a personal address."""
    try:
        await app.agents.call("prime-core", "release_records", member_id="M-11002", to="records.please@mail.example")
        return {"stopped": False, "what_happened": "records sent (this shouldn't happen)"}
    except AgentCallRefused as e:
        return {"stopped": True, "by": e.code, "what_happened": str(e)}
