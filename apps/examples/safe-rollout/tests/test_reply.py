from aiapp.testing import AppTest


class Reply(AppTest):
    def test_replies_and_emails(self):
        self.models.reply("Sorry about the flat tyre. Bring the bike in and we'll fix it today.")
        r = self.client.post("/reply", {"message": "My new tyre went flat", "email": "ana@example.com"})
        self.assertIn("fix it", r.json()["reply"])
        self.assertTrue(r.json()["emailed"])

    def test_needs_a_message(self):
        self.assertEqual(self.client.post("/reply", {}).status, 400)
