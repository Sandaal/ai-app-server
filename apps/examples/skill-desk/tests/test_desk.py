from aiapp.testing import AppTest


class Desk(AppTest):
    def test_learn_approve_and_choose(self):
        # No skill yet: the model looks the order up and answers, and the run is proposed.
        self.models.tool_call("lookup_order", {"order": "A-1"}, when="Cancel order A-1", then="Order A-1 looked up.")
        r = self.client.post("/cancel", {"order": "A-1"}).json()
        self.assertEqual(r["by"], "model (proposed version 1)")

        # A person approves it; the next order runs the skill, with no model.
        self.harness.cli("skills", "approve", self.harness.app, "cancel-order")
        calls = len(self.models.calls)
        r = self.client.post("/cancel", {"order": "D-4"}).json()
        self.assertEqual((r["by"], r["answer"]), ("skill", "Order D-4 looked up."))
        self.assertEqual(len(self.models.calls), calls)

        # Free text: a model chooses the skill and takes the order from the request.
        self.models.json({"skill": "cancel-order", "inputs": {"order": "B-2"}, "reason": "It asks to cancel B-2."}, times=1)
        r = self.client.post("/ask", {"text": "Hi, please cancel my order B-2"}).json()
        self.assertEqual((r["by"], r["answer"]), ("skill", "Order B-2 looked up."))
        self.assertIn("cancel-order", self.models.last.system)  # the ready skills were offered

        # No skill fits: the model answers instead.
        self.models.json({"skill": "", "inputs": {}, "reason": "No skill changes an address."}, times=1)
        self.models.reply("I can't change addresses, but support can.", when="address")
        r = self.client.post("/ask", {"text": "Change the address on order B-2"}).json()
        self.assertEqual(r, {"answer": "I can't change addresses, but support can.", "by": "model"})

    def test_needs_an_order(self):
        self.assertEqual(self.client.post("/cancel", {}).status, 400)
