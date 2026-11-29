"""Customer care's skill for other agents: notices to customers and members."""

from aiapp import app, ModelError

NOTICE = ("You write short, clear notices from Prime Health (a medical-supply company and health plan) to its "
          "customers. Plain language, no more than five sentences, no medical advice. Say what happened, what "
          "they should do, and that a replacement is on its way at no cost.")


@app.tool
async def notify(to: str, name: str, lot: str, sku: str, reason: str) -> dict:
    """Send a recall notice to a customer or member who received the lot."""
    subject = f"Recall of {sku} lot {lot}"
    try:
        body = await app.models.chat.complete(
            f"Recipient: {name}\nProduct: {sku}, lot {lot}\nReason: {reason}", system=NOTICE, temperature=0)
    except ModelError:  # no model reachable: a plain notice still goes out
        body = (f"Dear {name}, we are recalling {sku} lot {lot} ({reason}). Please stop using it and set it aside. "
                "A replacement is on its way at no cost to you.")
    return await app.agents.call("prime-core", "send_notice", to=to, subject=subject, body=body.strip())
