"""Makes the questions-to-charts set: a shop's orders and customers as CSV
files, and 27 questions whose answers are computed here from the rows.

The figures follow business rules that plain SQL gets wrong unless it knows
them: revenue is total minus discount on paid orders only, an order counts
when paid, active customers have a paid order in the period, the refund rate
is refunded over paid and refunded, and fiscal years start on 1 July.

    python bench/insights/make_set.py      # writes set/data/*.csv and set/questions.json
"""

import csv
import datetime as dt
import json
import os
import random
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
rnd = random.Random(2026)

SEGMENTS = ["SMB", "Mid-market", "Enterprise"]
COUNTRIES = ["DE", "FR", "NL", "SE"]
REGIONS = ["North", "South", "East", "West"]
CHANNELS = ["web", "store", "partner"]

customers = []
for i in range(1, 181):
    seg = rnd.choices(SEGMENTS, [6, 3, 1])[0]
    customers.append({"customer_id": f"C{i:03d}", "segment": seg, "country": rnd.choice(COUNTRIES),
                      "signup_date": (dt.date(2024, 1, 1) + dt.timedelta(days=rnd.randrange(540))).isoformat()})
by_id = {c["customer_id"]: c for c in customers}

orders = []
start = dt.date(2025, 7, 1)
for i in range(1, 1801):
    c = rnd.choice(customers)
    day = start + dt.timedelta(days=rnd.randrange(365))
    base = {"SMB": 180, "Mid-market": 650, "Enterprise": 2400}[c["segment"]]
    total = round(base * rnd.uniform(0.4, 1.8), 2)
    status = rnd.choices(["paid", "refunded", "cancelled"], [85, 9, 6])[0]
    discount = round(total * rnd.choice([0, 0, 0, 0.05, 0.1, 0.15]), 2)
    orders.append({"order_id": 10000 + i, "ordered_at": day.isoformat(), "customer_id": c["customer_id"],
                   "region": rnd.choice(REGIONS), "channel": rnd.choices(CHANNELS, [5, 3, 2])[0],
                   "status": status, "total": total, "discount": discount})
orders.sort(key=lambda o: (o["ordered_at"], o["order_id"]))

os.makedirs(os.path.join(HERE, "set", "data"), exist_ok=True)
for name, rows in (("customers", customers), ("orders", orders)):
    with open(os.path.join(HERE, "set", "data", name + ".csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def sel(frm, to, **where):
    out = []
    for o in orders:
        if not frm <= o["ordered_at"] < to:
            continue
        c = by_id[o["customer_id"]]
        row = {**o, "segment": c["segment"], "country": c["country"]}
        if all(row[k] == v for k, v in where.items()):
            out.append(row)
    return out


paid = lambda rows: [o for o in rows if o["status"] == "paid"]
revenue = lambda rows: round(sum(o["total"] - o["discount"] for o in paid(rows)), 2)
n_paid = lambda rows: len(paid(rows))
aov = lambda rows: round(revenue(rows) / n_paid(rows), 2)
active = lambda rows: len({o["customer_id"] for o in paid(rows)})


def refund_rate(rows):
    r = sum(1 for o in rows if o["status"] == "refunded")
    return round(100 * r / (r + n_paid(rows)), 2)


def best(key, values, frm, to, fn, low=False):
    scores = {v: fn(sel(frm, to, **{key: v})) for v in values}
    v = (min if low else max)(scores, key=scores.get)
    return v, scores[v]


FY = ("2025-07-01", "2026-07-01")
Q = []


def q(text, number=None, label=None, kind="money"):
    Q.append({"id": len(Q) + 1, "question": text, "number": number, "label": label, "kind": kind})


q("What was our revenue in March 2026?", revenue(sel("2026-03-01", "2026-04-01")))
q("What was total revenue in fiscal year 2026?", revenue(sel(*FY)))
q("What was revenue in the fourth calendar quarter of 2025?", revenue(sel("2025-10-01", "2026-01-01")))
lab, num = best("region", REGIONS, "2026-01-01", "2026-04-01", revenue)
q("Which region had the most revenue in Q1 2026, and how much was it?", num, lab)
q("How much revenue came from Enterprise customers in fiscal year 2026?", revenue(sel(*FY, segment="Enterprise")))
q("What was revenue from customers in Germany in the first half of 2026?", revenue(sel("2026-01-01", "2026-07-01", country="DE")))
q("How many orders did we have in January 2026?", n_paid(sel("2026-01-01", "2026-02-01")), kind="count")
q("What was the average order value in February 2026?", aov(sel("2026-02-01", "2026-03-01")))
q("What was the average order value of the partner channel in fiscal year 2026?", aov(sel(*FY, channel="partner")))
q("How many active customers did we have in Q2 2026?", active(sel("2026-04-01", "2026-07-01")), kind="count")
q("How many active customers did we have in May 2026?", active(sel("2026-05-01", "2026-06-01")), kind="count")
q("What was the refund rate in fiscal year 2026?", refund_rate(sel(*FY)), kind="percent")
q("What was the refund rate of the web channel in Q1 2026?", refund_rate(sel("2026-01-01", "2026-04-01", channel="web")), kind="percent")
months = [f"{y}-{m:02d}" for y, m in [(2025, m) for m in range(7, 13)] + [(2026, m) for m in range(1, 7)]]
mrev = {m: revenue([o for o in sel(*FY) if o["ordered_at"].startswith(m)]) for m in months}
top = max(mrev, key=mrev.get)
q("Which month of fiscal year 2026 had the highest revenue, and how much?", mrev[top],
  dt.date(int(top[:4]), int(top[5:]), 1).strftime("%B"))
lab, _ = best("channel", CHANNELS, "2025-07-01", "2025-10-01", revenue, low=True)
q("Which channel had the lowest revenue in Q3 2025?", None, lab)
q("What was the West region's revenue in December 2025?", revenue(sel("2025-12-01", "2026-01-01", region="West")))
q("How many orders did SMB customers place in Q4 2025?", n_paid(sel("2025-10-01", "2026-01-01", segment="SMB")), kind="count")
q("What was revenue from customers in France in Q2 2026?", revenue(sel("2026-04-01", "2026-07-01", country="FR")))
q("How many Enterprise customers were active in fiscal year 2026?", active(sel(*FY, segment="Enterprise")), kind="count")
lab, num = best("country", COUNTRIES, *FY, aov)
q("Which country's customers had the highest average order value in fiscal year 2026, and what was it?", num,
  {"DE": "Germany", "FR": "France", "NL": "Netherlands", "SE": "Sweden"}[lab] + "|" + lab)  # either is right
q("How many orders came through the store channel in March 2026?", n_paid(sel("2026-03-01", "2026-04-01", channel="store")), kind="count")
q("What was revenue in the first half of fiscal year 2026?", revenue(sel("2025-07-01", "2026-01-01")))
q("What was the refund rate in the South region in fiscal year 2026?", refund_rate(sel(*FY, region="South")), kind="percent")
q("What was revenue from customers in Sweden in January 2026?", revenue(sel("2026-01-01", "2026-02-01", country="SE")))
q("What was the average order value of Mid-market customers in Q1 2026?", aov(sel("2026-01-01", "2026-04-01", segment="Mid-market")))
lab, num = best("segment", SEGMENTS, "2026-04-01", "2026-07-01", active)
q("Which customer segment had the most active customers in Q2 2026, and how many?", num, lab, kind="count")
q("What was the North region's revenue in October 2025?", revenue(sel("2025-10-01", "2025-11-01", region="North")))

assert len(Q) == 27, len(Q)
with open(os.path.join(HERE, "set", "questions.json"), "w", encoding="utf-8") as f:
    json.dump(Q, f, indent=1)
print(f"{len(customers)} customers, {len(orders)} orders, {len(Q)} questions")
