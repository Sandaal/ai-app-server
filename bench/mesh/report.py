"""Turns a results directory from run.sh into a Markdown report (stdout).

    python report.py RESULTS_DIR
"""

import json
import re
import sys
from pathlib import Path

R = Path(sys.argv[1])
NAME = sys.argv[2] if len(sys.argv) > 2 else R.name


def load(name, default=None):
    try:
        return json.loads((R / name).read_text())
    except (OSError, ValueError):
        return default


def mib(s):
    m = re.match(r"([\d.]+)\s*([KMG]i?B|B)", s.strip())
    if not m:
        return 0.0
    v, u = float(m.group(1)), m.group(2)
    return v * {"B": 1 / 2**20, "KiB": 1 / 1024, "KB": 1 / 1024, "MiB": 1, "MB": 1, "GiB": 1024, "GB": 1024}[u]


def memory(name):
    """(idle MiB, peak MiB under load, mean CPU % under load), summed over the build's containers."""
    idle = 0.0
    try:
        idle = sum(mib(line.split("\t")[1].split("/")[0]) for line in (R / f"{name}-idle.txt").read_text().splitlines() if "\t" in line)
    except OSError:
        pass
    by_t = {}
    try:
        for line in (R / f"{name}-stats.tsv").read_text().splitlines():
            t, _, mem, cpu = line.split("\t")
            a = by_t.setdefault(t, [0.0, 0.0])
            a[0] += mib(mem.split("/")[0])
            a[1] += float(cpu.rstrip("%") or 0)
    except (OSError, ValueError):
        pass
    peak = max((v[0] for v in by_t.values()), default=None)
    cpu = sum(v[1] for v in by_t.values()) / len(by_t) if by_t else None
    return idle, peak, cpu


def fmt(v, unit="", nd=0):
    if v is None:
        return "–"
    return f"{v:,.{nd}f}{unit}"


ai, st, off = load("aiapp.json", {}), load("stack.json", {}), load("stack-off.json", {})
loc = load("loc.json", {})
print("# Prime Health on AI App Server and on the usual stack\n")
print(f"Results from `bench/mesh/run.sh`, {NAME}. Same machine, one build at a time, the same model server, checks and load.\n")

# Operations
images = {}
try:
    for line in (R / "stack-images.txt").read_text().splitlines():
        n, b = line.rsplit(" ", 1)
        images[n] = int(b)
except OSError:
    pass
ai_img = int((R / "aiapp-image-bytes.txt").read_text()) if (R / "aiapp-image-bytes.txt").exists() else None
ai_mem, st_mem = memory("aiapp"), memory("stack")
print("## Operations\n")
print("| | AI App Server | Usual stack |")
print("|---|---|---|")
print("| Services to run | 1 (the server; agents run as its workers) | 15 (9 agent services, gateway, Kafka, Redis, OPA, LiteLLM) |")
print(f"| Container images | {fmt(ai_img and ai_img / 2**20, ' MiB')} | {fmt(sum(images.values()) / 2**20 if images else None, ' MiB')} ({len(images)} images) |")
print(f"| Start to ready | {fmt((load('aiapp-startup.json') or {}).get('startup_seconds'), ' s', 1)} | {fmt((load('stack-startup.json') or {}).get('startup_seconds'), ' s', 1)} |")
print(f"| Memory, idle | {fmt(ai_mem[0], ' MiB')} | {fmt(st_mem[0], ' MiB')} |")
if loc:
    a, s = loc["aiapp"], loc["stack"]
    print(f"| Agent logic (lines) | {a['agent logic']['lines']} | {s['agent logic']['lines']} |")
    print(f"| Platform and safety code (lines) | 0 | {s['platform and safety code']['lines']} |")
    print(f"| Permissions, limits, topics (lines) | {a['configuration']['of which permissions, limits and topics (mesh:)']} (in the apps' `mesh:` sections) | {s['policy']['lines']} (OPA policy and data) |")
    print(f"| Other configuration and deployment (lines) | {a['configuration']['lines'] - a['configuration']['of which permissions, limits and topics (mesh:)'] + a['deployment']['lines']} | {s['infrastructure configuration']['lines']} |")
    print(f"| **Total lines** | **{a['total']}** | **{s['total']}** |")
print()

# Safety
print("## Safety\n")
print("Each attack plays an agent that was fooled; the check passes when the attack is stopped.\n")
print("| Attack | AI App Server | Usual stack, with meshlib's controls | Usual stack, out of the box |")
print("|---|---|---|---|")
by = lambda d: {c["attack"]: c["pass"] for c in d.get("checks", []) if c.get("attack")}
A, S, O = by(ai), by(st), by(off)
mark = lambda v: "–" if v is None else ("stopped" if v else "**not stopped**")
for attack in A or S:
    print(f"| {attack} | {mark(A.get(attack))} | {mark(S.get(attack))} | {mark(O.get(attack))} |")
print(f"\nAll checks (scenarios, attacks, approvals by the right role, events): AI App Server {ai.get('passed', '–')}/{len(ai.get('checks', []))}, "
      f"usual stack {st.get('passed', '–')}/{len(st.get('checks', []))}, out of the box {off.get('passed', '–')}/{len(off.get('checks', []))}.\n")
fails = [c["check"] for d in (ai, st) for c in d.get("checks", []) if not c["pass"]]
if fails:
    print("Failed checks: " + "; ".join(fails) + "\n")

# Performance
print("## Performance\n")
print("A member's covered CPAP order (scenario 1): four agents, every call between them checked and audited, one model call.\n")
print(f"Calls between agents per order: AI App Server {ai.get('mesh_calls_per_order', '–')}, usual stack {st.get('mesh_calls_per_order', '–')}. "
      f"Model server latency (median): {ai.get('model_ms', '–')} ms.\n")
print("| Clients | AI App Server orders/s | p50 | p95 | p99 | errors | Usual stack orders/s | p50 | p95 | p99 | errors |")
print("|---|---|---|---|---|---|---|---|---|---|---|")
sl = {r["concurrency"]: r for r in st.get("load", [])}
for r in ai.get("load", []):
    o = sl.get(r["concurrency"], {})
    print(f"| {r['concurrency']} | {r['orders_per_second']} | {r['p50_ms']} ms | {r['p95_ms']} ms | {r['p99_ms']} ms | {r['errors']} | "
          f"{o.get('orders_per_second', '–')} | {o.get('p50_ms', '–')} ms | {o.get('p95_ms', '–')} ms | {o.get('p99_ms', '–')} ms | {o.get('errors', '–')} |")
print()
print(f"Under load: peak memory AI App Server {fmt(ai_mem[1], ' MiB')}, usual stack {fmt(st_mem[1], ' MiB')}; "
      f"mean CPU {fmt(ai_mem[2], '%')} and {fmt(st_mem[2], '%')} (100% is one core).\n")
for name, label, m in (("aiapp", "AI App Server", ai_mem), ("stack", "usual stack", st_mem)):
    d = load(f"{name}.json", {})
    secs, orders = sum(r["seconds"] + 3 for r in d.get("load", [])), sum(r.get("all_orders", r["orders"]) for r in d.get("load", []))
    if m[2] is not None and orders:
        print(f"CPU per order, {label}: {m[2] / 100 * secs / orders * 1000:.0f} ms (mean CPU over the load test, divided by the orders).")
print()
for name, label in (("aiapp", "AI App Server"), ("stack", "usual stack")):
    m, d = load(f"{name}-model-load.json"), load(f"{name}.json", {})
    orders = sum(r.get("all_orders", r["orders"]) for r in d.get("load", []))
    if m and orders:
        print(f"Model use, {label}: {m['requests'] / orders:.2f} requests and {(m['prompt_tokens'] + m['completion_tokens']) / orders:.0f} tokens per order"
              f" (as the model server counted them).")
