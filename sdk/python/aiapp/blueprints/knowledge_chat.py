"""Knowledge chat: answer questions from the app's ingested documents, with citations.

Route ``/chat`` (streaming). Request body: ``{"message": "..."}`` or plain text.
Send ``X-Session-Id`` to keep a conversation. The answer streams as SSE data
events; the end event carries ``{"citations": [{"n", "source", "page", "score",
"link", "at"}]}``: ``link`` opens the original at its page or minute, ``at`` is
the time in a recording (m:ss), for pictures and recordings indexed with
``media:`` in ai-app.yaml.
With ``claims: {check: true}`` in ai-app.yaml, it also carries ``claims``: each
sentence checked against the passages, and a ``confidence`` (app.check_claims).
With ``graph:`` in ai-app.yaml, relations from the app's knowledge graph around
the question and the passages found join the context as passages of their own
(citations with ``"graph": true``), for questions whose answer spans documents.
With ``corrections:`` in ai-app.yaml, approved corrections close to the question
join the context too (citations with ``"correction": true``), and take
precedence over documents that disagree.

Needs two models in ai-app.yaml: ``chat`` and ``embedding``.
"""

from __future__ import annotations

import json

from aiapp import ModelError, Request, Response, app, set_metadata

TOP_K = 5
# A hit counts as relevant if it is similar in meaning or shares a fairly rare
# word with the question (BM25 >= MIN_KEYWORD), e.g. a policy or product code
# that embeddings blur. Hybrid search ranks by both.
MIN_SIMILARITY = 0.2
MIN_KEYWORD = 2.0
HISTORY_MESSAGES = 10
GRAPH_FACTS = 36  # at most this many related facts from the knowledge graph, grouped by the passage they were read in

SYSTEM_PROMPT = """You answer questions using only the numbered context passages below.
- Answer in one to three plain sentences that state the facts, and put the passage number in square brackets after each claim, like "Staff get 20 days of leave [1]." Never reply with only citations.
- If the passages don't contain the answer, say you couldn't find it in the documents. Don't guess.
- A passage marked "approved correction" was checked by a person: where it disagrees with another passage, follow the correction.

Context:
"""

NO_SOURCES = "I couldn't find anything about that in the indexed documents."


def parse(req: Request) -> tuple[str, list[dict] | None]:
    """The question, and the client's own history when it sends one (the
    OpenAI-compatible endpoint passes {"message", "messages"})."""
    ctype = req.headers.get("content-type", "")
    if "json" in ctype or req.text.lstrip().startswith("{"):
        try:
            body = req.json()
        except json.JSONDecodeError:
            body = None
        if isinstance(body, dict):
            question = str(body.get("message") or body.get("question") or "").strip()
            history = None
            if isinstance(body.get("messages"), list):
                # Everything before the final user message, minus client system prompts:
                # the blueprint's own instructions and context always apply.
                history = [
                    {"role": m["role"], "content": str(m.get("content", ""))}
                    for m in body["messages"][:-1]
                    if isinstance(m, dict) and m.get("role") in ("user", "assistant")
                ][-HISTORY_MESSAGES:]
            return question, history
    return req.text.strip(), None


def context_block(hits) -> tuple[str, list[dict]]:
    parts, citations = [], []
    for i, h in enumerate(hits, start=1):
        source = h.metadata.get("source", h.id)
        page = h.metadata.get("page")
        at = h.metadata.get("at")
        label = f"{source}, page {page}" if page else f"{source} at {at}" if at else source
        parts.append(f"[{i}] ({label})\n{h.text}")
        cite = {"n": i, "source": source, "page": page, "score": round(h.similarity, 3)}
        for k in ("link", "at"):
            if h.metadata.get(k):
                cite[k] = h.metadata[k]
        citations.append(cite)
    return "\n\n".join(parts), citations


async def graph_passages(question: str, hits, filter=None) -> list[dict]:
    """Facts from the knowledge graph around the question and the hits, grouped
    by the passage they were read in; passages search already found are left out."""
    if not app.manifest.get("graph"):
        return []
    try:
        ctx = await app.graph.context(question, passages=[h.id for h in hits], filter=filter, limit=90)
    except ValueError:
        return []
    found = {h.id for h in hits}
    groups: dict[str, dict] = {}
    n = 0
    for f in ctx.get("facts") or []:
        pid = f"{f['doc']}#{f['chunk']}"
        if pid in found:
            continue
        if n >= GRAPH_FACTS:
            break
        n += 1
        g = groups.get(pid)
        if g is None:
            g = groups[pid] = {"source": f.get("source") or f["doc"], "page": f.get("page"), "link": f.get("link"), "facts": [], "quotes": []}
        g["facts"].append(f["text"] + ".")
        if f.get("quote") and f["quote"] not in g["quotes"]:
            g["quotes"].append(f["quote"])
    return list(groups.values())


def add_graph(context: str, citations: list[dict], extra: list[dict]) -> str:
    parts = [context] if context else []
    for g in extra:
        n = len(citations) + 1
        label = f"{g['source']}, page {g['page']}" if g.get("page") else g["source"]
        text = " ".join(g["facts"]) + ("\n" + " ... ".join(f'"{q}"' for q in g["quotes"]) if g["quotes"] else "")
        parts.append(f"[{n}] ({label}; related facts)\n{text}")
        cite = {"n": n, "source": g["source"], "page": g.get("page"), "score": None, "graph": True}
        if g.get("link"):
            cite["link"] = g["link"]
        citations.append(cite)
    return "\n\n".join(parts)


async def correction_passages(question: str) -> list[dict]:
    """Approved corrections close to the question; each use is counted with this answer."""
    if not app.manifest.get("corrections"):
        return []
    try:
        return await app.corrections.relevant(question)
    except ValueError:
        return []


def add_corrections(context: str, citations: list[dict], found: list[dict]) -> str:
    parts = [context] if context else []
    for c in found:
        n = len(citations) + 1
        parts.append(f"[{n}] (approved correction)\n{c['text']}")
        citations.append({"n": n, "source": "correction " + c["id"], "page": None, "score": round(c.get("score") or 0, 3),
                          "correction": True, "approved_by": c.get("approved_by")})
    return "\n\n".join(parts)


async def chat(req: Request):
    question, history = parse(req)
    if not question:
        return Response('{"error": "send {\\"message\\": \\"...\\"}"}', status=400, content_type="application/json")
    # With client-supplied history the client owns the conversation; otherwise
    # the server keeps it per X-Session-Id.
    session_id = "" if history is not None else req.session_id
    return answer(question, session_id, history)


async def answer(question: str, session_id: str, history: list[dict] | None = None):
    hits = [
        h
        for h in await app.vectors.search("sources", question, k=TOP_K, mode="hybrid")
        if h.similarity >= MIN_SIMILARITY or h.keyword >= MIN_KEYWORD
    ]
    extra = await graph_passages(question, hits)
    fixes = await correction_passages(question)
    if not hits and not extra and not fixes:
        set_metadata("citations", [])
        yield NO_SOURCES
        await app.memory.append(session_id, question, NO_SOURCES)
        return

    context, citations = context_block(hits)
    context = add_graph(context, citations, extra)
    context = add_corrections(context, citations, fixes)
    set_metadata("citations", citations)
    if history is None:
        history = await app.memory.history(session_id, last=HISTORY_MESSAGES)
    reply = []
    try:
        async for token in app.models.chat.stream(
            question, system=SYSTEM_PROMPT + context, history=history, temperature=0.2
        ):
            reply.append(token)
            yield token
    except ModelError as e:
        set_metadata("error", e.code)
        yield "\n\n[The model is unavailable right now. Please try again.]"
        return
    await app.memory.append(session_id, question, "".join(reply))
    spec = app.manifest.get("claims") or {}
    if spec.get("check"):
        try:
            passages = [{"n": c["n"], "text": h.text, "source": c["source"]} for c, h in zip(citations, hits)]
            passages += [{"n": c["n"], "text": " ".join(g["facts"] + g["quotes"]), "source": c["source"]}
                         for c, g in zip(citations[len(hits):], extra)]
            passages += [{"n": c["n"], "text": f["text"], "source": c["source"]}
                         for c, f in zip(citations[len(hits) + len(extra):], fixes)]
            check = await app.check_claims("".join(reply), passages, model=spec.get("model", ""))
            set_metadata("claims", check.to_dict())
        except (ModelError, ValueError) as e:  # the answer stands; the check is missing
            set_metadata("claims", {"confidence": None, "note": f"not checked: {e}", "claims": []})
