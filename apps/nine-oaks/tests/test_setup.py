"""The practice's own rules, the value ledger on Dana's page, and setup. The model is scripted."""
import json

from aiapp.testing import AppTest

import faxes
from test_teams import reading

ROLES = {"dana": "manager", "nadia": "office", "grace": "biller", "priya": "front-desk", "ana": "patient", "rosa": "patient", "tess": "records", "world": "outside"}


class Setup(AppTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}

    def call(self, who, method, path, body=None):
        head = {"Content-Type": "application/json", "Authorization": "Bearer " + self.keys[who]}
        r = self.client.request(method, path, None if body is None else json.dumps(body).encode(), head)
        return r.status, r

    def do(self, who, do, ok=200, **b):
        code, r = self.call(who, "POST", "/do", {"do": do, **b})
        self.assertEqual(code, ok, r.text)
        return r.json()

    def view(self, who, q=""):
        code, r = self.call(who, "GET", "/view" + q)
        self.assertEqual(code, 200, r.text)
        return r.json()

    def office(self, name):
        return next(o for o in self.view("dana")["setup"]["rules"]["offices"] if o["office"] == name)

    def test_an_office_without_the_ai_goes_to_people(self):
        self.do("priya", "give_back", patient="ana")  # another test may have left her with a person
        self.do("dana", "set_office", office="Lakeview", live=False)
        try:
            self.assertFalse(self.office("Lakeview")["live"])
            self.models.reset()  # nothing scripted: the model must not be called
            r = self.do("ana", "write", text="Can I come in next week for my blood pressure?")
            loops = self.call("priya", "GET", "/_loops?status=open&limit=200")[1].json()["loops"]
            self.assertTrue(any(l["kind"] == "question" and "isn't answering for Lakeview" in (l.get("about") or "") for l in loops), r)
        finally:
            self.do("dana", "set_office", office="Lakeview", live=True)
            self.do("priya", "give_back", patient="ana")
        log = self.view("dana")["setup"]["rules"]["log"]
        self.assertEqual(log[0]["by"], "Dana Whitlock")
        self.assertIn("answers for Lakeview", log[0]["what"])

    def test_an_office_manager_changes_only_their_office(self):
        self.do("nadia", "set_office", 403, office="Lakeview", live=False)
        self.do("nadia", "set_plan", 403, plan="Lakeland PPO", accepted=False)
        self.do("nadia", "set_clinician", 403, clinician="hart", new=False)
        self.do("nadia", "set_clinician", clinician="reyes", new=True)
        mine = self.view("nadia")
        reyes = next(c for o in mine["rules"]["offices"] if o["office"] == "Riverside" for c in o["clinicians"] if c["id"] == "reyes")
        self.assertTrue(reyes["new"])
        self.do("nadia", "set_clinician", clinician="reyes", new=False)
        self.do("nadia", "set_clinician", 400, clinician="reyes", takes=[])
        self.do("grace", "set_office", 403, office="Riverside", live=False)

    def test_the_search_follows_the_rules(self):
        """Rosa's own doctor stops taking her plan (whichever it is by now), so she's offered someone else."""
        both = ["Lakeland PPO", "Prairie Choice HMO"]
        gone = []
        try:
            for plan in both:
                self.do("dana", "set_clinician", clinician="lind", takes=[p for p in both if p != plan])
                gone.append("lind" not in {o["clinician"] for o in self.do("rosa", "find_times", soon=True)["options"]})
        finally:
            self.do("dana", "set_clinician", clinician="lind", takes=both)
        self.assertIn(True, gone)
        try:
            for plan in both:
                self.do("dana", "set_plan", plan=plan, accepted=False)
            self.assertEqual(self.do("rosa", "find_times", soon=True)["options"], [])
            self.assertFalse(self.do("dana", "setup_search")["ok"])
            self.do("dana", "set_plan", plan="Lakeland PPO", accepted=True)
            found = self.do("dana", "setup_search")["found"]
            self.assertTrue(found)
            self.assertEqual({f["plan"] for f in found}, {"Lakeland PPO"})
        finally:
            for plan in both:
                self.do("dana", "set_plan", plan=plan, accepted=True)

    def test_clinicians_are_added_only_when_every_row_is_right(self):
        r = self.call("dana", "POST", "/do", {"do": "add_clinicians", "text": "kim, Dr. Ha-eun Kim, Elm Park, Lakeland PPO;Prairie Choice HMO, yes\nlind, Dr. Again, Nowhere, Gold, maybe"})[1]
        self.assertEqual(r.status, 400)
        self.assertIn("line 2", r.json()["error"])
        self.assertNotIn("kim", {c["id"] for c in self.office("Elm Park")["clinicians"]})
        self.do("priya", "add_clinicians", 403, text="kim, Dr. Ha-eun Kim, Elm Park, Lakeland PPO, yes")
        said = self.do("dana", "add_clinicians", text="id, name, office, plans, new\nkim, Dr. Ha-eun Kim, Elm Park, Lakeland PPO;Prairie Choice HMO, yes")["said"]
        self.assertIn("Dr. Ha-eun Kim", said)
        kim = next(c for c in self.office("Elm Park")["clinicians"] if c["id"] == "kim")
        self.assertTrue(kim["added"] and kim["new"])
        self.do("dana", "add_clinicians", 400, text="kim, Dr. Ha-eun Kim, Elm Park, Lakeland PPO, yes")  # already there

    def test_setup_runs_every_check_for_real(self):
        s = self.view("dana")["setup"]
        self.assertEqual([x["key"] for x in s["steps"]], ["people", "records", "ai", "search", "live"])
        self.assertFalse(s["finished"])
        self.assertTrue(self.do("dana", "setup_people")["ok"])
        r = self.do("dana", "setup_records")
        self.assertTrue(r["ok"], r)
        self.assertIn("stand-in", r["said"])
        self.models.reset()
        self.models.fail(500, times=None)  # every attempt, retries included
        self.assertFalse(self.do("dana", "setup_ai")["ok"])
        self.models.reset()
        self.models.reply("ready")
        r = self.do("dana", "setup_ai")
        self.assertTrue(r["ok"], r)
        self.assertTrue(self.do("dana", "setup_search")["ok"])
        self.assertTrue(self.do("dana", "setup_live")["ok"])
        s = self.view("dana")["setup"]
        self.assertTrue(s["finished"], s["steps"])
        self.assertGreaterEqual(s["minutes"], 0)
        self.do("nadia", "setup_records", 403)

    def test_dana_sees_value_traced_to_what_it_counts(self):
        stack = faxes.stack()
        i = next(i for i, f in enumerate(stack) if any(t["kind"] == "lab" and t["expect"] == "file" and not t["trap"] for t in f["truth"]) and len(f["truth"]) <= 2)
        self.models.reset()
        for p in stack[i]["pages"]:
            self.models.json(reading(p), times=1)
        code, r = self.call("world", "POST", "/outside", {"what": "fax", "first": i, "count": 1, "quality": "fine"})
        self.assertEqual(code, 200, r.text)
        self.harness.wait_jobs()
        v = self.view("dana", "?period=today")["value"]
        fax = next(l for l in v["lines"] if l["key"] == "fax")
        self.assertGreaterEqual(fax["count"], 1)
        self.assertEqual(fax["hours"], round(fax["count"] * v["rates"]["fax"] / 60, 1))
        self.assertTrue(all(i["ref"] for i in fax["items"]))
        self.assertIn("Refusals that never happened", v["not_counted"])
        self.do("dana", "set_rates", 400, rates={"fax": "lots"})
        self.do("dana", "set_rates", 400, rates={"coffee": 9})
        self.do("grace", "set_rates", 403, rates={"fax": 9})
        self.do("dana", "set_rates", rates={"fax": 60})
        v = self.view("dana", "?period=today")["value"]
        fax = next(l for l in v["lines"] if l["key"] == "fax")
        self.assertEqual(fax["hours"], float(fax["count"]))
        self.do("dana", "set_rates", rates={"fax": 7})
