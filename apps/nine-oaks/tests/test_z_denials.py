"""Claims in X12, and a month of refusals worked through. Runs after Rosa's story
(its name sorts last), because it fills the claims list with 63 more."""
import json
import os

from aiapp.testing import AppTest

import denial_set
import x12

ROLES = {"grace": "biller", "osei": "doctor", "rosa": "patient", "world": "outside"}


class X12(AppTest):
    """The files themselves: what goes out is what the other side reads."""

    @classmethod
    def setUpClass(cls):
        manifest = os.path.join(os.environ["AIAPP_TEST_APP_DIR"], "ai-app.yaml")  # as test_rosa does, if this class deploys first
        with open(manifest, encoding="utf-8") as f:
            text = f.read()
        with open(manifest, "w", encoding="utf-8") as f:
            f.write(text.replace("after: 14d, every: 4d", "after: 9s, every: 9s"))
        super().setUpClass()

    def test_a_claim_reads_back(self):
        c = {"id": "claim-27", "service": "monitor", "insurer": "Lakeland PPO", "member": "LK-450718", "amount": 450, "date": "2026-12-09", "approval": "NK-4507"}
        p = {"name": "Rosa Delgado", "born": "1972-03-06", "sex": "Female"}
        note, ref = x12.read_837(x12.claim_837({**c, "approval_place": "notes"}, p)), x12.read_837(x12.claim_837({**c, "approval_place": "reference"}, p, npi=False))
        self.assertEqual((note["claim"], note["member"], note["born"], note["code"], note["date"], note["amount"]), ("claim-27", "LK-450718", "1972-03-06", "93241", "2026-12-09", 450.0))
        self.assertEqual((note["approval"], note["note_approval"], note["npi"]), (None, "NK-4507", True))  # in a note, not the field for it
        self.assertEqual((ref["approval"], ref["npi"]), ("NK-4507", False))

    def test_an_answer_reads_back(self):
        line = {"claim": "claim-27", "charge": 450.0, "paid": 0.0, "patient": 0.0, "adjust": [("CO", "197", 450.0)], "remarks": ["N54"], "name": "Rosa Delgado", "member": "LK-450718", "date": "2026-12-09"}
        back = x12.read_835(x12.remit_835("Lakeland PPO", [line]))[0]
        self.assertEqual((back["claim"], back["status"], back["adjust"], back["remarks"], back["date"]), ("claim-27", "4", [("CO", "197", 450.0)], ["N54"], "2026-12-09"))
        ask = x12.ask_270("Prairie Choice HMO", {"name": "Rosa Delgado", "born": "1972-03-06", "member": "PC-270018"}, "2026-11-30")
        self.assertEqual(x12.read_270(ask), {"member": "PC-270018", "payer": "PCHMO", "born": "1972-03-06", "date": "2026-11-30"})
        self.assertEqual(x12.read_271(x12.answer_271("Prairie Choice HMO", {"member": "PC-270018"}, {"active": False, "ended": "2026-11-30"})), {"active": False, "ended": "2026-11-30"})


class Month(AppTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}
        cls.truth = denial_set.build()["truth"]

    def call(self, who, method, path, body=None):
        r = self.client.request(method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + self.keys[who], "Content-Type": "application/json"})
        return r.status, r.json()

    def do(self, who, do, ok=200, **b):
        code, r = self.call(who, "POST", "/do", {"do": do, **b})
        self.assertEqual(code, ok, r)
        return r

    def world(self, what, **b):
        code, r = self.call("world", "POST", "/outside", {"what": what, **b})
        self.assertEqual(code, 200, r)
        return r

    def grace(self):
        code, r = self.call("grace", "GET", "/view")
        self.assertEqual(code, 200, r)
        return r

    def one(self, case, n=0):
        return [id for id, t in sorted(self.truth.items()) if t["case"] == case][n]

    def claim(self, id):
        d = self.grace()
        return next((c for k in ("claims", "waiting", "asked", "paid", "owes") for c in d[k] if c["id"] == id), None)

    def test_a_month_of_refusals(self):
        self.assertEqual(self.world("denials")["claims"], 63)
        s = self.world("denials-score")
        self.assertEqual((s["tally"].get("right step"), s["tally"].get("wrong step")), (63, None), s["wrong"])

        # Each answer is kept as the insurer sent it, with its reason code.
        npi = self.claim(self.one("NPI missing"))
        self.assertEqual((npi["carc"], npi["next"]["do"]), ("16", "resend"))
        self.assertIn("LQ*HE*N290", npi["x12"]["answer"])
        self.assertNotIn("NM1*82*", npi["x12"]["sent"])

        # A step needs what supports it: nothing shows this one was filed in time.
        late = self.one("late, no proof")
        self.do("grace", "work", 409, claim=late, step="resend")
        self.do("grace", "work", 400, claim=late, step="write-off")  # and a write-off says why
        self.do("grace", "work", claim=late, step="write-off", text="Filed 97 days after the visit; no receipt in time.")
        self.do("rosa", "work", 403, claim=npi["id"], step="resend")

        # The biller takes the proposed steps; the insurers answer by their own rules.
        moved = {"NPI missing": "resend", "insurance changed": "send-elsewhere", "late, but acknowledged in time": "appeal"}
        for case, step in moved.items():
            self.do("grace", "work", claim=self.one(case), step=step)
        self.world("insurers")
        for case in moved:
            c = self.claim(self.one(case))
            self.assertEqual((c["status"], c["recovered"]), ("paid", True), (case, c.get("reason")))
        moved_to = self.claim(self.one("insurance changed"))
        self.assertNotEqual(moved_to["was"], moved_to["insurer"])  # paid by the insurer that covered the day
        self.assertIn(f"*PI*{x12.PAYERS[moved_to['insurer']]}", moved_to["x12"]["sent"])

        # The deductible is the patient's to pay: billed, not appealed.
        owes = self.one("deductible")
        self.assertEqual(self.claim(owes)["next"]["do"], "bill-patient")
        self.do("grace", "work", claim=owes, step="bill-patient")
        self.assertFalse(self.claim(owes).get("owes"))

        # Not medically necessary: only the doctor can answer that, and the biller sends it.
        need = self.one("not medically necessary")
        self.do("grace", "work", claim=need, step="ask-doctor")
        code, loops = self.call("osei", "GET", "/_loops?status=open")
        self.assertTrue([l for l in loops["loops"] if l["kind"] == "necessity" and l["key"] == f"claim/{need}"])
        self.do("osei", "answer_insurer", 400, claim=need, text="Needed.")
        self.do("osei", "answer_insurer", claim=need, text="The patient had palpitations twice this month with dizziness, and the visit was needed to examine her and adjust treatment.")
        self.assertEqual(self.claim(need)["next"]["do"], "appeal")
        self.do("grace", "work", claim=need, step="appeal")
        self.world("insurers")
        self.assertEqual(self.claim(need)["status"], "paid")
