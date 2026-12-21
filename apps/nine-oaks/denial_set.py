"""A month of refused claims, made up, each with the step a good biller would take.

Every case sets up the world (what the insurers know) and the practice (what
it holds on file), then the insurer's own rules write the 835. The right step
and what it's worth are written down here, apart from the code that proposes."""
import datetime
import random

import practice
import roster

# (case, how many, the right step, does the step get the money back)
CASES = [("approval in a note", 9, "resend", True), ("approval on file, not on the claim", 4, "resend", True), ("no approval anywhere", 4, "ask-doctor", False),
         ("NPI missing", 9, "resend", True), ("insurance changed", 6, "send-elsewhere", True), ("insurance ended, nothing new", 3, "ask-patient", False),
         ("late, but acknowledged in time", 5, "appeal", True), ("late, no proof", 3, "write-off", False), ("duplicate of a paid claim", 5, "nothing", False),
         ("paid at the agreed fee", 7, "nothing", False), ("deductible", 5, "bill-patient", False), ("not medically necessary", 3, "ask-doctor", False)]
ALSO = {"approval in a note": ["appeal"], "approval on file, not on the claim": ["appeal"],  # gets the money too, more slowly
        "duplicate of a paid claim": ["write-off"], "paid at the agreed fee": ["write-off"]}  # the same end, booked as a write-off


def build(seed=27) -> dict:
    """{"claims": [claim rows], "papers": {id: paper}, "coverage": {patient: {insurer, member}}, "books": {...}, "truth": {claim id: {case, step, worth}}}"""
    rng = random.Random(seed)
    R = roster.REGISTER
    lake = [k for k, p in R.items() if p["insurer"] == "Lakeland PPO" and k.startswith("p")]
    plain = [k for k in R if k.startswith("p")]
    rng.shuffle(lake)
    rng.shuffle(plain)
    used, today = set(), practice.now().date()
    out = {"claims": [], "papers": {}, "coverage": {}, "truth": {},
           "books": {"approvals": {}, "paid": [], "acks": {}, "plans": {}, "necessity": [], "deductible": {}}}

    def who(pool):
        k = next(x for x in pool if x not in used)
        used.add(k)
        return k
    n = 0
    for case, count, step, back in CASES:
        for _ in range(count):
            n += 1
            k = who(lake if "approval" in case else plain)
            p = R[k]
            service = "monitor" if "approval" in case else rng.choice({"deductible": ["visit", "blood"], "paid at the agreed fee": ["blood"]}.get(case, ["visit", "visit", "blood", "monitor"]))
            if service == "monitor" and p["insurer"] == "Lakeland PPO" and "approval" not in case:
                service = "blood"  # Lakeland wants an approval for monitors; keep this case about its own reason
            day = today - datetime.timedelta(days=rng.randint(100, 130) if case.startswith("late") else rng.randint(12, 40))
            title, amount = practice.SERVICES[service]
            c = {"id": f"dn-{n:02d}", "patient": k, "name": p["name"], "insurer": p["insurer"], "member": p["member"], "service": service, "title": title,
                 "amount": amount, "date": day.isoformat(), "born": p["born"], "sent_on": (day + datetime.timedelta(days=rng.randint(2, 9))).isoformat(), "copay": 0, "npi": True, "at": 0}
            b = out["books"]
            if "approval" in case and case != "no approval anywhere":
                number = f"NK-{5400 + n}"
                frm, to = (day - datetime.timedelta(days=9)).isoformat(), (day + datetime.timedelta(days=81)).isoformat()
                b["approvals"][number] = {"member": p["member"], "service": service, "from": frm, "to": to}
                out["papers"][f"{c['id']}/approval"] = {"patient": k, "kind": "approval", "from": p["insurer"], "at": 0, "status": "filed",
                                                       "text": f"{p['insurer'].upper()}\nMember: {p['name']}\nService: heart monitor\nAPPROVED No. {number}\nValid {frm} to {to}",
                                                       "facts": {"number": number, "service": service, "insurer": p["insurer"], "on": frm, "from": frm, "to": to}}
                if case == "approval in a note":
                    c |= {"approval": number, "approval_place": "notes"}
            if case == "NPI missing":
                c["npi"] = False
            if case.startswith("insurance"):
                ended = (day - datetime.timedelta(days=rng.randint(1, 20))).isoformat()
                b["plans"][p["member"]] = {"insurer": p["insurer"], "since": "2024-01-01", "until": ended}
                if case == "insurance changed":
                    other = [i for i in practice.BOTH if i != p["insurer"]][0]
                    new = f"{'LK' if other.startswith('Lake') else 'PC'}-{380000 + n * 9}"
                    b["plans"][new] = {"insurer": other, "since": (datetime.date.fromisoformat(ended) + datetime.timedelta(days=1)).isoformat()}
                    out["coverage"][k] = {"insurer": other, "member": new}
            if case.startswith("late"):
                c["sent_on"] = (day + datetime.timedelta(days=rng.randint(95, (today - day).days - 2))).isoformat()
                if case == "late, but acknowledged in time":
                    ack = {"number": f"ACK-{7200 + n}", "on": (day + datetime.timedelta(days=rng.randint(4, 30))).isoformat()}
                    b["acks"][c["id"]] = ack
                    c["ack"] = ack
            if case == "duplicate of a paid claim":
                first = {**c, "id": f"dn-{n:02d}-first", "status": "paid", "paid": round(amount * 0.85, 2)}
                out["claims"].append(first)
                b["paid"].append([p["member"], _code(service), day.isoformat(), first["id"]])
            if case == "deductible":
                b["deductible"][p["member"]] = 900
            if case == "not medically necessary":
                b["necessity"].append([p["member"], _code(service), day.isoformat()])
            out["claims"].append(c)
            out["truth"][c["id"]] = {"case": case, "step": step, "also": ALSO.get(case, []), "worth": c["amount"] * 0.85 if back else 0}
    return out


def _code(service):
    import x12
    return x12.CODES[service][0]
