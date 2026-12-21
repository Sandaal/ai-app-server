from aiapp import app


async def ingest(req):
    out = []
    for rec in req.json()["records"]:
        r = await app.table("people").clean(rec)
        out.append({"status": r.status, "id": r.id, "review": r.review, "score": r.score,
                    "candidates": [{"id": r.match["id"], "score": r.match["score"]}] if r.match else []})
    return {"results": out}
