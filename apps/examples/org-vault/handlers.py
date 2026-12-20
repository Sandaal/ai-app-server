"""A document vault: each company's files and search entries are its own.

Nothing here mentions companies: the server picks the company from the
caller's sign-in and keeps its data, files and search entries apart."""
from aiapp import Response, app


async def upload(req):
    """Keep a note as a file, and make it searchable."""
    b = req.json() or {}
    name, text = b.get("name", ""), b.get("text", "")
    if not name or not text:
        return Response({"error": "send name and text"}, status=400)
    info = await app.files.put(name, text, content_type="text/plain")
    await app.vectors.upsert("notes", [{"id": name, "text": text, "metadata": {"file": name}}])
    return {"stored": info.name, "size": info.size}


async def search(req):
    q = (req.json() or {}).get("q", "")
    if not q:
        return Response({"error": "send q"}, status=400)
    hits = await app.vectors.search("notes", q, k=3)
    return {"hits": [{"file": h.metadata.get("file"), "text": h.text, "score": round(h.score, 3)} for h in hits]}


async def file(req):
    data = await app.files.get((req.json() or {}).get("name", ""))
    return {"text": data.decode() if data else None}
