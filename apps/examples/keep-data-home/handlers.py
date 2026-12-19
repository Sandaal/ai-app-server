import aiapp
from aiapp import app

SYSTEM = "You are Ava, the HR assistant of Contoso. Answer in two sentences at most."


async def ask(req):
    """Any question. The server decides where it may be answered: a question
    with a name, an address, an email or a salary stays on your machines."""
    question = (req.json() or {}).get("question", "")
    if not question:
        return aiapp.Response({"error": "question is required"}, status=400)
    try:
        return {"answer": await app.models.chat.complete(question, system=SYSTEM)}
    except aiapp.ModelError as e:   # nothing allowed could take it, such as home being down
        return aiapp.Response({"error": str(e)}, status=503)


async def review(req):
    """Performance reviews never leave, whatever they hold."""
    text = (req.json() or {}).get("text", "")
    summary = await app.models.chat.complete(f"Summarize this review in three points:\n\n{text}", system=SYSTEM, residency="home")
    return {"summary": summary}
