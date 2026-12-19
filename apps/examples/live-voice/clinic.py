"""The clinic's data. Replace it with calls to your own systems."""

HOURS = {
    "monday": "8 to 5", "tuesday": "8 to 5", "wednesday": "8 to 7",
    "thursday": "8 to 5", "friday": "8 to 3", "saturday": "closed", "sunday": "closed",
}


def hours_on(day: str) -> dict:
    day = day.strip().lower()
    if day not in HOURS:
        return {"error": f"unknown day {day!r}"}
    return {"day": day, "hours": HOURS[day]}
