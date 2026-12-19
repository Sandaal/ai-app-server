from aiapp.testing import AppTest


class Ask(AppTest):
    def setUp(self):
        super().setUp()
        self.ana = {"Authorization": "Bearer " + self.harness.key("invoke", name="ana")}  # memory belongs to a person

    def test_answers_and_keeps_an_episode(self):
        self.models.reply("Try a chickpea curry tonight.")
        r = self.client.post("/ask", {"question": "What should I cook for dinner?"}, headers=self.ana)
        self.assertIn("chickpea", r.json()["answer"])
        self.models.reply("A lentil soup would suit you.")
        r = self.client.post("/ask", {"question": "What should I cook for lunch?"}, headers=self.ana)
        self.assertIn("Asked: What should I cook for dinner?", "\n".join(r.json()["remembered"]))

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}, headers=self.ana).status, 400)
