from aiapp.testing import AppTest


class Agent(AppTest):
    def test_checks_stock_before_answering(self):
        self.models.tool_call("check_stock", {"product": "kettle"}, then="Yes, 25 kettles are in stock.")
        r = self.client.post("/ask", {"question": "Do you have kettles?"})
        self.assertEqual(r.json()["tools_used"], ["check_stock"])
        self.assertIn("25", r.json()["answer"])
        self.assertIn('"in_stock": 25', str(self.models.last.messages))   # the tool's result reached the model

    def test_needs_a_question(self):
        self.assertEqual(self.client.post("/ask", {}).status, 400)
