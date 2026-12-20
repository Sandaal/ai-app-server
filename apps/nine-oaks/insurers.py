"""Two made-up insurers that answer by rules. Real ones answer in X12 messages; this
module is the one place that changes then."""

PLANS = {  # (insurer, member number): birthday, active from, active to, what they pay
    ("Prairie Choice HMO", "PC-270018"): ("1972-03-06", "2024-01-01", "2026-11-30", 27),
    ("Lakeland PPO", "LK-450718"): ("1972-03-06", "2026-12-01", None, 27),
    ("Lakeland PPO", "LK-450081"): ("1961-07-18", "2024-01-01", None, 27),
    ("Lakeland PPO", "LK-450162"): ("1958-09-27", "2024-01-01", None, 27)}


def eligible(insurer: str, member: str, born: str, date: str) -> dict:
    """Is this person covered on this day?"""
    p = PLANS.get((insurer, member.strip().upper()))
    if not p or p[0] != born:
        return {"active": False, "why": "no such member with that birthday"}
    if date < p[1] or (p[2] and date > p[2]):
        return {"active": False, "why": f"ended on {p[2]}" if p[2] and date > p[2] else f"starts on {p[1]}", "ended": p[2]}
    return {"active": True, "since": p[1], "copay": p[3]}


def decide(claim: dict) -> dict:
    """An insurer's answer to a claim, or to an appeal of one."""
    if claim["insurer"] == "Lakeland PPO" and claim["service"] == "monitor":
        if claim.get("appeal"):
            ok = bool(claim.get("approval")) and claim["approval"] in claim["appeal"]
            return {"paid": claim["amount"]} if ok else {"refused": "Authorization missing"}
        if claim.get("approval_place") != "reference":  # since this month they want it in another field
            return {"refused": "Authorization missing"}
    return {"paid": claim["amount"]}
