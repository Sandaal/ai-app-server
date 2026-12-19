from aiapp.testing import AppTest


class Ask(AppTest):
    def test_ask(self):
        self.models.reply("HTTPS uses port 443.")
        r = self.client.post("/ask", {"question": "Which port does HTTPS use?"})
        self.assertEqual(r.json()["answer"], "HTTPS uses port 443.")
        self.assertIn("help desk", self.models.last.system)

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)
