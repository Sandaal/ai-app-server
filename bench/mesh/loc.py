"""Counts what each build of Prime Health takes to write: lines of code and
configuration, without blank lines, comments or docstrings, by kind.

    python loc.py APPS_DIR STACK_DIR   # prints JSON
"""

import ast
import json
import sys
from pathlib import Path


def code_lines(path: Path) -> int:
    text = path.read_text(encoding="utf-8")
    skip = set()
    if path.suffix == ".py":
        for node in ast.walk(ast.parse(text)):
            body = getattr(node, "body", None)
            if isinstance(body, list) and body and isinstance(body[0], ast.Expr) and isinstance(getattr(body[0], "value", None), ast.Constant) \
                    and isinstance(body[0].value.value, str):
                skip.update(range(body[0].lineno, body[0].end_lineno + 1))
    n = 0
    for i, line in enumerate(text.splitlines(), 1):
        s = line.strip()
        if s and i not in skip and not s.startswith("#") and not (path.suffix == ".rego" and s.startswith("#")):
            n += 1
    return n


def mesh_lines(path: Path) -> int:
    """Lines of an ai-app.yaml's mesh: section (permissions, limits, topics)."""
    n, inside = 0, False
    for line in path.read_text(encoding="utf-8").splitlines():
        if line and not line[0].isspace():
            inside = line.startswith("mesh:")
        s = line.split("#", 1)[0].strip()
        if inside and s:
            n += 1
    return n


def tally(root: Path, rules) -> dict:
    out = {}
    for kind, patterns in rules.items():
        files = sorted({p for pat in patterns for p in root.glob(pat) if p.is_file()})
        out[kind] = {"lines": sum(code_lines(p) for p in files), "files": [str(p.relative_to(root)) for p in files]}
    return out


apps, stack = Path(sys.argv[1]), Path(sys.argv[2])
agents = ["prime-core", "customer-care", "fulfillment", "prior-auth", "claims", "quality", "supply-chain", "privacy", "coordinator"]
ours = tally(apps, {
    "agent logic": [f"{a}/{f}" for a in agents for f in ("tools.py", "handlers.py")],
    "configuration": [f"{a}/ai-app.yaml" for a in agents],
    "deployment": ["deploy.sh"],
})
ours["configuration"]["of which permissions, limits and topics (mesh:)"] = sum(mesh_lines(apps / a / "ai-app.yaml") for a in agents)
theirs = tally(stack, {
    "agent logic": ["agents/*.py"],
    "platform and safety code": ["meshlib/*.py", "setup_keys.py"],
    "policy": ["policy/*.rego", "policy/*.json"],
    "infrastructure configuration": ["docker-compose.yml", "Dockerfile", "gateway.conf", "litellm.yaml", "requirements.txt"],
})
for side in (ours, theirs):
    side["total"] = sum(v["lines"] for v in side.values() if isinstance(v, dict))
print(json.dumps({"aiapp": ours, "stack": theirs}, indent=1))
