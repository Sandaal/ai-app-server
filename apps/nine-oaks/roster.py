"""The practice's patient register: 360 made-up people, always the same ones.

Faxes are matched against it. A few are there on purpose to be confused:
two Maria Lopez with the same birthday, and Jon Beck next to a John Beck
born the same day. Matching must ask a person about them, not guess."""
import random
import re
import unicodedata

import practice

FIRST = ["James", "Mary", "Robert", "Patricia", "Michael", "Linda", "David", "Barbara", "William", "Susan", "Carlos", "Lucia", "Ahmed", "Fatima", "Wei", "Mei",
         "Kwame", "Abena", "Ivan", "Olga", "Raj", "Priyanka", "Tomas", "Elena", "Samuel", "Grace", "Daniel", "Sofia", "Joseph", "Nadia", "Luis", "Carmen",
         "Peter", "Helen", "Omar", "Leila", "George", "Irene", "Frank", "Joan", "Hector", "Rosa", "Kofi", "Ama", "Yusuf", "Hana", "Arturo", "Teresa"]
LAST = ["Smith", "Johnson", "Garcia", "Martinez", "Brown", "Davis", "Lopez", "Wilson", "Anderson", "Thomas", "Hernandez", "Moore", "Jackson", "Lee", "Nguyen",
        "Patel", "Kim", "Mensah", "Novak", "Kowalski", "Haddad", "Sato", "Reyes", "Torres", "Rivera", "Flores", "Morales", "Ortiz", "Gutierrez", "Ramos",
        "Bauer", "Fischer", "Rossi", "Romano", "Ivanova", "Petrenko", "Adeyemi", "Okafor", "Banda", "Dlamini", "Murphy", "Walsh", "Shah", "Khan", "Ali"]
SIZE = 360


def make() -> dict:
    """id -> {name, born, member, insurer, home, phone}. The story's patients keep their ids."""
    rng = random.Random(27)
    out, seen = {}, set()
    for id, p in practice.PATIENTS.items():
        out[id] = {k: p[k] for k in ("name", "born", "member", "insurer", "home")} | {"phone": f"312-555-{1000 + len(out):04d}"}
        seen.add(p["name"])
    offices = list(practice.OFFICES)
    while len(out) < SIZE - 3:
        name = f"{rng.choice(FIRST)} {rng.choice(LAST)}"
        if name in seen:
            continue
        seen.add(name)
        n = len(out)
        insurer = practice.BOTH[n % 2]
        out[f"p{n:03d}"] = {"name": name, "born": f"{rng.randint(1938, 2019)}-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}",
                           "member": f"{'LK' if insurer.startswith('Lake') else 'PC'}-{270000 + n * 7}", "insurer": insurer,
                           "home": offices[n % len(offices)], "phone": f"312-555-{1000 + n:04d}"}
    # The look-alikes.
    out["twin-a"] = {"name": "Maria Lopez", "born": "1980-05-12", "member": "LK-270906", "insurer": "Lakeland PPO", "home": "Northgate", "phone": "312-555-1957"}
    out["twin-b"] = {"name": "Maria Lopez", "born": "1980-05-12", "member": "PC-270915", "insurer": "Prairie Choice HMO", "home": "Hillcrest", "phone": "312-555-1966"}
    out["john-beck"] = {"name": "John Beck", "born": practice.PATIENTS["jon"]["born"], "member": "PC-270924", "insurer": "Prairie Choice HMO", "home": "Station Road",
                        "phone": "312-555-1975"}
    return out


REGISTER = make()


def plain(name: str) -> str:
    """Lower case, no accents, no punctuation, no middle initials: "LÓPEZ, María J." -> "maria lopez"."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    if "," in s:  # "Lopez, Maria"
        last, _, first = s.partition(",")
        s = f"{first} {last}"
    words = [w for w in re.findall(r"[a-z]+", s) if len(w) > 1 and w not in ("mr", "mrs", "ms", "dr", "jr", "sr")]
    return " ".join(words)


def close(a: str, b: str) -> bool:
    """One or two letters apart (a typo, or a misread fax), but not the same."""
    a, b = plain(a), plain(b)
    if a == b or abs(len(a) - len(b)) > 2:
        return False
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1] <= 2
