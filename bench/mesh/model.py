"""The model both builds use during the benchmark, so model work is the same
for both and measured in one place. An OpenAI-compatible chat endpoint:

- by default, Prime Health's scripted model (apps/prime-health/scripted_model.py):
  free, instant and the same every time, so the benchmark measures the platforms;
- with AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY and AZURE_DEPLOYMENT, a real
  Azure OpenAI deployment.

It counts requests and tokens: GET /stats, POST /stats/reset.

    python model.py [--port 9100]
"""

import argparse
import json
import os
import socket
import sys
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.environ.get("SCRIPTED_DIR", "/prime"))
from scripted_model import answer  # noqa: E402

AZURE = os.environ.get("AZURE_OPENAI_ENDPOINT", "").rstrip("/")
DEPLOYMENT = os.environ.get("AZURE_DEPLOYMENT", "gpt-5.4-mini")
API_VERSION = os.environ.get("AZURE_API_VERSION", "2024-10-21")
stats = {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0, "errors": 0}
lock = threading.Lock()


def complete(body: dict) -> dict:
    if not AZURE:
        text = answer(body.get("messages", []))
        return {"choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
                "usage": {"prompt_tokens": 100, "completion_tokens": len(text) // 4}, "model": "scripted"}
    up = {k: v for k, v in body.items() if k not in ("model", "stream", "stream_options", "temperature", "max_tokens")}
    if body.get("max_tokens"):
        up["max_completion_tokens"] = body["max_tokens"]
    req = urllib.request.Request(f"{AZURE}/openai/deployments/{DEPLOYMENT}/chat/completions?api-version={API_VERSION}",
                                 data=json.dumps(up).encode(), method="POST",
                                 headers={"content-type": "application/json", "api-key": os.environ["AZURE_OPENAI_API_KEY"]})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.request.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)  # no 40 ms delayed-ACK stalls

    def send(self, code, data: bytes, ctype="application/json"):
        self.send_response(code)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/stats":
            with lock:
                return self.send(200, json.dumps(stats).encode())
        self.send(404, b"{}")

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
        if self.path == "/stats/reset":
            with lock:
                stats.update(requests=0, prompt_tokens=0, completion_tokens=0, errors=0)
            return self.send(200, b"{}")
        if not self.path.endswith("/chat/completions"):
            return self.send(404, b"{}")
        try:
            out = complete(body)
        except Exception as e:  # noqa: BLE001
            with lock:
                stats["errors"] += 1
            return self.send(502, json.dumps({"error": {"message": str(e)}}).encode())
        u = out.get("usage") or {}
        with lock:
            stats["requests"] += 1
            stats["prompt_tokens"] += u.get("prompt_tokens", 0)
            stats["completion_tokens"] += u.get("completion_tokens", 0)
        if not body.get("stream"):
            return self.send(200, json.dumps(out).encode())
        text = out["choices"][0]["message"].get("content") or ""
        chunks = [{"choices": [{"index": 0, "delta": {"role": "assistant", "content": text}}], "model": out.get("model")},
                  {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": u, "model": out.get("model")}]
        data = "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n"
        self.send(200, data.encode(), "text/event-stream")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=9100)
    a = ap.parse_args()
    print(f"model on :{a.port} ({'Azure OpenAI ' + DEPLOYMENT if AZURE else 'scripted'})", flush=True)
    ThreadingHTTPServer(("0.0.0.0", a.port), Handler).serve_forever()
