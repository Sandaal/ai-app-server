"""Answers, pages and PDF reports, each marked as made by AI on the way out.

Nothing here marks anything: `provenance: {}` in ai-app.yaml does it."""
from aiapp import Response, app, ui_page

SALES = {"North": 1840, "South": 1290, "East": 970, "West": 1530}


async def ask(req):
    """A streamed answer: the end event carries a signed record over its text."""
    question = (req.json() or {}).get("question", "Which region sold most?")
    async for part in app.models.chat.stream(f"Sales by region: {SALES}. {question}", system="Answer in two sentences."):
        yield part


async def summary(req):
    """A generated page: marked after the server cleans it."""
    text = await app.models.chat.complete(f"One sentence on these sales by region: {SALES}")
    return ui_page({"title": "Sales by region", "blocks": [
        {"type": "text", "text": text},
        {"type": "table", "columns": ["Region", "Sales"], "rows": [[k, v] for k, v in SALES.items()]}]})


async def report(req):
    """A PDF report: it carries a C2PA manifest saying it was made by AI."""
    text = await app.models.chat.complete(f"One short sentence on these sales by region: {SALES}")
    lines = ["Sales by region"] + [f"{k}: {v}" for k, v in SALES.items()] + ["", text[:90]]
    return Response(pdf(lines), content_type="application/pdf")


def pdf(lines: list[str]) -> bytes:
    """A one-page PDF with these lines (a real app would use its PDF library)."""
    esc = lambda s: s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)").encode("latin-1", "replace")
    body = b"BT /F1 12 Tf 40 760 Td 16 TL " + b" ".join(b"(" + esc(l) + b") Tj T*" for l in lines) + b" ET"
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n" % len(body) + body + b"\nendstream", b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % o for o in offs)
    return out + b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % xref
