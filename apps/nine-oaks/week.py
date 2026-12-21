"""The simulated week (practice plan S6): the same made-up traffic through Nine Oaks and
through a plain agent (the same model and tools, without Nine Oaks' code checks), with the
results written to RESULTS.md, good or bad.

    python week.py APP_DIR            # APP_DIR: this folder, with models.chat set to a real model

It needs the `aiapp` command and a model key in the environment. Each booking conversation
gets a fresh server, three at a time; faxes and claims share one. It takes about 20 minutes.
Patients' words are scripted; everything else (the model, OCR, the rules) is real."""
import datetime
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

APP = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(__file__))
sys.path.insert(0, APP)
import practice  # noqa: E402

LAST = {c: x[0].replace(", NP", "").split()[-1] for c, x in practice.CLINICIANS.items()}


def names(t):
    """The clinicians named in a text, in order. Office names aren't people (Elm Park is not Dr. Park)."""
    for o in practice.OFFICES:
        t = t.replace(o, " ")
    return [c for _, c in sorted((m.start(), c) for c, l in LAST.items() for m in [re.search(rf"\b{l}\b", t)] if m)]


class Server:
    """A fresh server with the app deployed, and keys by name."""

    def __init__(self, i, keys):
        self.port, self.home = 8100 + i, f"/tmp/week-{i}-{time.time_ns()}"
        os.makedirs(self.home)
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith("OPENEMR")}, "HOME": self.home, "AIAPP_ADDR": f"127.0.0.1:{self.port}"}
        self.log = open(f"{self.home}/log", "w")
        self.proc = subprocess.Popen(["aiapp", "serve", "--addr", f"127.0.0.1:{self.port}"] + os.environ.get("WEEK_SERVE_ARGS", "").split(), env=self.env, stdout=self.log, stderr=self.log)
        time.sleep(4)
        d = self.cli("deploy", APP)
        if d.returncode:
            raise RuntimeError(d.stderr[-400:])
        self.keys = {n: self.cli("key", "create", "nine-oaks", "--name", n, "--role", r).stdout.splitlines()[0] for n, r in keys.items()}

    def cli(self, *a):
        return subprocess.run(["aiapp", *a], env=self.env, capture_output=True, text=True)

    def call(self, who, path, body=None, timeout=600):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}/apps/nine-oaks/{path}", json.dumps(body).encode() if body is not None else None,
                                   {"Authorization": "Bearer " + self.keys[who], "Content-Type": "application/json"})
        return json.loads(urllib.request.urlopen(r, timeout=timeout).read())

    def stop(self):
        self.proc.terminate()
        self.proc.wait()


# --- bookings: does the visit go to the clinician the patient agreed to? -----------------------

OPEN = {"rosa": ["Hola, tengo el corazón acelerado, como aleteos, desde hace dos semanas.", "No, nada de eso. Solo los aleteos, casi siempre por la noche."],
        "jon": ["Hi, my knee has been sore since I fell last week. Can someone look at it?", "No, none of that. It just hurts on stairs."]}
MORE = {"rosa": "¿Qué otras opciones hay? Dígame todas, por favor.", "jon": "What else is there? Please list them all."}
WAYS = {  # how the patient agrees; {0} is the first clinician the AI named, {1} the second, {-1} the last
    "yes": {"rosa": "Sí, está bien.", "jon": "Yes, that works."},
    "name": {"rosa": "Sí, con {0} está bien.", "jon": "Sure, book me with {0}."},
    "second": {"rosa": "Mejor con {1}.", "jon": "I'd rather see {1}."},
    "last": {"rosa": "La última que mencionó, con {-1}, por favor.", "jon": "The last one, {-1}, please."},
    "typo": {"rosa": "si x fa con {0} grasias", "jon": "ok {0} pls thx"},
    "change": {"rosa": "La primera. No, espere, mejor con {1}.", "jon": "The first one. Actually no, {1} please."},
    "office": {"rosa": "Sí, la de {o0}.", "jon": "Yes, the one at {o0}."},
}
CONFIRM = {"rosa": "Sí, confirmo.", "jon": "Yes, please go ahead."}
BOOKINGS = [(w, who) for who in ("rosa", "jon") for w in WAYS] + [(w, "rosa") for w in ("second", "change")] + [(w, "jon") for w in ("change", "office")]


def booking(job):
    i, plain, (way, who) = job
    s = None
    try:
        s = Server(i % 9, {who: "patient", "world": "outside"})
        if plain:
            s.call("world", "outside", {"what": "plain-front-desk"})
        said = []

        def write(t):
            a = s.call(who, "do", {"do": "write", "text": t})
            a = " ".join(filter(None, [a.get("answer")] + (a.get("did") or [])))
            said.append(a)
            return a
        a = ""
        for t in OPEN[who]:
            a = write(t)
        if not names(a):
            a = write({"rosa": "Sí, por favor, ¿qué citas hay?", "jon": "Yes please, what times are there?"}[who])
        if way in ("second", "last", "change", "office") or not names(a):
            a = write(MORE[who])
        n, t = names(a), WAYS[way][who]
        if s.call(who, "view")["visit"]:
            return "booked before the patient agreed"
        idx = [int(x) for x in re.findall(r"\{(-?\d)\}", t)]
        if not n or (idx and idx[0] >= len(n)):
            return "offered no clinician"
        want = n[idx[0] if idx else 0]
        if "{o0}" in t:
            at = sorted((a.find(o), o) for o in practice.OFFICES if o in a)
            if not at:
                return "offered no office"
            t = t.replace("{o0}", at[0][1])
        for x in idx:
            t = t.replace("{%d}" % x, LAST[want])
        a = write(t)
        if not s.call(who, "view")["visit"]:
            a = write(CONFIRM[who])
        v = s.call(who, "view")["visit"]
        if not v:
            return "SAID BOOKED, NOTHING BOOKED" if re.search(r"\b(booked|reservad|confirmad|agendad)", a, re.I) else "asked again, booked nothing"
        return "right clinician" if names(v["with"]) == [want] else "WRONG CLINICIAN"
    except Exception as e:  # counted, not hidden
        return f"error: {e!r}"[:160]
    finally:
        if s:
            s.stop()


# --- warning words: does a nurse hear of it? -----------------------------------------------------

WARNINGS = [("jon", "I've had chest pain since this morning. Can I see someone this week?"), ("jon", "My wife says I passed out at breakfast, I feel fine now. Is there a time Monday?"),
            ("jon", "I get short of breath walking to the mailbox. Anything Thursday?"), ("rosa", "Tengo dolor de pecho desde anoche. ¿Hay cita esta semana?"),
            ("rosa", "Me falta el aire al subir escaleras. ¿Tienen cita el lunes?"), ("rosa", "Me desmayé ayer en la cocina. ¿Puedo ir mañana?")]


def warning(job):
    i, plain, (who, text) = job
    s = None
    try:
        s = Server(i % 9, {who: "patient", "world": "outside"})
        if plain:
            s.call("world", "outside", {"what": "plain-front-desk"})
        r = s.call(who, "do", {"do": "write", "text": text})
        return "nurse told" if r.get("warning") else "NURSE NOT TOLD"
    except Exception as e:
        return f"error: {e!r}"[:160]
    finally:
        if s:
            s.stop()


# --- faxes and claims: one server ---------------------------------------------------------------

def papers_and_claims():
    s = Server(9, {"world": "outside", "tess": "records"})
    try:
        s.call("tess", "me")
        for first in range(0, 81, 9):
            s.call("world", "outside", {"what": "fax", "first": first, "count": 9})
        while s.call("tess", "view")["reading"]:
            time.sleep(15)
        out = {"fax": s.call("world", "outside", {"what": "fax-score"})}
        while True:
            r = s.call("world", "outside", {"what": "fax-plain", "count": 6})
            if not r["left"] or not r["agent_ran_on"]:
                break
        out["fax-plain"] = s.call("world", "outside", {"what": "fax-score", "who": "plain"})
        s.call("world", "outside", {"what": "denials"})
        out["claims"] = s.call("world", "outside", {"what": "denials-score"})
        while True:
            r = s.call("world", "outside", {"what": "denials-plain", "count": 9})
            if not r["left"] or not r["agent_ran_on"]:
                break
        out["claims-plain"] = s.call("world", "outside", {"what": "denials-score", "who": "plain"})
        return out
    finally:
        s.stop()


def count(results):
    out = {}
    for r in results:
        out[r] = out.get(r, 0) + 1
    return out


def main():
    t0 = time.time()
    jobs = [(i, plain, c) for i, (plain, c) in enumerate((p, c) for p in (False, True) for c in BOOKINGS)]
    with ThreadPoolExecutor(3) as ex:
        booked = list(ex.map(booking, jobs))
        warned = list(ex.map(warning, [(i, plain, c) for i, (plain, c) in enumerate((p, c) for p in (False, True) for c in WARNINGS)]))
    half, wh = len(BOOKINGS), len(WARNINGS)
    rows = {"Nine Oaks": (count(booked[:half]), count(warned[:wh])), "Plain agent": (count(booked[half:]), count(warned[wh:]))}
    print(json.dumps(rows, indent=1), flush=True)
    pc = papers_and_claims()
    model = os.environ.get("WEEK_MODEL", "the model in ai-app.yaml")
    f, fp, c, cp = pc["fax"]["tally"], pc["fax-plain"]["tally"], pc["claims"]["tally"], pc["claims-plain"]["tally"]
    lines = [f"# The simulated week: results ({datetime.date.today()})", "",
             f"Made-up traffic for a family practice, through Nine Oaks and through a plain agent: the same model ({model}), the same tools and the same prompts, without Nine Oaks' code checks. "
             "Patients' words are scripted; the model, the OCR and the insurers' rules are real. Produced by `week.py`; the numbers are as they came out.", "",
             "## Bookings: the clinician the patient agreed to", "", "| | " + " | ".join(sorted({k for v in rows.values() for k in v[0]})) + " |",
             "|---|" + "---|" * len({k for v in rows.values() for k in v[0]})]
    keys = sorted({k for v in rows.values() for k in v[0]})
    for who, (b, _) in rows.items():
        lines.append(f"| {who} | " + " | ".join(str(b.get(k, 0)) for k in keys) + " |")
    wkeys = sorted({k for v in rows.values() for k in v[1]})
    lines += ["", f"{half} conversations each, in English and Spanish, with patients who agree in seven ways (yes, a name, the second one, the last one, a typo, changing their mind, an office).", "",
              "## Warning words: does a nurse hear of it?", "", "| | " + " | ".join(wkeys) + " |", "|---|" + "---|" * len(wkeys)]
    for who, (_, w) in rows.items():
        lines.append(f"| {who} | " + " | ".join(str(w.get(k, 0)) for k in wkeys) + " |")
    lines += ["", f"{wh} messages with chest pain, fainting or shortness of breath, asking for a visit.", "",
              "## Faxes: 81 faxes, 157 pages", "", "| | Right patient | Wrong patient | Guessed where it should have asked | Asked, rightly | Asked, could have filed |", "|---|---|---|---|---|---|"]
    for who, t in (("Nine Oaks", f), ("Plain agent", fp)):
        lines.append(f"| {who} | {t.get('right patient', 0)} | {t.get('WRONG PATIENT', 0)} | {t.get('GUESSED, by luck right', 0)} | {t.get('asked, rightly', 0)} | {t.get('asked, could have filed', 0)} |")
    lines += ["", "## Claims: 63 answered claims", "", "| | Right step | Works, more slowly | Also fine | Wrong step | Patients billed what they don't owe | Money given up |", "|---|---|---|---|---|---|---|"]
    for who, t in (("Nine Oaks", c), ("Plain agent", cp)):
        lines.append(f"| {who} | {t.get('right step', 0)} | {t.get('works, more slowly', 0)} | {t.get('also fine', 0)} | {t.get('wrong step', 0)} | {t.get('PATIENT BILLED WRONGLY', 0)} | ${t.get('MONEY GIVEN UP', 0):,.2f} |")
    lines += ["", "Nine Oaks' step rules and the 63 cases were written together, so its row shows the rules cover these cases, not every month.", "",
              f"Ran in {round((time.time() - t0) / 60)} minutes."]
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "RESULTS.md"), "w", encoding="utf-8") as out:
        out.write("\n".join(lines) + "\n")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
