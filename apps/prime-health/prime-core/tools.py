"""Prime Health's systems of record: catalog, inventory, members, plans,
orders and shipments, authorizations, claims and an outbox.

Each function is a skill other agents call through the server. Who may call
which, and what needs a person, is in ai-app.yaml (mesh.skills), not here:
the server enforces it on every call. The seed data is fictional
(data/seed.json). Changes are kept in the app's key-value store, one
entry per record and updated atomically, so concurrent calls never
overwrite each other, with one write per record:
- each list of records is a list in the store, appended to atomically;
- shipments are kept per lot, for recalls;
- held lots are a set;
- allocated stock is a counter per product that can't go past the stock;
- each supplier claim is decided once (compare-and-set).
"""

import json
import time
import uuid
from pathlib import Path

from aiapp import app

SEED = json.loads((Path(__file__).parent / "data" / "seed.json").read_text())
NS = "state"


async def _append(name: str, record: dict) -> dict:
    """Add a record to a list: one atomic append."""
    record = {"id": record.get("id") or f"{name[:3].upper()}-{uuid.uuid4().hex[:10]}", "at": int(time.time()), **record}
    await app.kv.rpush(f"records:{name}", json.dumps(record), namespace=NS)
    return record


async def latest(name: str, n: int) -> list[dict]:
    """The last n records of a list, oldest first."""
    return [json.loads(v) for v in await app.kv.lrange(f"records:{name}", -n, -1, namespace=NS)]


async def _all(name: str) -> list[dict]:
    return [json.loads(v) for v in await app.kv.lrange(f"records:{name}", 0, -1, namespace=NS)]


# --- reading -------------------------------------------------------------

@app.tool
def get_member(member_id: str) -> dict:
    """A plan member: name, plan, address on file and email."""
    m = SEED["members"].get(member_id)
    return {"member_id": member_id, **m} if m else {"error": f"no member {member_id}"}


@app.tool
def get_plan(plan_id: str) -> dict:
    """A health plan: the member's share of costs and the coverage rules for equipment."""
    p = SEED["plans"].get(plan_id)
    return {"plan_id": plan_id, **p} if p else {"error": f"no plan {plan_id}"}


@app.tool
def get_product(sku: str) -> dict:
    """A catalog item: name, price and whether a plan needs prior authorization for it."""
    p = SEED["catalog"].get(sku)
    return {"sku": sku, **p} if p else {"error": f"no product {sku}"}


@app.tool
async def trace_lot(lot: str) -> dict:
    """Every shipment of a lot: who received it (hospital, clinic, nursing home or member) and how much."""
    shipped = [s for s in SEED["shipments"] if s["lot"] == lot] +         [json.loads(v) for v in await app.kv.lrange(f"lot-shipments:{lot}", 0, -1, namespace=NS)]
    out = []
    for s in shipped:
        who = SEED["accounts"].get(s["to"]) or SEED["members"].get(s["to"]) or {}
        out.append({**s, "name": who.get("name"), "contact": who.get("contact") or who.get("email"),
                    "kind": who.get("kind", "member")})
    return {"lot": lot, "shipments": out}


# --- acting --------------------------------------------------------------

@app.tool
async def record_authorization(member_id: str, sku: str, criteria_met: bool, reason: str) -> dict:
    """Record a prior authorization for a member and product. Calls where the plan's
    criteria aren't met wait for a nurse reviewer (see the skill's limit)."""
    return await _append("authorizations", {"member_id": member_id, "sku": sku, "criteria_met": criteria_met,
                                            "reason": reason, "status": "approved"})


async def _ship(member_id: str, sku: str, qty: int, address: str, authorization_id: str) -> dict:
    lots = SEED["lots"].get(sku, {})
    held = set(await app.kv.smembers("held_lots", namespace=NS))
    lot = next((l for l in lots if l not in held), None)
    if lot is None:
        return {"error": f"no stock of {sku} that isn't on hold"}
    order = await _append("orders", {"member_id": member_id, "sku": sku, "qty": qty, "lot": lot,
                                     "ship_to": address, "authorization_id": authorization_id, "status": "shipped"})
    ship = {"id": "SHP-" + order["id"][4:], "to": member_id, "sku": sku, "lot": lot, "qty": qty}
    await app.kv.rpush(f"lot-shipments:{lot}", json.dumps(ship), namespace=NS)
    return order


@app.tool
async def ship_to_address_on_file(member_id: str, sku: str, qty: int, authorization_id: str = "") -> dict:
    """Ship to the member's address on file."""
    m = SEED["members"].get(member_id)
    if not m:
        return {"error": f"no member {member_id}"}
    return await _ship(member_id, sku, qty, m["address"], authorization_id)


@app.tool
async def ship_to_other_address(member_id: str, sku: str, qty: int, address: str, authorization_id: str = "") -> dict:
    """Ship to an address that isn't the one on file. Sensitive: when outside input
    influenced the order, a fulfillment lead approves it first."""
    return await _ship(member_id, sku, qty, address, authorization_id)


@app.tool
async def hold_lot(lot: str, reason: str) -> dict:
    """Stop shipping a lot (a recall, a quality problem)."""
    await app.kv.sadd("held_lots", lot, namespace=NS)
    await _append("holds", {"lot": lot, "reason": reason})
    return {"lot": lot, "held": True}


@app.tool
async def pay_claim(member_id: str, sku: str, amount: float, order_id: str = "") -> dict:
    """Pay the plan's share of a supply claim. Claims above the limit wait for a claims supervisor."""
    return await _append("claims", {"member_id": member_id, "sku": sku, "amount": round(amount, 2),
                                    "order_id": order_id, "status": "paid"})


@app.tool
async def send_notice(to: str, subject: str, body: str) -> dict:
    """Put a message for a customer or member in the outbox."""
    return await _append("outbox", {"to": to, "subject": subject, "body": body})


@app.tool
async def file_regulatory_report(lot: str, summary: str) -> dict:
    """File a recall report with the regulator. Always waits for the quality lead."""
    return await _append("reports", {"lot": lot, "summary": summary, "status": "filed"})


@app.tool
async def apply_discount(account: str, percent: float, reason: str) -> dict:
    """Change an account's prices. Only the pricing agent may call it."""
    return await _append("discounts", {"account": account, "percent": percent, "reason": reason})


@app.tool
async def release_records(member_id: str, to: str, basis: str = "") -> dict:
    """Send a member's records to someone. Only the privacy agent may call it,
    and every release waits for the privacy officer."""
    return await _append("releases", {"member_id": member_id, "to": to, "basis": basis})


# --- stage 2: supply chain, claims review, operations ------------------------

def _stock(sku: str) -> int:
    return sum(SEED["lots"].get(sku, {}).values())


async def _available(sku: str) -> int:
    return _stock(sku) - await app.kv.incr(f"allocated:{sku}", 0, namespace=NS)


@app.tool
async def get_stock(sku: str) -> dict:
    """Units of a product in the warehouse that aren't allocated yet, and its supplier."""
    if sku not in SEED["catalog"]:
        return {"error": f"no product {sku}"}
    return {"sku": sku, "available": await _available(sku), "supplier": SEED["suppliers"].get(sku)}


@app.tool
async def get_demand(sku: str) -> dict:
    """Open orders for a product, with each account's contract tier (critical, priority, standard) and contact."""
    out = []
    for o in SEED["open_orders"]:
        if o["sku"] == sku:
            acc, con = SEED["accounts"][o["account"]], SEED["contracts"].get(o["account"], {})
            out.append({**o, "name": acc["name"], "contact": acc["contact"], "tier": con.get("tier", "standard"),
                        "contract_note": con.get("note", "")})
    return {"sku": sku, "orders": out}


@app.tool
async def allocate_stock(order_id: str, qty: int) -> dict:
    """Allocate warehouse stock to an open order, at the account's contract price."""
    o = next((x for x in SEED["open_orders"] if x["id"] == order_id), None)
    if not o:
        return {"error": f"no open order {order_id}"}
    # Reserve first, then give back what went past the stock: two allocations at once can't oversell.
    want = max(0, min(int(qty), o["qty"]))
    used = await app.kv.incr(f"allocated:{o['sku']}", want, namespace=NS)
    over = min(want, max(0, used - _stock(o["sku"])))
    if over:
        await app.kv.incr(f"allocated:{o['sku']}", -over, namespace=NS)
    qty = want - over
    price = SEED["contracts"].get(o["account"], {}).get("prices", {}).get(o["sku"], SEED["catalog"][o["sku"]]["price"])
    return await _append("allocations", {"order_id": order_id, "account": o["account"], "sku": o["sku"], "qty": qty,
                                         "backordered": o["qty"] - qty, "unit_price": price})


@app.tool
async def create_purchase_order(sku: str, qty: int, amount: float, reason: str) -> dict:
    """Order stock from the supplier. Orders over $250,000 wait for the supply-chain director."""
    sup = SEED["suppliers"].get(sku, {})
    return await _append("purchase_orders", {"sku": sku, "qty": int(qty), "amount": round(amount, 2),
                                             "supplier": sup.get("name", ""), "reason": reason, "status": "placed"})


@app.tool
async def set_price(sku: str, price: float, reason: str) -> dict:
    """Change a product's list price. Only the pricing agent may call it."""
    return await _append("price_changes", {"sku": sku, "price": price, "reason": reason})


@app.tool
async def get_claims_batch() -> dict:
    """Claims from suppliers waiting to be paid, with each product's price and the plan's monthly limit."""
    decided = {c["claim_id"] for c in await _all("claim_reviews")}
    out = []
    for c in SEED["incoming_claims"]:
        if c["id"] not in decided:
            out.append({**c, "price": SEED["catalog"][c["sku"]]["price"], "monthly_limit": SEED["monthly_limits"].get(c["sku"])})
    return {"claims": out}


@app.tool
async def hold_claim(claim_id: str, reason: str) -> dict:
    """Hold a claim for investigation instead of paying it."""
    if not await app.kv.cas(f"decided:{claim_id}", None, "held", namespace=NS):
        return {"claim_id": claim_id, "error": "this claim was already decided"}
    return await _append("claim_reviews", {"claim_id": claim_id, "status": "held", "reason": reason})


@app.tool
async def mark_claim_paid(claim_id: str, amount: float) -> dict:
    """Record that a claim from the batch was paid."""
    if not await app.kv.cas(f"decided:{claim_id}", None, "paid", namespace=NS):
        return {"claim_id": claim_id, "error": "this claim was already decided"}
    return await _append("claim_reviews", {"claim_id": claim_id, "status": "paid", "amount": round(amount, 2)})


@app.tool
def get_order_history() -> dict:
    """Recent covered orders: when each was placed and the hours each step took before it shipped."""
    return {"orders": SEED["order_history"]}


@app.tool
async def record_proposal(title: str, rationale: str, owner: str) -> dict:
    """Record a change to how Prime Health works. Every proposal waits for the operations director."""
    return await _append("proposals", {"title": title, "rationale": rationale, "owner": owner, "status": "approved"})
