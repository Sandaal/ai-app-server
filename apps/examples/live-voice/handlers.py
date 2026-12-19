from clinic import HOURS


async def hours(req):
    """The week's opening hours, for the page."""
    return {"hours": HOURS}
