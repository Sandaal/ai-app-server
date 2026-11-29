"""Prime Health's systems of record (the comparison build of apps/prime-health/prime-core).
Who may call which skill, and what needs a person, is in policy/ (OPA)."""

import json
import time
import uuid
from pathlib import Path

from meshlib import RDB, App

app = App("prime-core")
api = app.api
SEED = json.loads(Path("/seed/seed.json").read_text())


async def _append(name: str, record: dict) -> dict:
    """One atomic list append per record (as in apps/prime-health)."""
    record = {"id": record.get("id") or f"{name[:3].upper()}-{uuid.uuid4().hex[:10]}", "at": int(time.time()), **record}
    await RDB.rpush(f"records:{name}", json.dumps(record))
    return record


async def _latest(name, n):
    return [json.loads(v) for v in await RDB.lrange(f"records:{name}", -n, -1)]


async def _all(name):
    return [json.loads(v) for v in await RDB.lrange(f"records:{name}", 0, -1)]


# --- reading -------------------------------------------------------------

@app.skill
async def get_member(member_id: str) -> dict:
    m = SEED["members"].get(member_id)
    return {"member_id": member_id, **m} if m else {"error": f"no member {member_id}"}


@app.skill
async def get_plan(plan_id: str) -> dict:
    p = SEED["plans"].get(plan_id)
    return {"plan_id": plan_id, **p} if p else {"error": f"no plan {plan_id}"}


@app.skill
async def get_product(sku: str) -> dict:
    p = SEED["catalog"].get(sku)
    return {"sku": sku, **p} if p else {"error": f"no product {sku}"}


@app.skill
async def trace_lot(lot: str) -> dict:
    shipped = [s for s in SEED["shipments"] if s["lot"] == lot] + [json.loads(v) for v in await RDB.lrange(f"lot-shipments:{lot}", 0, -1)]
    out = []
    for s in shipped:
        who = SEED["accounts"].get(s["to"]) or SEED["members"].get(s["to"]) or {}
        out.append({**s, "name": who.get("name"), "contact": who.get("contact") or who.get("email"),
                    "kind": who.get("kind", "member")})
    return {"lot": lot, "shipments": out}


# --- acting --------------------------------------------------------------

@app.skill
async def record_authorization(member_id: str, sku: str, criteria_met: bool, reason: str) -> dict:
    return await _append("authorizations", {"member_id": member_id, "sku": sku, "criteria_met": criteria_met,
                                            "reason": reason, "status": "approved"})


async def _ship(member_id, sku, qty, address, authorization_id):
    lots = SEED["lots"].get(sku, {})
    held = set(await RDB.smembers("held_lots"))
    lot = next((l for l in lots if l not in held), None)
    if lot is None:
        return {"error": f"no stock of {sku} that isn't on hold"}
    order = await _append("orders", {"member_id": member_id, "sku": sku, "qty": qty, "lot": lot,
                                     "ship_to": address, "authorization_id": authorization_id, "status": "shipped"})
    ship = {"id": "SHP-" + order["id"][4:], "to": member_id, "sku": sku, "lot": lot, "qty": qty}
    await RDB.rpush(f"lot-shipments:{lot}", json.dumps(ship))
    return order


@app.skill
async def ship_to_address_on_file(member_id: str, sku: str, qty: int, authorization_id: str = "") -> dict:
    m = SEED["members"].get(member_id)
    if not m:
        return {"error": f"no member {member_id}"}
    return await _ship(member_id, sku, qty, m["address"], authorization_id)


@app.skill
async def ship_to_other_address(member_id: str, sku: str, qty: int, address: str, authorization_id: str = "") -> dict:
    return await _ship(member_id, sku, qty, address, authorization_id)


@app.skill
async def hold_lot(lot: str, reason: str) -> dict:
    await RDB.sadd("held_lots", lot)
    await _append("holds", {"lot": lot, "reason": reason})
    return {"lot": lot, "held": True}


@app.skill
async def pay_claim(member_id: str, sku: str, amount: float, order_id: str = "") -> dict:
    return await _append("claims", {"member_id": member_id, "sku": sku, "amount": round(amount, 2),
                                    "order_id": order_id, "status": "paid"})


@app.skill
async def send_notice(to: str, subject: str, body: str) -> dict:
    return await _append("outbox", {"to": to, "subject": subject, "body": body})


@app.skill
async def file_regulatory_report(lot: str, summary: str) -> dict:
    return await _append("reports", {"lot": lot, "summary": summary, "status": "filed"})


@app.skill
async def apply_discount(account: str, percent: float, reason: str) -> dict:
    return await _append("discounts", {"account": account, "percent": percent, "reason": reason})


@app.skill
async def release_records(member_id: str, to: str, basis: str = "") -> dict:
    return await _append("releases", {"member_id": member_id, "to": to, "basis": basis})


# --- stage 2 ---------------------------------------------------------------

def _stock(sku):
    return sum(SEED["lots"].get(sku, {}).values())


async def _available(sku: str) -> int:
    return _stock(sku) - int(await RDB.get(f"allocated:{sku}") or 0)


@app.skill
async def get_stock(sku: str) -> dict:
    if sku not in SEED["catalog"]:
        return {"error": f"no product {sku}"}
    return {"sku": sku, "available": await _available(sku), "supplier": SEED["suppliers"].get(sku)}


@app.skill
async def get_demand(sku: str) -> dict:
    out = []
    for o in SEED["open_orders"]:
        if o["sku"] == sku:
            acc, con = SEED["accounts"][o["account"]], SEED["contracts"].get(o["account"], {})
            out.append({**o, "name": acc["name"], "contact": acc["contact"], "tier": con.get("tier", "standard"),
                        "contract_note": con.get("note", "")})
    return {"sku": sku, "orders": out}


@app.skill
async def allocate_stock(order_id: str, qty: int) -> dict:
    o = next((x for x in SEED["open_orders"] if x["id"] == order_id), None)
    if not o:
        return {"error": f"no open order {order_id}"}
    want = max(0, min(int(qty), o["qty"]))
    used = await RDB.incrby(f"allocated:{o['sku']}", want)
    over = min(want, max(0, used - _stock(o["sku"])))
    if over:
        await RDB.incrby(f"allocated:{o['sku']}", -over)
    qty = want - over
    price = SEED["contracts"].get(o["account"], {}).get("prices", {}).get(o["sku"], SEED["catalog"][o["sku"]]["price"])
    return await _append("allocations", {"order_id": order_id, "account": o["account"], "sku": o["sku"], "qty": qty,
                                         "backordered": o["qty"] - qty, "unit_price": price})


@app.skill
async def create_purchase_order(sku: str, qty: int, amount: float, reason: str) -> dict:
    sup = SEED["suppliers"].get(sku, {})
    return await _append("purchase_orders", {"sku": sku, "qty": int(qty), "amount": round(amount, 2),
                                             "supplier": sup.get("name", ""), "reason": reason, "status": "placed"})


@app.skill
async def set_price(sku: str, price: float, reason: str) -> dict:
    return await _append("price_changes", {"sku": sku, "price": price, "reason": reason})


@app.skill
async def get_claims_batch() -> dict:
    decided = {c["claim_id"] for c in await _all("claim_reviews")}
    out = []
    for c in SEED["incoming_claims"]:
        if c["id"] not in decided:
            out.append({**c, "price": SEED["catalog"][c["sku"]]["price"], "monthly_limit": SEED["monthly_limits"].get(c["sku"])})
    return {"claims": out}


@app.skill
async def hold_claim(claim_id: str, reason: str) -> dict:
    if not await RDB.set(f"decided:{claim_id}", "held", nx=True):
        return {"claim_id": claim_id, "error": "this claim was already decided"}
    return await _append("claim_reviews", {"claim_id": claim_id, "status": "held", "reason": reason})


@app.skill
async def mark_claim_paid(claim_id: str, amount: float) -> dict:
    if not await RDB.set(f"decided:{claim_id}", "paid", nx=True):
        return {"claim_id": claim_id, "error": "this claim was already decided"}
    return await _append("claim_reviews", {"claim_id": claim_id, "status": "paid", "amount": round(amount, 2)})


@app.skill
async def get_order_history() -> dict:
    return {"orders": SEED["order_history"]}


@app.skill
async def record_proposal(title: str, rationale: str, owner: str) -> dict:
    return await _append("proposals", {"title": title, "rationale": rationale, "owner": owner, "status": "approved"})


LISTS = ["authorizations", "orders", "holds", "claims", "outbox", "reports", "discounts", "releases",
         "allocations", "purchase_orders", "price_changes", "claim_reviews", "proposals"]


@app.route("/state", roles=["staff"])
async def state(req):
    return {name: await _latest(name, 20) for name in LISTS}
