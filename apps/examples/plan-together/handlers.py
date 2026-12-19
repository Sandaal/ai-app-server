import json

from aiapp import Response, app, ui_page

# What the model drafts from: last quarter's numbers for each store.
STORES = {
    "16": {"store": "16", "staff": 16, "hours_a_week": 34, "wage": 18, "sales_last_quarter": 450000},
    "25": {"store": "25", "staff": 25, "hours_a_week": 36, "wage": 18, "sales_last_quarter": 720000},
}


async def draft(req):
    """POST /draft {"store": "16"}: a budget page with a calculator, drafted by
    the model from the store's numbers. Save it with POST /_pages; the team then
    changes it together."""
    store = STORES.get(str((req.json() or {}).get("store", "")))
    if not store:
        return Response({"error": "store is 16 or 25"}, status=400)
    page = await app.models.chat.ui(
        "A one-page budget for next quarter: a heading, a short text on what to decide, "
        "a calculator for staff costs (inputs staff, hours a week and wage per hour; results "
        "a week and a quarter of 13 weeks, as money; its button saves the plan with /save), "
        "and a list of open questions.",
        data=store,
    )
    return ui_page(page)


async def save(req):
    """The calculator's button: keeps the numbers the team settled on."""
    plan = req.json() or {}
    results = plan.get("results") or {}
    if not isinstance(results, dict) or not results:
        return Response({"error": "send the calculator's values"}, status=400)
    await app.kv.put("last_plan", json.dumps(plan))
    return {"saved": True, "results": results}
