from aiapp.testing import AppTest


class Ask(AppTest):
    def test_style_reaches_the_model(self):
        self.models.reply("We can send you a new card. Report the lost one in the app first.")
        r = self.client.post("/ask", {"question": "I lost my card"})
        self.assertIn("new card", r.json()["answer"])
        self.assertIn("Northbank", self.models.chat_calls()[0].system)  # the first: the judge may grade a sample after

    def test_tone_for_one_answer(self):
        self.models.reply("1. Open the app. 2. Choose Cards. 3. Choose Report lost.")
        self.client.post("/ask", {"question": "I lost my card", "tone": "steps"})
        self.assertIn("numbered steps", self.models.chat_calls()[0].system)

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)
