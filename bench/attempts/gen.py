"""Writes questions.yaml: questions with one exact numeric answer (seed 7).

They are hard enough that a small model at low effort gets some wrong:
weekdays of old dates, long multiplications, and letters counted in a
sentence."""
import datetime
import json
import random

random.seed(7)
qs = []
for i in range(15):
    d = datetime.date(random.randint(1700, 1999), random.randint(1, 12), random.randint(1, 28))
    qs.append((f"On which day of the week was {d.day} {d.strftime('%B')} {d.year}? Give the number: Monday is 1 and Sunday is 7.",
               d.isoweekday()))
for i in range(15):
    a, b, c = random.randint(1000, 9999), random.randint(100, 999), random.randint(100000, 999999)
    qs.append((f"Compute {a} × {b} − {c}, exactly.", a * b - c))
sentences = [
    "the quick brown fox jumps over the lazy dog near the riverbank every evening",
    "she sells seashells by the seashore and the shells she sells are surely seashells",
    "peter piper picked a peck of pickled peppers from the pepper patch",
    "a big black bug bit a big black bear and made the big black bear bleed",
    "how much wood would a woodchuck chuck if a woodchuck could chuck wood",
    "red lorry yellow lorry red lorry yellow lorry rolled along the road",
    "betty bought a bit of butter but the butter betty bought was bitter",
    "six sticky skeletons sat silently in the stuffy storeroom",
    "fresh french fried fly fritters are not on the menu tonight",
    "unique new york unique new york you know you need unique new york",
]
for s in sentences:
    letter = max(sorted(set(s.replace(" ", ""))), key=s.count)
    qs.append((f"How many times does the letter '{letter}' appear in this sentence: \"{s}\"?", s.count(letter)))
with open("questions.yaml", "w", encoding="utf-8", newline="\n") as f:
    f.write("# Questions with one exact numeric answer, written by gen.py (seed 7).\nquestions:\n")
    for q, a in qs:
        f.write(f"  - {{ q: {json.dumps(q, ensure_ascii=False)}, a: {a} }}\n")
