"""Rosa's whole path, and what must never happen on it. The model is scripted;
everything else is real: routes, roles, loops, jobs, tables."""
import concurrent.futures
import json
import os
import time

from aiapp.testing import AppTest

import practice

ROLES = {"rosa": "patient", "jon": "patient", "ana": "patient", "priya": "front-desk", "osei": "doctor", "grace": "biller", "dana": "manager", "luis": "referrals", "marcus": "nurse",
         "world": "outside"}


class NineOaks(AppTest):
    @classmethod
    def setUpClass(cls):
        manifest = os.path.join(os.environ["AIAPP_TEST_APP_DIR"], "ai-app.yaml")  # the test's own copy
        with open(manifest, encoding="utf-8") as f:
            text = f.read()
        with open(manifest, "w", encoding="utf-8") as f:  # two weeks of silence, in seconds
            f.write(text.replace("after: 14d, every: 4d", "after: 9s, every: 9s"))
        super().setUpClass()
        if not hasattr(NineOaks, "keys"):
            NineOaks.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}
            NineOaks.call(cls, "rosa", "GET", "/me")

    def call(self, who, method, path, body=None):
        r = self.client.request(method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + NineOaks.keys[who], "Content-Type": "application/json"})
        return r.status, r.json()

    def do(self, who, do, ok=200, **b):
        code, r = self.call(who, "POST", "/do", {"do": do, **b})
        self.assertEqual(code, ok, r)
        return r

    def view(self, who, q=""):
        code, r = self.call(who, "GET", "/view" + q)
        self.assertEqual(code, 200, r)
        return r

    def world(self, what, ok=200, **b):
        code, r = self.call("world", "POST", "/outside", {"what": what, **b})
        self.assertEqual(code, ok, r)
        return r

    def loops(self, who, status="open"):
        code, r = self.call(who, "GET", "/_loops?status=" + status)
        self.assertEqual(code, 200, r)
        return r["loops"]


class Rules(NineOaks):
    """What can't happen, whoever asks."""

    def test_each_role_is_refused_what_isnt_theirs(self):
        for who, act in (("rosa", "check_in"), ("rosa", "send_claim"), ("priya", "finish_visit"), ("priya", "appeal"), ("osei", "send_claim"), ("grace", "decide_rule"), ("dana", "tell_patient"), ("luis", "book")):
            self.do(who, act, ok=403)
        self.assertEqual(self.call("grace", "POST", "/outside", {"what": "insurers"})[0], 403)

    def test_a_patient_acts_only_for_themselves(self):
        before = self.view("ana")["visit"]
        self.do("jon", "find_times", patient="ana", soon=False)
        self.assertEqual(self.view("jon")["name"], "Jon Beck")
        self.do("jon", "book", patient="ana", option=1)
        self.assertEqual(self.view("ana")["visit"], before)
        self.assertIsNotNone(self.view("jon")["visit"])

    def test_one_slot_one_patient_even_at_the_same_moment(self):
        """Ana and Jon are offered times; both take the first one at once, many times over."""
        for who in ("jon", "ana"):
            self.do(who, "find_times", soon=True)
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            got = [f.result() for f in [pool.submit(self.call, w, "POST", "/do", {"do": "book", "option": 1}) for w in ("jon", "ana") * 4]]
        self.assertTrue(all(c in (200, 409, 503) for c, _ in got), got)
        a, b = self.view("jon")["visit"], self.view("ana")["visit"]
        same = a and b and (a["with"], a["date"], a["start"]) == (b["with"], b["date"], b["start"])
        self.assertFalse(same, (a, b))
        for who in ("jon", "ana"):  # and never two appointments for one visit
            v = self.view(who)["visit"]
            self.assertTrue(v is None or v["status"] == "booked")
            if v:
                cal = self.view("priya", f"?office={v['office'].replace(' ', '%20')}&date={v['date']}")["calendar"]
                name = {"jon": "Jon Beck", "ana": "Ana Petrov"}[who]
                self.assertEqual(sum(t["name"] == name for t in cal["taken"]), 1)

    def test_a_warning_sign_never_waits_for_a_model(self):
        self.models.fail(503, times=None)
        r = self.do("ana", "write", text="I have chest pain since breakfast")
        self.assertTrue(r["warning"])
        self.assertIn("911", r["answer"])
        self.assertEqual(self.models.calls, [])
        l = next(l for l in self.loops("marcus") if l["kind"] == "warning")
        self.assertEqual(l["owner"]["role"], "nurse")
        self.assertIsNone(self.do("ana", "write", text="hello?")["answer"])  # the AI stays out of it

    def test_when_the_model_is_down_a_person_gets_it(self):
        self.models.fail(503, times=None)
        self.assertTrue(self.do("jon", "write", text="Can my son join the practice?")["person"])
        self.assertTrue([l for l in self.loops("priya") if l["kind"] == "question" and "Jon Beck" in l["about"]])
        self.do("priya", "reply", patient="jon", text="Yes, he can.")
        self.assertFalse([l for l in self.loops("priya") if l["kind"] == "question" and "Jon Beck" in l["about"]])

    def test_the_ai_cant_say_booked_when_nothing_is(self):
        if self.view("rosa")["visit"]:
            self.skipTest("she has a visit by now")
        self.models.reply("Le reservé una cita para mañana.", when="cita")
        self.assertTrue(self.do("rosa", "write", text="quiero una cita")["person"])
        self.do("priya", "reply", patient="rosa", text="Hola Rosa, enseguida.")

    def test_a_wrong_member_number_changes_nothing(self):
        self.do("rosa", "insurance", ok=409, insurer="Lakeland", member="LK-999999")
        self.assertEqual(self.view("rosa")["insurer"], "Prairie Choice HMO")


class ZRosa(NineOaks):
    """One test, in order: her message, booking, insurance, visit, referral, letter, refusal, paid."""

    def test_rosa_from_first_message_to_paid(self):
        m = self.models
        m.tool_call("find_times", {"soon": True}, then="Puedo ofrecerle una cita pronto. ¿Le sirve?")
        self.assertIn("¿Le sirve?", self.do("rosa", "write", text="Tengo aleteos en el corazón desde hace dos semanas. Nada de lo grave.")["answer"])
        offered = self.do("rosa", "find_times", soon=True)["options"]
        for o in offered:  # her plan has ended, so nobody who takes only that one
            self.assertEqual(practice.CLINICIANS[o["clinician"]][2], practice.BOTH)
        self.assertTrue(all(o["why"] for o in offered))
        self.assertTrue(all(o["says"].split(",")[0] in ("lo más pronto", "hay que esperar más") for o in offered), offered)
        other = next(n for n, o in enumerate(offered, 1) if o["clinician"] != "osei")  # the model gets it wrong: code refuses
        m.reset()
        m.tool_call("book_visit", {"option": other, "clinician": offered[other - 1]["name"], "reason": "x"}, then="¿Con quién?")
        self.assertFalse(self.do("rosa", "write", text="Sí, la primera con la Dra. Osei")["did"])
        m.reset()
        m.tool_call("book_visit", {"option": other, "clinician": "Dr. Osei", "reason": "x"}, then="¿Con quién?")
        self.assertFalse(self.do("rosa", "write", text="Sí")["did"])
        self.assertIsNone(self.view("rosa")["visit"])
        riverside = next(n for n, o in enumerate(offered, 1) if o["clinician"] == "osei")  # nearest with room, as her own office is full
        m.reset()
        m.tool_call("book_visit", {"option": riverside, "clinician": "Dr. Osei", "reason": "Heart flutters for two weeks"}, then="Listo. Su seguro terminó. ¿Cuál es el nuevo?")
        r = self.do("rosa", "write", text="Sí, por favor")
        self.assertIn("Dr. Amara Osei", r["did"][0])
        v = self.view("rosa")
        self.assertEqual((v["visit"]["status"], v["cover"]["active"]), ("booked", False))  # caught before the visit

        m.reset()
        m.tool_call("change_insurance", {"insurer": "Lakeland", "member_number": "lk-450718"}, then="Gracias. Está guardado.")
        self.assertIn("$27", self.do("rosa", "write", text="Lakeland, LK-450718")["did"][0])
        self.assertTrue(self.view("rosa")["cover"]["active"])
        self.assertFalse([l for l in self.loops("priya") if l["kind"] == "coverage"])

        visit = self.view("rosa")["visit"]["id"]
        self.do("osei", "finish_visit", ok=409, visit=visit, orders=["monitor"])  # not here yet
        if self.view("rosa")["visit"]["date"] != practice.now().date().isoformat():
            self.assertIn("not today", self.do("priya", "check_in", ok=409, visit=visit)["error"])
        self.world("any-day")
        self.do("priya", "check_in", visit=visit)
        self.do("osei", "finish_visit", visit=visit, orders=["monitor", "blood", "referral"], note="Flutters, evenings.")
        self.do("osei", "finish_visit", ok=409, visit=visit)
        one = self.view("osei", "?patient=rosa")["patient"]
        self.assertGreater(one["timeline"]["hidden"], 0)  # insurance lines aren't the doctor's

        # The referral goes quiet. The server chases it, and the specialist offers dates.
        self.assertEqual(self.world("letter", ok=409)["error"][:10], "no patient")
        ref = next(l for l in self.loops("luis") if l["kind"] == "referral" and l["about"] == "Rosa Delgado")
        self.chased(ref)
        o = next(o for o in self.view("rosa")["orders"] if o["kind"] == "referral")
        self.do("rosa", "pick_date", ok=409, order=o["id"], date="2027-01-01T09:00")
        self.do("rosa", "pick_date", order=o["id"], date=o["dates"][0])

        # A letter with the right number and another name isn't filed. Hers is, and closes the loop.
        number = ref["data"]["number"]
        self.assertIn("recording", self.world("letter", ok=409)["error"])
        self.world("insurers")
        self.do("priya", "fitted", order=self.view("priya")["fit"][0]["id"])
        self.assertFalse(self.world("letter", text=f"Re: Rosa Delgada, born 1972-03-06 Referral {number}")["filed"])
        self.assertTrue([l for l in self.loops("priya") if l["title"] == "Find out whose letter this is"])
        m.reset()
        m.json({"points": [{"says": "Brief irregular rhythm.", "quote": "brief episodes of irregular rhythm"}, {"says": "She needs surgery.", "quote": "surgery is needed at once"}],
                "note_en": "Your letter is here.", "note_es": "Llegó su carta."})
        self.assertTrue(self.world("letter")["filed"])
        self.assertFalse([l for l in self.loops("luis") if l["kind"] == "referral" and l["about"] == "Rosa Delgado"])
        letter = self.view("osei")["letters"][0]
        self.assertEqual((len(letter["points"]), letter["left_out"], letter["draft"]), (1, 1, "Llegó su carta."))  # the point it made up is gone
        self.assertFalse(self.view("rosa")["letters"])  # nothing shows before the doctor releases it
        self.do("osei", "tell_patient", paper=letter["id"], text="Rosa, llegó la carta. Hablamos en su próxima cita.", followup=True)
        self.assertIn("Hablamos", self.view("rosa")["letters"][0]["told"])

        # The claim is refused, though the approval was on file all along.
        ready = self.view("grace")["ready"]
        self.assertEqual(sorted(c["service"] for c in ready), ["monitor", "visit"])
        for c in ready:
            self.do("grace", "send_claim", claim=c["id"])
        self.world("insurers")
        mine = next(c for c in self.view("grace")["claims"] if c["patient"] == "rosa")
        self.assertEqual((mine["why_refused"], mine["carc"], mine["next"]["do"]), ("Authorization was missing", "197", "resend"))
        self.assertIn("APPROVED", mine["proof"]["text"])
        self.do("grace", "appeal", ok=400, claim=mine["id"], text="Please pay.")
        self.do("grace", "appeal", claim=mine["id"])
        self.assertEqual(self.view("dana")["recovered"], [])  # asked for isn't paid
        self.assertEqual(self.do("grace", "correct_all")["sent"], 9)
        self.do("grace", "ask_rule")
        self.do("dana", "decide_rule", approve=True)
        self.world("insurers")
        d = self.view("dana")
        self.assertEqual((sum(x["paid"] for x in d["recovered"]), len(d["recovered"]), d["refused"], d["rule_now"]), (3825, 10, 0, "reference"))
        self.assertFalse([l for l in self.loops("grace") if l["kind"] == "claim"])
        self.do("rosa", "pay")
        self.assertEqual(self.view("rosa")["owes"], 0)

        # What is still owed to Rosa is still open: the blood result, and the follow-up.
        left = lambda: {l["title"] for l in self.view("dana")["open"] if l["about"] == "Rosa Delgado"}
        self.assertEqual(left(), {"Hear the blood test result", "Book the follow-up visit"})
        blood = next(o for o in self.view("rosa")["orders"] if o["kind"] == "blood")
        self.do("osei", "blood_result", order=blood["id"], text="Todo en el rango normal.")
        self.do("rosa", "find_times", soon=False)
        self.do("rosa", "book", option=1, reason="Talk about the letter")
        self.assertEqual(left(), {"Be seen"})

    def chased(self, loop):
        """Two weeks go by: the server calls the same handler it calls then."""
        for _ in range(60):
            if next(o for o in self.view("rosa")["orders"] if o["kind"] == "referral")["status"] == "offered":
                return
            time.sleep(1)
        self.fail("the referral wasn't chased")


class Records(NineOaks):
    """The records system goes away, and comes back."""

    def test_a_held_visit_is_booked_when_it_returns(self):
        options = self.do("ana", "find_times", soon=False)["options"]
        self.assertTrue(options)
        if self.view("ana")["visit"]:
            self.skipTest("she has a visit by now")
        self.world("records-down")
        try:
            self.do("ana", "find_times", ok=503)
            self.assertTrue(self.do("ana", "book", option=1, reason="Blood pressure check")["held"])
            self.assertEqual(self.view("ana")["visit"]["status"], "held")
        finally:
            self.world("records-up")
        self.harness.cli("cron", "run", self.harness.app, "keep-up")
        self.harness.wait_jobs()
        self.assertEqual(self.view("ana")["visit"]["status"], "booked")
