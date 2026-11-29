"""A scripted stand-in for a language model, so the Prime Health showcase runs
without an API key, for free and the same way every time (also in tests).

It speaks the OpenAI chat API (streaming) and does just what the showcase
asks of a model: read a doctor's order into JSON, write a recall notice, and
summarize the coordinator's findings.
It is not a language model: it copies fields with regular expressions. Use a
real model for anything else, such as customer care's free-form /chat.

    python scripted_model.py [--port 9100]

then point the gateway's prime-chat model at http://127.0.0.1:9100/v1
(see README.md).
"""

import argparse
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def field(text: str, *labels: str) -> str | None:
    for label in labels:
        m = re.search(rf"^\s*{label}\s*:\s*(.+?)\s*$", text, re.I | re.M)
        if m:
            return m.group(1)
    return None


def read_order(text: str) -> dict:
    ahi = re.search(r"AHI[^0-9]{0,20}(\d+(?:\.\d+)?)", text, re.I)
    return {
        "patient_name": field(text, "Patient", "Patient name") or "",
        "diagnosis_codes": sorted(set(re.findall(r"\b[A-TV-Z]\d{2}\.\d{1,4}\b", text))),
        "ahi": float(ahi.group(1)) if ahi else None,
        "prescriber": field(text, "Prescriber", "Ordering physician") or "",
        "ship_to": field(text, "Ship to", "Deliver to"),
    }


def notice(text: str) -> str:
    name = field(text, "Recipient") or "customer"
    product = field(text, "Product") or "the product"
    reason = field(text, "Reason") or "a recall"
    return (f"Dear {name}, we are recalling {product} because of {reason}. Please stop using it and set it aside. "
            "A replacement is on its way at no cost to you. Questions? Reply to this message.")


def coordinator(text: str) -> str:
    late = field(text, "Late") or "some orders"
    causes = re.findall(r"^Bottleneck ([^:]+): (\d+) late", text, re.M)
    where = " and ".join(f"{c} ({n} orders)" for c, n in causes) or "several steps"
    return (f"The goal isn't met yet: {late} were late. Most time was lost in {where}. "
            "I propose one change per bottleneck, each with an owner, for your approval.")


def answer(messages: list[dict]) -> str:
    system = " ".join(m.get("content") or "" for m in messages if m.get("role") == "system")
    user = "\n".join(m.get("content") or "" for m in messages if m.get("role") == "user")
    if "doctor's order" in system:
        return json.dumps(read_order(user))
    if "notices" in system:
        return notice(user)
    if "operations coordinator" in system:
        return coordinator(user)
    return "This is the scripted model: it only reads doctor's orders and writes recall notices. Use a real model for chat."


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
        if not self.path.endswith("/chat/completions"):
            self.send_error(404)
            return
        text = answer(body.get("messages", []))
        model = body.get("model", "scripted")
        if body.get("stream"):
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.end_headers()
            for i in range(0, len(text), 40):
                chunk = {"choices": [{"index": 0, "delta": {"content": text[i:i + 40]}}], "model": model}
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
            usage = {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                     "usage": {"prompt_tokens": 100, "completion_tokens": len(text) // 4}}
            self.wfile.write(f"data: {json.dumps(usage)}\n\ndata: [DONE]\n\n".encode())
            return
        out = {"choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
               "usage": {"prompt_tokens": 100, "completion_tokens": len(text) // 4}, "model": model}
        data = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=9100)
    args = ap.parse_args()
    print(f"scripted model on http://127.0.0.1:{args.port}/v1")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
