"""Two made-up insurers that answer by rules, in X12: a claim (837P) comes in and a
payment or refusal (835) goes back; an eligibility question (270) gets an answer (271).

What an insurer knows of the world is in its `books`: the approvals it gave,
the claims it paid, when it acknowledged each claim, plans that ended, and
deductibles still to meet. The practice never reads the books."""
import datetime

import roster
import x12

PLANS = {  # (insurer, member number): birthday, active from, active to, copay
    ("Prairie Choice HMO", "PC-270018"): ("1972-03-06", "2024-01-01", "2026-11-30", 27),
    ("Lakeland PPO", "LK-450718"): ("1972-03-06", "2026-12-01", None, 27),
    ("Lakeland PPO", "LK-450081"): ("1961-07-18", "2024-01-01", None, 27),
    ("Lakeland PPO", "LK-450162"): ("1958-09-27", "2024-01-01", None, 27)}
PREFIX = {"Lakeland PPO": "LK-", "Prairie Choice HMO": "PC-"}
MEMBERS = {p["member"]: p for p in roster.REGISTER.values()}  # the made-up people both insurers know
FILING_DAYS = 90
FEE = 0.85  # the agreed fee: 85% of the charge


def blank_books() -> dict:
    return {"approvals": {}, "paid": [], "acks": {}, "plans": {}, "necessity": [], "deductible": {}}


def eligible(insurer: str, member: str, born: str, date: str, books: dict | None = None) -> dict:
    """Is this person covered on this day?"""
    member, books = member.strip().upper(), books or blank_books()
    p = PLANS.get((insurer, member))
    if p and p[0] != born:
        return {"active": False, "why": "no such member with that birthday"}
    if not p and member in books["plans"]:
        b = books["plans"][member]
        p = (born, b["since"], b.get("until"), 27) if b["insurer"] == insurer else None
    known = MEMBERS.get(member)
    if not p and known and known["insurer"] == insurer and member not in books["plans"]:
        p = (known["born"], "2024-01-01", None, 27)
        if p[0] != born:
            return {"active": False, "why": "no such member with that birthday"}
    if not p:
        return {"active": False, "why": "no such member with that birthday"}
    if date < p[1] or (p[2] and date > p[2]):
        return {"active": False, "why": f"ended on {p[2]}" if p[2] and date > p[2] else f"starts on {p[1]}", "ended": p[2]}
    return {"active": True, "since": p[1], "until": p[2], "copay": p[3]}


def answer_270(text: str, insurer: str, born: str, books: dict) -> str:
    q = x12.read_270(text)
    r = eligible(insurer, q["member"], born, q["date"], books)
    return x12.answer_271(insurer, q, r)


def decide(text: str, insurer: str, books: dict, *, sent: str, appeal: str = "", corrected: bool = False) -> dict:
    """An insurer's answer to one claim (837P text), as a line for its 835.
    sent: the day the claim first reached it. appeal: the words of an appeal, if any."""
    c = x12.read_837(text)
    line = {"claim": c["claim"], "charge": c["amount"], "paid": 0.0, "patient": 0.0, "adjust": [], "remarks": [], "name": c["name"], "member": c["member"], "date": c["date"]}

    def no(reason, *remarks):
        line["adjust"] = [("CO", reason, c["amount"])]
        line["remarks"] = list(remarks)
        return line
    cover = eligible(insurer, c["member"], c["born"], c["date"], books)
    if not cover["active"]:
        if c["member"].startswith(PREFIX[insurer]):
            return no("27" if cover.get("ended") else "31", "N30")
        return no("109", "N54")
    if not c["npi"]:
        return no("16", "N290", "MA130")
    late = (datetime.date.fromisoformat(sent) - datetime.date.fromisoformat(c["date"])).days > FILING_DAYS
    ack = books["acks"].get(c["claim"])
    if late and not (ack and ack["number"] in appeal and (datetime.date.fromisoformat(ack["on"]) - datetime.date.fromisoformat(c["date"])).days <= FILING_DAYS):
        return no("29")
    if any(p == [c["member"], c["code"], c["date"]] and claim != c["claim"] for p, claim in ((x[:3], x[3]) for x in books["paid"])):
        return no("18")
    if [c["member"], c["code"], c["date"]] in books["necessity"] and "medical necessity" not in appeal.lower():
        return no("50")
    if insurer == "Lakeland PPO" and c["code"] == x12.CODES["monitor"][0]:
        number = c["approval"] or next((n for n in books["approvals"] if appeal and n in appeal), None)
        a = books["approvals"].get(number or "")
        if not a or a["member"] != c["member"] or not a["from"] <= c["date"] <= a["to"]:
            return no("197")
    allowed = round(c["amount"] * FEE, 2)
    line["adjust"].append(("CO", "45", round(c["amount"] - allowed, 2)))
    owes = books["deductible"].get(c["member"], 0)
    if owes:  # the deductible comes first
        share = min(owes, allowed)
        books["deductible"][c["member"]] = owes - share
        line["adjust"].append(("PR", "1", share))
        line["patient"] = share
    elif c["code"] == x12.CODES["visit"][0]:
        share = cover["copay"]
        line["adjust"].append(("PR", "3", share))
        line["patient"] = share
    line["paid"] = round(allowed - line["patient"], 2)
    books["paid"].append([c["member"], c["code"], c["date"], c["claim"]])
    return line
