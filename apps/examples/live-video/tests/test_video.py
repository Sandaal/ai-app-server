from aiapp.testing import AppTest


class Video(AppTest):
    def test_the_page_is_served(self):
        r = self.client.get("/")
        self.assertEqual(r.status, 200)
        self.assertIn("startCamera", r.text)

    def test_rules_route(self):
        self.assertIn("Hard hats", self.client.post("/rules").json()["rules"][0])
