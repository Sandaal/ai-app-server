"""The routes: who is calling, what their workspace shows, and what they do."""
import datetime

from aiapp import Response, TableConflict, app

import booking
import care
import claims
import inbox
import shared as sharing
import teams
import measure
import outside as world
import practice
import records
import rules
import ledger
import onboard
import phone
from booking import Taken
from care import ACTIONS, No, T, event, get, ms, patient_of, rows, say, talk, tr
from records import RecordsDown, RecordsRefused

SEES = {"front-desk": {"contact", "admin"}, "nurse": {"contact", "admin", "clinical"}, "doctor": {"contact", "clinical"},
        "referrals": {"contact", "admin", "clinical"}, "biller": {"admin", "billing"}, "records": {"admin"}, "office": {"contact", "admin"}, "compliance": {"admin"}}


def who(req) -> dict:
    """The person behind the key or the sign-in. The role must be one the server gave them."""
    c, roles = req.principal.claims, req.principal.roles
    login = str(c.get("key_name") or c.get("preferred_username") or c.get("email") or "").split("@")[0].lower()
    if login in practice.PATIENTS and "patient" in roles:
        return {"login": login, "role": "patient", "name": practice.PATIENTS[login]["name"], "patient": login}
    if login in practice.STAFF and practice.STAFF[login][1] in roles:
        name, role, office, clinician = practice.STAFF[login]
        return {"login": login, "role": role, "name": name, "office": office, "clinician": clinician}
    raise No(403, "this sign-in has no place at Nine Oaks")


def route(fn):
    async def run(req):
        try:
            return await fn(req)
        except No as e:
            return Response({"error": str(e)}, status=e.status)
        except Taken as e:
            return Response({"error": str(e)}, status=409)
        except TableConflict:
            return Response({"error": "someone else changed this a moment ago; look again"}, status=409)
        except RecordsDown:
            return Response({"error": "the records system isn't answering; nothing was changed"}, status=503)
        except RecordsRefused as e:
            return Response({"error": str(e)}, status=502)
    run.__name__ = fn.__name__
    return run


@route
async def me(req):
    m = who(req)
    await seed()
    return {**m, "can": sorted(n for n, (roles, _) in ACTIONS.items() if m["role"] in roles)}


async def rev(req):
    return {"rev": await app.kv.incr("rev", 0)}


@route
async def do(req):
    m, b = who(req), req.json() or {}
    roles, fn = ACTIONS.get(b.get("do"), ((), None))
    if not fn:
        raise No(404, "no such action")
    if m["role"] not in roles:
        raise No(403, "that isn't part of your job here")
    await seed()
    return await fn(m, b)


@route
async def outside(req):
    b = req.json() or {}
    await seed()
    if str(b.get("what", "")).startswith(("fax", "denials")):
        return await measure.play(b["what"], b)
    return await world.play(b.get("what"), b)


@route
async def page(req):
    """One fax page as it arrived: an image, for the people whose work it is."""
    m = who(req)
    if m["role"] not in ("records", "doctor", "nurse", "referrals", "biller"):
        raise No(403, "pages aren't part of your job here")
    return Response(await inbox.page_png(m, req.query), content_type="image/png", headers={"Cache-Control": "private, max-age=300"})


# --- what each workspace shows -----------------------------------------------------

async def timeline(m, patient) -> dict:
    sees, l = SEES[m["role"]], await rows("events", {"patient": patient}, limit=90)
    return {"lines": [{k: e[k] for k in ("at", "see", "text", "ai", "by")} for e in l if e["see"] in sees], "hidden": sum(e["see"] not in sees for e in l)}


@route
async def view(req):
    m = who(req)
    await seed()
    one = {"patient": care_view, "front-desk": today_view, "nurse": nurse_view, "doctor": doctor_view, "biller": claims_view, "manager": practice_view, "records": inbox.inbox_view,
           "referrals": teams.referral_desk, "office": teams.my_office, "compliance": teams.oversight}.get(m["role"])
    out = await one(m, req.query) if one else {}
    if m["role"] != "patient":
        out["offline"] = bool(await app.kv.get("records-down"))
    return out


async def nurse_view(m, q):
    return await today_view(m, q) | await teams.care_team(m, q)


@route
async def shared(req):
    """The referral, for the specialist who opens the private link (or the desk, to see what they see)."""
    m = who(req)
    if m["role"] != "referrals":
        raise No(403, "only the referral desk shares referrals")
    return await sharing.page(req, m)


async def care_view(m, q):
    p, loops = await patient_of(m["patient"]), await app.loops.list("open", for_=m["patient"], limit=18)
    orders = [{k: o.get(k) for k in ("id", "kind", "status", "dates", "date", "told")} for o in await rows("orders", {"patient": p["id"]}, desc=False)]
    letters = [{"told": d["told"], "at": d["told_at"], "from": d["from"]} for d in await rows("papers", {"patient": p["id"]}) if d["kind"] == "letter" and d.get("told")]
    v = await care.upcoming(p["id"])
    claims = await rows("claims", {"patient": p["id"]})
    seen = [x for x in await rows("visits", {"patient": p["id"]}, "date") if x["status"] == "seen"]
    return {"name": p["name"], "lang": p["lang"], "insurer": p["insurer"], "cover": p.get("cover"), "talk": await talk(p["id"]),
            "visit": v and {k: v.get(k) for k in ("id", "with", "office", "date", "start", "status", "why")}, "seen": [{"with": x["with"], "date": x["date"]} for x in seen],
            "promises": [{"title": x["title"], "kind": x["kind"], "told": x.get("told")} for x in loops], "orders": orders, "letters": letters,
            "owes": sum(c["copay"] for c in claims if c["copay"] and not c.get("copaid")), "paid": sum(c.get("copaid") or 0 for c in claims),
            "fighting": any(c["status"] in ("refused", "appealed") for c in claims)}


async def today_view(m, q):
    out = {"people": [], "offices": list(practice.OFFICES)}
    for d in (await T("patients").find(limit=45)).docs:
        p, t = {**d.data, "id": d.id}, await talk(d.id)
        person = await app.kv.get(f"person/{d.id}")
        out["people"].append({"id": d.id, "name": p["name"], "lang": p["lang"], "born": p["born"], "home": p["home"], "insurer": p["insurer"], "member": p["member"], "was": p.get("was"),
                              "cover": p.get("cover"), "talk": t[-18:], "last": t[-1]["at"] if t else 0, "with": person.decode() if person else None, "visit": await care.upcoming(d.id)})
    out["people"].sort(key=lambda p: -p["last"])
    out["fit"] = [{k: o[k] for k in ("id", "name", "patient")} for o in await rows("orders", {"status": "approved"}) if o["kind"] == "monitor"]
    days = practice.workdays(5)
    date, office = q.get("date") or days[0], q.get("office") or "Riverside"
    if office not in practice.OFFICES or date not in days:
        raise No(400, "no such office or day")
    out["calendar"] = {"office": office, "date": date, "days": days, "times": [practice.hhmm(x) for x in practice.slots()],
                       "clinicians": [{"id": c, "name": x[0]} for c, x in practice.CLINICIANS.items() if x[1] == office]}
    try:
        names = {d["id"]: d["name"] for d in out["people"]}
        out["calendar"]["taken"] = [{"clinician": a["clinician"], "start": a["start"], "name": names.get(a["patient"], "Taken")} for a in await records.system().appointments(date, date)
                                    if practice.CLINICIANS.get(a["clinician"], ("", ""))[1] == office]
    except RecordsDown:
        out["calendar"]["down"] = True
    if q.get("patient"):
        out["timeline"] = {"patient": q["patient"], **await timeline(m, (await patient_of(q["patient"]))["id"])}
    return out


async def doctor_view(m, q):
    visits = [v for v in await rows("visits", {"clinician": m["clinician"]}, "date", desc=False, limit=90) if v["status"] in ("booked", "arrived", "seen")]
    out = {"visits": [{k: v.get(k) for k in ("id", "patient", "name", "date", "start", "status", "reason", "why")} for v in visits], "letters": []}
    mine = {v["patient"] for v in visits}
    out["insurers"] = [{k: c.get(k) for k in ("id", "name", "title", "amount", "insurer", "carc", "why_refused")} | {"why": (c.get("next") or {}).get("why", "")}
                       for c in await rows("claims", {"status": "asked"}, limit=90) if c.get("asked") == "ask-doctor"]
    for id in mine:
        for d in await rows("papers", {"patient": id}):
            if d["kind"] == "letter":
                out["letters"].append({**{k: d.get(k) for k in ("id", "from", "text", "points", "left_out", "told", "at", "patient")}, "name": practice.PATIENTS[id]["name"],
                                       "draft": (d.get("note") or {}).get(practice.PATIENTS[id]["lang"], ""), "english": (d.get("note") or {}).get("en", "")})
    if q.get("patient"):
        if q["patient"] not in mine:
            raise No(403, "this patient isn't on your schedule")
        p = await patient_of(q["patient"])
        await care.opened(m, "patient.open", p["id"], "on their schedule")
        out["patient"] = {"id": p["id"], "name": p["name"], "born": p["born"], "lang": p["lang"], "about": p["about"], "from": p["from"],
                          "orders": [{k: o.get(k) for k in ("id", "kind", "status", "approval", "date", "told", "visit")} for o in await rows("orders", {"patient": p["id"]}, desc=False)],
                          "timeline": await timeline(m, p["id"])}
    return out


async def claims_view(m, q):
    out = {"claims": [], "ready": await rows("claims", {"status": "ready"}, limit=90), "rule": await care.place()}
    for c in await rows("claims", {"status": "refused"}, limit=90):
        paper, plan = await care.evidence(c), await claims.plan(c)
        # What to do first: the money a step can bring back.
        out["claims"].append({**c, "next": plan, "worth": plan.get("worth", 0), "x12": claims.x12_view(c),
                              "proof": paper and {"text": paper["text"], "number": paper["facts"]["number"], "id": paper["id"]},
                              "draft": care.appeal_words(c, paper) if paper and plan.get("category") == "authorization" else claims.appeal_words(c, plan) if plan.get("do") == "appeal" else ""})
    out["claims"].sort(key=lambda c: (-c["worth"], -c["at"]))
    out["waiting"] = await rows("claims", {"status": "sent"}, limit=90) + await rows("claims", {"status": "appealed"}, limit=90)
    out["asked"] = await rows("claims", {"status": "asked"}, limit=90)
    paid = await rows("claims", {"status": "paid"}, limit=90)
    out["owes"] = [c for c in paid if c.get("owes")]
    out["paid"] = [{**c, "x12": claims.x12_view(c)} for c in paid[:18]]
    same = await care.same_cause()
    out["same"] = {"count": len(same), "money": sum(c["amount"] for c in same)}
    out["seen"] = any(c.get("corrected") for c in out["waiting"] + out["paid"])
    loop = await app.loops.get(("rule", "approval_place"))
    out["rule_asked"] = bool(loop)
    if q.get("patient"):
        out["timeline"] = {"patient": q["patient"], **await timeline(m, q["patient"])}
    return out


async def practice_view(m, q):
    """Every number is counted from the promises and payments themselves, and lists them."""
    open_, closed = await app.loops.list("open", limit=450), await app.loops.list("closed", limit=450)
    cancelled = await app.loops.list("cancelled", limit=450)
    day = practice.now().date()

    def is_today(x):
        t = x.get("ended")
        return bool(t) and datetime.datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone(practice.TZ).date() == day
    paid = [c for c in await rows("claims", {"status": "paid"}, limit=450)]
    again = await rows("claims", {"status": "appealed"}, limit=90) + [c for c in await rows("claims", {"status": "sent"}, limit=90) if c.get("corrected")]
    brief = lambda l: {"id": l["id"], "title": l["title"], "about": l.get("about"), "owner": l["owner"]["role"], "due": l["due"], "late": bool(l.get("late")), "stuck": bool(l.get("stuck")),
                       "missing": l.get("missing"), "proof": [x.get("note") or x["ref"] for x in l.get("proof") or []][-1:]}
    visits = []
    for s in ("booked", "arrived", "seen", "held"):
        visits += await rows("visits", {"status": s}, "date", limit=450)
    rule = await app.loops.get(("rule", "approval_place"))
    choices = [d.data for d in (await T("choices").find(limit=450)).docs]
    out = {"kept": [brief(l) for l in closed if is_today(l)], "kept_all": len(closed), "open": [brief(l) for l in open_], "cancelled": len(cancelled),
            "recovered": [{"name": c["name"], "title": c["title"], "paid": c["paid"]} for c in paid if c.get("recovered")], "asked_again": sum(c["amount"] for c in again),
            "refused": sum(c["amount"] for c in await rows("claims", {"status": "refused"}, limit=90)), "paid": sum(c["paid"] for c in paid),
            "offices": [{"office": o, "visits": sum(v["office"] == o for v in visits), "clinicians": sum(c[1] == o for c in practice.CLINICIANS.values())} for o in practice.OFFICES],
            "rule": rule and {"id": rule["id"], "about": rule["about"], "by": rule["data"]["by"], "money": sum(c["amount"] for c in await care.same_cause())}, "rule_now": await care.place(),
            "choices": [{"options": c["options"], "taken": c["taken"]} for c in choices if c.get("taken")][-9:]}
    out["value"] = await ledger.lines(q.get("period") if q.get("period") in ("today", "week", "all") else "week")
    out["setup"] = await onboard.view(m)
    return out


# --- work nobody started by hand ------------------------------------------------------

async def on_loop(req):
    """A promise needs something. This can run twice, so each step is safe to repeat."""
    e = req.json()
    loop = await app.loops.get(e["loop"])
    if not loop or loop["status"] != "open":
        return {"done": "it ended meanwhile"}
    if loop["kind"] == "referral" and e["event"] == "chase":
        await app.loops.note(loop, await world.chase_specialist(loop))
    elif loop["kind"] == "referral" and e["event"] == "next":
        await app.loops.note(loop, f"Asked {practice.SPECIALIST['name']} for the letter")
    elif e["event"] in ("late", "stuck"):
        await app.loops.say(loop, "This one isn't moving. Please take it yourself.", to=loop["owner"]["role"])
    await care.touch()
    return {"done": e["event"]}


async def keep_up(req):
    """Books what was asked for while the records system was away, and finishes interrupted moves."""
    n, moved = 0, 0
    try:
        moved = await booking.finish_moves()
        for v in await rows("visits", {"status": "held"}, "date", desc=False):
            p = await patient_of(v["patient"])
            async with booking.one_writer(f"patient/{p['id']}"):
                n += await book_held(p, v["id"])
    except RecordsDown:
        pass  # still away: next minute
    return {"booked": n, "moves": moved}


async def book_held(p, id) -> int:
    v = await get("visits", id, "visit")
    if v["status"] != "held":  # the patient chose another time meanwhile
        return 0
    try:
        eid = await booking.book(p["id"], v["clinician"], v["date"], v["start"], v["reason"])
    except Taken:
        await care.change("visits", v, status="lost")
        await app.loops.open("question", key=p["id"], for_=p["id"], about=f"{p['name']}: the time they asked for was taken while the records system was away", data={"patient": p["id"]})
        await say(p["id"], "ai", tr(p, "Sorry, that time was taken while our calendar was down. Someone will write to you with another.",
                                    "Lo sentimos, esa hora se ocupó mientras el calendario no funcionaba. Le escribiremos con otra."))
        return 0
    v = await care.change("visits", v, status="booked", eid=eid)
    await event(p["id"], "contact", "The records system is back, and the visit is booked.", ai=True)
    await care.booked(p, v)
    await say(p["id"], "ai", tr(p, "Confirmed. ", "Confirmado. ") + care.visit_words(p, v))
    return 1


async def seed():
    """The made-up starting point, once."""
    await rules.sync()
    if await app.kv.get("seeded"):
        return await upgrade()
    async with app.kv.lease("seed", 90):
        if await app.kv.get("seeded"):
            return
        for id, p in practice.PATIENTS.items():
            await T("patients").put(id, p)
        if records.system().name == "stand-in":
            for n, date in enumerate(practice.workdays(5)):
                for i, (c, (_, office, _, _)) in enumerate(practice.CLINICIANS.items()):
                    ops = []
                    for j, m in enumerate(practice.slots()):
                        if (office in practice.FULL and n < 2) or (i * 5 + j * 7 + n * 3) % 9 > 2:  # a busy practice
                            ops.append({"op": "put", "table": "emr_appointments", "id": f"s-{date}-{c}-{j:02d}", "data": {
                                "book": "all", "patient": f"other:{i}{j}", "clinician": c, "date": date, "start": practice.hhmm(m), "end": practice.hhmm(m + practice.SLOT)}})
                    if ops:
                        await app.tables.transaction(ops)
        t = practice.now().date()
        await claims.seed_others(t)
        await teams.seed_referrals()
        await app.kv.put("seeded-s4", "1")
        await app.kv.put("seeded", "1")


async def upgrade():
    """A practice seeded before S4 gets what S4 added, once: answers in X12 and referrals waiting."""
    if await app.kv.get("seeded-s4"):
        return
    async with app.kv.lease("seed", 90):
        if await app.kv.get("seeded-s4"):
            return
        for c in await rows("claims", {"status": "refused"}, limit=90):
            if not c.get("carc"):  # refused before claims spoke X12: the insurer answers again, in X12
                if c.get("approval"):  # the insurer's own record of the approval it gave
                    await world.approved(c["approval"], c["member"], c["service"], "2024-01-01", "2099-12-31", since="2024-01-01")
                c = await claims.submit({**c, "status": "ready"}, f"{c['insurer']} answers")
                await world.insurer_answers(c)
        if not await T("orders").get("seed-p012/referral"):
            await teams.seed_referrals()
        await app.kv.put("seeded-s4", "1")
