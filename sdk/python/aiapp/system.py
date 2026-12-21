"""Built-in system handlers run by the core's own worker (app "aiapp-system").

``parse`` extracts text for ingestion: PDF (pypdf) and, with the standard
library only, DOCX, PPTX (one page per slide), XLSX (one page per sheet),
HTML, CSV and EML (email). Zip parts are read with a size cap, so a
crafted file can't exhaust memory.

``presidio`` redacts named entities (people, places, ...) with Microsoft
Presidio for the presidio guardrail. It needs ``pip install
presidio-analyzer presidio-anonymizer`` and a spaCy model (``python -m
spacy download en_core_web_sm``) in the server's Python.

``c2pa_sign`` embeds a C2PA manifest (Content Credentials) in a picture,
recording or video an app sends, signed with the server's provenance
certificate; ``c2pa_read`` reads and checks one. They need ``pip install
c2pa-python`` in the server's Python.
"""

from __future__ import annotations

import csv
import email
import threading
import email.policy
import base64
import io
import posixpath
import re
import zipfile
from html.parser import HTMLParser
from xml.etree import ElementTree

from aiapp.request import Request

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class ParseError(Exception):
    pass


def parse_pdf(data: bytes) -> list[dict]:
    try:
        from pypdf import PdfReader
    except ImportError as e:
        raise ParseError("PDF support needs pypdf: pip install 'aiapp[ingest]'") from e
    reader = PdfReader(io.BytesIO(data))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception as e:
            raise ParseError("PDF is password-protected") from e
    return [{"page": i + 1, "text": page.extract_text() or "", "figures": _has_figure(page)} for i, page in enumerate(reader.pages)]


_PATH_OPS = re.compile(rb"\s(?:l|c|v|y|re)\s")
# Painted shapes and drawn marks (a chart's bars, lines, markers and ticks).
_PAINT_OPS = re.compile(rb"\s(?:S|s|f|F|f\*|B|B\*|b|b\*|Do)\s")


def _drawing(data: bytes) -> bool:
    """Enough drawing for a chart or diagram: a page of text paints a few rules at most."""
    return len(_PAINT_OPS.findall(data)) >= 12 or len(_PATH_OPS.findall(data)) >= 60


def _has_figure(page) -> bool:
    """A page with a sizeable picture, or enough drawing for a chart or diagram."""
    try:
        res = page.get("/Resources")
        res = res.get_object() if res is not None else {}
        xo = res.get("/XObject") if hasattr(res, "get") else None
        if xo is not None:
            xo = xo.get_object()
            for k in xo:
                o = xo[k].get_object()
                sub = o.get("/Subtype")
                if sub == "/Image" and int(o.get("/Width", 0)) * int(o.get("/Height", 0)) >= 40_000:
                    return True
                if sub == "/Form" and _drawing(o.get_data() or b""):
                    return True
        contents = page.get_contents()
        return contents is not None and _drawing(contents.get_data() or b"")
    except Exception:  # noqa: BLE001 - a page we can't inspect has no figure as far as we know
        return False


def parse_docx(data: bytes, pictures: list | None = None) -> list[dict]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            xml = z.read("word/document.xml")
            charts, pics = _related(z, "word/document.xml")
            for name in pics:
                _add_picture(z, name, 0, pictures)
    except (zipfile.BadZipFile, KeyError) as e:
        raise ParseError("not a valid .docx file") from e
    root = ElementTree.fromstring(xml)
    paragraphs = []
    for p in root.iter(W + "p"):
        parts = []
        for node in p.iter():
            if node.tag == W + "t" and node.text:
                parts.append(node.text)
            elif node.tag == W + "tab":
                parts.append("\t")
            elif node.tag in (W + "br", W + "cr"):
                parts.append("\n")
        paragraphs.append("".join(parts))
    text = "\n\n".join([p for p in paragraphs if p.strip()] + charts)
    return [{"page": 0, "text": text}]


MAX_PART = 50 << 20  # decompressed bytes read from one zip member
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _zip_read(z: zipfile.ZipFile, name: str) -> bytes:
    info = z.getinfo(name)
    if info.file_size > MAX_PART:
        raise ParseError(f"{name} is too large to read")
    with z.open(info) as f:
        data = f.read(MAX_PART + 1)
    if len(data) > MAX_PART:
        raise ParseError(f"{name} is too large to read")
    return data


def _num(name: str) -> int:
    m = re.search(r"(\d+)\.xml$", name)
    return int(m.group(1)) if m else 0


C = "{http://schemas.openxmlformats.org/drawingml/2006/chart}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
PICTURE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
MAX_PICTURES = 180
MAX_PICTURE_BYTES = 45 << 20  # all pictures of one document


def _num_text(v: str) -> str:
    try:
        f = float(v)
    except ValueError:
        return v
    return f"{f:.6g}"


def chart_text(xml: bytes) -> str:
    """An Office chart (DrawingML) as text: its title, kind and every series with its values."""
    root = ElementTree.fromstring(xml)
    title_el = root.find(f"{C}chart/{C}title")
    title = " ".join("".join(t.text or "" for t in p.iter(A + "t")) for p in title_el.iter(A + "p")).strip() if title_el is not None else ""
    plot = root.find(f"{C}chart/{C}plotArea")
    if plot is None:
        return ""
    kinds, lines = [], []
    for el in plot:
        kind = el.tag.replace(C, "")
        if not kind.endswith("Chart"):
            continue
        kinds.append(re.sub(r"(3D)?Chart$", "", kind).lower())
        for ser in el.findall(C + "ser"):
            name = " ".join(v.text or "" for v in ser.iterfind(f"{C}tx//{C}v")).strip() or "Series"
            def points(tag):
                return {pt.get("idx"): (pt.findtext(C + "v") or "") for pt in ser.iterfind(f"{C}{tag}//{C}pt")}
            cats, vals = points("cat"), points("val")
            if not vals:  # scatter and bubble charts: x and y
                cats, vals = points("xVal"), points("yVal")
            order = sorted(vals, key=lambda i: int(i) if (i or "").isdigit() else 0)
            pairs = [(cats.get(i, ""), _num_text(vals[i])) for i in order]
            lines.append(name + ": " + ", ".join(f"{c} {v}".strip() for c, v in pairs))
    if not lines:
        return ""
    return f"Chart ({', '.join(kinds) or 'chart'})" + (f": {title}" if title else "") + "\n" + "\n".join(lines)


def _related(z: zipfile.ZipFile, part: str) -> tuple[list[str], list[str]]:
    """The charts (as text) and the pictures (zip names) a part refers to."""
    d, base = part.rsplit("/", 1)
    rels = f"{d}/_rels/{base}.rels"
    if rels not in z.namelist():
        return [], []
    charts, pics = [], []
    for r in ElementTree.fromstring(_zip_read(z, rels)).iter(REL + "Relationship"):
        if r.get("TargetMode") == "External":
            continue
        t = r.get("Target", "")
        name = t.lstrip("/") if t.startswith("/") else posixpath.normpath(posixpath.join(d, t))
        if name not in z.namelist():
            continue
        if r.get("Type", "").endswith("/chart"):
            try:
                text = chart_text(_zip_read(z, name))
            except ElementTree.ParseError:
                text = ""
            if text:
                charts.append(text)
        elif posixpath.splitext(name)[1].lower() in PICTURE_TYPES and name not in pics:
            pics.append(name)
    return charts, pics


def _add_picture(z: zipfile.ZipFile, name: str, page: int, pictures: list | None) -> None:
    if pictures is None or len(pictures) >= MAX_PICTURES:
        return
    data = _zip_read(z, name)
    if sum(len(p["_raw"]) for p in pictures) + len(data) > MAX_PICTURE_BYTES:
        return
    pictures.append({"page": page, "name": posixpath.basename(name), "mime_type": PICTURE_TYPES[posixpath.splitext(name)[1].lower()],
                     "_raw": data})


def parse_pptx(data: bytes, pictures: list | None = None) -> list[dict]:
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as e:
        raise ParseError("not a valid .pptx file") from e
    with z:
        slides = sorted((n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=_num)
        if not slides:
            raise ParseError("not a valid .pptx file (no slides)")
        pages = []
        for n in slides:
            root = ElementTree.fromstring(_zip_read(z, n))
            paras = []
            for p in root.iter(A + "p"):
                text = "".join(t.text or "" for t in p.iter(A + "t"))
                if text.strip():
                    paras.append(text)
            charts, pics = _related(z, n)
            paras += charts
            for name in pics:
                _add_picture(z, name, _num(n), pictures)
            notes = f"ppt/notesSlides/notesSlide{_num(n)}.xml"
            if notes in z.namelist():
                nroot = ElementTree.fromstring(_zip_read(z, notes))
                note = " ".join(t.text or "" for t in nroot.iter(A + "t")).strip()
                if note and not note.isdigit():
                    paras.append("Notes: " + note)
            pages.append({"page": _num(n), "text": "\n".join(paras)})
        return pages


def parse_xlsx(data: bytes) -> list[dict]:
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as e:
        raise ParseError("not a valid .xlsx file") from e
    with z:
        names = z.namelist()
        shared = []
        if "xl/sharedStrings.xml" in names:
            for si in ElementTree.fromstring(_zip_read(z, "xl/sharedStrings.xml")).iter(S + "si"):
                shared.append("".join(t.text or "" for t in si.iter(S + "t")))
        titles = {}
        if "xl/workbook.xml" in names:
            for i, sh in enumerate(ElementTree.fromstring(_zip_read(z, "xl/workbook.xml")).iter(S + "sheet"), start=1):
                titles[i] = sh.get("name", f"Sheet{i}")
        sheets = sorted((n for n in names if re.fullmatch(r"xl/worksheets/sheet\d+\.xml", n)), key=_num)
        if not sheets:
            raise ParseError("not a valid .xlsx file (no sheets)")
        pages = []
        for n in sheets:
            rows = []
            for row in ElementTree.fromstring(_zip_read(z, n)).iter(S + "row"):
                cells = []
                for c in row.iter(S + "c"):
                    v = c.find(S + "v")
                    if c.get("t") == "s" and v is not None and v.text and v.text.isdigit() and int(v.text) < len(shared):
                        cells.append(shared[int(v.text)])
                    elif c.get("t") == "inlineStr":
                        cells.append("".join(t.text or "" for t in c.iter(S + "t")))
                    else:
                        cells.append(v.text if v is not None and v.text else "")
                if any(x.strip() for x in cells):
                    rows.append("\t".join(cells))
                if len(rows) >= 20_000:
                    break
            title = titles.get(_num(n), f"Sheet{_num(n)}")
            pages.append({"page": _num(n), "text": f"# {title}\n" + "\n".join(rows)})
        return pages


class _TextHTML(HTMLParser):
    BLOCK = {"p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header",
             "footer", "table", "ul", "ol", "pre", "blockquote", "title"}
    SKIP = {"script", "style", "noscript", "template", "svg", "nav"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        elif tag in self.BLOCK:
            self.out.append("\n")
        if tag in ("h1", "h2", "h3") and not self.skip:
            self.out.append("#" * int(tag[1]) + " ")

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        elif tag in self.BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def html_text(markup: str) -> str:
    p = _TextHTML()
    p.feed(markup)
    text = re.sub(r"[ \t\r\f\v]+", " ", "".join(p.out))
    return re.sub(r"\n\s*\n+", "\n\n", text).strip()


def parse_html(data: bytes) -> list[dict]:
    return [{"page": 0, "text": html_text(data.decode("utf-8", errors="replace"))}]


def parse_csv(data: bytes) -> list[dict]:
    text = data.decode("utf-8-sig", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows:
        return [{"page": 0, "text": ""}]
    header, lines = rows[0], []
    for r in rows[1:50_001]:
        # "column: value" keeps each row's meaning when it lands in a chunk on its own.
        lines.append("; ".join(f"{h}: {v}" for h, v in zip(header, r) if str(v).strip()))
    return [{"page": 0, "text": "\n".join(lines) if lines else ", ".join(header)}]


def parse_eml(data: bytes) -> list[dict]:
    msg = email.message_from_bytes(data, policy=email.policy.default)
    head = [f"{k}: {msg[k]}" for k in ("Subject", "From", "To", "Cc", "Date") if msg[k]]
    body = msg.get_body(preferencelist=("plain", "html"))
    text = ""
    if body is not None:
        content = body.get_content()
        text = html_text(content) if body.get_content_type() == "text/html" else content
    attachments = [a.get_filename() for a in msg.iter_attachments() if a.get_filename()]
    if attachments:
        head.append("Attachments: " + ", ".join(attachments))
    return [{"page": 0, "text": "\n".join(head) + "\n\n" + text.strip()}]


PARSERS = {"pdf": parse_pdf, "docx": parse_docx, "pptx": parse_pptx, "xlsx": parse_xlsx,
           "html": parse_html, "htm": parse_html, "csv": parse_csv, "eml": parse_eml}


def parse(req: Request) -> dict:
    name = req.headers.get("x-aiapp-filename", "")
    ext = re.sub(r"^.*\.", "", name.lower()) if "." in name else ""
    parser = PARSERS.get(ext)
    if parser is None:
        raise ParseError(f"unsupported file type: {name!r}")
    if req.headers.get("x-aiapp-pictures") == "1" and ext in ("docx", "pptx"):
        pictures: list = []
        pages = parser(req.body, pictures)
        return {"pages": pages, "pictures": [{"page": p["page"], "name": p["name"], "mime_type": p["mime_type"],
                                              "data": base64.b64encode(p["_raw"]).decode()} for p in pictures]}
    return {"pages": parser(req.body)}


# --- presidio ------------------------------------------------------------------

_analyzers: dict = {}
_analyzer_lock = threading.Lock()

PRESIDIO_HELP = ("Presidio is not installed in the server's Python: pip install presidio-analyzer "
                 "presidio-anonymizer, then python -m spacy download {model}")


def _analyzer(model: str, language: str):
    key = (model, language)
    with _analyzer_lock:
        if key not in _analyzers:
            from presidio_analyzer import AnalyzerEngine
            from presidio_analyzer.nlp_engine import NlpEngineProvider

            nlp = NlpEngineProvider(nlp_configuration={
                "nlp_engine_name": "spacy", "models": [{"lang_code": language, "model_name": model}]}).create_engine()
            _analyzers[key] = AnalyzerEngine(nlp_engine=nlp, supported_languages=[language])
        return _analyzers[key]


def presidio(req: Request) -> dict:
    """{"texts", "entities", "score", "language", "model"} -> {"texts" (redacted), "entities": {TYPE: count}}"""
    b = req.json() or {}
    model, language = b.get("model") or "en_core_web_sm", b.get("language") or "en"
    try:
        analyzer = _analyzer(model, language)
        from presidio_anonymizer import AnonymizerEngine
        from presidio_anonymizer.entities import OperatorConfig
    except (ImportError, OSError) as e:  # OSError: the spaCy model isn't downloaded
        return {"error": PRESIDIO_HELP.format(model=model) + f" ({type(e).__name__}: {e})"}
    anonymizer = AnonymizerEngine()
    entities, score = b.get("entities") or None, float(b.get("score") or 0.5)
    out, counts = [], {}
    for text in b.get("texts") or []:
        if not text or not text.strip():
            out.append(text)
            continue
        found = [r for r in analyzer.analyze(text=text, entities=entities, language=language) if r.score >= score]
        if not found:
            out.append(text)
            continue
        for r in found:
            counts[r.entity_type] = counts.get(r.entity_type, 0) + 1
        ops = {r.entity_type: OperatorConfig("replace", {"new_value": f"[{r.entity_type}]"}) for r in found}
        out.append(anonymizer.anonymize(text=text, analyzer_results=found, operators=ops).text)
    return {"texts": out, "entities": counts}


C2PA_HELP = "C2PA needs the c2pa-python package in the server's Python: pip install c2pa-python"


def _c2pa_format(content_type: str) -> str:
    ct = (content_type or "").split(";")[0].strip().lower()
    return {"audio/x-wav": "audio/wav", "audio/wave": "audio/wav"}.get(ct, ct)


def c2pa_sign(req: Request) -> dict:
    """{"data" (base64), "content_type", "chain" (PEM), "key" (PEM), "title", "generator", "app", "invocation_id"}
    -> {"data" (base64, with the manifest)}"""
    b = req.json() or {}
    try:
        import c2pa
        import json as _json
    except ImportError as e:
        return {"error": f"{C2PA_HELP} ({e})"}
    fmt = _c2pa_format(b.get("content_type", ""))
    manifest = {
        "claim_generator_info": [{"name": b.get("generator") or "AI App Server"}],
        "title": b.get("title") or "content",
        "assertions": [
            {"label": "c2pa.actions", "data": {"actions": [{
                "action": "c2pa.created",
                "digitalSourceType": "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
                "softwareAgent": {"name": b.get("generator") or "AI App Server"},
            }]}},
            {"label": "org.aiapp.origin", "data": {"app": b.get("app", ""), "invocation_id": b.get("invocation_id", "")}},
        ],
    }
    try:
        signer = c2pa.Signer.from_info(c2pa.C2paSignerInfo(c2pa.C2paSigningAlg.ES256, b["chain"].encode(), b["key"].encode(), None))
        builder = c2pa.Builder(_json.dumps(manifest))
        src, dst = io.BytesIO(base64.b64decode(b["data"])), io.BytesIO()
        builder.sign(signer, fmt, src, dst)
    except Exception as e:  # unsupported or damaged files, bad keys
        return {"error": f"C2PA: {type(e).__name__}: {e}"}
    return {"data": base64.b64encode(dst.getvalue()).decode()}


WATERMARK_HELP = "a watermark needs numpy and Pillow in the server's Python: pip install numpy pillow"


def wm_embed(req: Request) -> dict:
    """{"data" (base64), "content_type", "key" (hex)} -> {"data" (base64, watermarked), "score", "holds"} (ADR 0138).
    holds is false for a picture too smooth to keep the watermark through changes (charts, screenshots)."""
    b = req.json() or {}
    try:
        from aiapp import watermark
        import numpy  # noqa: F401
        import PIL  # noqa: F401
    except ImportError as e:
        return {"error": f"{WATERMARK_HELP} ({e})"}
    try:
        key = bytes.fromhex(b["key"])
        out = watermark.embed(base64.b64decode(b["data"]), b.get("content_type", ""), key)
        score = watermark.detect(out, key)
    except Exception as e:  # unsupported or damaged pictures
        return {"error": f"watermark: {type(e).__name__}: {e}"}
    return {"data": base64.b64encode(out).decode(), "score": round(score, 2), "holds": score >= watermark.HOLDS}


def wm_detect(req: Request) -> dict:
    """{"data" (base64), "key" (hex)} -> {"score", "found"}"""
    b = req.json() or {}
    try:
        from aiapp import watermark
        import numpy  # noqa: F401
        import PIL  # noqa: F401
    except ImportError as e:
        return {"error": f"{WATERMARK_HELP} ({e})"}
    try:
        score = watermark.detect(base64.b64decode(b["data"]), bytes.fromhex(b["key"]))
    except Exception as e:
        return {"error": f"watermark: {type(e).__name__}: {e}"}
    return {"score": round(score, 2), "found": score > watermark.FOUND}


def c2pa_read(req: Request) -> dict:
    """{"data" (base64), "content_type", "anchors" (PEM)} -> {"found", "state", "trusted", "codes", "title",
    "generator", "signer", "issuer", "ai_generated", "app", "invocation_id"}"""
    b = req.json() or {}
    try:
        import c2pa
        import json as _json
    except ImportError as e:
        return {"error": f"{C2PA_HELP} ({e})"}
    fmt = _c2pa_format(b.get("content_type", ""))
    try:
        ctx = None
        if b.get("anchors"):
            ctx = c2pa.Context.from_dict({"trust": {"trust_anchors": b["anchors"]}, "verify": {"verify_trust": True}})
        reader = c2pa.Reader(fmt, io.BytesIO(base64.b64decode(b["data"])), context=ctx) if ctx else c2pa.Reader(fmt, io.BytesIO(base64.b64decode(b["data"])))
        j = _json.loads(reader.json())
    except Exception as e:
        msg = str(e)
        if "ManifestNotFound" in type(e).__name__ or "not found" in msg.lower() or "JumbfNotFound" in msg:
            return {"found": False}
        return {"found": False, "error": f"C2PA: {type(e).__name__}: {msg}"}
    m = (j.get("manifests") or {}).get(j.get("active_manifest") or "", {})
    codes = [x.get("code", "") for x in j.get("validation_status") or []]
    sig = m.get("signature_info") or {}
    ai, origin = False, {}
    for a in m.get("assertions") or []:
        if a.get("label", "").startswith("c2pa.actions"):
            for act in (a.get("data") or {}).get("actions") or []:
                ai = ai or "trainedAlgorithmicMedia" in (act.get("digitalSourceType") or "")
        if a.get("label") == "org.aiapp.origin":
            origin = a.get("data") or {}
    gen = (m.get("claim_generator_info") or [{}])[0].get("name") or m.get("claim_generator", "")
    return {"found": True, "state": j.get("validation_state", ""), "trusted": j.get("validation_state") == "Trusted",
            "codes": codes, "title": m.get("title", ""), "generator": gen, "signer": sig.get("common_name", ""),
            "issuer": sig.get("issuer", ""), "ai_generated": ai, "app": origin.get("app", ""), "invocation_id": origin.get("invocation_id", "")}


Z3_HELP = "Policy proofs need the z3-solver package in the server's Python: pip install z3-solver"


def _z3_value(z3, v):
    if z3.is_true(v):
        return True
    if z3.is_false(v):
        return False
    if z3.is_int_value(v):
        return v.as_long()
    if z3.is_rational_value(v):
        n, d = v.numerator_as_long(), v.denominator_as_long()
        return n // d if n % d == 0 else n / d
    if z3.is_string_value(v):
        return v.as_string()
    return str(v)


def z3_check(req: Request) -> dict:
    """{"queries": [{"id", "smt"}], "timeout_ms"} -> {"version", "answers": [{"id", "result" (sat, unsat or
    unknown), "model" {name: value} (sat only), "reason"}]}. Each query is an SMT-LIB 2 script without
    (check-sat); the server writes them (ADR 0123)."""
    b = req.json() or {}
    try:
        import z3
    except ImportError as e:
        return {"error": f"{Z3_HELP} ({e})"}
    timeout = int(b.get("timeout_ms") or 9000)
    out = []
    for q in b.get("queries") or []:
        s = z3.Solver()
        s.set("timeout", timeout)
        try:
            s.from_string(q.get("smt", ""))
            r = s.check()
        except z3.Z3Exception as e:
            out.append({"id": q.get("id", ""), "result": "unknown", "reason": f"the script was refused: {e}"})
            continue
        a = {"id": q.get("id", ""), "result": str(r)}
        if r == z3.sat:
            m = s.model()
            a["model"] = {d.name(): _z3_value(z3, m[d]) for d in m.decls() if d.arity() == 0}
        elif r == z3.unknown:
            a["reason"] = s.reason_unknown()
        out.append(a)
    return {"version": z3.get_version_string(), "answers": out}
