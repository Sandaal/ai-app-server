import json

from aiapp.testing import AppTest


class Referrals(AppTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.client.headers["Authorization"] = "Bearer " + cls.harness.key("front-desk", name="system")

    def people(self, key, method, path="", body=None):
        r = self.client.request(method, "/_loops" + path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + key})
        return r.status, r.json()

    def order(self, n):
        r = self.client.post("/order", {"order": n, "patient": "rosa", "name": "Rosa Alvarez", "specialty": "cardiology"}).json()
        return r["referral"]

    def test_the_same_order_twice_is_one_promise(self):
        first = self.order("R-16")
        again = self.client.post("/order", {"order": "R-16", "specialty": "cardiology"}).json()
        self.assertEqual((again["referral"], again["new"]), (first, False))

    def test_it_closes_on_the_letter_not_on_a_word(self):
        loop = self.order("R-25")
        luis = self.harness.key("referrals", name="luis")
        self.assertEqual(self.people(luis, "POST", f"/{loop}/prove", {"proof": "letter", "ref": "I saw it"})[0], 403)
        self.client.post("/booked", {"order": "R-25", "with": "Dr. Lindqvist", "on": "2027-01-18"})
        r = self.client.post("/letter", {"order": "R-25", "file": "fax-162"}).json()
        self.assertEqual((r["status"], r["missing"]), ("open", ["visit"]))
        code, r = self.people(luis, "POST", f"/{loop}/prove", {"proof": "visit", "ref": "called the clinic"})
        self.assertEqual((code, r["loop"]["status"]), (200, "closed"))
        self.harness.wait_jobs()
        self.assertIn("has the specialist's letter", json.dumps(self.client.post("/outbox", {}).json()))

    def test_a_letter_that_matches_nothing_is_for_a_person(self):
        self.assertFalse(self.client.post("/letter", {"order": "R-99", "file": "fax-9"}).json()["filed"])

    def test_people_hand_it_over_and_ask(self):
        loop = self.order("R-34")
        luis, osei, grace = (self.harness.key(r, name=r) for r in ("referrals", "doctor", "billing"))
        self.people(luis, "POST", f"/{loop}/say", {"to": "doctor", "text": "Is a stress test needed first?"})
        asked = [l["id"] for l in self.people(osei, "GET", "?status=asked")[1]["loops"]]
        self.assertIn(loop, asked)
        self.assertEqual(self.people(luis, "POST", f"/{loop}/hand", {"to": "doctor"})[1]["loop"]["owner"]["role"], "doctor")
        self.assertEqual(self.people(grace, "GET", f"/{loop}")[0], 404)  # billing isn't on its team
