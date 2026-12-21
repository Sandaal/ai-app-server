import time

from aiapp import app


async def load(req):
    """Adds a batch of documents: [{"id", "text"}]."""
    return {"loaded": await app.vectors.upsert("scifact", req.json()["docs"])}


async def search(req):
    """One search; the time is measured here, so HTTP isn't in it."""
    b = req.json()
    began = time.perf_counter()
    hits = await app.vectors.search("scifact", b["q"], k=b.get("k", 10), mode=b.get("mode", "hybrid"),
                                    rerank=b.get("rerank") or False, candidates=b.get("candidates", 0))
    return {"ids": [h.id for h in hits], "ms": (time.perf_counter() - began) * 1000,
            "reranked": bool(hits and hits[0].reranked)}
