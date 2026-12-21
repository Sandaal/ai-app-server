"""Refused claims: what each refusal means, and what to do about it.

Code decides the next step from the reason code and the evidence on file: an
approval, an eligibility answer, proof the claim was filed in time, the claim
the insurer already paid. The AI may only word an appeal. Nothing goes to an
insurer, and nothing is written off, without the biller."""
import datetime

import x12

STEPS = {  # what the biller sees, and who it falls to
    "resend": "Correct the claim and send it again", "send-elsewhere": "Send it to the insurer that covered the day",
    "appeal": "Appeal, with the proof attached", "bill-patient": "Bill the patient their share",
    "ask-doctor": "Ask the doctor", "ask-patient": "Ask the patient for their insurance", "check-coding": "Check the codes (a person)",
    "write-off": "Write it off (the biller decides)", "nothing": "Nothing to do",
}


def category(line: dict) -> tuple[str, str, str]:
    """(category, reason code, words) of a claim line from an 835."""
    denied = [a for a in line["adjust"] if a[0] == "CO" and a[1] != "45"]
    if denied:
        code = denied[0][1]
        words, cat = x12.CARC.get(code, (f"Reason {code}", "other"))
        return cat, code, words
    if line["patient"] > 0:
        code = next(a[1] for a in line["adjust"] if a[0] == "PR")
        return "patient", code, x12.CARC[code][0]
    return "paid", "45" if line["adjust"] else "", "Paid at the agreed fee" if line["adjust"] else "Paid in full"


def propose(c: dict, line: dict, facts: dict) -> dict:
    """The next step for one claim line. facts, gathered by the caller from what the practice holds:
    approval (on file for this patient, insurer, service and day, or None), elsewhere (another insurer
    active on the day, from a 271, or None), cover (the claim's insurer's 271 for the day), ack (the
    insurer's acknowledgment of this claim: {number, on}, or None), original (an earlier claim for the
    same service and day that was paid, or None)."""
    cat, code, words = category(line)
    out = {"category": cat, "code": code, "reason": words, "remarks": [x12.REMARKS.get(r, r) for r in line["remarks"]], "worth": 0, "fix": {}}

    def step(do, why, worth=0, **fix):
        return {**out, "do": do, "step": STEPS[do], "why": why, "worth": worth, "fix": fix}
    if cat == "paid":
        return step("nothing", "Paid. The rest is the fee agreed with the insurer, not a refusal.")
    if cat == "patient" and code == "3" and c.get("copay", 0) >= line["patient"]:
        return step("nothing", f"The ${line['patient']:.0f} copay is collected at the visit.")
    if cat == "patient":
        return step("bill-patient", f"The insurer says the patient owes ${line['patient']:.0f} ({words.lower()}). That's not a refusal to appeal.", line["patient"])
    if cat == "authorization":
        a = facts.get("approval")
        if a and c.get("approval") == a["number"] and c.get("approval_place") != "reference":
            return step("resend", f"Approval {a['number']} was on file, but the claim carried it in a note. Send it again with the number in its own field (REF*G1).",
                        c["amount"], approval=a["number"], approval_place="reference")
        if a:
            return step("resend", f"Approval {a['number']} is on file for this patient, service and day. Send the claim again with it.",
                        c["amount"], approval=a["number"], approval_place="reference")
        return step("ask-doctor", "No approval is on file for this service and day. Only the doctor's office can ask the insurer for one after the fact.")
    if cat == "information":
        if "N290" in line["remarks"]:
            return step("resend", "The doctor's NPI was missing from the claim. Send it again with the NPI.", c["amount"], npi=True)
        return step("check-coding", "The insurer says something is missing: " + (", ".join(out["remarks"]) or "no detail given") + ".")
    if cat == "coverage":
        if facts.get("elsewhere"):
            e = facts["elsewhere"]
            return step("send-elsewhere", f"{c['insurer']} says the plan wasn't active then; {e['insurer']} confirms it covered the day (member {e['member']}).",
                        c["amount"], insurer=e["insurer"], member=e["member"])
        return step("ask-patient", f"{c['insurer']} says the plan wasn't active then, and no other insurer on file covered the day.")
    if cat == "late":
        a = facts.get("ack")
        if a and (datetime.date.fromisoformat(a["on"]) - datetime.date.fromisoformat(c["date"])).days <= 90:
            return step("appeal", f"The insurer acknowledged the claim on {a['on']} (number {a['number']}), within 90 days of the visit. Appeal with that proof.",
                        c["amount"], proof=a["number"])
        return step("write-off", "It reached the insurer more than 90 days after the visit, and nothing shows it was filed in time.")
    if cat == "duplicate":
        o = facts.get("original")
        if o:
            return step("nothing", f"The same service on the same day was already paid on claim {o['id']} (${o.get('paid', 0):.0f}).")
        return step("check-coding", "The insurer says it's a duplicate, but no paid claim for the same service and day is on file.")
    if cat == "necessity" and c.get("letter"):
        return step("appeal", "The doctor wrote a letter of medical necessity. Appeal with it.", c["amount"], proof="medical necessity")
    if cat == "necessity":
        return step("ask-doctor", "The insurer doesn't see the need. Only the doctor can write a letter of medical necessity.")
    if cat == "other-payer":
        return step("ask-patient", "Another insurer may have to pay first. Ask the patient about other coverage.")
    return step("check-coding", f"{words}. A person needs to look at this one.")
