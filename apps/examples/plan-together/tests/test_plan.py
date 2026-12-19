import json

from aiapp.testing import AppTest

PAGE = {
    "title": "Store 16: next quarter",
    "blocks": [
        {"type": "heading", "text": "Budget for next quarter"},
        {"type": "text", "text": "Decide the hours before the 20th."},
        {"type": "calc", "title": "Staff costs", "inputs": [
            {"name": "staff", "label": "Staff", "kind": "number", "value": 16},
            {"name": "hours", "label": "Hours a week", "kind": "range", "value": 34, "min": 9, "max": 45},
            {"name": "wage", "label": "Wage per hour", "kind": "number", "value": 18}],
         "outputs": [
            {"name": "weekly", "label": "A week", "expr": "staff * hours * wage", "format": "money", "unit": "$"},
            {"label": "A quarter", "expr": "weekly * 13", "format": "money", "unit": "$"},
            {"label": "Broken", "expr": "fetch('/x')"}],
         "route": "/save", "submit": "Save the plan"},
        {"type": "script", "text": "alert(1)"},
    ],
}


class Plan(AppTest):
    def test_the_model_drafts_a_page_with_a_calculator(self):
        self.models.reply(json.dumps(PAGE))
        r = self.client.post("/draft", {"store": "16"})
        self.assertEqual(r.status, 200)
        page = r.json()
        kinds = [b["type"] for b in page["blocks"]]
        self.assertEqual(kinds, ["heading", "text", "calc"])  # the unknown block is dropped
        calc = page["blocks"][2]
        self.assertEqual([o["label"] for o in calc["outputs"]], ["A week", "A quarter"])  # so is the bad formula
        system = self.models.chat_calls()[0].system
        self.assertIn('"staff":16', system)  # the store's numbers
        self.assertIn("calc {title", system)  # and how to build a calculator

    def test_unknown_store(self):
        self.assertEqual(self.client.post("/draft", {"store": "99"}).status, 400)

    def test_the_calculator_saves_the_plan(self):
        r = self.client.post("/save", {"staff": 16, "hours": 30, "wage": 18, "results": {"weekly": 8640}})
        self.assertEqual(r.json()["results"]["weekly"], 8640)
        self.assertEqual(self.client.post("/save", {}).status, 400)
