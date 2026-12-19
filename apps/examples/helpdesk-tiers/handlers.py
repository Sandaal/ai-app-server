import aiapp
from aiapp import app

SYSTEM = "You are the IT help desk. Answer briefly. End with the answer itself."


async def ask(req):
    """A question to the help desk. The model "chat" has tiers: the server
    compares the question with the examples in tiers.yaml and sends it to the
    small model or the big one. The trace says which, and why."""
    question = (req.json() or {}).get("question", "")
    if not question:
        return aiapp.Response({"error": "question is required"}, status=400)
    return {"answer": await app.models.chat.complete(question, system=SYSTEM)}
