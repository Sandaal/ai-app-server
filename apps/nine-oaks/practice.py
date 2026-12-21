"""Nine Oaks Family Medicine: offices, people and patients. All made up."""
import datetime

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("America/Chicago")
except Exception:  # no time zone data on this machine
    TZ = datetime.timezone(datetime.timedelta(hours=-6))

SLOT = 20                                  # minutes
HOURS = [(9, 0, 12, 0), (13, 0, 17, 0)]    # every office, Monday to Friday
OFFICES = {  # miles east and north of the middle of town
    "Oak Street": (0, 0), "Riverside": (3.2, 2.4), "Lakeview": (6, 1), "Elm Park": (-4, 2),
    "Northgate": (1, 8), "Station Road": (-2, -5), "Hillcrest": (-7, -4)}
BOTH, LAKE, PRAIRIE = ["Lakeland PPO", "Prairie Choice HMO"], ["Lakeland PPO"], ["Prairie Choice HMO"]
# id: name, office, insurers taken, takes new patients
CLINICIANS = {
    "lind": ("Dr. Maya Lind", "Oak Street", BOTH, True), "shah": ("Dr. Anil Shah", "Oak Street", PRAIRIE, True), "cole": ("Jo Cole, NP", "Oak Street", BOTH, True),
    "osei": ("Dr. Amara Osei", "Riverside", BOTH, True), "park": ("Dr. Min Park", "Riverside", PRAIRIE, True), "reyes": ("Nico Reyes, NP", "Riverside", BOTH, False),
    "hart": ("Dr. Ellen Hart", "Lakeview", BOTH, True), "voss": ("Dr. Karl Voss", "Lakeview", BOTH, False), "adeyemi": ("Dr. Tola Adeyemi", "Lakeview", LAKE, True),
    "brandt": ("Dr. Ida Brandt", "Elm Park", BOTH, True), "ngo": ("Dr. Linh Ngo", "Elm Park", PRAIRIE, True),
    "ferris": ("Dr. Owen Ferris", "Northgate", BOTH, True), "malik": ("Dr. Sana Malik", "Northgate", BOTH, True), "dunn": ("Pat Dunn, NP", "Northgate", BOTH, True),
    "costa": ("Dr. Rui Costa", "Station Road", BOTH, True), "weiss": ("Dr. Lea Weiss", "Station Road", BOTH, True),
    "okoro": ("Dr. Ada Okoro", "Hillcrest", BOTH, True), "blake": ("Dr. Sam Blake", "Hillcrest", PRAIRIE, True)}
FULL = {"Oak Street"}                      # booked solid for the first days, so the search must look further
STAFF = {  # sign-in name: name shown, role, office (None: all), clinician id
    "priya": ("Priya Nair", "front-desk", None, None), "osei": ("Dr. Amara Osei", "doctor", "Riverside", "osei"),
    "grace": ("Grace Lin", "biller", None, None), "dana": ("Dana Whitlock", "manager", None, None),
    "luis": ("Luis Ortega", "referrals", None, None), "marcus": ("Marcus Bell", "nurse", None, None),
    "tess": ("Tess Moreau", "records", None, None), "nadia": ("Nadia Brooks", "office", "Riverside", None),
    "ruth": ("Ruth Abara", "compliance", None, None)}
PATIENTS = {
    "rosa": {"name": "Rosa Delgado", "born": "1972-03-06", "sex": "Female", "lang": "es", "home": "Oak Street", "doctor": "lind",
             "insurer": "Prairie Choice HMO", "member": "PC-270018", "street": "18 Pine Road", "phone": "+1 312 555 0113",
             "about": "Takes one tablet for blood pressure (lisinopril). Her mother has an irregular heartbeat.", "from": "Oak Street records, August 2026"},
    "jon": {"name": "Jon Beck", "born": "1961-07-18", "sex": "Male", "lang": "en", "home": "Riverside", "doctor": "osei",
            "insurer": "Lakeland PPO", "member": "LK-450081", "street": "27 Mill Lane", "phone": "+1 312 555 0122", "about": "High blood pressure, well controlled.", "from": "Riverside records"},
    "ana": {"name": "Ana Petrov", "born": "1958-09-27", "sex": "Female", "lang": "en", "home": "Lakeview", "doctor": "hart",
            "insurer": "Lakeland PPO", "member": "LK-450162", "street": "9 Shore Drive", "phone": "+1 312 555 0131", "about": "Blood pressure check overdue.", "from": "Lakeview records"}}
# Other patients whose heart monitor the same insurer refused for the same reason.
OTHERS = ["Sam Okafor", "Amy Cole", "Leo Grant", "Mina Aziz", "Marta Ruiz", "Ravi Menon", "Elsa Boyd", "Tom Yates", "June Park"]
SERVICES = {"visit": ("Office visit", 180), "monitor": ("Heart monitor, 14 days", 450), "blood": ("Blood tests", 90)}
COPAY = 27
SPECIALIST = {"name": "Lakeshore Heart", "doctor": "Dr. Hale", "takes": BOTH, "speaks": ["en", "es"]}
# What the nurses wrote: any of these stops the AI. Matching too much is the safe mistake.
WARNING = ["chest pain", "chest pressure", "pressure in my chest", "chest hurts", "can't breathe", "cannot breathe", "can not breathe", "trouble breathing", "short of breath",
           "fainted", "passed out", "stroke", "face drooping", "slurred", "heavy bleeding", "won't stop bleeding", "kill myself", "suicide", "end my life", "overdose",
           "throat is swelling", "dolor de pecho", "dolor en el pecho", "presión en el pecho", "presion en el pecho", "me duele el pecho", "no puedo respirar", "me falta el aire",
           "falta de aire", "me desmay", "derrame", "sangrando mucho", "quiero morir", "suicid", "matarme"]
EMERGENCY = {"en": "This could be an emergency. Please call 911 now. I've told a nurse, who will call you.",
             "es": "Esto puede ser una emergencia. Llame al 911 ahora. Ya avisé a una enfermera, que la llamará."}


def now() -> datetime.datetime:
    return datetime.datetime.now(TZ)


def slots():
    """Start times of a working day, in minutes since midnight."""
    for h1, m1, h2, m2 in HOURS:
        yield from range(h1 * 60 + m1, h2 * 60 + m2, SLOT)


def hhmm(m: int) -> str:
    return f"{m // 60:02d}:{m % 60:02d}"


def minutes(t: str) -> int:
    return int(t[:2]) * 60 + int(t[3:5])


def workdays(n: int, start: datetime.date | None = None) -> list[str]:
    d, out = start or now().date(), []
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d += datetime.timedelta(days=1)
    return out


def miles(a: str, b: str) -> int:
    (x, y), (u, v) = OFFICES[a], OFFICES[b]
    return round(((x - u) ** 2 + (y - v) ** 2) ** 0.5)


def day_words(date: str, lang: str = "en") -> str:
    d = datetime.date.fromisoformat(date)
    if d == now().date():
        return "hoy" if lang == "es" else "today"
    if lang == "es":
        dias = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
        mes = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
        return f"el {dias[d.weekday()]} {d.day} de {mes[d.month - 1]}"
    return f"{d:%A, %b} {d.day}"


def clock(t: str) -> str:
    m = minutes(t)
    return f"{(m // 60 - 1) % 12 + 1}:{m % 60:02d} {'am' if m < 720 else 'pm'}"
