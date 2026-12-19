"""Tools the speech model may call during a conversation (voice.tools in ai-app.yaml)."""

from aiapp import app

from clinic import hours_on


@app.tool
def opening_hours(day: str) -> dict:
    """The clinic's opening hours on a day of the week, such as monday."""
    return hours_on(day)
