from aiapp.testing import AppTest


class Handbook(AppTest):
    # The same tests run on the hub and on every store: the app is the same.
    def test_answers_from_the_handbook(self):
        self.harness.wait_jobs()
        self.models.reply("Opened electronics can be returned within 16 days, in the original box [1].", when="electronics")
        r = self.client.chat("Can opened electronics be returned?")
        self.assertIn("16 days", r.text)
        self.assertEqual(r.citations[0]["source"], "returns.md")

    def test_opening_steps(self):
        self.harness.wait_jobs()
        self.models.reply("Count the till float: it starts each day at 160 [1].", when="float")
        r = self.client.chat("How much is the till float?")
        self.assertIn("160", r.text)
        self.assertEqual(r.citations[0]["source"], "opening.md")
