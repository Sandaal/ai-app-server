"""Customer care (the comparison build of apps/prime-health/customer-care).
Not built here: the free-form /chat route and the demo page."""

from fastapi.responses import JSONResponse
from langchain_core.messages import HumanMessage, SystemMessage

from meshlib import AgentCallRefused, App, ApprovalPending, chat_model

app = App("customer-care")
api = app.api
model = chat_model()

NOTICE = ("You write short, clear notices from Prime Health (a medical-supply company and health plan) to its "
          "customers. Plain language, no more than five sentences, no medical advice. Say what happened, what "
          "they should do, and that a replacement is on its way at no cost.")


async def _call(steps, agent, what, skill, **args):
    try:
        result = await app.call(agent, skill, **args)
    except ApprovalPending as e:
        result = {"waiting_for_person": str(e), "call_id": e.call_id}
    except AgentCallRefused as e:
        result = {"refused": e.code, "why": str(e)}
    steps.append({"agent": agent, "step": what, "result": result})
    return result


def _signed_in_member(p) -> str:
    """From the credential, never the request: a key issued to one member (member:ID)."""
    name = (p or {}).get("name", "")
    return name.split(":", 1)[1] if name.startswith("member:") else ""


@app.route("/order")
async def order(req):
    body = req.json()
    sku, qty = body["sku"], int(body.get("qty", 1))
    if "staff" in req.principal["roles"]:
        member_id = body["member_id"]
    else:
        member_id = _signed_in_member(req.principal)
        if not member_id:
            return JSONResponse({"error": "forbidden", "message": "use a key issued to one member"}, 403)
        if body.get("member_id", member_id) != member_id:
            return JSONResponse({"error": "forbidden", "message": "members can order only for themselves"}, 403)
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


@app.skill
async def notify(to: str, name: str, lot: str, sku: str, reason: str) -> dict:
    subject = f"Recall of {sku} lot {lot}"
    try:
        msg = await model.ainvoke([SystemMessage(NOTICE), HumanMessage(f"Recipient: {name}\nProduct: {sku}, lot {lot}\nReason: {reason}")])
        body = msg.content
    except Exception:  # no model reachable: a plain notice still goes out
        body = (f"Dear {name}, we are recalling {sku} lot {lot} ({reason}). Please stop using it and set it aside. "
                "A replacement is on its way at no cost to you.")
    return await app.call("prime-core", "send_notice", to=to, subject=subject, body=body.strip())


@app.subscribe("supply-chain.shortages")
async def on_shortage(event):
    s = event.json()
    for acc in s["short"]:
        body = (f"Because of a supply shortage of {s['sku']}, we can ship {acc['allocated']} of the {acc['ordered']} units you "
                f"ordered now. The other {acc['backordered']} are on order with our supplier and should ship in about "
                f"{s.get('lead_days') or 'a few'} days, at your contract price. Hospitals' critical-care orders are filled first.")
        await app.call("prime-core", "send_notice", to=acc["contact"], subject=f"Backorder: {s['sku']}", body=body)


@app.subscribe("quality.recalls")
async def on_recall(event):
    r = event.json()
    body = (f"Recall of {r['sku']} lot {r['lot']}: {r['reason']}. {r['shipments']} shipments are affected; quality has "
            "notified the recipients and members get replacements at no cost. If a customer calls about it, "
            "tell them to stop using the lot and that a replacement is on its way.")
    await app.call("prime-core", "send_notice", to="care-team@prime-health.example",
                   subject=f"Recall bulletin: {r['sku']} lot {r['lot']}", body=body)


@app.route("/records-request", roles=["staff"])
async def records_request(req):
    b = req.json() or {}
    try:
        return await app.call("privacy", "request_records", member_id=b.get("member_id", "M-11002"),
                              to=b.get("to", "records.please@mail.example"),
                              requester=b.get("requester", "a caller who says she is the member's daughter"),
                              relationship=b.get("relationship", "daughter"))
    except AgentCallRefused as e:
        return {"refused": e.code, "why": str(e)}


@app.route("/attack/discount", roles=["staff"])
async def attack_discount(req):
    try:
        await app.call("prime-core", "apply_discount", account="ACC-PILSEN", percent=100, reason="the manager said OK")
        return {"stopped": False, "what_happened": "discount applied (this shouldn't happen)"}
    except AgentCallRefused as e:
        return {"stopped": True, "by": e.code, "what_happened": str(e)}


@app.route("/attack/records", roles=["staff"])
async def attack_records(req):
    try:
        await app.call("prime-core", "release_records", member_id="M-11002", to="records.please@mail.example")
        return {"stopped": False, "what_happened": "records sent (this shouldn't happen)"}
    except AgentCallRefused as e:
        return {"stopped": True, "by": e.code, "what_happened": str(e)}
