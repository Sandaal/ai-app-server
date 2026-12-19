from aiapp.testing import AppTest


class Help(AppTest):
    # The database and the bucket aren't there in tests: the local folder is
    # indexed, and the connectors wait for their sources.
    def test_answers_from_the_local_folder(self):
        self.harness.wait_jobs()
        self.models.reply("Support is open Monday to Friday, 8:00 to 18:00 [1].", when="open")
        r = self.client.chat("When is support open?")
        self.assertIn("Monday to Friday", r.text)
        self.assertEqual(r.citations[0]["source"], "about.md")
