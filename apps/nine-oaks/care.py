"""What people do, in one list: each action names the roles that may do it.
The page shows only what fits the person, but the check is here."""
import json
import secrets
import time

from aiapp import app

import booking
import insurers
import practice
import records
from booking import Taken
from records import RecordsDown

ACTIONS = {}
T = app.table


class No(Exception):
    """Said back to the person, with an HTTP status."""

    def __init__(self, status, text):
        super().__init__(text)
        self.status = status


def action(*roles):
    def keep(fn):
        ACTIONS[fn.__name__] = (roles, fn)
        return fn
    return keep


def new_id(prefix):
    return f"{prefix}-{secrets.token_hex(4)}"


def today():
    return practice.now().date().isoformat()


def ms():
    return int(time.time() * 1000)


# --- keeping and reading -------------------------------------------------------

async def touch():
    await app.kv.incr("rev")


async def event(patient, see, text, *, ai=False, by=""):
    """One line of the patient's timeline. `see`: contact, admin, clinical or billing."""
    at = ms()
    await T("events").put(f"{patient}/{at}-{secrets.token_hex(2)}", {"patient": patient, "at": at, "see": see, "text": text, "ai": ai, "by": by})
    await touch()


# --- the AI agents, and who looked at what ---------------------------------------------

AGENTS = {"front-desk": "Talks with patients in writing, finds times and books them",
          "fax-reader": "Reads faxes and says whose they seem to be; code decides the filing",
          "letter-reader": "Shortens specialists' letters for the doctor, quoting each point"}


async def frozen(agent) -> str | None:
    """Why this agent is paused, or None. People do its work while it is."""
    v = await app.kv.get(f"frozen/{agent}")
    return json.loads(v)["why"] if v else None


async def opened(m, what, subject, why, **more):
    """Who looked at whose information, and why: in the server's audit log, and in the app's own for Oversight."""
    await app.audit.record(what, subject, details={"why": why, **more})
    await T("access").put(new_id("seen"), {"log": "all", "at": ms(), "who": m.get("name", "?"), "role": m.get("role", "?"), "what": what, "subject": subject, "why": why})


async def get(table, id, what) -> dict:
    d = await T(table).get(str(id))
    if not d:
        raise No(404, f"no such {what}")
    return {**d.data, "id": d.id, "version": d.version}


async def patient_of(id) -> dict:
    return await get("patients", id, "patient")


async def person(id) -> dict:
    """A patient of the app's own, or one from the practice's register."""
    import roster
    d = await T("patients").get(str(id))
    if d:
        return {**d.data, "id": d.id}
    if id in roster.REGISTER:
        return {"lang": "en", **roster.REGISTER[id], "id": id}
    raise No(404, "no such patient")


async def change(table, row, **new) -> dict:
    """Writes only if nobody changed it since it was read (TableConflict otherwise)."""
    data = {k: v for k, v in {**row, **new}.items() if k not in ("id", "version")}
    d = await T(table).put(row["id"], data, if_version=row["version"])
    await touch()
    return {**data, "id": d.id, "version": d.version}


async def rows(table, where, order="at", desc=True, limit=45) -> list[dict]:
    return [{**d.data, "id": d.id, "version": d.version} for d in (await T(table).find(where, order_by=order, desc=desc, limit=limit)).docs]


async def say(patient, who, text, **more):
    """A line in the patient's conversation. `who`: patient, ai or staff."""
    id = new_id("m")
    await app.kv.rpush(f"talk/{patient}", json.dumps({"id": id, "who": who, "text": text, "at": ms(), **more}))
    await touch()
    return id


async def talk(patient) -> list[dict]:
    return [json.loads(m) for m in await app.kv.lrange(f"talk/{patient}", -45, -1)]


def tr(p, en, es):
    return es if p["lang"] == "es" else en


# --- visits and insurance ------------------------------------------------------

async def upcoming(patient) -> dict | None:
    for v in await rows("visits", {"patient": patient}, "date", desc=False):
        if v["status"] in ("booked", "arrived", "held") and v["date"] >= today():
            return v
    return None


async def offer(p, soon, only=()) -> list[dict]:
    """Weighs the open times, keeps what was weighed and why, and returns the choices."""
    # An ended plan says nothing about the next one: offer only clinicians who take them all.
    sure = insurers.eligible(p["insurer"], p["member"], p["born"], today())["active"]
    options = await booking.openings(p, plans=[p["insurer"]] if sure else practice.BOTH, soon=soon, only=only)
    id = new_id("choice")
    await T("choices").put(id, {"patient": p["id"], "soon": soon, "options": options, "at": ms()})
    await app.kv.put(f"offer/{p['id']}", id, ttl=1800)
    return options


async def take(p, n, reason, *, by, ai=False) -> dict:
    """Books choice n of the last offer. When the patient already has a visit, it moves. One booking
    at a time for each patient: two presses of a button must not chase each other."""
    async with booking.one_writer(f"patient/{p['id']}"):
        return await _take(p, n, reason, by=by, ai=ai)


async def on_offer(patient) -> list[dict]:
    id = await app.kv.get(f"offer/{patient}")
    choice = await T("choices").get(id.decode()) if id else None
    return choice.data["options"] if choice else []


async def _take(p, n, reason, *, by, ai) -> dict:
    id = await app.kv.get(f"offer/{p['id']}")
    choice = await T("choices").get(id.decode()) if id else None
    if not choice or not 1 <= n <= len(choice.data["options"]):
        raise No(409, "those times are no longer on offer; look again")
    o, old = choice.data["options"][n - 1], await upcoming(p["id"])
    if old and old["status"] == "arrived":
        raise No(409, "the patient is already here for a visit")
    visit = old["id"] if old else new_id("visit")
    if old and (old["clinician"], old["date"], old["start"]) == (o["clinician"], o["date"], o["start"]):  # pressed twice
        return {"visit": visit, "held": old["status"] == "held", "with": o["name"], "office": o["office"], "date": o["date"], "start": o["start"], "tell": visit_words(p, old)}
    row = {"patient": p["id"], "name": p["name"], "clinician": o["clinician"], "with": o["name"], "office": o["office"], "date": o["date"], "start": o["start"],
           "reason": reason[:300], "status": "booked", "why": o["why"], "choice": choice.id, "by": by, "at": ms()}
    held = False
    try:
        if old and old.get("eid"):
            row["eid"] = await booking.move(p["id"], visit, {"eid": old["eid"]}, o["clinician"], o["date"], o["start"], reason)
        else:
            row["eid"] = await booking.book(p["id"], o["clinician"], o["date"], o["start"], reason)
    except Taken:
        raise No(409, "that time was just taken; look again") from None
    except RecordsDown:
        if old and old.get("eid"):
            raise No(503, "the records system isn't answering, so the visit stays as it was") from None
        row["status"], held = "held", True  # keep_up books it when the records system is back
    await T("visits").put(visit, row)
    await T("choices").put(choice.id, {**choice.data, "taken": n, "visit": visit})
    when = f"{practice.day_words(o['date'])} at {practice.clock(o['start'])}"
    await event(p["id"], "contact", (f"Asked for {when}, {o['office']}. Held until the records system answers." if held else
                                     f"{'Moved to' if old else 'Booked'} {when}, {o['office']}, with {o['name']}. Why: {o['why']}."), ai=ai, by=by)
    if not held:
        await booked(p, {**row, "id": visit})
    return {"visit": visit, "held": held, "with": o["name"], "office": o["office"], "date": o["date"], "start": o["start"], "tell": visit_words(p, row)}


def visit_words(p, v):
    return tr(p, f"You see {v['with']} {practice.day_words(v['date'])} at {practice.clock(v['start'])}, at our {v['office']} office.",
              f"Tiene cita con {v['with']} {practice.day_words(v['date'], 'es')} a las {practice.clock(v['start'])}, en la oficina {v['office']}.")


async def booked(p, v):
    """A visit is really in the calendar: promise it, and check the insurance for that day."""
    tell = visit_words(p, v)
    loop = await app.loops.open("visit", key=v["id"], for_=p["id"], about=p["name"], data={"patient": p["id"]}, due="27d", tell=tell)
    await app.loops.next(loop, f"Seen at {v['office']} by {v['with']}", at=v["date"] + "T23:00:00-06:00", tell=tell)
    again = await app.loops.get(("followup", p["id"]))
    if again:
        await app.loops.prove(again, "booked", ref=v["id"], note=f"Booked with {v['with']}, {practice.day_words(v['date'])}")
    await check_cover(p, v["date"])


async def check_cover(p, date) -> dict:
    """Asks the insurer before the visit, not six weeks after it."""
    p = await patient_of(p["id"])
    r = insurers.eligible(p["insurer"], p["member"], p["born"], date)
    if r["active"]:
        await change("patients", p, cover={"active": True, "since": r["since"], "copay": r["copay"], "at": ms()})
        loop = await app.loops.get(("coverage", p["id"]))
        if loop:
            await app.loops.prove(loop, "active-plan", ref=f"{p['insurer']} {p['member']}", note="The insurer confirmed the birthday and number")
        await event(p["id"], "admin", f"{p['insurer']} confirms the plan is active on the day. The patient pays ${r['copay']}.", ai=True)
        return r
    await change("patients", p, cover={"active": False, "why": r["why"], "at": ms()})
    await app.loops.open("coverage", key=p["id"], for_=p["id"], about=p["name"], data={"patient": p["id"]}, next="Ask the patient for the new insurance",
                         tell=tr(p, "We need your new insurance before the visit.", "Necesitamos su nuevo seguro antes de la cita."))
    await event(p["id"], "admin", f"{p['insurer']} says the plan isn't active: {r['why']}. Caught before the visit.", ai=True)
    return r


async def new_insurance(p, insurer, member, *, by, ai=False) -> dict:
    """Changes the insurance only after the new insurer confirms the person."""
    v, word = await upcoming(p["id"]), insurer.strip().lower()
    date = v["date"] if v else today()
    known = next((i for i in practice.BOTH if word and (word in i.lower() or i.lower() in word)), None)
    if not known:
        return {"active": False, "why": f"we don't know an insurer called {insurer[:60]!r}"}
    r = insurers.eligible(known, member, p["born"], date)
    if not r["active"]:
        return r
    import rules
    if v and known not in (await rules.clinicians())[v["clinician"]][2]:
        return {"active": True, "problem": f"{v['with']} doesn't take {known}, so the visit has to move first"}
    member = member.strip().upper()
    try:
        await records.system().set_insurance(p["id"], known, member, r["since"])
    except RecordsDown:
        raise No(503, "the records system isn't answering; nothing was changed") from None
    old = p["insurer"]
    await change("patients", await patient_of(p["id"]), insurer=known, member=member, was=old)
    if old != known:
        await event(p["id"], "admin", f"Insurance changed from {old} to {known}, and saved in the records system.", ai=ai, by=by)
    return await check_cover(p, date)


# --- the patient ---------------------------------------------------------------

def whose(me, b):
    """A patient acts only for themselves, whatever the request says."""
    return me["patient"] if me["role"] == "patient" else str(b.get("patient") or "")


@action("patient", "front-desk")
async def find_times(me, b):
    try:
        return {"options": await offer(await patient_of(whose(me, b)), bool(b.get("soon", True)))}
    except RecordsDown:
        raise No(503, "the records system isn't answering, so we can't see the open times") from None


@action("patient", "front-desk")
async def book(me, b):
    return await take(await patient_of(whose(me, b)), int(b.get("option") or 0), str(b.get("reason") or "Visit"), by=me["name"])


@action("patient", "front-desk")
async def insurance(me, b):
    r = await new_insurance(await patient_of(whose(me, b)), str(b.get("insurer") or ""), str(b.get("member") or ""), by=me["name"])
    if not r["active"] or r.get("problem"):
        raise No(409, r.get("problem") or r["why"])
    return r


@action("patient")
async def write(me, b):
    """A message from the patient. The AI answers, unless a person has the conversation."""
    import front_desk
    text = str(b.get("text") or "").strip()[:2000]
    if not text:
        raise No(400, "write something first")
    p = await patient_of(me["patient"])
    await say(p["id"], "patient", text)
    return await front_desk.answer(p, text)


@action("patient")
async def pick_date(me, b):
    """The specialist offered dates, and the patient takes one."""
    p, o, s = await patient_of(me["patient"]), await get("orders", b.get("order"), "referral"), practice.SPECIALIST
    if o["patient"] != p["id"] or o["status"] != "offered" or b.get("date") not in o["dates"]:
        raise No(409, "that date isn't on offer")
    await change("orders", o, status="dated", date=b["date"])
    date, t = b["date"].split("T")
    when = f"{practice.day_words(date)} at {practice.clock(t)}"
    await app.loops.next(("referral", o["id"]), f"Seen by {s['doctor']}, then ask for the letter", at=date + "T23:00:00-06:00",
                         tell=tr(p, f"{s['doctor']}, {s['name']}, sees you {when}.", f"{s['doctor']}, {s['name']}, la verá {practice.day_words(date, 'es')} a las {practice.clock(t)}."))
    await event(p["id"], "contact", f"Chose {when} with {s['doctor']}, {s['name']}.")
    return {"ok": True}


@action("patient")
async def pay(me, b):
    """A pretend payment: no card is asked for or charged."""
    owed = [c for c in await rows("claims", {"patient": me["patient"]}) if c["copay"] and not c.get("copaid")]
    if not owed:
        raise No(409, "there is nothing to pay")
    await change("claims", owed[0], copaid=owed[0]["copay"])
    await event(me["patient"], "billing", f"Paid ${owed[0]['copay']} for the visit in My care.")
    return {"ok": True}


# --- the front desk and the nurse ------------------------------------------------

@action("front-desk", "nurse")
async def take_over(me, b):
    p = await patient_of(b.get("patient"))
    await app.kv.put(f"person/{p['id']}", me["name"])
    await event(p["id"], "contact", f"{me['name']} took over the conversation.", by=me["name"])
    return {"ok": True}


@action("front-desk", "nurse")
async def give_back(me, b):
    p = await patient_of(b.get("patient"))
    await app.kv.delete(f"person/{p['id']}")
    await touch()
    return {"ok": True}


@action("front-desk", "nurse")
async def reply(me, b):
    """A person answers the patient. That answer is the proof an open question waits for."""
    p, text = await patient_of(b.get("patient")), str(b.get("text") or "").strip()[:2000]
    if not text:
        raise No(400, "write something first")
    id = await say(p["id"], "staff", text, name=me["name"])
    loop = await app.loops.get(("question", p["id"]))
    if loop:
        await app.loops.prove(loop, "answered", ref=id, note=f"{me['name']} answered")
    return {"ok": True}


@action("front-desk", "nurse")
async def check_in(me, b):
    v = await get("visits", b.get("visit"), "visit")
    if v["status"] != "booked":
        raise No(409, f"this visit is {v['status']}")
    if v["date"] != today() and not await app.kv.get("any-day"):
        raise No(409, f"this visit is on {practice.day_words(v['date'])}, not today")
    await change("visits", v, status="arrived", arrived=ms())
    await event(v["patient"], "contact", f"Checked in at {v['office']}.", by=me["name"])
    return {"ok": True}


@action("front-desk", "nurse")
async def fitted(me, b):
    """The monitor is on, so the claim for it can be written."""
    o = await get("orders", b.get("order"), "order")
    if o["kind"] != "monitor" or o["status"] != "approved":
        raise No(409, "the insurer hasn't approved it yet")
    await change("orders", o, status="fitted", fitted=today())
    await event(o["patient"], "clinical", "Heart monitor fitted.", by=me["name"])
    await app.loops.prove(("approval", o["id"]), "fitted", ref=o["id"], note=f"Fitted by {me['name']}")
    await draft_claim(await patient_of(o["patient"]), "monitor", approval=o["approval"])
    return {"ok": True}


# --- the doctor ------------------------------------------------------------------

async def own_visit(me, id):
    v = await get("visits", id, "visit")
    if v["clinician"] != me["clinician"]:
        raise No(403, "this patient isn't on your schedule")
    return v


@action("doctor")
async def finish_visit(me, b):
    """The visit happened: {"visit", "orders": ["monitor", "blood", "referral"], "note"}. The doctor signs it."""
    v = await own_visit(me, b.get("visit"))
    if v["status"] != "arrived":
        raise No(409, "the patient hasn't checked in" if v["status"] == "booked" else f"this visit is {v['status']}")
    kinds = [k for k in ("monitor", "blood", "referral") if k in (b.get("orders") or [])]
    await change("visits", v, status="seen", seen=ms(), note=str(b.get("note") or "")[:2000])
    p = await patient_of(v["patient"])
    await app.loops.prove(("visit", v["id"]), "seen", ref=v["id"], note=f"Seen by {me['name']}")
    words = {"monitor": "a 14-day heart monitor", "blood": "blood tests", "referral": "a heart specialist"}
    await event(p["id"], "clinical", f"Visit with {me['name']}." + (f" Ordered {', '.join(words[k] for k in kinds)}." if kinds else ""), by=me["name"])
    for kind in kinds:
        id = f"{v['id']}/{kind}"
        row = {"patient": p["id"], "name": p["name"], "visit": v["id"], "kind": kind, "by": me["login"], "at": ms(), "status": "ordered"}
        if kind == "monitor":
            row["status"] = "asked"
            await app.loops.open("approval", key=id, about=p["name"], data={"patient": p["id"]}, next=f"{p['insurer']} answers")
        if kind == "blood":
            await app.loops.open("result", key=id, for_=p["id"], about=p["name"], data={"patient": p["id"]}, next="The lab sends the result, and the doctor releases it",
                                 tell=tr(p, "Your blood test: we'll write when your doctor has seen the result.", "Su análisis de sangre: le escribiremos cuando su doctora vea el resultado."))
        if kind == "referral":
            row["status"], row["number"] = "sent", "R-" + secrets.token_hex(4).upper()
            await app.loops.open("referral", key=id, for_=p["id"], about=p["name"], data={"patient": p["id"], "number": row["number"]},
                                 tell=tr(p, f"We asked {practice.SPECIALIST['name']} for a date.", f"Pedimos una fecha a {practice.SPECIALIST['name']}."))
        await T("orders").put(id, row)
    await draft_claim(p, "visit")
    return {"ok": True}


@action("doctor")
async def blood_result(me, b):
    """The doctor looked at the result, and releases it in their own words."""
    o = await get("orders", b.get("order"), "order")
    await own_visit(me, o["visit"])
    text = str(b.get("text") or "").strip()[:900]
    if o["kind"] != "blood" or not text:
        raise No(400, "write what the result means")
    await change("orders", o, status="released", told=text)
    await app.loops.prove(("result", o["id"]), "released", ref=o["id"], note=f"Released by {me['name']}")
    await event(o["patient"], "clinical", "Blood test result released to the patient.", by=me["name"])
    return {"ok": True}


@action("doctor")
async def tell_patient(me, b):
    """Releases the doctor's note about the letter. The AI may draft it; the doctor sends it."""
    paper = await get("papers", b.get("paper"), "letter")
    o = await get("orders", paper.get("order"), "referral")
    await own_visit(me, o["visit"])
    text = str(b.get("text") or "").strip()[:2000]
    if not text:
        raise No(400, "write what the letter means")
    if paper.get("told"):
        raise No(409, "this note was already released")
    await change("papers", paper, told=text, told_at=ms())
    await say(o["patient"], "staff", text, name=me["name"])
    await app.loops.prove(("tell", paper["id"]), "told", ref=paper["id"], note=f"{me['name']} released the note")
    await event(o["patient"], "clinical", "Told what the specialist's letter means.", by=me["name"])
    if b.get("followup"):
        p = await patient_of(o["patient"])
        await app.loops.open("followup", key=p["id"], for_=p["id"], about=p["name"], data={"patient": p["id"], "doctor": me["clinician"]}, next=f"Book with {me['name']}",
                             tell=tr(p, f"{me['name']} wants to see you again. Choose a time under Book.", f"{me['name']} quiere verla otra vez. Elija una hora en Citas."))
    return {"ok": True}


# --- claims ----------------------------------------------------------------------

async def place() -> str:
    """Where a new claim carries its approval number: a rule the manager can change."""
    return (await app.kv.get("rule/approval_place") or b"notes").decode()


async def draft_claim(p, service, approval=None):
    title, amount = practice.SERVICES[service]
    row = {"patient": p["id"], "name": p["name"], "born": p["born"], "sex": p.get("sex"), "insurer": p["insurer"], "member": p["member"], "service": service, "title": title, "amount": amount,
           "status": "ready", "date": today(), "at": ms(), "copay": practice.COPAY if service == "visit" else 0}
    if approval:
        row |= {"approval": approval, "approval_place": await place()}
    await T("claims").put(new_id("claim"), row)
    await touch()


async def promise_claim(c):
    return await app.loops.open("claim", key=c["id"], title=f"Get paid: {c['title'].lower()}", about=f"{c['name']}, ${c['amount']}", data={"patient": c["patient"], "amount": c["amount"]})


@action("biller")
async def send_claim(me, b):
    c = await get("claims", b.get("claim"), "claim")
    if c["status"] != "ready":
        raise No(409, f"this claim is already {c['status']}")
    import claims
    await claims.submit(c, f"{c['insurer']} answers")
    await event(c["patient"], "billing", f"Claim sent to {c['insurer']}: {c['title'].lower()}, ${c['amount']}.", by=me["name"])
    return {"ok": True}


async def evidence(c) -> dict | None:
    """The approval on file that answers "authorization missing": same patient, insurer, service and dates."""
    for d in await rows("papers", {"patient": c["patient"]}):
        f = d.get("facts") or {}
        if d["kind"] == "approval" and f.get("service") == c["service"] and f.get("insurer") == c["insurer"] and f.get("number") and f.get("from", "9") <= c["date"] <= f.get("to", ""):
            return d
    return None


def appeal_words(c, paper):
    f = paper["facts"]
    return (f"You refused this claim because the authorization was missing. You approved this service on {f['on']}, under number {f['number']}, "
            f"valid from {f['from']} to {f['to']}. Your approval is attached. Please pay the claim.")


@action("biller")
async def appeal(me, b):
    """Nothing goes to an insurer without the biller, and the text must carry the number on file."""
    c = await get("claims", b.get("claim"), "claim")
    if c["status"] != "refused":
        raise No(409, f"this claim is {c['status']}")
    paper = await evidence(c)
    if not paper:
        raise No(409, "there is no approval on file for this claim")
    number, text = paper["facts"]["number"], str(b.get("text") or "").strip()[:4000] or appeal_words(c, paper)
    if number not in text:
        raise No(400, f"the appeal doesn't name the approval, {number}")
    import claims
    await claims.submit(c, f"{c['insurer']} answers the appeal", appeal=text, approval=number, proof=paper["id"])
    await event(c["patient"], "billing", f"Appeal sent to {c['insurer']}, with the approval {number}.", by=me["name"])
    return {"ok": True}


async def same_cause() -> list[dict]:
    """Refused claims whose only fault is where the approval number was written."""
    return [c for c in await rows("claims", {"status": "refused"}, limit=90)
            if c.get("carc") == "197" and c.get("approval_place") == "notes" and await evidence(c)]


@action("biller")
async def correct_all(me, b):
    """Sends the claims again, with the number where the insurer now wants it."""
    todo = await same_cause()
    if not todo:
        raise No(409, "there is nothing to correct")
    for c in todo:
        import claims
        await claims.submit(c, f"{c['insurer']} answers the corrected claim", approval_place="reference", corrected=True)
        await event(c["patient"], "billing", f"Claim corrected and sent again: {c['title'].lower()}.", by=me["name"])
    return {"sent": len(todo)}


@action("biller")
async def ask_rule(me, b):
    if await place() == "reference":
        raise No(409, "that rule is already in use")
    loop = await app.loops.open("rule", key="approval_place", about="Lakeland PPO: put the approval number in the reference field of new claims", data={"by": me["name"]})
    await touch()
    return {"new": loop["new"]}


# --- the manager -----------------------------------------------------------------

@action("manager")
async def decide_rule(me, b):
    loop, yes = await app.loops.get(("rule", "approval_place")), bool(b.get("approve"))
    if not loop:
        raise No(409, "nothing waits for a decision")
    if yes:
        await app.kv.put("rule/approval_place", "reference")
    await app.loops.prove(loop, "decision", ref=f"{me['login']}: {'approved' if yes else 'not now'}", note=f"{me['name']} {'approved it' if yes else 'said not now'}")
    await touch()
    return {"ok": True}
