"""What the system was worth, in dollars and hours, each line traceable to what it counts.

Nothing here is estimated except the minutes a task takes by hand, which are the practice's own
numbers: Dana sets them, and every hour figure changes with them. Money counts only when an
insurer paid it after the practice acted on a refusal. A refusal that never happened is not money.
"""
import datetime
import json

from aiapp import app

import practice
from care import No, action, ms, rows, touch

# Minutes each task takes by hand, until the practice sets its own.
RATES = {"booking": 9, "fax": 7, "coverage": 16, "chase": 16, "refusal": 25}
WHAT = {"booking": "booking a visit by phone", "fax": "reading and filing one faxed paper", "coverage": "finding and fixing an insurance change",
        "chase": "chasing a specialist for a date", "refusal": "working one refused claim to payment"}


async def rates() -> dict:
    raw = await app.kv.get("ledger/rates")
    return {**RATES, **(json.loads(raw) if raw else {})}


def since(period: str) -> int:
    """The start of today, of the last seven days, or of everything, in ms."""
    if period == "all":
        return 0
    d = practice.now().date() - datetime.timedelta(days=0 if period == "today" else 6)
    return int(datetime.datetime.combine(d, datetime.time(), practice.TZ).timestamp() * 1000)


def _ms(t) -> int:
    if isinstance(t, (int, float)):
        return int(t)
    try:
        return int(datetime.datetime.fromisoformat(str(t).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


async def lines(period: str = "week") -> dict:
    t0, r = since(period), await rates()
    out = []

    def line(key, what, items, *, money=None, how):
        hours = round(len(items) * r[key] / 60, 1) if key in r else 0
        out.append({"key": key, "what": what, "count": len(items), "hours": hours, "money": money, "how": how, "items": items[:45]})

    paid = [c for c in await rows("claims", {"status": "paid"}, limit=450) if c.get("recovered") and _ms(c.get("paid_at") or c.get("at")) >= t0]
    line("refusal", "Money recovered from refused claims", [{"ref": c["id"], "about": f"{c['name']}: {c['title']}", "at": c.get("paid_at"), "money": c["paid"]} for c in paid],
         money=sum(c["paid"] for c in paid), how="Paid by the insurer after the claim was refused and the practice acted. Counted when paid, not when asked for.")

    booked = []
    for s in ("booked", "arrived", "seen"):
        booked += [v for v in await rows("visits", {"status": s}, "date", limit=450) if v.get("by") == "AI front desk" and _ms(v.get("at") or 0) >= t0]
    line("booking", "Visits booked by the AI front desk, with no one on the phone", [{"ref": v["id"], "about": f"{v['name']} with {v['with']}, {v['office']}", "at": v.get("at")} for v in booked],
         how="Each one is a visit in the calendar that the patient agreed to in writing. Visits a person booked are not counted.")

    filed = [p for p in await rows("papers", {"status": "filed"}, limit=450) if p.get("by") == "AI" and _ms(p.get("filed_at") or p.get("at")) >= t0]
    line("fax", "Faxed papers the AI filed under the right patient", [{"ref": p["id"], "about": f"{p.get('kind', 'paper')} from {p.get('from') or 'unknown'}, for {p.get('name')}", "at": p.get("filed_at")} for p in filed],
         how="Filed by the AI after code matched name, birthday and member number. Papers a person filed, or set aside, are not counted.")

    closed = await app.loops.list("closed", limit=450)
    cov = [l for l in closed if l["kind"] == "coverage" and _ms(l.get("ended")) >= t0]
    line("coverage", "Insurance changes caught before the visit", [{"ref": l["id"], "about": l.get("about") or l["title"], "at": l.get("ended")} for l in cov],
         how="Each one ended with the insurer's confirmation of the new plan. The refusal it may have prevented is not counted as money.")

    chased = []
    for l in await app.loops.list("open", limit=450) + closed:
        if l["kind"] != "referral":
            continue
        full = await app.loops.get(l["id"])
        for e in (full or {}).get("log") or []:
            if e.get("what") == "chase" and _ms(e.get("at")) >= t0:
                chased.append({"ref": l["id"], "about": l.get("about") or l["title"], "at": e.get("at")})
    line("chase", "Specialists chased for a date, without anyone asking", chased,
         how="Each one is a chase the referral's own clock sent, with the patient offered the specialist's dates.")

    kept = [l for l in closed if _ms(l.get("ended")) >= t0]
    return {"period": period, "rates": r, "what": WHAT, "lines": out, "money": sum(x["money"] or 0 for x in out), "hours": round(sum(x["hours"] for x in out), 1),
            "kept": len(kept), "not_counted": ["Refusals that never happened", "Patients who might have left", "Time a person spent checking the AI's work", "The cost of running the system"]}


@action("manager")
async def set_rates(me, b):
    """The practice's own minutes per task. Every hour on Dana's page follows them."""
    new = {}
    for k, v in (b.get("rates") or {}).items():
        if k not in RATES:
            raise No(400, f"no task called {k}")
        try:
            v = int(v)
        except (TypeError, ValueError):
            raise No(400, f"{WHAT[k]}: minutes should be a whole number") from None
        if not 0 < v <= 240:
            raise No(400, f"{WHAT[k]}: between 1 and 240 minutes")
        new[k] = v
    if not new:
        raise No(400, "nothing to change")
    await app.kv.put("ledger/rates", json.dumps({**(await rates()), **new}))
    await app.audit.record("ledger.rates", "rates", details={"by": me["name"], **{k: str(v) for k, v in new.items()}})
    await touch()
    return {"ok": True, "rates": await rates()}
