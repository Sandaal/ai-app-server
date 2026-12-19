from aiapp.testing import AppTest


class Draft(AppTest):
    def test_drafts_with_the_logical_model(self):
        self.models.reply("Thanks for writing. Your refund is on its way.")
        r = self.client.post("/draft", {"message": "Where is my refund?"})
        self.assertIn("refund", r.json()["draft"])
        call = self.models.chat_calls()[0]
        self.assertIn("Draft a reply", call.system)

    def test_needs_a_message(self):
        self.assertEqual(self.client.post("/draft", {}).status, 400)
