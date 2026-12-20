"""A help desk whose prompt the server can tune: the code reads it, never hard-codes it."""
from aiapp import Response, app


async def ask(req):
    question = (req.json() or {}).get("question", "")
    if not question:
        return Response({"error": "send a question"}, status=400)
    prompt = await app.prompts.get("answer")  # during a live trial, some requests get the proposed text
    return {"answer": await app.models.chat.complete(question, system=prompt)}
