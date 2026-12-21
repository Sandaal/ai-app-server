"""The rules the practice sets for itself: which offices the AI front desk works for, who takes
which insurance plans and new patients, and which plans the practice accepts at all.

Dana sets them for every office; an office manager for their own. Code reads them on every
search for a visit, so a change counts from the next patient on. Every change is kept with who
made it, and goes to the server's audit log.
"""
import json

from aiapp import app

import practice
from care import No, action, ms, touch

PLANS = sorted({p for _, _, takes, _ in practice.CLINICIANS.values() for p in takes})


async def load() -> dict:
    raw = await app.kv.get("rules")
    r = json.loads(raw) if raw else {}
    return {k: r.get(k) or ({} if k != "log" else []) for k in ("offices", "clinicians", "plans", "added", "log")}


async def sync() -> dict:
    """Clinicians added at setup join the practice's list in this worker. Returns the rules."""
    r = await load()
    for c, x in r["added"].items():
        practice.CLINICIANS[c] = (x[0], x[1], list(x[2]), bool(x[3]))
    return r


async def clinicians() -> dict:
    """Every clinician as the search sees them: id -> (name, office, plans taken, takes new patients)."""
    r = await sync()
    out = {}
    for c, (name, office, takes, new) in practice.CLINICIANS.items():
        o = r["clinicians"].get(c, {})
        takes = [p for p in o.get("takes", takes) if r["plans"].get(p, {}).get("accepted", True)]
        out[c] = (name, office, takes, o.get("new", new))
    return out


async def live(office: str) -> bool:
    """Does the AI front desk answer for this office's patients? Yes until someone says otherwise."""
    return (await load())["offices"].get(office, {}).get("live", True)


async def view() -> dict:
    r, cl = await load(), await clinicians()
    return {"plans": [{"plan": p, "accepted": r["plans"].get(p, {}).get("accepted", True)} for p in PLANS],
            "offices": [{"office": o, "live": r["offices"].get(o, {}).get("live", True),
                         "clinicians": [{"id": c, "name": x[0], "takes": x[2], "new": x[3], "added": c in r["added"]} for c, x in cl.items() if x[1] == o]}
                        for o in practice.OFFICES],
            "log": r["log"][-27:][::-1]}


async def _change(me, what: str, subject: str, said: str, fn):
    """Read, change and keep the rules as one step, so two people can't overwrite each other."""
    async with app.kv.lease("rules", 30):
        r = await load()
        fn(r)
        r["log"] = (r["log"] + [{"at": ms(), "by": me["name"], "role": me["role"], "what": said}])[-90:]
        await app.kv.put("rules", json.dumps(r))
    await app.audit.record(what, subject, details={"by": me["name"], "change": said})
    await touch()
    return {"ok": True, "said": said}


def _mine(me, office):
    if office not in practice.OFFICES:
        raise No(404, "no such office")
    if me["role"] == "office" and me.get("office") != office:
        raise No(403, "an office manager sets the rules for their own office")


@action("manager", "office")
async def set_office(me, b):
    office, on = str(b.get("office") or ""), bool(b.get("live"))
    _mine(me, office)
    said = f"The AI front desk {'answers' if on else 'no longer answers'} for {office}" + ("" if on else "; people there answer instead")
    return await _change(me, "rule.office", office, said, lambda r: r["offices"].setdefault(office, {}).update(live=on))


@action("manager", "office")
async def set_clinician(me, b):
    c = str(b.get("clinician") or "")
    if c not in practice.CLINICIANS:
        raise No(404, "no such clinician")
    name, office, _, _ = practice.CLINICIANS[c]
    _mine(me, office)
    new = {}
    if "takes" in b:
        takes = [p for p in b.get("takes") or [] if p in PLANS]
        if not takes:
            raise No(400, "a clinician has to take at least one plan")
        new["takes"] = takes
    if "new" in b:
        new["new"] = bool(b["new"])
    if not new:
        raise No(400, "nothing to change")
    parts = ([f"takes {', '.join(new['takes'])}"] if "takes" in new else []) + ([("takes new patients" if new["new"] else "takes no new patients")] if "new" in new else [])
    return await _change(me, "rule.clinician", c, f"{name} {' and '.join(parts)}", lambda r: r["clinicians"].setdefault(c, {}).update(new))


@action("manager")
async def set_plan(me, b):
    plan, on = str(b.get("plan") or ""), bool(b.get("accepted"))
    if plan not in PLANS:
        raise No(404, "no such plan")
    said = f"The practice {'accepts' if on else 'no longer accepts'} {plan} for new visits"
    return await _change(me, "rule.plan", plan, said, lambda r: r["plans"].setdefault(plan, {}).update(accepted=on))


def parse_clinicians(text: str) -> tuple[list[dict], list[str]]:
    """Rows of `id, name, office, plans (with ;), new patients (yes/no)`. Returns the good rows and what's wrong."""
    good, bad, seen = [], [], set()
    for n, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line or line.lower().startswith("id,"):
            continue
        f = [x.strip() for x in line.split(",")]
        if len(f) != 5:
            bad.append(f"line {n}: needs 5 fields: id, name, office, plans, new patients")
            continue
        c, name, office, plans, new = f
        plans = [p.strip() for p in plans.split(";") if p.strip()]
        why = ("the id should be short letters, like 'kim'" if not c.isalpha() or not c.islower() or len(c) > 18 else
               f"'{c}' is already a clinician" if c in practice.CLINICIANS or c in seen else
               "the name is missing" if not name else
               f"there's no office called '{office}'" if office not in practice.OFFICES else
               f"unknown plan: {', '.join(p for p in plans if p not in PLANS)}" if not plans or any(p not in PLANS for p in plans) else
               "new patients should be yes or no" if new.lower() not in ("yes", "no") else "")
        if why:
            bad.append(f"line {n}: {why}")
        else:
            seen.add(c)
            good.append({"id": c, "name": name, "office": office, "takes": plans, "new": new.lower() == "yes"})
    return good, bad


@action("manager")
async def add_clinicians(me, b):
    """Adds clinicians from rows of text. Nothing is added unless every row is right."""
    good, bad = parse_clinicians(str(b.get("text") or "")[:20000])
    if bad:
        raise No(400, "; ".join(bad[:9]) + ("; and more" if len(bad) > 9 else ""))
    if not good:
        raise No(400, "no rows to add")

    def add(r):
        for g in good:
            r["added"][g["id"]] = [g["name"], g["office"], g["takes"], g["new"]]
    out = await _change(me, "rule.clinicians.add", ",".join(g["id"] for g in good), f"Added {len(good)} clinician{'s' * (len(good) != 1)}: {', '.join(g['name'] for g in good)}", add)
    await sync()
    return out
