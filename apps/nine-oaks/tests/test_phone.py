"""Texts and calls through a phone provider's webhooks: the key, the provider's signature, and the
same front desk behind them. The provider is played here; the model is scripted."""
import json
import re
import urllib.parse

from aiapp.testing import AppTest

import phone

URL, TOKEN = "https://clinic.example.org/apps/nine-oaks", "test-auth-token-not-a-real-one"
ROLES = {"provider": "phone", "dana": "manager", "priya": "front-desk", "grace": "biller"}
ROSA, JON, STRANGER = "+13125550113", "+13125550122", "+13125550199"


class Phone(AppTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.keys = {n: cls.harness.key(r, name=n) for n, r in ROLES.items()}

    def setUp(self):
        self.do("dana", "set_phone", url=URL, token=TOKEN)

    def do(self, who, do, ok=200, **b):
        r = self.client.request("POST", "/do", json.dumps({"do": do, **b}).encode(), {"Content-Type": "application/json", "Authorization": "Bearer " + self.keys[who]})
        self.assertEqual(r.status, ok, r.text)
        return r.json()

    def hook(self, path, fields, *, who="provider", sign=True, token=TOKEN):
        head = {"Content-Type": "application/x-www-form-urlencoded", "Authorization": "Bearer " + self.keys[who]}
        if sign:
            head["X-Twilio-Signature"] = phone.signature(token, URL + path, fields)
        return self.client.request("POST", path, urllib.parse.urlencode(fields).encode(), head)

    def loops(self):
        r = self.client.request("GET", "/_loops?status=open&limit=200", None, {"Authorization": "Bearer " + self.keys["priya"]})
        return r.json()["loops"]

    def test_only_the_provider_gets_in(self):
        f = {"From": ROSA, "Body": "hola"}
        self.assertEqual(self.hook("/phone/sms", f, who="priya").status, 403)       # a key without the phone role
        self.assertEqual(self.hook("/phone/sms", f, sign=False).status, 403)        # no signature
        self.assertEqual(self.hook("/phone/sms", f, token="someone-elses-token").status, 403)
        r = self.hook("/phone/sms", {**f, "Body": "changed after signing"}, sign=False)
        self.assertEqual(r.status, 403)
        self.do("grace", "set_phone", 403, url=URL, token=TOKEN)
        self.do("dana", "set_phone", 400, url="http://clinic.example.org", token=TOKEN)
        self.do("dana", "set_phone", 400, url="https://phone:key@clinic.example.org", token=TOKEN)
        self.do("dana", "set_phone", 400, url=URL, token="short")
        st = self.client.request("GET", "/view", None, {"Authorization": "Bearer " + self.keys["dana"]}).json()["setup"]["phone"]
        self.assertTrue(st["ready"])
        self.assertEqual(st["sms"], URL + "/phone/sms")
        self.assertNotIn(TOKEN, json.dumps(st))

    def test_a_text_reaches_the_same_front_desk(self):
        self.do("priya", "give_back", patient="rosa")
        self.models.reset()
        self.models.reply("Claro. ¿Prefiere una cita pronto o puede esperar?")
        r = self.hook("/phone/sms", {"From": ROSA, "Body": "Necesito una cita, por favor", "MessageSid": "SM1"})
        self.assertEqual(r.status, 200, r.text)
        self.assertIn("text/xml", r.headers.get("content-type", ""))
        self.assertRegex(r.text, r"<Response><Message>Claro\. ¿Prefiere una cita pronto o puede esperar\?</Message></Response>")
        said = self.client.request("GET", "/view?patient=rosa", None, {"Authorization": "Bearer " + self.keys["priya"]}).json()
        self.assertIn("Necesito una cita, por favor", json.dumps(said, ensure_ascii=False))

    def test_warning_words_by_text_stop_before_any_model(self):
        self.do("priya", "give_back", patient="jon")
        self.models.reset()  # nothing scripted: the model must not be called
        r = self.hook("/phone/sms", {"From": JON, "Body": "I have chest pain and need to see someone"})
        self.assertEqual(r.status, 200, r.text)
        self.assertIn("911", r.text)
        self.assertTrue(any(l["kind"] == "warning" and l.get("about") == "Jon Beck" for l in self.loops()))
        self.do("priya", "give_back", patient="jon")  # the nurse has it; later tests need the AI back on Jon's messages

    def test_a_number_not_on_file_learns_nothing(self):
        self.models.reset()
        r = self.hook("/phone/sms", {"From": STRANGER, "Body": "When is Rosa Delgado's appointment?"})
        self.assertEqual(r.status, 200, r.text)
        self.assertIn("don't have this number on file", r.text)
        self.assertNotRegex(r.text, r"Rosa|Delgado|Dr\.")
        self.assertTrue(any(l["kind"] == "question" and l["key"] == "phone-3125550199" for l in self.loops()))

    def test_a_call_listens_and_answers_in_the_patients_language(self):
        self.do("priya", "give_back", patient="rosa")
        r = self.hook("/phone/voice", {"From": ROSA, "CallSid": "CA1", "CallStatus": "ringing"})
        self.assertEqual(r.status, 200, r.text)
        self.assertRegex(r.text, r'<Gather input="speech" action="voice" method="POST" language="es-US"')
        self.assertIn("Hola Rosa", r.text)
        self.models.reset()
        self.models.reply("Puedo buscarle una hora. ¿Es por algo nuevo?")
        r = self.hook("/phone/voice", {"From": ROSA, "CallSid": "CA1", "SpeechResult": "Quiero una cita"})
        self.assertEqual(r.status, 200, r.text)
        self.assertIn("Puedo buscarle una hora", r.text)
        self.assertIn("<Gather", r.text)
        r = self.hook("/phone/voice", {"From": STRANGER, "CallSid": "CA2"})
        self.assertIn("<Hangup/>", r.text)
        self.assertNotIn("Rosa", r.text)
        self.assertTrue(re.search(r"<Say language=\"en-US\">", r.text))
