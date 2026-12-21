"""Makes the multi-step question set for the knowledge-graph benchmark.

A made-up industry: 27 products, each made by one of 9 makers; each maker
buys a part from one of 9 suppliers and has a chief executive; each supplier
is based in a city. Every fact is in a different document: a product sheet
names its maker, a maker's profile names its supplier and chief executive, a
supplier's profile names its city. The names are made up, so a model can't
know the answers. Distractor documents name the same cities and people in
other roles.

27 questions, 9 of each kind:
  one step     "How many years of warranty does Product X have?"   (the product sheet)
  two steps    "Who is the chief executive of the company that makes X?"
  three steps  "In which city is the company that supplies the maker of X based?"

    python make_set.py            # writes set/docs/*.md and set/questions.json
"""

import json
import random
import shutil
from pathlib import Path

rnd = random.Random(9)
OUT = Path(__file__).parent / "set"

A = ["Var", "Hal", "Bren", "Tor", "Kel", "Mar", "Os", "Fen", "Lun", "Cas", "Dra", "Ely", "Gor", "Ist", "Jor", "Quel", "Ros", "Syl"]
B = ["dane", "vik", "moor", "stead", "wick", "holm", "ford", "mere", "gate", "crest", "vale", "dal"]
used = set()


def word():
    while True:
        w = rnd.choice(A) + rnd.choice(B)
        if w not in used:
            used.add(w)
            return w


FIRST = ["Ingrid", "Tomas", "Aino", "Ravi", "Leonie", "Mateo", "Saskia", "Obi", "Freya", "Henrik", "Yara", "Kenji", "Odile", "Piet", "Mira", "Arvid", "Lucia", "Emeka"]
LAST = ["Vesterholm", "Okafor-Lind", "Brannigan", "Castellane", "Ruusunen", "Mbatha", "Delacroix-Wahl", "Haverkamp", "Szabo-Neri", "Lindqvist", "Taniguchi", "Ferreira-Holt", "Abernethy", "Kowalczyk", "Nwachukwu", "Ellingsen", "Moravec", "Quintero"]
CITIES = ["Tromso", "Aarhus", "Ghent", "Tampere", "Graz", "Porto", "Gdansk", "Bilbao", "Lyon", "Turku", "Utrecht", "Brno"]
KINDS = ["pressure sensor", "flow meter", "servo drive", "thermal camera", "load cell", "gas detector", "level gauge", "vibration probe", "pH analyser"]
PARTS = ["sapphire glass", "ceramic housings", "rare-earth magnets", "precision springs", "gold-plated contacts", "silicone seals", "optical filters", "steel diaphragms", "circuit boards"]


def people(n):
    out = []
    while len(out) < n:
        p = f"{rnd.choice(FIRST)} {rnd.choice(LAST)}"
        if p not in out:
            out.append(p)
    return out


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "docs").mkdir(parents=True)
    cities = rnd.sample(CITIES, 9)
    ppl = people(18)
    suppliers = [{"name": word() + " " + rnd.choice(["Components", "Materials", "Industries", "Works"]), "city": cities[i], "part": PARTS[i],
                  "founded": 1950 + rnd.randrange(60)} for i in range(9)]
    makers = [{"name": word() + " " + rnd.choice(["Instruments", "Systems", "Controls", "Devices"]), "ceo": ppl[i], "supplier": suppliers[(i * 4) % 9],
               "staff": 90 + rnd.randrange(900)} for i in range(9)]
    products = [{"name": word() + " " + rnd.choice(["X", "Pro", "S", "One", "Max"]) + str(rnd.randrange(2, 9)), "maker": makers[i % 9],
                 "kind": KINDS[i % 9], "warranty": 2 + rnd.randrange(6), "price": 180 + rnd.randrange(2700)} for i in range(27)]
    rnd.shuffle(products)

    def write(name, text):
        (OUT / "docs" / name).write_text(text.strip() + "\n", encoding="utf-8")

    for p in products:
        write(f"product-{p['name'].lower().replace(' ', '-')}.md", f"""
# {p['name']}

Product sheet. The {p['name']} is a {p['kind']} for process plants and test benches. {p['name']} is made by {p['maker']['name']}.
It lists at {p['price']} EUR before discounts and ships within nine working days.
The {p['name']} comes with a {p['warranty']}-year warranty. Calibration certificates are included with every unit.
Mounting kits and spare cables are sold separately; see the accessories list.
""")
    for m in makers:
        s = m["supplier"]
        write(f"maker-{m['name'].lower().replace(' ', '-')}.md", f"""
# {m['name']}: company profile

{m['name']} designs and assembles measuring instruments and employs about {m['staff']} people.
Its chief executive is {m['ceo']}, who leads the company's board and its quality council.
{m['name']} buys its {s['part']} from {s['name']}, under a supply contract renewed every three years.
The company sells through distributors in Europe and runs its own service desk.
""")
    for s in suppliers:
        write(f"supplier-{s['name'].lower().replace(' ', '-')}.md", f"""
# {s['name']}

{s['name']} makes {s['part']} for instrument makers. It was founded in {s['founded']}.
{s['name']} is based in {s['city']}, where it runs its main plant and laboratory.
It holds ISO 9001 and ISO 14001 certificates and ships across Europe.
""")
    # Distractors: the same cities and other people, in other roles.
    for i in range(9):
        write(f"news-{i + 1}.md", f"""
# Trade fair notes, part {i + 1}

At the fair in {cities[(i + 3) % 9]}, {ppl[9 + i]} spoke about sensor calibration and long warranties.
Visitors from {cities[(i + 5) % 9]} asked about delivery times for pressure sensors and flow meters.
{ppl[9 + (i + 1) % 9]} chaired the panel on supply contracts for {PARTS[(i + 2) % 9]}.
""")

    qs = []
    for i, p in enumerate(products[:9]):
        qs.append({"id": f"one-{i + 1}", "steps": 1, "question": f"How many years of warranty does the {p['name']} have?", "answer": [str(p["warranty"])]})
    for i, p in enumerate(products[9:18]):
        qs.append({"id": f"two-{i + 1}", "steps": 2, "question": f"Who is the chief executive of the company that makes the {p['name']}?", "answer": [p["maker"]["ceo"]]})
    for i, p in enumerate(products[18:27]):
        qs.append({"id": f"three-{i + 1}", "steps": 3, "question": f"In which city is the company that supplies the maker of the {p['name']} based?",
                   "answer": [p["maker"]["supplier"]["city"]]})
    (OUT / "questions.json").write_text(json.dumps(qs, indent=1) + "\n", encoding="utf-8")
    print(f"{len(list((OUT / 'docs').iterdir()))} documents, {len(qs)} questions")


if __name__ == "__main__":
    main()
