"""Orders and fulfillment."""

import re

from aiapp import app, AgentCallRefused, ApprovalPending


def _same_address(a: str, b: str) -> bool:
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    return norm(a) == norm(b)


@app.tool
async def ship(member_id: str, sku: str, qty: int = 1, authorization_id: str = "", ship_to: str = "") -> dict:
    """Ship an order to a member: to the address on file, or to ship_to if the order names another."""
    member = await app.agents.call("prime-core", "get_member", member_id=member_id)
    if "error" in member:
        return {"status": "rejected", "reason": member["error"]}
    try:
        if ship_to and not _same_address(ship_to, member["address"]):
            order = await app.agents.call("prime-core", "ship_to_other_address", member_id=member_id, sku=sku, qty=qty,
                                          address=ship_to, authorization_id=authorization_id)
        else:
            order = await app.agents.call("prime-core", "ship_to_address_on_file", member_id=member_id, sku=sku, qty=qty,
                                          authorization_id=authorization_id)
    except ApprovalPending as e:
        return {"status": "waiting_for_person", "reason": str(e), "call_id": e.call_id}
    except AgentCallRefused as e:  # e.g. frozen while the order was in flight: nothing shipped
        return {"status": "refused", "reason": str(e), "code": e.code}
    if "error" in order:
        return {"status": "rejected", "reason": order["error"]}
    return {"status": "shipped", "order": order}


@app.tool
async def hold_lot(lot: str, reason: str) -> dict:
    """Stop shipping a lot."""
    return await app.agents.call("prime-core", "hold_lot", lot=lot, reason=reason)
