"""Booking when things break, against a records system that, like OpenEMR, takes a
double booking without a word and can't move an appointment."""
import asyncio
import contextlib
import types
import unittest

import booking
import insurers
import practice
from booking import Taken
from records import RecordsDown

DAY = practice.workdays(3)[-1]


class FakeEMR:
    def __init__(self):
        self.rows, self.n, self.lose, self.by_hand, self.down, self.fail_remove = {}, 0, False, None, False, False

    async def appointments(self, first, last):
        if self.down:
            raise RecordsDown("down")
        await asyncio.sleep(0)
        return [{"id": k, **v} for k, v in self.rows.items() if first <= v["date"] <= last]

    def add(self, patient, clinician, date, start):
        self.n += 1
        self.rows[str(self.n)] = {"patient": patient, "clinician": clinician, "date": date, "start": start, "end": practice.hhmm(practice.minutes(start) + 20)}
        return str(self.n)

    async def create(self, patient, clinician, date, start, reason):
        if self.down:
            raise RecordsDown("down")
        await asyncio.sleep(0)
        if self.by_hand:  # someone at the desk types in the same minute
            self.add(self.by_hand, clinician, date, start)
            self.by_hand = None
        id = self.add(patient, clinician, date, start)
        if self.lose:
            self.lose = False
            raise RecordsDown("the answer was lost")
        return id

    async def remove(self, patient, eid):
        if self.fail_remove:
            raise RecordsDown("stopped halfway")
        self.rows.pop(eid, None)


class FakeTable:
    def __init__(self):
        self.d = {}

    async def put(self, id, data, if_version=None):
        self.d[id] = data

    async def get(self, id):
        return types.SimpleNamespace(id=id, data=self.d[id]) if id in self.d else None

    async def delete(self, id):
        self.d.pop(id, None)

    async def find(self, limit=50):
        return types.SimpleNamespace(docs=[types.SimpleNamespace(id=k, data=v) for k, v in self.d.items()])


class Booking(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.emr, tables, locks = FakeEMR(), {}, {}

        @contextlib.asynccontextmanager
        async def lease(key, ttl):
            async with locks.setdefault(key, asyncio.Lock()):
                yield
        self.real = booking.app, booking.records
        booking.app = types.SimpleNamespace(kv=types.SimpleNamespace(lease=lease), table=lambda n: tables.setdefault(n, FakeTable()))
        booking.records = types.SimpleNamespace(system=lambda: self.emr)
        self.tables = tables

    def tearDown(self):
        booking.app, booking.records = self.real

    def at(self, start, clinician="osei"):
        return [r["patient"] for r in self.emr.rows.values() if r["clinician"] == clinician and r["date"] == DAY and r["start"] == start]

    async def test_nine_at_once_one_gets_it(self):
        got = await asyncio.gather(*(booking.book(f"p{n}", "osei", DAY, "10:40", "x") for n in range(9)), return_exceptions=True)
        self.assertEqual(sum(isinstance(g, str) for g in got), 1)
        self.assertEqual(sum(isinstance(g, Taken) for g in got), 8)
        self.assertEqual(len(self.at("10:40")), 1)

    async def test_an_overlap_is_a_clash_too(self):
        self.emr.add("walk-in", "osei", DAY, "10:30")  # typed in off the grid: 10:30 to 10:50
        with self.assertRaises(Taken):
            await booking.book("rosa", "osei", DAY, "10:40", "x")

    async def test_a_lost_answer_is_looked_up_not_sent_again(self):
        self.emr.lose = True
        id = await booking.book("rosa", "osei", DAY, "10:40", "x")
        self.assertEqual((self.at("10:40"), await booking.book("rosa", "osei", DAY, "10:40", "x")), (["rosa"], id))

    async def test_a_person_at_the_desk_wins(self):
        self.emr.by_hand = "walk-in"
        with self.assertRaises(Taken):
            await booking.book("rosa", "osei", DAY, "10:40", "x")
        self.assertEqual(self.at("10:40"), ["walk-in"])

    async def test_a_move_that_stops_halfway_is_finished_later(self):
        old = await booking.book("rosa", "lind", DAY, "9:00".zfill(5), "x")
        await self.tables.setdefault("visits", FakeTable()).put("v1", {"eid": old, "clinician": "lind", "status": "booked"})
        self.emr.fail_remove = True
        with self.assertRaises(RecordsDown):
            await booking.move("rosa", "v1", {"eid": old}, "osei", DAY, "10:40", "x")
        self.assertEqual((self.at("09:00", "lind"), self.at("10:40")), (["rosa"], ["rosa"]))  # two, for now
        self.emr.fail_remove = False
        self.assertEqual(await booking.finish_moves(older=0), 1)
        self.assertEqual((self.at("09:00", "lind"), self.at("10:40")), ([], ["rosa"]))
        self.assertEqual((self.tables["visits"].d["v1"]["office"], self.tables["moves"].d), ("Riverside", {}))

    async def test_a_move_to_a_taken_time_keeps_the_old_one(self):
        old = await booking.book("rosa", "lind", DAY, "09:00", "x")
        self.emr.add("jon", "osei", DAY, "10:40")
        with self.assertRaises(Taken):
            await booking.move("rosa", "v1", {"eid": old}, "osei", DAY, "10:40", "x")
        self.assertEqual((self.at("09:00", "lind"), self.at("10:40"), self.tables["moves"].d), (["rosa"], ["jon"], {}))

    async def test_choices_keep_the_rules_and_say_why(self):
        rosa = {**practice.PATIENTS["rosa"], "id": "rosa"}
        for date in practice.workdays(5):  # her own office is full
            for c in ("lind", "shah", "cole"):
                for m in practice.slots():
                    self.emr.add("other", c, date, practice.hhmm(m))
        options = await booking.openings(rosa, everyone=practice.CLINICIANS)
        self.assertEqual(len({o["clinician"] for o in options}), 3)
        for o in options:
            self.assertIn(rosa["insurer"], practice.CLINICIANS[o["clinician"]][2])
            self.assertNotIn(o["clinician"], ("reyes", "voss"))  # they take no new patients
            self.assertIn("takes", o["why"])
        self.assertEqual(options[0]["office"], "Riverside")


class Insurers(unittest.TestCase):
    def test_who_is_covered_when(self):
        self.assertTrue(insurers.eligible("Prairie Choice HMO", "PC-270018", "1972-03-06", "2026-11-30")["active"])
        self.assertIn("ended", insurers.eligible("Prairie Choice HMO", "PC-270018", "1972-03-06", "2026-12-21")["why"])
        self.assertFalse(insurers.eligible("Lakeland PPO", "LK-450718", "1972-03-07", "2026-12-21")["active"])  # someone else's birthday
