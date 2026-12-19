from aiapp import Response, app
from tools import check_stock, delivery_days


async def ask(req):
    """POST /ask {"question": "..."}: the model thinks, uses the tools, then
    answers. ai-app.yaml sets the effort and sends the calls to the
    Responses API; nothing here depends on either."""
    question = str((req.json() or {}).get("question", "")).strip()
    if not question:
        return Response({"error": "send a question"}, status=400)
    result = await app.models.chat.run(
        question,
        tools=[check_stock, delivery_days],
        system="You are a shop assistant. Check stock and delivery with the tools before answering. Answer in two sentences at most.",
        max_steps=7,
    )
    return {"answer": result.text, "tools_used": [s["tool"] for s in result.steps]}
