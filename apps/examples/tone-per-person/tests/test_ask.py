from aiapp.testing import AppTest


class Ask(AppTest):
    def app_call(self):
        """The app's own chat call: the quality judge grades a sample of
        answers in the background, and its call can come at any time."""
        return [c for c in self.models.chat_calls() if not c.system.startswith("You grade answers")][0]

    def test_style_reaches_the_model(self):
        self.models.reply("We can send you a new card. Report the lost one in the app first.")
        r = self.client.post("/ask", {"question": "I lost my card"})
        self.assertIn("new card", r.json()["answer"])
        self.assertIn("Northbank", self.app_call().system)

    def test_tone_for_one_answer(self):
        self.models.reply("1. Open the app. 2. Choose Cards. 3. Choose Report lost.")
        self.client.post("/ask", {"question": "I lost my card", "tone": "steps"})
        self.assertIn("numbered steps", self.app_call().system)

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)
