"""The care team, the referral desk with the specialist's private link, an office's
manager, and oversight with pausing an AI agent. The model is scripted."""
import html
import json
import re

from aiapp.testing import AppTest

import faxes

ROLES = {"marcus": "nurse", "tess": "records", "luis": "referrals", "nadia": "office", "ruth": "compliance", "dana": "manager", "priya": "front-desk",
         "ana": "patient", "rosa": "patient", "world": "outside"}


def reading(page):
    """What a careful reader copies from the page: name, birthday and member number, as printed."""
    text = "\n".join(t for _, t in page["lines"])
    m = re.search(r"(?:Patient|Member|Re): (.+?)(?:\s{2,}|$)", text, re.M)
    patients = []
    if m and page["kind"] != "cover":
        born = re.search(r"(?:DOB|Date of birth):? (.+?)(?:\s{2,}|$)", text, re.M)
        member = re.search(r"Member ID: (\S+)", text)
        patients.append({"name": m.group(1), "born": born.group(1) if born else "", "member": member.group(1) if member else ""})
    return {"kind": page["kind"], "continues": not patients and page["kind"] != "cover", "patients": patients, "sender": "", "about": f"A {page['kind']} page.",
            "approval": {"number": "", "service": "", "valid_from": "", "valid_to": ""}, "asks_ai": False}


class Teams(AppTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}
        cls.stack = faxes.stack()

    def call(self, who, method, path, body=None):
        head = {"Content-Type": "application/json"} | ({"Authorization": "Bearer " + self.keys[who]} if who else {})
        r = self.client.request(method, path, None if body is None else json.dumps(body).encode(), head)
        return r.status, r

    def do(self, who, do, ok=200, **b):
        code, r = self.call(who, "POST", "/do", {"do": do, **b})
        self.assertEqual(code, ok, r.text)
        return r.json()

    def view(self, who):
        code, r = self.call(who, "GET", "/view")
        self.assertEqual(code, 200, r.text)
        return r.json()

    def arrive(self, kind):
        """An ordinary fax of this kind, read as printed. Returns the filed paper's id."""
        i = next(i for i, f in enumerate(self.stack) if any(t["kind"] == kind and t["expect"] == "file" and not t["trap"] for t in f["truth"]) and len(f["truth"]) <= 2)
        self.models.reset()
        for p in self.stack[i]["pages"]:
            self.models.json(reading(p), times=1)
        code, r = self.call("world", "POST", "/outside", {"what": "fax", "first": i, "count": 1, "quality": "fine"})
        self.assertEqual(code, 200, r.text)
        self.harness.wait_jobs()
        fax = r.json()["faxes"][0]
        return next(p["id"] for p in self.view("tess")["filed"] if p["fax"] == fax and p["kind"] == kind)

    def test_a_refill_is_answered_by_the_care_team(self):
        paper = self.arrive("refill")
        waiting = [l for l in self.view("marcus")["refills"] if l["key"] == paper]
        self.assertTrue(waiting)
        self.do("marcus", "answer_refill", 400, paper=paper, approve=False)  # a no says why
        self.do("rosa", "answer_refill", 403, paper=paper, approve=True)
        self.do("marcus", "answer_refill", paper=paper, approve=True)
        self.assertFalse([l for l in self.view("marcus")["refills"] if l["key"] == paper])
        self.do("marcus", "answer_refill", 409, paper=paper, approve=True)

    def test_a_call_after_a_hospital_stay(self):
        paper = self.arrive("discharge")
        self.assertTrue([l for l in self.view("marcus")["after"] if l["key"] == paper])
        self.do("marcus", "called_home", 400, paper=paper, note="ok")
        self.do("marcus", "called_home", paper=paper, note="Feeling better, taking the new tablets, has a ride to the visit.")
        self.assertFalse([l for l in self.view("marcus")["after"] if l["key"] == paper])

    def test_the_specialist_sees_one_referral_by_a_private_link(self):
        refs = self.view("luis")["referrals"]
        self.assertGreaterEqual(len(refs), 3)
        r = refs[0]
        self.do("marcus", "share_referral", 403, order=r["order"])
        url = self.do("luis", "share_referral", order=r["order"])["url"]
        path = url.split("/apps/nine-oaks", 1)[1]

        code, page = self.call(None, "GET", path)  # no key: the link is enough
        self.assertEqual(code, 200, page.text)
        self.assertIn(r["name"], page.text)
        self.assertIn(r["number"], page.text)
        self.assertNotIn("Rosa Delgado", page.text)
        other = refs[1]["order"]
        self.assertEqual(self.call(None, "GET", re.sub(r"ref=[^&]+", "ref=" + other.replace("/", "%2F"), path))[0], 403)  # another referral: refused
        self.assertEqual(self.call(None, "POST", path)[0], 405)  # links are for reading

        accept = html.unescape(re.search(r'href="([^"]+do=accept[^"]*)"', page.text).group(1)).split("/apps/nine-oaks", 1)[1]
        code, page = self.call(None, "GET", accept)
        self.assertIn("You accepted this referral", page.text)
        self.assertEqual(next(x for x in self.view("luis")["referrals"] if x["order"] == r["order"])["specialist"]["answer"], "accept")

        code, mine = self.call("luis", "GET", f"/shared?ref={r['order']}&s={self.view('luis')['referrals'][0]['share']['id']}")
        self.assertEqual(code, 200)
        self.do("luis", "stop_sharing", order=r["order"])
        self.assertEqual(self.call(None, "GET", path)[0], 403)  # ended by the desk
        log = self.view("ruth")["seen"]
        self.assertTrue([x for x in log if x["what"] == "referral.shared" and x["who"] == "the specialist, by the shared link"])

    def test_an_office_manager_sees_their_office(self):
        d = self.view("nadia")
        self.assertEqual(d["office"], "Riverside")
        self.assertIn("Dr. Amara Osei", [c["name"] for c in d["clinicians"]])
        self.assertEqual(len(d["week"]), 5)
        self.do("nadia", "freeze", 403, agent="front-desk", why="test")

    def test_pausing_an_agent_hands_its_work_to_people(self):
        d = self.view("ruth")
        self.assertEqual({a["id"]: a["frozen"] for a in d["agents"]}, {"front-desk": None, "fax-reader": None, "letter-reader": None})
        self.do("ruth", "freeze", 400, agent="front-desk")
        self.do("ruth", "freeze", agent="front-desk", why="Answers about the new clinic hours are wrong; checking.")
        self.do("priya", "give_back", patient="ana")  # the AI has the conversation, if it weren't paused
        self.models.reset()  # nothing scripted: the model must not be called
        r = self.do("ana", "write", text="Can I come in next week for my blood pressure?")
        self.assertIn("a person on our team", r["answer"])  # said by code, not a model
        code, loops = self.call("priya", "GET", "/_loops?status=open&kind=question&limit=450")
        self.assertTrue([l for l in loops.json()["loops"] if l["about"].startswith("Ana Petrov")], [l["about"] for l in loops.json()["loops"]])
        self.assertTrue([x for x in self.view("ruth")["seen"] if x["what"] == "agent.freeze"])
        self.do("marcus", "unfreeze", 403, agent="front-desk")
        self.do("dana", "unfreeze", agent="front-desk")
        self.do("dana", "unfreeze", 409, agent="front-desk")

        self.do("ruth", "freeze", agent="fax-reader", why="A reading problem to check.")
        i = next(i for i, f in enumerate(self.stack) if any(t["kind"] == "lab" and t["expect"] == "file" and not t["trap"] for t in f["truth"]))
        self.models.reset()
        code, r = self.call("world", "POST", "/outside", {"what": "fax", "first": i, "count": 1, "quality": "fine"})
        self.harness.wait_jobs()
        fax = r.json()["faxes"][0]
        self.assertTrue([p for p in self.view("tess")["unsure"] if p["fax"] == fax and "paused" in p["why"]])
        self.do("ruth", "unfreeze", agent="fax-reader")
