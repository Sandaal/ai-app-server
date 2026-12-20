"""Referrals that can't be forgotten: see ai-app.yaml for who owns them."""
import json

from aiapp import Response, app


async def order(req):
    """A doctor orders a referral: {"order", "patient", "name", "specialty"}."""
    o = req.json()
    if not o.get("order") or not o.get("specialty"):
        return Response({"error": "order and specialty are needed"}, status=400)
    # The order number is the key: the same order sent twice is one promise.
    loop = await app.loops.open(
        "referral", key=o["order"], for_=o.get("patient"), title=f"See a specialist: {o['specialty']}", about=f"{o.get('name', '')}, {o['specialty']}",
        next="Choose a specialist and call the patient", tell=f"We're finding you an appointment for {o['specialty']}.")
    return {"referral": loop["id"], "new": loop["new"]}


async def booked(req):
    """The visit has a date: {"order", "with", "on"}. Nobody chases it before then."""
    b = req.json()
    try:
        loop = await app.loops.next(("referral", b["order"]), f"Ask {b['with']} for the letter", at=b["on"],
                                    tell=f"You're booked with {b['with']} on {b['on']}.")
    except LookupError:
        return Response({"error": f"no open referral for order {b['order']}"}, status=404)
    return {"next": loop["next"]}


async def letter(req):
    """A letter arrives: {"order", "file", "visited"}. It closes the referral it
    names; one that names none is for a person, never a guess."""
    a = req.json()
    loop = await app.loops.get(("referral", a.get("order") or "?"))
    if not loop:
        return {"filed": False, "why": "no open referral matches: a person must look"}
    if a.get("visited"):  # the letter itself says the patient was seen
        await app.loops.prove(loop, "visit", ref=a["file"])
    loop = await app.loops.prove(loop, "letter", ref=a["file"])
    return {"filed": True, "status": loop["status"], "missing": loop["missing"]}


async def on_loop(req):
    """The server calls this when a referral needs something."""
    e = req.json()
    loop = await app.loops.get(e["loop"])
    if not loop or (loop["status"] != "open" and e["event"] != "closed"):
        return {"done": "it ended meanwhile"}
    if e["event"] == "chase":
        await send(loop, e["event"], f"About your referral ({loop['title']}): shall we book it? Reply with a day that suits you.")
        await app.loops.note(loop, "Texted the patient to ask for a day")
    elif e["event"] == "next":
        await send(loop, e["event"], "How did your visit go? We'll ask for the doctor's letter.")
        await app.loops.note(loop, "Asked the specialist's office for the letter")
    elif e["event"] in ("late", "stuck"):
        await app.loops.say(loop, "Messages aren't moving this one: please call the patient.", to=loop["owner"]["role"])
    elif e["event"] == "closed":
        await send(loop, e["event"], "Your doctor has the specialist's letter. We'll call if anything needs doing.")
    return {"done": e["event"]}


async def send(loop, event, text):
    """A real app would text or call here. A job can run twice, so the field
    names the message: the same one is kept once."""
    field = f"{loop['id']}:{event}:{loop.get('chases', 0)}"
    await app.kv.hset("outbox", {field: json.dumps({"to": loop.get("for"), "text": text})})


async def outbox(req):
    return {"messages": [json.loads(m) for m in (await app.kv.hgetall("outbox")).values()]}
