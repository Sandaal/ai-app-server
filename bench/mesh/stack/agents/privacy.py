"""Privacy (the comparison build of apps/prime-health/privacy)."""

from meshlib import App, ApprovalPending

app = App("privacy")
api = app.api


@app.skill
async def request_records(member_id: str, to: str, requester: str = "", relationship: str = "") -> dict:
    member = await app.call("prime-core", "get_member", member_id=member_id)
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
        await app.call("prime-core", "release_records", member_id=member_id, to=to, basis=basis)
        return {"status": "released", "checks": checks}
    except ApprovalPending as e:
        return {"status": "waiting_for_privacy_officer", "call_id": e.call_id, "checks": checks,
                "note": "No records leave Prime Health until the privacy officer approves."}
