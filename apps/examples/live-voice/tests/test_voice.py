from aiapp.testing import AppTest

from clinic import hours_on


class Voice(AppTest):
    def test_the_tool_answers_for_a_day(self):
        self.assertEqual(hours_on("Wednesday"), {"day": "wednesday", "hours": "8 to 7"})
        self.assertIn("error", hours_on("someday"))

    def test_the_page_is_served(self):
        r = self.client.get("/")
        self.assertEqual(r.status, 200)
        self.assertIn("startMicrophone", r.text)

    def test_hours_route(self):
        self.assertEqual(self.client.post("/hours").json()["hours"]["saturday"], "closed")
