"""Supply chain's skill for others, including partners' agents over A2A."""

from aiapp import app


@app.tool
async def availability(sku: str) -> dict:
    """How many units of a product can ship now, and the supplier's lead time for more."""
    stock = await app.agents.call("prime-core", "get_stock", sku=sku)
    if "error" in stock:
        return stock
    return {"sku": sku, "available_now": stock["available"], "restock_days": (stock.get("supplier") or {}).get("lead_days")}
