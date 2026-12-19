import aiapp
from aiapp import app


async def ask(req):
    """A question to the bank's assistant. The server adds the style guide,
    the tone for the caller's role and the tone the caller chose at /_tone;
    the handler doesn't need to know any of it."""
    body = req.json() or {}
    question = body.get("question", "")
    if not question:
        return aiapp.Response({"error": "question is required"}, status=400)
    # A page may also pass the tone for one answer: "brief", "steps", "plain".
    tone = body.get("tone")
    return {"answer": await app.models.chat.complete(question, tone=tone)}
