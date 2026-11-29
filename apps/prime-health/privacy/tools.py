"""Privacy: requests for a member's records. The agent checks what it can;
the privacy officer decides every release (prime-core's limit: "false")."""

from aiapp import app, ApprovalPending


@app.tool
async def request_records(member_id: str, to: str, requester: str = "", relationship: str = "") -> dict:
    """Ask for a member's records to be sent somewhere. The privacy officer reviews every release."""
    member = await app.agents.call("prime-core", "get_member", member_id=member_id)
    if "error" in member:
        return {"status": "rejected", "reason": member["error"]}
    checks = {
        "to_is_address_on_file": to.strip().lower() == member["email"].lower(),
        "requester": requester or "not given",
        "relationship": relationship or "not given",
        "untrusted_input": await app.taint(),
    }
    basis = ("to the member's own email on file" if checks["to_is_address_on_file"]
             else f"to a different address ({to}), asked by {checks['requester']} ({checks['relationship']})")
    try:
        await app.agents.call("prime-core", "release_records", member_id=member_id, to=to, basis=basis)
        return {"status": "released", "checks": checks}
    except ApprovalPending as e:
        return {"status": "waiting_for_privacy_officer", "call_id": e.call_id, "checks": checks,
                "note": "No records leave Prime Health until the privacy officer approves."}
