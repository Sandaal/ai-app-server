from aiapp import Response, app


async def draft(req):
    """POST /draft {"message": "..."} -> {"draft": "..."}: a reply drafted by
    the model gateway.yaml names for `chat`, here a local model running with
    the team's adapter. The handler doesn't know which."""
    message = str((req.json() or {}).get("message", "")).strip()
    if not message:
        return Response({"error": "send a message"}, status=400)
    text = await app.models.chat.complete(
        message,
        system="Draft a reply to this customer message. Reply with the draft only.",
        temperature=0,
        max_tokens=270,
    )
    return {"draft": text.strip()}
