"""Booking that can't double-book, on a records system that would let us.

One writer at a time per clinician, a look before, a look after. If someone at
the practice booked the same minute by hand in between, ours is removed: the
person's booking wins. A lost answer is looked up, never sent twice.
"""
import asyncio
import contextlib
import time

from aiapp import LeaseHeld, app

import practice
import records
from records import RecordsDown


class Taken(Exception):
    """Someone else has that time."""


@contextlib.asynccontextmanager
async def one_writer(key: str):
    """Holds `key` alone: a clinician's calendar, or one patient's bookings."""
    for n in range(45):
        try:
            async with app.kv.lease(key, 63):
                yield
                return
        except LeaseHeld:
            if n == 44:
                raise RecordsDown("too many at once; try again") from None
            await asyncio.sleep(0.27)


def _clash(rows, clinician, date, start, ours=None):
    a, b = practice.minutes(start), practice.minutes(start) + practice.SLOT
    return [r for r in rows if r["id"] != ours and r["clinician"] == clinician and r["date"] == date
            and practice.minutes(r["start"]) < b and practice.minutes(r["end"]) > a]


async def book(patient: str, clinician: str, date: str, start: str, reason: str) -> str:
    """Books it and returns the records system's id. Asking twice books once."""
    emr = records.system()
    async with one_writer(f"calendar/{clinician}"):
        clash = _clash(await emr.appointments(date, date), clinician, date, start)
        if clash:
            if len(clash) == 1 and clash[0]["patient"] == patient and clash[0]["start"] == start:
                return clash[0]["id"]
            raise Taken(f"{practice.CLINICIANS[clinician][0]} has someone at {start}")
        try:
            eid = await emr.create(patient, clinician, date, start, reason)
        except RecordsDown:  # it may have been written: look before saying it wasn't
            found = [r for r in _clash(await emr.appointments(date, date), clinician, date, start) if r["patient"] == patient and r["start"] == start]
            if not found:
                raise
            eid = found[0]["id"]
        if _clash(await emr.appointments(date, date), clinician, date, start, ours=eid):
            await emr.remove(patient, eid)
            raise Taken("someone at the practice booked that time at the same moment")
        return eid


async def move(patient: str, visit: str, old: dict, clinician: str, date: str, start: str, reason: str) -> str:
    """The records system can't move an appointment: book the new one, then remove the old. What is
    under way is written down first, so finish_moves completes it after a crash."""
    await app.table("moves").put(visit, {"patient": patient, "old": old, "new": {"clinician": clinician, "date": date, "start": start}, "at": time.time()})
    try:
        eid = await book(patient, clinician, date, start, reason)
    except Taken:
        await app.table("moves").delete(visit)
        raise
    await _finish(visit, patient, old, eid, clinician, date, start)
    return eid


async def _finish(visit, patient, old, eid, clinician, date, start):
    doc = await app.table("visits").get(visit)
    if doc:
        await app.table("visits").put(visit, {**doc.data, "eid": eid, "clinician": clinician, "office": practice.CLINICIANS[clinician][1], "date": date, "start": start, "status": "booked"})
    if old["eid"] != eid:
        await records.system().remove(patient, old["eid"])
    await app.table("moves").delete(visit)


async def finish_moves(older: float = 63) -> int:
    """Moves a crash left half done: keep the new appointment when it was made, else the old one."""
    n = 0
    for d in (await app.table("moves").find(limit=45)).docs:
        m, new = d.data, d.data["new"]
        if time.time() - m["at"] < older:
            continue
        rows = await records.system().appointments(new["date"], new["date"])
        made = [r for r in rows if r["patient"] == m["patient"] and r["clinician"] == new["clinician"] and r["start"] == new["start"]]
        if made:
            await _finish(d.id, m["patient"], m["old"], made[0]["id"], **new)
        else:
            await app.table("moves").delete(d.id)
        n += 1
    return n


def to_patient(o, soonest, plans, lang) -> str:
    if lang == "es":
        return ", ".join(["lo más pronto" if soonest else "hay que esperar más",
                          "su médico de siempre" if o["own"] else f"a {o['miles']} millas de su consultorio habitual" if o["miles"] else "en su consultorio habitual",
                          "acepta " + (plans[0] if len(plans) == 1 else "todos los seguros con los que trabajamos")])
    return ", ".join(["soonest" if soonest else "a longer wait", "your own doctor" if o["own"] else f"{o['miles']} miles from your usual office" if o["miles"] else "at your usual office",
                      "takes " + (plans[0] if len(plans) == 1 else "every plan we work with")])


async def openings(patient: dict, *, plans: list[str] | None = None, soon: bool = True, only=(), days: int = 5, take: int = 3, everyone: dict | None = None) -> list[dict]:
    """The best times for this patient, each with its reasons, best first. plans: the insurers the
    clinician must take (the patient's, unless given). only: the clinicians asked for, if any.
    everyone: the clinicians and their rules, as rules.clinicians() gives them (the default)."""
    if everyone is None:
        import rules  # the practice's own rules, as set today
        everyone = await rules.clinicians()
    plans = plans or [patient["insurer"]]
    dates, t = practice.workdays(days), practice.now()
    busy = set()
    for r in await records.system().appointments(dates[0], dates[-1]):
        for m in practice.slots():
            if practice.minutes(r["start"]) < m + practice.SLOT and practice.minutes(r["end"]) > m:
                busy.add((r["clinician"], r["date"], m))
    out, per = [], {}
    for n, date in enumerate(dates):
        for c, (name, office, takes, new) in everyone.items():
            own = c == patient["doctor"]
            if (only and c not in only) or not set(plans) <= set(takes) or not (new or own):  # rules, not preferences
                continue
            far = practice.miles(patient["home"], office)
            for m in practice.slots():
                if (c, date, m) in busy or (date == t.date().isoformat() and m < t.hour * 60 + t.minute + 45):
                    continue
                # Weights in points; a day's wait costs more when it should be soon.
                parts = {"wait": -(27 if soon else 4) * (n + (m - 540) / 1440), "own doctor": 18 if own else 0, "distance": -2.7 * far}
                out.append({"clinician": c, "name": name, "office": office, "date": date, "start": practice.hhmm(m), "miles": far, "own": own,
                            "points": round(sum(parts.values()), 1), "parts": {k: round(v, 1) for k, v in parts.items()}})
                break  # each clinician's first free time that day
    out.sort(key=lambda o: -o["points"])
    best = []
    for o in out:  # real choices: not three times with the same doctor
        if per.setdefault(o["clinician"], 0) < (3 if only else 1):
            per[o["clinician"]] += 1
            best.append(o)
    best = best[:take]
    for o in best:
        why = ["soonest" if o["date"] == min(b["date"] for b in best) else "a longer wait"]
        why.append("their own doctor" if o["own"] else f"{o['miles']} miles from the usual office" if o["miles"] else "at the usual office")
        o["why"] = ", ".join(why) + ", takes " + (plans[0] if len(plans) == 1 else "every plan we work with")
        o["says"] = to_patient(o, why[0] == "soonest", plans, patient["lang"])  # the same reasons, for the patient's eyes
    return best
