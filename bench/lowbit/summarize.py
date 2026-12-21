"""Prints the R1 results table from results/*.json, *.mem and sizes.txt.

    python summarize.py
"""
import json, pathlib, statistics

HERE = pathlib.Path(__file__).resolve().parent / "results"
FILES = {  # label -> file in the volume
    "qwen2.5-3b-Q8_0": "Qwen2.5-3B-Instruct-Q8_0.gguf", "qwen2.5-3b-Q4_K_M": "Qwen2.5-3B-Instruct-Q4_K_M.gguf",
    "qwen2.5-3b-Q3_K_M": "Qwen2.5-3B-Instruct-Q3_K_M.gguf", "qwen2.5-3b-IQ3_XS": "Qwen2.5-3B-Instruct-IQ3_XS.gguf",
    "qwen2.5-3b-IQ2_M": "Qwen2.5-3B-Instruct-IQ2_M.gguf", "qwen2.5-3b-Q2_K": "Qwen2.5-3B-Instruct-Q2_K.gguf",
    "bitnet-2b-tq2_0-llamacpp": "bitnet-b1.58-2B-4T-TQ2_0.gguf", "bitnet-2b-i2_s-bitnetcpp": "ggml-model-i2_s.gguf",
    "bitnet-2b-i2_s-bitnetcpp-template": "ggml-model-i2_s.gguf",
}
sizes = {}
for line in (HERE / "sizes.txt").read_text().split("\n"):
    if line.strip():
        n, path = line.split(" ", 1)
        sizes[path.rsplit("/", 1)[1]] = int(n)

print("| Model | File | Lookups | Reasoning | Extraction | Tokens/s out | Prompt tokens/s | Peak memory |")
print("|---|---|---|---|---|---|---|---|")
for label, fname in FILES.items():
    p = HERE / f"{label}.json"
    if not p.exists():
        continue
    r = json.loads(p.read_text())
    s = r["sets"]
    mem = (HERE / f"{label}.mem").read_text().strip() if (HERE / f"{label}.mem").exists() else "?"
    gen = statistics.median(x for x in r["gen_tps"] if x)
    pr = statistics.median(x for x in r["prompt_tps"] if x)
    cell = lambda k: f"{s[k][0]} of {s[k][1]}"
    print(f"| {label} | {sizes.get(fname, 0) / 2**30:.2f} GiB | {cell('lookups')} | {cell('reasoning')} | {cell('extraction')} "
          f"| {gen:.1f} | {pr:.1f} | {int(mem) / 1024:.2f} GiB |")
