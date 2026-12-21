"""X12, the files practices and insurers exchange (version 005010), reduced to
what Nine Oaks uses: 837P claims out, 835 payments and refusals back, and
270/271 eligibility questions and answers.

Segments end with "~", elements are split by "*", parts of an element by ":".
Real files carry more segments than these; readers here skip what they don't use."""
import datetime

PRACTICE = {"name": "NINE OAKS FAMILY MEDICINE", "npi": "1720000027", "tax_id": "270000018", "street": "1 OAK STREET", "city": "SPRINGFIELD", "state": "IL", "zip": "62701"}
PAYERS = {"Lakeland PPO": "LKPPO", "Prairie Choice HMO": "PCHMO"}
CODES = {"visit": ("99214", "R00.2"), "monitor": ("93241", "R00.2"), "blood": ("80053", "R00.2")}  # procedure, diagnosis (palpitations)

# Claim adjustment reason codes (CARC): what each means, and who it falls to.
CARC = {
    "1": ("Deductible", "patient"), "2": ("Coinsurance", "patient"), "3": ("Copay", "patient"),
    "4": ("The procedure code doesn't fit the modifier", "coding"), "16": ("The claim lacks information", "information"),
    "18": ("A duplicate of a claim already processed", "duplicate"), "22": ("Another payer may pay first", "other-payer"),
    "27": ("Coverage had ended on the date of service", "coverage"), "29": ("The time limit for filing has passed", "late"),
    "31": ("Not identified as our insured", "coverage"), "45": ("The charge is above the agreed fee", "contract"),
    "50": ("Not medically necessary, in the payer's view", "necessity"), "96": ("A service the plan doesn't cover", "not-covered"),
    "97": ("Paid as part of another service", "coding"), "109": ("Not covered by this payer: send it to the right one", "coverage"),
    "197": ("Authorization was missing", "authorization"),
}
REMARKS = {"N290": "the rendering provider's NPI is missing", "M51": "a procedure code is missing or wrong", "N54": "the claim was sent to the wrong payer",
           "MA130": "the claim had to be returned unprocessed", "N30": "the patient isn't eligible for this service", "N211": "it can't be appealed"}


def _segments(text: str) -> list[list[str]]:
    return [s.strip().split("*") for s in text.replace("\n", "").split("~") if s.strip()]


def _when(d: str) -> str:
    return d.replace("-", "")


def _date(d: str) -> str:
    return f"{d[:4]}-{d[4:6]}-{d[6:8]}"


def _envelope(kind: str, version: str, body: list[str], control: int, receiver: str) -> str:
    now = datetime.datetime(2026, 1, 1) if control == 0 else datetime.datetime.now()
    head = [f"ISA*00*          *00*          *ZZ*{PRACTICE['npi']:<15}*ZZ*{receiver:<15}*{now:%y%m%d}*{now:%H%M}*^*00501*{control:09d}*0*P*:",
            f"GS*{kind}*{PRACTICE['npi']}*{receiver}*{now:%Y%m%d}*{now:%H%M}*{control}*X*{version}", f"ST*{ {'HC': '837', 'HP': '835', 'HS': '270', 'HB': '271'}[kind]}*0001*{version}"]
    tail = [f"SE*{len(body) + 2}*0001", f"GE*1*{control}", f"IEA*1*{control:09d}"]
    return "~\n".join(head + body + tail) + "~\n"


# --- 837P: a claim ---------------------------------------------------------------

def claim_837(c: dict, p: dict, *, control: int = 1, npi: bool = True) -> str:
    """One professional claim. c: the claim row; p: the patient (name, born, sex, member, street).
    The approval number goes where c["approval_place"] says: "reference" (REF*G1, the field for
    it) or "notes" (a free-text note, which some payers don't read)."""
    last, first = p["name"].split(" ", 1)[1], p["name"].split(" ", 1)[0]
    code, dx = CODES[c["service"]]
    body = [f"BHT*0019*00*{c['id']}*{_when(c['date'])}*1200*CH",
            f"NM1*41*2*{PRACTICE['name']}*****46*{PRACTICE['npi']}", f"NM1*40*2*{c['insurer'].upper()}*****46*{PAYERS[c['insurer']]}",
            "HL*1**20*1", f"NM1*85*2*{PRACTICE['name']}*****XX*{PRACTICE['npi']}", f"N3*{PRACTICE['street']}", f"N4*{PRACTICE['city']}*{PRACTICE['state']}*{PRACTICE['zip']}",
            f"REF*EI*{PRACTICE['tax_id']}", "HL*2*1*22*0", "SBR*P*18*******CI",
            f"NM1*IL*1*{last.upper()}*{first.upper()}****MI*{c['member']}", f"DMG*D8*{_when(p['born'])}*{'F' if p.get('sex') == 'Female' else 'M'}",
            f"NM1*PR*2*{c['insurer'].upper()}*****PI*{PAYERS[c['insurer']]}",
            f"CLM*{c['id']}*{c['amount']}***11:B:1*Y*A*Y*Y", f"HI*ABK:{dx.replace('.', '')}"]
    if c.get("approval") and c.get("approval_place") == "reference":
        body.append(f"REF*G1*{c['approval']}")
    elif c.get("approval"):
        body.append(f"NTE*ADD*PRIOR AUTH {c['approval']}")
    if npi:
        body.append(f"NM1*82*1*{c.get('doctor_last', 'OSEI').upper()}*{c.get('doctor_first', 'AMARA').upper()}****XX*1730000018")
    body += ["LX*1", f"SV1*HC:{code}*{c['amount']}*UN*1***1", f"DTP*472*D8*{_when(c['date'])}"]
    return _envelope("HC", "005010X222A1", body, control, PAYERS[c["insurer"]])


def read_837(text: str) -> dict:
    """What an insurer reads from a claim."""
    out, loop = {"approval": None, "note_approval": None, "npi": False}, ""
    for s in _segments(text):
        tag = s[0]
        if tag == "NM1":
            loop = s[1]
            if s[1] == "IL":
                out["name"], out["member"] = f"{s[4].title()} {s[3].title()}", s[9]
            if s[1] == "82":
                out["npi"] = len(s) > 9 and bool(s[9])
            if s[1] == "PR":
                out["payer"] = s[9]
        elif tag == "DMG" and loop == "IL":
            out["born"] = _date(s[2])
        elif tag == "CLM":
            out["claim"], out["amount"] = s[1], float(s[2])
        elif tag == "REF" and s[1] == "G1":
            out["approval"] = s[2]
        elif tag == "NTE" and "PRIOR AUTH" in s[2]:
            out["note_approval"] = s[2].split()[-1]
        elif tag == "SV1":
            out["code"] = s[1].split(":")[1]
        elif tag == "DTP" and s[1] == "472":
            out["date"] = _date(s[3])
    return out


# --- 835: payments and refusals --------------------------------------------------

def remit_835(payer: str, lines: list[dict], *, control: int = 1) -> str:
    """lines: {claim, charge, paid, patient (owed by the patient), adjust: [(group, reason, amount)], remarks, name, member, date}."""
    total = sum(l["paid"] for l in lines)
    body = [f"BPR*I*{total:.2f}*C*ACH*CCP*01*071000013*DA*0001*1{PAYERS[payer]}**01*071000039*DA*0002*{datetime.date.today():%Y%m%d}",
            f"TRN*1*{PAYERS[payer]}{control:06d}*1{PAYERS[payer]}", f"N1*PR*{payer.upper()}", f"N1*PE*{PRACTICE['name']}*XX*{PRACTICE['npi']}"]
    for n, l in enumerate(lines, 1):
        status = "4" if l["paid"] == 0 and not l.get("patient") else "1"  # 4: denied, 1: processed as primary
        last, first = l["name"].split(" ", 1)[1], l["name"].split(" ", 1)[0]
        body += [f"LX*{n}", f"CLP*{l['claim']}*{status}*{l['charge']:.2f}*{l['paid']:.2f}*{l.get('patient', 0):.2f}*12*{PAYERS[payer]}{control:04d}{n:03d}",
                 f"NM1*QC*1*{last.upper()}*{first.upper()}****MI*{l['member']}", f"DTM*232*{_when(l['date'])}"]
        by_group = {}
        for g, r, a in l.get("adjust", []):
            by_group.setdefault(g, []).append((r, a))
        for g, items in by_group.items():
            body.append("CAS*" + g + "".join(f"*{r}*{a:.2f}*" for r, a in items).rstrip("*"))
        for r in l.get("remarks", []):
            body.append(f"LQ*HE*{r}")
    return _envelope("HP", "005010X221A1", body, control, PRACTICE["npi"])


def read_835(text: str) -> list[dict]:
    """Each claim line: {claim, status, charge, paid, patient, adjust: [(group, reason, amount)], remarks, member, date}."""
    out = []
    for s in _segments(text):
        tag = s[0]
        if tag == "CLP":
            out.append({"claim": s[1], "status": s[2], "charge": float(s[3]), "paid": float(s[4]), "patient": float(s[5] or 0), "adjust": [], "remarks": []})
        elif not out:
            continue
        elif tag == "CAS":
            rest = s[2:]
            for i in range(0, len(rest) - 1, 3):
                if rest[i]:
                    out[-1]["adjust"].append((s[1], rest[i], float(rest[i + 1])))
        elif tag == "LQ":
            out[-1]["remarks"].append(s[2])
        elif tag == "NM1" and s[1] == "QC":
            out[-1]["member"] = s[9]
        elif tag == "DTM" and s[1] == "232":
            out[-1]["date"] = _date(s[2])
    return out


# --- 270/271: is this person covered? ---------------------------------------------

def ask_270(insurer: str, p: dict, date: str, *, control: int = 1) -> str:
    last, first = p["name"].split(" ", 1)[1], p["name"].split(" ", 1)[0]
    body = ["BHT*0022*13*" + f"E{control:06d}*{datetime.date.today():%Y%m%d}*1200", "HL*1**20*1", f"NM1*PR*2*{insurer.upper()}*****PI*{PAYERS[insurer]}",
            "HL*2*1*21*1", f"NM1*1P*2*{PRACTICE['name']}*****XX*{PRACTICE['npi']}", "HL*3*2*22*0",
            f"NM1*IL*1*{last.upper()}*{first.upper()}****MI*{p['member']}", f"DMG*D8*{_when(p['born'])}", f"DTP*291*D8*{_when(date)}", "EQ*30"]
    return _envelope("HS", "005010X279A1", body, control, PAYERS[insurer])


def read_270(text: str) -> dict:
    out = {}
    for s in _segments(text):
        if s[0] == "NM1" and s[1] == "IL":
            out["member"] = s[9]
        elif s[0] == "NM1" and s[1] == "PR":
            out["payer"] = s[9]
        elif s[0] == "DMG":
            out["born"] = _date(s[2])
        elif s[0] == "DTP" and s[1] == "291":
            out["date"] = _date(s[3])
    return out


def answer_271(insurer: str, asked: dict, r: dict, *, control: int = 1) -> str:
    """r: {active, since, until, copay} or {active: False}."""
    body = ["BHT*0022*11*" + f"E{control:06d}*{datetime.date.today():%Y%m%d}*1200", "HL*1**20*1", f"NM1*PR*2*{insurer.upper()}*****PI*{PAYERS[insurer]}",
            "HL*3*1*22*0", f"NM1*IL*1*MEMBER*****MI*{asked.get('member', '')}"]
    if r.get("active"):
        body += ["EB*1*IND*30", f"DTP*346*D8*{_when(r['since'])}"] + ([f"DTP*347*D8*{_when(r['until'])}"] if r.get("until") else []) + [f"EB*B*IND*98***27*{r['copay']}"]
    elif r.get("ended"):
        body += ["EB*6*IND*30", f"DTP*347*D8*{_when(r['ended'])}"]
    else:
        body += ["AAA*N**75*C"]  # subscriber not found
    return _envelope("HB", "005010X279A1", body, control, PRACTICE["npi"])


def read_271(text: str) -> dict:
    out = {"active": False}
    for s in _segments(text):
        if s[0] == "EB" and s[1] == "1":
            out["active"] = True
        elif s[0] == "EB" and s[1] == "6":
            out["active"] = False
        elif s[0] == "EB" and s[1] == "B":
            out["copay"] = int(float(s[7]))
        elif s[0] == "DTP" and s[1] == "346":
            out["since"] = _date(s[3])
        elif s[0] == "DTP" and s[1] == "347":
            out["ended"] = _date(s[3])
        elif s[0] == "AAA":
            out["not_found"] = True
    return out
