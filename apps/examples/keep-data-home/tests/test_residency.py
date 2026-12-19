from aiapp.testing import AppTest


class KeepHome(AppTest):
    def test_ask(self):
        self.models.reply("You get 25 days a year.")
        r = self.client.post("/ask", {"question": "How many vacation days do I get?"})
        self.assertEqual(r.json()["answer"], "You get 25 days a year.")
        self.assertIn("Ava", self.models.last.system)

    def test_ask_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)

    def test_review(self):
        self.models.reply("1. Met goals 2. Mentors others 3. Improve estimates")
        r = self.client.post("/review", {"text": "Maria met every goal this year."})
        self.assertIn("Mentors", r.json()["summary"])
