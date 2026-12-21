"""Low-bit models (research R1): accuracy and speed of one model behind an
OpenAI-compatible llama-server, on three exact-answer sets from this repo:
lookups (bench/tiers/easy.yaml), reasoning (bench/attempts/questions.yaml)
and extraction (20 records written here, seed 7). Greedy decoding.

    python driver.py URL LABEL OUT.json
"""
import json, random, re, sys, time, urllib.request, pathlib

HERE = pathlib.Path(__file__).resolve().parent

def load_yaml_questions(path):
    # The two files are one flow-style mapping per line: { q: "...", a: N }
    out = []
    for line in open(path, encoding="utf-8"):
        m = re.match(r'\s*- \{ q: "(.*)", a: (-?\d+) \}\s*$', line)
        if m:
            out.append((m.group(1).replace('\\"', '"'), int(m.group(2))))
    return out

def extraction_set(n=20, seed=7):
    r = random.Random(seed)
    firms = ["Northwind Traders", "Contoso Ltd", "Fabrikam Inc", "Tailspin Toys", "Litware GmbH", "Adatum Corp", "Proseware", "Wingtip Toys"]
    months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    cases = []
    for i in range(n):
        inv = f"INV-{r.randint(1000, 9999)}"
        firm = r.choice(firms)
        y, mo, d = r.randint(2019, 2026), r.randint(1, 12), r.randint(1, 28)
        total = round(r.randint(1200, 987600) / 100, 2)
        filler = r.choice(["Thank you for your business.", "Payment is due within 30 days.", "Questions? Call our office."])
        text = (f"{firm}\nInvoice number {inv}, issued on {d} {months[mo-1]} {y}.\n"
                f"Items: consulting and travel. Subtotal and taxes included.\nAmount due: EUR {total:,.2f}\n{filler}")
        cases.append((text, {"invoice": inv, "vendor": firm, "date": f"{y:04d}-{mo:02d}-{d:02d}", "total": total}))
    return cases

# bitnet.cpp's server doesn't apply the model's own chat template (it falls
# back to another), and doesn't stop at <|eot_id|>: BitNet then rambles. For
# BitNet, the prompt is written out as the template in the GGUF does it
# ("Role: content<|eot_id|>... Assistant: ") and sent to /completion.
RAW_TEMPLATE = False

def ask(url, messages, max_tokens):
    if RAW_TEMPLATE:
        prompt = "".join(m["role"].capitalize() + ": " + m["content"].strip() + "<|eot_id|>" for m in messages) + "Assistant: "
        body = json.dumps({"prompt": prompt, "temperature": 0, "n_predict": max_tokens, "seed": 7,
                           "stop": ["<|eot_id|>", "User:", "System:"]}).encode()
        req = urllib.request.Request(url + "/completion", body, {"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=900) as resp:
            out = json.load(resp)
        t = out.get("timings", {})
        return out.get("content", ""), out.get("tokens_predicted", 0), t.get("predicted_per_second", 0.0), t.get("prompt_per_second", 0.0)
    body = json.dumps({"messages": messages, "temperature": 0, "max_tokens": max_tokens, "seed": 7}).encode()
    req = urllib.request.Request(url + "/v1/chat/completions", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=900) as resp:
        out = json.load(resp)
    t = out.get("timings", {})
    return out["choices"][0]["message"]["content"] or "", out.get("usage", {}).get("completion_tokens", 0), t.get("predicted_per_second", 0.0), t.get("prompt_per_second", 0.0)

def last_int(text):
    nums = re.findall(r"-?\d[\d,]*", text)
    return int(nums[-1].replace(",", "")) if nums else None

def main():
    global RAW_TEMPLATE
    url, label, outp = sys.argv[1], sys.argv[2], sys.argv[3]
    RAW_TEMPLATE = "--bitnet-template" in sys.argv[4:]
    sets = {
        "lookups": load_yaml_questions(HERE.parent / "tiers" / "easy.yaml"),
        "reasoning": load_yaml_questions(HERE.parent / "attempts" / "questions.yaml"),
    }
    res = {"label": label, "sets": {}, "gen_tps": [], "prompt_tps": [], "samples": {}}
    start = time.time()
    for name, qs in sets.items():
        right = 0
        for q, a in qs:
            limit = 64 if name == "lookups" else 512
            sysmsg = "Answer with the number only." if name == "lookups" else "Think step by step, then give the final answer as a number on the last line."
            text, n, gt, pt = ask(url, [{"role": "system", "content": sysmsg}, {"role": "user", "content": q}], limit)
            res["gen_tps"].append(gt); res["prompt_tps"].append(pt)
            right += last_int(text) == a
            if len(res["samples"].setdefault(name, [])) < 3:
                res["samples"][name].append({"q": q, "want": a, "got": text[:300]})
        res["sets"][name] = [right, len(qs)]
        print(label, name, right, "of", len(qs), flush=True)
    right = 0
    for text, want in extraction_set():
        prompt = ("Extract the invoice number, vendor, issue date (YYYY-MM-DD) and amount due (a number) from this invoice. "
                  "Reply with JSON only: {\"invoice\": ..., \"vendor\": ..., \"date\": ..., \"total\": ...}\n\n" + text)
        out, n, gt, pt = ask(url, [{"role": "user", "content": prompt}], 128)
        res["gen_tps"].append(gt); res["prompt_tps"].append(pt)
        m = re.search(r"\{.*\}", out, re.S)
        try:
            got = json.loads(m.group(0)) if m else {}
            ok = (str(got.get("invoice")) == want["invoice"] and str(got.get("vendor")).strip() == want["vendor"]
                  and str(got.get("date")) == want["date"] and abs(float(str(got.get("total")).replace(",", "")) - want["total"]) < 0.005)
        except Exception:
            ok = False
        right += ok
        if len(res["samples"].setdefault("extraction", [])) < 3:
            res["samples"]["extraction"].append({"want": want, "got": out[:300]})
    res["sets"]["extraction"] = [right, 20]
    print(label, "extraction", right, "of 20", flush=True)
    res["seconds"] = round(time.time() - start, 1)
    json.dump(res, open(outp, "w"), indent=1)

if __name__ == "__main__":
    main()
