from aiapp import Response, app


async def ask(req):
    """POST /ask {"question": "..."}: answers with what the app remembers
    about the caller, then keeps the question as an episode. A model turns
    episodes into facts every 18 hours; recall finds them by meaning."""
    question = str((req.json() or {}).get("question", "")).strip()
    if not question:
        return Response({"error": "send a question"}, status=400)
    known = await app.memory.recall(question, kinds=["fact", "episode"], limit=7)
    notes = "\n".join(f"- {m.text}" for m in known) or "- nothing yet"
    answer = await app.models.chat.complete(
        question,
        system="You are a cooking assistant. What you know about this person:\n" + notes
        + "\nUse it when it matters. Answer in at most three sentences.",
        max_tokens=270,
    )
    await app.memory.remember(f"Asked: {question}")
    return {"answer": answer.strip(), "remembered": [m.text for m in known]}
