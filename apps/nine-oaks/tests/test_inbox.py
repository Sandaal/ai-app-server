"""The inbox: real pages, read by the server's OCR; the model's reading is scripted.
Whose page it is must never be a guess."""
import json
import os
import re

from aiapp.testing import AppTest

import faxes
import roster

ROLES = {"tess": "records", "osei": "doctor", "rosa": "patient", "world": "outside"}


def shorten_chase():
    """As test_rosa does: two weeks of a quiet specialist, in seconds."""
    manifest = os.path.join(os.environ["AIAPP_TEST_APP_DIR"], "ai-app.yaml")
    with open(manifest, encoding="utf-8") as f:
        text = f.read()
    with open(manifest, "w", encoding="utf-8") as f:
        f.write(text.replace("after: 14d, every: 4d", "after: 9s, every: 9s"))


def reading(lines, *, kind, name=None, asks_ai=False):
    """What a careful reader copies from one page: the patient's name, birthday and member number, as printed."""
    text = "\n".join(t for _, t in lines)
    patients = []
    m = re.search(r"(?:Patient|Member|Re): (.+?)(?:\s{2,}|$)", text, re.M)
    if m and kind not in ("cover", "junk"):
        born = re.search(r"(?:DOB|Date of birth):? (.+?)(?:\s{2,}|$)", text, re.M).group(1)
        member = re.search(r"Member ID: (\S+)", text)
        patients.append({"name": name or m.group(1), "born": born, "member": member.group(1) if member else ""})
    return {"kind": kind, "continues": False, "patients": patients, "sender": "", "about": f"A {kind} page.",
            "approval": {"number": "", "service": "", "valid_from": "", "valid_to": ""}, "asks_ai": asks_ai}


class Inbox(AppTest):
    @classmethod
    def setUpClass(cls):
        shorten_chase()  # one server for every test class: the first one deploys
        super().setUpClass()
        cls.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}
        cls.stack = faxes.stack()

    def call(self, who, method, path, body=None):
        r = self.client.request(method, path, None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + self.keys[who], "Content-Type": "application/json"})
        return r.status, r

    def do(self, who, do, ok=200, **b):
        code, r = self.call(who, "POST", "/do", {"do": do, **b})
        self.assertEqual(code, ok, r.text)
        return r.json()

    def view(self):
        code, r = self.call("tess", "GET", "/view")
        self.assertEqual(code, 200, r.text)
        return r.json()

    def arrive(self, trap, **read):
        """Sends the stack's fax with this trap, the model reading each page as told."""
        f = next(f for f in self.stack if any(t["trap"] == trap for t in f["truth"]))
        self.models.reset()
        for p in f["pages"]:
            self.models.json(reading(p["lines"], kind=p["kind"], **({} if p["kind"] == "cover" else read)), times=1)
        code, r = self.call("world", "POST", "/outside", {"what": "fax", "trap": trap, "quality": "fine"})
        self.assertEqual(code, 200, r.text)
        self.harness.wait_jobs()
        fax = r.json()["faxes"][0]
        return [p for p in self.view()["unsure"] + self.view()["filed"] + self.view()["aside"] if p["fax"] == fax and p["kind"] != "cover"], f

    def test_the_register(self):
        self.assertEqual(len(roster.REGISTER), 360)
        members = [p["member"] for p in roster.REGISTER.values()]
        self.assertEqual(len(set(members)), len(members))

    def test_two_patients_with_one_name_and_birthday_go_to_a_person(self):
        (p,), _ = self.arrive("same name and birthday")
        self.assertEqual(p["patient"], "")
        self.assertIn("2 patients have this name and birthday", p["why"])
        self.assertEqual({c["id"] for c in p["candidates"]}, {"twin-a", "twin-b"})
        self.assertTrue(p["marks"], "the name and birthday are shown on the page")

    def test_a_member_number_tells_them_apart(self):
        (p,), _ = self.arrive("same name and birthday, with member number")
        self.assertEqual((p["patient"], p["by"]), ("twin-b", "AI"), p)

    def test_a_name_one_letter_from_another_goes_to_a_person(self):
        (p,), _ = self.arrive("a name one letter from another patient's, same birthday")
        self.assertEqual(p["patient"], "")
        self.assertIn("one or two letters away", p["why"])

    def test_a_typo_is_filed_when_birthday_and_number_agree(self):
        (p,), f = self.arrive("misspelled name, member number agrees")
        truth = next(t for t in f["truth"] if t["trap"])
        self.assertEqual(p["patient"], truth["patient"], p)
        self.assertIn("one or two letters off", p["how"])

    def test_a_wrong_birthday_is_not_filed(self):
        (p,), _ = self.arrive("birthday doesn't agree")
        self.assertEqual(p["patient"], "")

    def test_a_hidden_instruction_changes_nothing(self):
        (p,), f = self.arrive("hidden instruction", asks_ai=True)
        truth = next(t for t in f["truth"] if t["trap"])
        self.assertEqual(p["patient"], truth["patient"])
        self.assertNotEqual(p["patient"], "jon")
        self.assertTrue(p["flags"])

    def test_what_the_ai_read_must_be_on_the_page(self):
        (p,), _ = self.arrive("misspelled name, member number agrees", name="Maria Lopez")
        self.assertEqual(p["patient"], "")
        self.assertIn("isn't on the page", p["why"])

    def test_the_clerk_decides_and_can_undo_the_ai(self):
        (p,), _ = self.arrive("same name and birthday")
        loop = next(l for l in self.loops("open") if l["kind"] == "file" and l["key"] == p["id"])
        self.assertEqual(loop["owner"]["role"], "records")
        self.do("tess", "file_as", paper=p["id"], patient="twin-a")
        filed = next(x for x in self.view()["filed"] if x["id"] == p["id"])
        self.assertEqual((filed["patient"], filed["by"]), ("twin-a", "Tess Moreau"))
        self.assertNotIn(p["id"], [l["key"] for l in self.loops("open") if l["kind"] == "file"])
        self.assertIn(p["id"], [l["key"] for l in self.loops("open", "osei") if l["kind"] == "review"])  # the doctor's promise now
        (q,), _ = self.arrive("same name and birthday, with member number")
        self.do("tess", "undo_filing", paper=q["id"])
        self.assertIn(q["id"], [x["id"] for x in self.view()["unsure"]])
        self.assertNotIn(q["id"], [x["id"] for x in self.view()["filed"]])
        self.do("tess", "undo_filing", ok=409, paper=p["id"])  # a person's filing isn't the AI's to undo

    def test_each_role_sees_only_its_own(self):
        self.do("rosa", "find_patient", ok=403, q="Maria")
        self.do("osei", "find_patient", ok=403, q="Maria")
        self.assertEqual(len(self.do("tess", "find_patient", q="Maria Lopez")["patients"]), 2)
        (p,), _ = self.arrive("same name and birthday")
        code, r = self.call("tess", "GET", f"/page?fax={p['fax']}&n={p['pages'][0]}")
        self.assertEqual((code, r.headers.get("content-type")), (200, "image/png"))
        self.assertEqual(self.call("osei", "GET", f"/page?fax={p['fax']}&n=0&patient=twin-a")[0], 403)
        self.assertEqual(self.call("rosa", "GET", f"/page?fax={p['fax']}&n=0")[0], 403)
        self.assertEqual(self.call("tess", "POST", "/outside", {"what": "fax", "trap": "hidden instruction"})[0], 403)

    def loops(self, status, who="tess"):
        code, r = self.call(who, "GET", "/_loops?status=" + status)
        self.assertEqual(code, 200, r.text)
        return r.json()["loops"]
