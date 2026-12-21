"""Setup, for a practice without IT staff: the list of people, the records system, the AI, a
trial search in every office, then going live office by office. Each check runs for real and
says what it found; the clock starts when Dana first opens the page.
"""
import json
import time

from aiapp import ModelError, app

import booking
import phone
import practice
import records
import rules
from care import No, action, ms, touch
from records import RecordsDown, RecordsRefused

STEPS = [("people", "Your clinicians", "Check the list, and add anyone missing."),
         ("records", "Your records system", "Nine Oaks reads and writes the calendar there."),
         ("ai", "The AI", "One question to the model, to know the key works."),
         ("search", "A trial search", "The first free time in each office, by the practice's rules."),
         ("live", "Go live", "Choose the offices the AI front desk answers for. Start with one.")]


async def state() -> dict:
    raw = await app.kv.get("setup")
    return json.loads(raw) if raw else {"done": {}}


async def _mark(me, step, ok: bool, said: str, **found):
    async with app.kv.lease("setup", 30):
        s = await state()
        s.setdefault("started", ms())
        s["done"][step] = {"ok": ok, "at": ms(), "by": me["name"], "said": said, **found}
        await app.kv.put("setup", json.dumps(s))
    await app.audit.record("setup." + step, step, outcome="success" if ok else "failure", details={"by": me["name"], "said": said[:300]})
    await touch()
    return {"ok": ok, "said": said, **found}


async def view(m) -> dict:
    s = await state()
    if "started" not in s:  # the clock starts the first time Dana looks
        async with app.kv.lease("setup", 30):
            s = await state()
            if "started" not in s:
                s["started"] = ms()
                await app.kv.put("setup", json.dumps(s))
    done = s["done"]
    ends = [d["at"] for d in done.values() if d.get("ok")]
    finished = all(done.get(k, {}).get("ok") for k, _, _ in STEPS)
    return {"steps": [{"key": k, "title": t, "help": h, **(done.get(k) or {})} for k, t, h in STEPS], "started": s["started"],
            "minutes": round(((max(ends) if finished else ms()) - s["started"]) / 60000), "finished": finished,
            "system": records.system().name, "rules": await rules.view(), "phone": await phone.status()}


@action("manager")
async def setup_people(me, b):
    """The list is right: added rows (if any) went in through add_clinicians first."""
    n = len(practice.CLINICIANS)
    offices = len({x[1] for x in practice.CLINICIANS.values()})
    return await _mark(me, "people", True, f"{n} clinicians in {offices} offices, checked by {me['name']}")


@action("manager")
async def setup_records(me, b):
    sys, t, day = records.system(), time.monotonic(), practice.workdays(1)[0]
    try:
        n = len(await sys.appointments(day, day))
    except (RecordsDown, RecordsRefused) as e:
        return await _mark(me, "records", False, f"{sys.name} didn't answer: {str(e)[:200] or 'no answer'}")
    return await _mark(me, "records", True, f"{sys.name} answered in {round((time.monotonic() - t) * 1000)} ms; {n} appointments on {day}")


@action("manager")
async def setup_ai(me, b):
    t = time.monotonic()
    try:
        r = await app.models.chat.run("Reply with the single word: ready", mcp=False, max_steps=1, temperature=0)
    except ModelError as e:
        return await _mark(me, "ai", False, f"The model didn't answer: {str(e)[:200]}")
    words = (r.text or "").strip()
    if not words:
        return await _mark(me, "ai", False, "The model answered with nothing")
    return await _mark(me, "ai", True, f"The model answered in {round(time.monotonic() - t, 1)} s: {words[:60]!r}")


@action("manager")
async def setup_search(me, b):
    """The first time a new patient could have in each live office, for each accepted plan."""
    r, found, missing = await rules.view(), [], []
    plans = [p["plan"] for p in r["plans"] if p["accepted"]]
    if not plans:
        return await _mark(me, "search", False, "The practice accepts no plan, so no one can be booked")
    try:
        for o in r["offices"]:
            if not o["live"]:
                continue
            for plan in plans:
                who = {"id": "setup-trial", "home": o["office"], "doctor": "", "insurer": plan, "lang": "en"}
                mine = {c["id"] for c in o["clinicians"] if plan in c["takes"] and c["new"]}
                best = await booking.openings(who, soon=True, only=mine, days=5, take=1) if mine else []
                if best:
                    x = best[0]
                    found.append({"office": o["office"], "plan": plan, "with": x["name"], "date": x["date"], "start": x["start"]})
                else:
                    missing.append(f"{o['office']} ({plan})")
    except RecordsDown:
        return await _mark(me, "search", False, "The records system didn't answer, so no calendar could be read")
    if not found:
        return await _mark(me, "search", False, "No office is live, or none has a free time in five days", found=found)
    said = f"{len(found)} searches found a time" + (f"; nothing in five days for {', '.join(missing)}" if missing else "")
    return await _mark(me, "search", True, said, found=found, missing=missing)


@action("manager")
async def setup_live(me, b):
    on = [o["office"] for o in (await rules.view())["offices"] if o["live"]]
    if not on:
        raise No(400, "choose at least one office first")
    return await _mark(me, "live", True, f"The AI front desk answers for {', '.join(on)}")
