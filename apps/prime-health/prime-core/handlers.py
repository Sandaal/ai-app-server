"""The demo page's view of the systems of record (staff only): the latest 20
records of each list, and how many each list holds."""

from aiapp import app

from tools import NS, latest

LISTS = ["authorizations", "orders", "holds", "claims", "outbox", "reports", "discounts", "releases",
         "allocations", "purchase_orders", "price_changes", "claim_reviews", "proposals"]


async def state(req):
    out = {name: await latest(name, 20) for name in LISTS}
    out["counts"] = {name: await app.kv.len(f"records:{name}", namespace=NS) for name in LISTS}
    return out
