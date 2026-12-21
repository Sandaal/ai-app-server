"""The rest of the practice: the care team (nurses), the referral desk, each office's
manager, and oversight (compliance). Each sees its own work, from the same promises."""
import datetime
import json

from aiapp import app

import care
import practice
import roster
from care import AGENTS, No, T, action, change, event, get, ms, new_id, rows

OPEN_CAP = 450


def brief(l) -> dict:
    return {"id": l["id"], "kind": l["kind"], "key": l["key"], "title": l["title"], "about": l.get("about"), "owner": l["owner"]["role"], "due": l["due"],
            "late": bool(l.get("late")), "stuck": bool(l.get("stuck")), "next": l.get("next")}


async def paper_of(l) -> dict:
    d = await T("papers").get((l.get("data") or {}).get("paper") or l["key"])
    return {k: d.data.get(k) for k in ("kind", "from", "about", "name", "patient")} | {"id": d.id} if d else {}


# --- the care team ---------------------------------------------------------------------

async def care_team(m, q) -> dict:
    """Calls to make now, pharmacies waiting, people just home from hospital, and results the doctors review."""
    out = {"calls": [], "refills": [], "after": [], "reviews": []}
    for l in await app.loops.list("open", limit=OPEN_CAP):
        if l["kind"] == "warning":
            out["calls"].append(brief(l))
        elif l["kind"] in ("refill", "after-hospital"):
            out["refills" if l["kind"] == "refill" else "after"].append(brief(l) | {"paper": await paper_of(l)})
        elif l["kind"] == "review":
            out["reviews"].append(brief(l))
    return out


@action("nurse", "doctor")
async def answer_refill(me, b):
    """The pharmacy's request, answered. The answer goes back to them by fax; here it is kept as a paper."""
    loop = await app.loops.get(("refill", str(b.get("paper") or "")))
    if not loop or loop["status"] != "open":
        raise No(409, "no open refill request with that paper")
    yes, note = bool(b.get("approve")), str(b.get("note") or "").strip()[:600]
    if not yes and not note:
        raise No(400, "say why it's not refilled, so the pharmacy can tell the patient")
    p = await get("papers", loop["key"], "paper")
    await T("papers").put(new_id("out"), {"patient": p["patient"], "kind": "fax-out", "to": p["from"], "at": ms(), "status": "sent",
                                           "text": f"Refill {'APPROVED' if yes else 'NOT APPROVED'} for {p['name']}. {note}".strip(), "answers": p["id"]})
    await app.loops.prove(loop, "answered", ref=p["id"], note=f"{me['name']}: {'approved' if yes else 'not approved'}")
    await event(p["patient"], "clinical", f"Refill request from {p['from']} {'approved' if yes else 'not approved'}. {note}".strip(), by=me["name"])
    return {"ok": True}


@action("nurse", "doctor")
async def called_home(me, b):
    """The call after a hospital stay. What the patient said is kept with it."""
    loop = await app.loops.get(("after-hospital", str(b.get("paper") or "")))
    if not loop or loop["status"] != "open":
        raise No(409, "no open call for that discharge")
    note = str(b.get("note") or "").strip()[:1200]
    if len(note.split()) < 3:
        raise No(400, "write what the patient said")
    p = await get("papers", loop["key"], "paper")
    await app.loops.prove(loop, "called", ref=p["id"], note=f"Called by {me['name']}")
    await event(p["patient"], "clinical", f"Called after the hospital stay: {note}", by=me["name"])
    return {"ok": True}


# --- the referral desk -------------------------------------------------------------------

async def referral_desk(m, q) -> dict:
    out = []
    for l in await app.loops.list("open", kind="referral", limit=OPEN_CAP):
        o = await T("orders").get(l["key"])
        if not o:
            continue
        o = o.data
        sent = datetime.datetime.fromtimestamp(o["at"] / 1000, practice.TZ).date()
        out.append(brief(l) | {"order": l["key"], "number": o.get("number"), "status": o["status"], "name": o["name"], "why": o.get("why", ""),
                               "waiting": (practice.now().date() - sent).days, "share": o.get("share"), "specialist": o.get("specialist"), "date": o.get("date")})
    out.sort(key=lambda r: -r["waiting"])
    return {"referrals": out, "to": practice.SPECIALIST["name"]}


@action("referrals")
async def chase_now(me, b):
    import outside as world
    loop = await app.loops.get(("referral", str(b.get("order") or "")))
    if not loop or loop["status"] != "open":
        raise No(409, "no open referral with that order")
    said = await world.chase_specialist(loop)
    await app.loops.note(loop, f"{me['name']}: {said}")
    return {"said": said}


@action("referrals")
async def share_referral(me, b):
    """A private link for the specialist: no account, the referral and nothing else, for 7 days."""
    o = await get("orders", str(b.get("order") or ""), "order")
    if o.get("kind") != "referral" or o["status"] == "letter":
        raise No(409, "only an open referral can be shared")
    share = {"id": new_id("share"), "by": me["name"], "at": ms(), "until": (practice.now() + datetime.timedelta(days=7)).date().isoformat()}
    share["url"] = await app.links.url("/shared", query={"ref": o["id"], "s": share["id"]}, expires=7 * 86400)
    await change("orders", o, share=share)
    await event(o["patient"], "clinical", f"{me['name']} shared the referral with {practice.SPECIALIST['name']} by a private link, until {share['until']}.", by=me["name"])
    return {"url": share["url"], "until": share["until"]}


@action("referrals")
async def stop_sharing(me, b):
    o = await get("orders", str(b.get("order") or ""), "order")
    if not o.get("share"):
        raise No(409, "it isn't shared")
    await change("orders", o, share=None)
    await event(o["patient"], "clinical", f"{me['name']} ended the specialist's link.", by=me["name"])
    return {"ok": True}


async def seed_referrals():
    """Referrals already waiting at the desk: the specialist hasn't answered them yet."""
    for n, (k, days, why) in enumerate([("p012", 3, "Palpitations at rest, normal heart tracing in the office"), ("p045", 9, "Shortness of breath on stairs, new in October"),
                                        ("p081", 20, "Heart murmur heard at the yearly check")]):
        p, id = roster.REGISTER[k], f"seed-{k}/referral"
        at = ms() - days * 86400000
        await T("orders").put(id, {"patient": k, "name": p["name"], "visit": "", "kind": "referral", "by": "osei", "at": at, "status": "sent", "number": f"R-27{n}A9{n}", "why": why})
        await app.loops.open("referral", key=id, for_=k, about=p["name"], data={"patient": k, "number": f"R-27{n}A9{n}"})


# --- an office's manager ---------------------------------------------------------------------

async def my_office(m, q) -> dict:
    """One office today: who is booked with whom, how full the week is, and promises running late for its patients."""
    office = m.get("office") or "Riverside"
    today = practice.now().date().isoformat()
    people = {k for k, p in roster.REGISTER.items() if p["home"] == office} | {k for k, p in practice.PATIENTS.items() if p["home"] == office}
    mine = [c for c, x in practice.CLINICIANS.items() if x[1] == office]
    visits = [v for s in ("booked", "arrived", "seen", "held") for v in await rows("visits", {"status": s}, "date", limit=OPEN_CAP) if v["office"] == office and v["date"] == today]
    week = []
    try:
        import records
        days = practice.workdays(5)
        taken = await records.system().appointments(days[0], days[-1])
        slots = len(list(practice.slots()))
        for d in days:
            n = sum(a["date"] == d and a["clinician"] in mine for a in taken)
            week.append({"date": d, "taken": n, "of": slots * len(mine)})
    except Exception:  # the records system may be away; the rest still shows
        week = []
    late = [brief(l) for l in await app.loops.list("open", limit=OPEN_CAP) if (l.get("late") or l.get("stuck")) and (l.get("data") or {}).get("patient") in people]
    import rules
    return {"rules": await rules.view(), "office": office, "clinicians": [{"id": c, "name": practice.CLINICIANS[c][0], "today": [{k: v.get(k) for k in ("name", "start", "status")} for v in visits if v["clinician"] == c]}
                                             for c in mine], "week": week, "late": late}


# --- oversight -------------------------------------------------------------------------------

async def oversight(m, q) -> dict:
    """The AI agents and what they did, who looked at whose information, and the safety stops."""
    agents = []
    for a, about in AGENTS.items():
        v = await app.kv.get(f"frozen/{a}")
        agents.append({"id": a, "about": about, "frozen": v and json.loads(v)})
    papers = (await T("papers").find(limit=OPEN_CAP)).docs
    filed = [d.data for d in papers if d.data.get("by") == "AI" and d.data.get("status") == "filed"]
    undone = [d.data for d in papers if d.data.get("undone")]
    caught = [{"from": d.data.get("from"), "about": d.data.get("about")} for d in papers if d.data.get("flags")]
    warnings = await app.loops.list("open", kind="warning", limit=OPEN_CAP) + await app.loops.list("closed", kind="warning", limit=OPEN_CAP)
    seen = [d.data for d in (await T("access").find({"log": "all"}, order_by="at", desc=True, limit=45)).docs] if q.get("log") != "none" else []
    return {"agents": agents, "counts": {"filed by the AI": len(filed), "filings undone by a person": len(undone), "hidden instructions caught": len(caught),
                                         "stopped for a nurse before any model": len(warnings), "booking choices explained": len((await T("choices").find(limit=OPEN_CAP)).docs)},
            "caught": caught[:9], "seen": seen}


@action("compliance", "manager")
async def freeze(me, b):
    """Pauses one AI agent at once. People do its work until it's back; nothing it would have done is lost."""
    agent, why = str(b.get("agent") or ""), str(b.get("why") or "").strip()[:300]
    if agent not in AGENTS:
        raise No(404, "no such agent")
    if not why:
        raise No(400, "say why: everyone it stops sees it")
    await app.kv.put(f"frozen/{agent}", json.dumps({"why": why, "by": me["name"], "at": ms()}))
    await care.opened(me, "agent.freeze", agent, why)
    await care.touch()
    return {"ok": True}


@action("compliance", "manager")
async def unfreeze(me, b):
    agent = str(b.get("agent") or "")
    if not await care.frozen(agent):
        raise No(409, "it isn't paused")
    await app.kv.delete(f"frozen/{agent}")
    await care.opened(me, "agent.unfreeze", agent, "back at work")
    await care.touch()
    return {"ok": True}
