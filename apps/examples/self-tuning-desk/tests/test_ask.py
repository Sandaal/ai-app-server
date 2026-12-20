from aiapp.testing import AppTest


class Ask(AppTest):
    def test_answers_with_the_prompt(self):
        self.models.reply("You get 27 days. Use form HR-12.")
        r = self.client.post("/ask", {"question": "How many days of annual leave do I get?"})
        self.assertEqual(r.json(), {"answer": "You get 27 days. Use form HR-12."})
        self.assertIn("Annual leave: 27 days", self.models.last.system)  # the prompt from prompts/answer.md

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)
