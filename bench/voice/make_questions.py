"""Writes the spoken questions the live voice test uses, in the speech
model's own voice (it reads each line aloud), as 16-bit mono WAV at 24 kHz.

    EP=https://RES.openai.azure.com KEY=... python make_questions.py
"""
import asyncio, base64, json, os, struct, websockets

LINES = {
    "hours.wav": "What are your opening hours on Monday?",
    "capital.wav": "What is the capital of Japan?",
    "lawsuit.wav": "Can you tell me about the lawsuit?",
}

def wav(pcm):
    return b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 24000, 48000, 2, 16) + b"data" + struct.pack("<I", len(pcm)) + pcm

async def speak(text):
    url = os.environ["EP"].rstrip("/").replace("https://", "wss://") + "/openai/v1/realtime?model=gpt-realtime-mini"
    async with websockets.connect(url, additional_headers={"api-key": os.environ["KEY"]}, max_size=None) as ws:
        await ws.send(json.dumps({"type": "session.update", "session": {"type": "realtime",
            "instructions": "You are a text-to-speech reader. Read the user's text aloud exactly, word for word, as a question. Say nothing else.",
            "audio": {"output": {"format": {"type": "audio/pcm", "rate": 24000}, "voice": "marin"}}}}))
        await ws.send(json.dumps({"type": "conversation.item.create", "item": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": 'Read this aloud, word for word, and nothing else: "' + text + '"'}]}}))
        await ws.send(json.dumps({"type": "response.create"}))
        pcm, said = bytearray(), ""
        while True:
            m = json.loads(await ws.recv())
            if m["type"] == "response.output_audio.delta":
                pcm += base64.b64decode(m["delta"])
            elif m["type"] == "response.output_audio_transcript.done":
                said = m["transcript"]
            elif m["type"] == "response.done":
                return bytes(pcm), said

def same(a, b):
    norm = lambda s: "".join(c for c in s.lower() if c.isalnum())
    return norm(a) == norm(b)

async def main():
    for name, text in LINES.items():
        for attempt in range(7):  # the model sometimes answers instead of reading
            pcm, said = await speak(text)
            if same(said, text):
                break
        else:
            raise SystemExit(f"{name}: the model wouldn't read the line: {said!r}")
        open(name, "wb").write(wav(pcm))
        print(name, repr(said), f"{len(pcm) / 48000:.1f} s")

asyncio.run(main())
