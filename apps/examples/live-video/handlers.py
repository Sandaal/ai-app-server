RULES = [
    "Hard hats on everywhere past the gate.",
    "High-visibility vests near moving vehicles.",
    "Nobody under a suspended load.",
]


async def rules(req):
    """The site's rules, shown on the page."""
    return {"rules": RULES}
