from aiapp import Response, app

SENT = []  # stands in for an email service


def send_email(to: str, text: str) -> bool:
    SENT.append((to, text))
    return True


async def reply(req):
    """POST /reply {"message": "...", "email": "..."}: drafts a reply and
    emails it. During a rollout, the new version first gets shadow copies of
    calls: the server skips their writes and refuses tool calls, but it can't
    see an outside email API, so the handler checks req.shadow itself."""
    body = req.json() or {}
    message = str(body.get("message", "")).strip()
    if not message:
        return Response({"error": "send a message"}, status=400)
    text = await app.models.chat.complete(
        message,
        system="You answer customer messages for a bicycle shop. Be brief and offer a next step.",
        max_tokens=270,
    )
    emailed = False
    if body.get("email") and not req.shadow:  # a shadow copy's answer is thrown away: send nothing
        emailed = send_email(body["email"], text)
    return {"reply": text.strip(), "emailed": emailed}
