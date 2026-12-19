"""The shop's tools. The model reads each docstring to decide when to call it."""

STOCK = {"grinder": 16, "kettle": 25, "scale": 7}
DAYS = {"north": 7, "south": 9}


def check_stock(product: str) -> dict:
    """Units in stock of a product (grinder, kettle or scale)."""
    return {"product": product, "in_stock": STOCK.get(product.lower())}


def delivery_days(region: str) -> dict:
    """Working days to deliver to a region (north or south)."""
    return {"region": region, "days": DAYS.get(region.lower())}
