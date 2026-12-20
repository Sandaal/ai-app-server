from aiapp.testing import AppTest


class Vault(AppTest):
    """An API key calls as the app itself; people sign in as their company."""

    def setUp(self):
        super().setUp()
        self.h = {"Authorization": "Bearer " + self.harness.key("invoke")}

    def post(self, path, body):
        return self.client.post(path, body, headers=self.h)

    def test_upload_search_and_read(self):
        r = self.post("/upload", {"name": "payroll.txt", "text": "March payroll runs on the 27th."})
        self.assertEqual(r.json(), {"stored": "payroll.txt", "size": 31})
        self.post("/upload", {"name": "parking.txt", "text": "The car park opens at seven."})
        hits = self.post("/search", {"q": "March payroll runs on the 27th."}).json()["hits"]
        self.assertEqual(hits[0]["file"], "payroll.txt")  # the same text embeds the same way
        self.assertEqual(self.post("/file", {"name": "payroll.txt"}).json(), {"text": "March payroll runs on the 27th."})
        self.assertEqual(self.post("/file", {"name": "missing.txt"}).json(), {"text": None})

    def test_needs_name_and_text(self):
        self.assertEqual(self.post("/upload", {"name": "x.txt"}).status, 400)
