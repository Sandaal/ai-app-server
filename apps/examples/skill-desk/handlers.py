"""An order desk that learns skills from solved work."""
from aiapp import Response, SkillNotReady, app

# Stand-ins for your order system.
ORDERS = {"A-1": "pending", "B-2": "shipped", "C-3": "shipped", "D-4": "pending"}


def lookup_order(order: str) -> dict:
    """Find an order: its status and customer."""
    order = order.upper()
    if order not in ORDERS:
        raise ValueError(f"no order {order}")
    return {"id": order, "status": ORDERS[order], "customer": "cus_" + order}


def cancel(order: str) -> dict:
    """Cancel an order that hasn't shipped."""
    return {"cancelled": order}


def return_label(order: str, customer: str) -> dict:
    """Make a return label for an order that has shipped."""
    return {"label": "RL-" + order}


TOOLS = [lookup_order, cancel, return_label]
TASK = ("Cancel order {order}. Look it up first. If it hasn't shipped, cancel it. "
        "If it has shipped, make a return label instead and give its number.")


async def cancel_order(order: str, solve: bool = False):
    """The approved skill if there is one; otherwise a model solves it, and the run is proposed.
    solve=True has the model solve it anyway: a run that went another way (a shipped order)
    becomes a new version with a branch, for a person to approve."""
    if not solve:
        try:
            return await app.skills.run("cancel-order", {"order": order}, tools=TOOLS), "skill"
        except SkillNotReady:
            pass
    r = await app.models.chat.run(TASK.format(order=order), tools=TOOLS)
    p = await app.skills.propose("cancel-order", r, inputs={"order": order},
                                 description="Cancel an order, or send a return label once it has shipped")
    return r, "model" if p.unchanged else f"model (proposed version {p.version})"


async def cancel(req):
    body = req.json() or {}
    order = body.get("order", "")
    if not order:
        return Response({"error": "send an order"}, status=400)
    r, by = await cancel_order(order, bool(body.get("solve")))
    return {"answer": r.text, "by": by}


async def ask(req):
    """A free-text request: a model chooses the skill, or none."""
    text = (req.json() or {}).get("text", "")
    if not text:
        return Response({"error": "send text"}, status=400)
    r = await app.skills.handle(text, tools=TOOLS)
    if r is not None:
        return {"answer": r.text, "by": "skill"}
    r = await app.models.chat.run(text, tools=TOOLS)
    return {"answer": r.text, "by": "model"}
