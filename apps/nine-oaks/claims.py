"""Claims, the practice's side, in X12: a claim leaves as an 837P, the insurer's
answer comes back as an 835, and eligibility is asked with a 270.

For each answer, code reads the reason code and gathers what the practice holds
(an approval on file, another insurer that covered the day, the insurer's receipt,
an earlier paid claim) and proposes one next step (denials.propose). Nothing goes
to an insurer, and nothing is written off, without the biller."""
from aiapp import app

import care
import denials
import outside as world
import practice
import x12
from care import No, T, action, change, event, get, ms, rows, today


def subject(c) -> dict:
    """Who the claim is for, as the 837 names them."""
    return {"name": c["name"], "born": c.get("born") or "1970-01-01", "sex": c.get("sex"), "member": c["member"]}


async def submit(c, note, **new) -> dict:
    """Writes the 837P and sends it. A claim keeps the day it first reached an insurer, unless it goes to another one."""
    first = c.get("sent_on") if new.get("insurer", c["insurer"]) == c["insurer"] and c.get("sent_on") else today()
    c = {**c, **new, "sent_on": first}
    text = x12.claim_837(c, subject(c), control=await app.kv.incr("x12-next"), npi=c.get("npi", True))
    c = await change("claims", c, **new, sent_on=first, x12_837=text, status="appealed" if new.get("appeal") else "sent", sent=ms(), at=ms())
    loop = await app.loops.get(("claim", c["id"])) or await care.promise_claim(c)
    await app.loops.next(loop, note, at="14d" if new.get("appeal") else "9d")
    return c


async def on_file(c) -> list[dict]:
    """The insurance the practice holds for this patient, other than the claim's."""
    out = []
    for table in ("cover", "patients"):
        d = await T(table).get(c["patient"])
        if d and d.data.get("insurer") and (d.data["insurer"], d.data["member"]) != (c["insurer"], c["member"]):
            out.append({"insurer": d.data["insurer"], "member": d.data["member"]})
    return out


async def facts(c) -> dict:
    """What the practice holds that bears on this answer. The insurer's books are not read here."""
    paper = await care.evidence(c)
    elsewhere = None
    for ins in await on_file(c):  # ask that insurer, with a 270
        r = x12.read_271(await world.eligibility(ins["insurer"], {**subject(c), "member": ins["member"]}, c["date"]))
        if r["active"]:
            elsewhere = ins
            break
    original = next((o for o in await rows("claims", {"patient": c["patient"]}, limit=90)
                     if o["id"] != c["id"] and o["status"] == "paid" and o["service"] == c["service"] and o["date"] == c["date"]), None)
    return {"approval": paper and paper["facts"], "elsewhere": elsewhere, "ack": c.get("ack"), "original": original}


async def answered(c, text: str):
    """The insurer's 835 for this claim. Money counts when it is paid, not when it's asked for."""
    line = next(l for l in x12.read_835(text) if l["claim"] == c["id"])
    cat, code, words = denials.category(line)
    plan = denials.propose(c, line, await facts(c))
    again = bool(c.get("appeal") or c.get("corrected"))
    keep = {"x12_835": text, "carc": code, "reason": words, "line": line, "next": plan}
    if cat in ("paid", "patient"):
        owes = line["patient"] if plan["do"] == "bill-patient" else 0
        await change("claims", c, **keep, status="paid", paid=line["paid"], owes=owes, recovered=again and line["paid"] > 0, paid_at=ms())
        note = f"{c['insurer']} paid ${line['paid']:g}" + (f"; the patient owes ${owes:g}" if owes else "")
        await app.loops.prove(("claim", c["id"]), "payment", ref=f"{c['id']}: ${line['paid']:g}", note=note)
        await event(c["patient"], "billing", f"{note} for the {c['title'].lower()}{', after we asked again' if again else ''}.", by="Read from the insurer's 835")
    else:
        await change("claims", c, **keep, status="refused", why_refused=words)
        await app.loops.next(("claim", c["id"]), "Answer the refusal")
        await event(c["patient"], "billing", f"{c['insurer']} refused the {c['title'].lower()}, ${c['amount']}: {words.lower()} (reason {code}).", by="Read from the insurer's 835")


async def plan(c) -> dict:
    """The proposal, again, with what the practice holds now (an approval may have been filed since)."""
    return denials.propose(c, c["line"], await facts(c)) if c.get("line") else {}


@action("biller")
async def work(me, b):
    """The biller takes one step on a refused claim. Steps that send something need their proof."""
    c = await get("claims", b.get("claim"), "claim")
    step = str(b.get("step") or "")
    if c["status"] != "refused" and not (step == "bill-patient" and c.get("owes")):
        raise No(409, f"this claim is {c['status']}")
    if step not in denials.STEPS:
        raise No(400, "unknown step")
    p = await plan(c)
    if step in ("resend", "send-elsewhere", "appeal") and p.get("do") != step:
        raise No(409, f"nothing on file supports that: {p.get('why', 'no answer yet')}")
    name, why = c["title"].lower(), str(b.get("text") or "").strip()[:2000]
    if step == "resend":
        await submit(c, f"{c['insurer']} answers the corrected claim", corrected=True, **p["fix"])
        await event(c["patient"], "billing", f"Claim corrected and sent again: {name}. {p['why']}", by=me["name"])
    elif step == "send-elsewhere":
        await submit(c, f"{p['fix']['insurer']} answers", corrected=True, was=c["insurer"], **p["fix"])
        await event(c["patient"], "billing", f"Claim sent to {p['fix']['insurer']}, which covered the day: {name}.", by=me["name"])
    elif step == "appeal":
        proof = p["fix"].get("proof") or p["fix"].get("approval")
        text = why or appeal_words(c, p)
        if proof not in text:
            raise No(400, f"the appeal doesn't name the proof, {proof}")
        await submit(c, f"{c['insurer']} answers the appeal", appeal=text)
        await event(c["patient"], "billing", f"Appeal sent to {c['insurer']}, with {proof}.", by=me["name"])
    elif step == "bill-patient":
        owes = c.get("owes") or c["line"]["patient"]
        await change("claims", c, status="paid" if c["status"] == "paid" else "billed", owes=0, billed=owes)
        await event(c["patient"], "billing", f"Bill sent to the patient: ${owes:g} for the {name}.", by=me["name"])
        if c["status"] != "paid":
            await app.loops.prove(("claim", c["id"]), "payment", ref=f"{c['id']}: patient billed ${owes:g}", note=f"The insurer's part is settled; the patient owes ${owes:g}")
    elif step in ("ask-doctor", "ask-patient"):
        kind = "necessity" if step == "ask-doctor" else "coverage"
        await app.loops.open(kind, key=f"claim/{c['id']}", about=f"{c['name']}: {c['title'].lower()}, ${c['amount']}", for_=c["patient"] if kind == "coverage" else None,
                             data={"patient": c["patient"], "claim": c["id"]}, next=p.get("why") or c["reason"])
        await change("claims", c, status="asked", asked=step)
        await event(c["patient"], "billing", f"{'The doctor' if kind == 'necessity' else 'The front desk'} was asked about the refused {name}.", by=me["name"])
    elif step == "write-off":
        if not why:
            raise No(400, "say why it's written off")
        await change("claims", c, status="written-off", why_off=why)
        await app.loops.cancel(("claim", c["id"]), f"Written off by {me['name']}: {why}")
        await event(c["patient"], "billing", f"Written off: {name}, ${c['amount']}. {why}", by=me["name"])
    else:  # nothing to do, or a person checks the codes
        await change("claims", c, status="closed" if step == "nothing" else "checking")
        if step == "nothing":
            await app.loops.cancel(("claim", c["id"]), f"{me['name']}: {p.get('why') or 'nothing to do'}")
    await care.touch()
    return {"ok": True}


def appeal_words(c, p) -> str:
    f = p.get("fix") or {}
    if f.get("proof") == "medical necessity":
        return f"Please reconsider claim {c['id']}. The treating doctor's letter of medical necessity:\n\n{c.get('letter', '')}"
    if f.get("proof"):
        return (f"You refused claim {c['id']} as filed too late. You acknowledged receiving it on {c['ack']['on']}, under number {f['proof']}, "
                f"within 90 days of the visit on {c['date']}. Please pay the claim.")
    return f"Please pay claim {c['id']}. {p.get('why', '')}"


@action("doctor")
async def answer_insurer(me, b):
    """The doctor's letter for a refused claim. The biller decides whether it goes."""
    c = await get("claims", b.get("claim"), "claim")
    text = str(b.get("text") or "").strip()[:4000]
    if len(text.split()) < 9:
        raise No(400, "write a few sentences: why this patient needed it")
    loop = await app.loops.get(("necessity", f"claim/{c['id']}"))
    if not loop or loop["status"] != "open":
        raise No(409, "nobody asked for a letter on this claim")
    await change("claims", c, status="refused", letter=text, letter_by=me["name"])
    await app.loops.prove(loop, "letter", ref=c["id"], note=f"{me['name']} wrote the letter")
    await app.loops.next(("claim", c["id"]), "Appeal with the doctor's letter")
    await event(c["patient"], "billing", f"{me['name']} wrote a letter of medical necessity for the {c['title'].lower()}.", by=me["name"])
    return {"ok": True}


def x12_view(c) -> dict:
    return {"sent": c.get("x12_837", ""), "answer": c.get("x12_835", "")}


async def same_cause() -> list[dict]:
    """Refused claims whose only fault is where the approval number was written."""
    return [c for c in await rows("claims", {"status": "refused"}, limit=90)
            if c.get("carc") == "197" and c.get("approval_place") == "notes" and await care.evidence(c)]


async def seed_others(t):
    """Nine claims refused for the cause Rosa's will be: the insurer answers them for real, in X12."""
    import datetime
    day, to = (t - datetime.timedelta(days=18)).isoformat(), (t + datetime.timedelta(days=72)).isoformat()
    for n, name in enumerate(practice.OTHERS):
        pid, number, member = f"other-{n}", f"NK-{4410 + n}", f"LK-{440010 + n}"
        await T("papers").put(f"{pid}/approval", world.approval_paper(pid, name, f"{1950 + n * 3}-0{n % 9 + 1}-1{n}", "Lakeland PPO", number, day, to))
        await world.approved(number, member, "monitor", day, to, since="2024-01-01")
        c = {"patient": pid, "name": name, "born": f"{1950 + n * 3}-0{n % 9 + 1}-1{n}", "insurer": "Lakeland PPO", "member": member, "service": "monitor",
             "title": practice.SERVICES["monitor"][0], "amount": practice.SERVICES["monitor"][1], "status": "ready", "approval": number, "approval_place": "notes",
             "date": (t - datetime.timedelta(days=9)).isoformat(), "at": ms() - 864000 * (n + 1), "copay": 0}
        await T("claims").put(f"claim-o{n}", c)
        c = await submit(await get("claims", f"claim-o{n}", "claim"), "Lakeland PPO answers")
        await world.insurer_answers(c)
