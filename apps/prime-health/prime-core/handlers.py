"""The demo page's view of the systems of record (staff only)."""

import json

from aiapp import app

LISTS = ["authorizations", "orders", "holds", "claims", "outbox", "reports", "discounts", "releases",
         "allocations", "purchase_orders", "price_changes", "claim_reviews", "proposals"]


async def state(req):
    out = {}
    for name in LISTS:
        raw = await app.kv.get(name, namespace="state")
        out[name] = json.loads(raw)[-20:] if raw else []
    return out
