import json

from aiapp.testing import AppTest


class Reports(AppTest):
    def test_a_report_is_a_pdf_with_a_record(self):
        self.models.reply("North sold most.")
        r = self.client.post("/report", {})
        self.assertEqual(r.status, 200)
        self.assertTrue(r.text.startswith("%PDF-1.4"))
        self.assertIn("North sold most.", r.text)
        self.assertTrue(r.headers.get("x-aiapp-provenance"))  # signed as made here

    def test_a_summary_page(self):
        self.models.reply("North leads with 1840.")
        r = self.client.post("/summary", {})
        self.assertIn("North leads with 1840.", r.text)
        self.assertTrue(r.headers.get("x-aiapp-provenance"))

    def test_a_streamed_answer(self):
        self.models.reply("North sold most, with 1840.")
        r = self.client.post("/ask", {"question": "Which region sold most?"})
        text = "".join(l[6:] for l in r.text.split("\n") if l.startswith("data: ") and not l.startswith("data: {"))
        self.assertEqual(text, "North sold most, with 1840.")
        end = r.text.split("event: end\ndata: ")[1].split("\n")[0]
        self.assertTrue(json.loads(end)["provenance"])  # a signed record over the text
