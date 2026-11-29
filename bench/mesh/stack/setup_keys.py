"""Creates the demo's API keys (the same names and roles as apps/prime-health/deploy.sh)
in Redis and prints them as JSON."""
import json
import secrets

import redis

KEYS = {
    "member": ("customer-care", ["member"], "member:M-10234"), "member_M-10577": ("customer-care", ["member"], "member:M-10577"),
    "staff": ("customer-care", ["staff"]),
    "quality_staff": ("quality", ["staff"]), "claims_staff": ("claims", ["staff"]), "core_staff": ("prime-core", ["staff"]),
    "supply_staff": ("supply-chain", ["staff"]), "hospital_partner": ("supply-chain", ["partner"]),
    "ops_staff": ("coordinator", ["staff"]),
    "nurse_reviewer": ("prime-core", ["approver", "nurse-reviewer"]),
    "fulfillment_lead": ("prime-core", ["approver", "fulfillment-lead"]),
    "claims_supervisor": ("prime-core", ["approver", "claims-supervisor"]),
    "quality_lead": ("prime-core", ["approver", "quality-lead"]),
    "privacy_officer": ("prime-core", ["approver", "privacy-officer"]),
    "supply_director": ("prime-core", ["approver", "supply-chain-director"]),
    "operations_director": ("prime-core", ["approver", "operations-director"]),
    "admin": ("*", ["admin"]),
}
r = redis.Redis(host="redis")
out = {}
for name, (app, roles, *label) in KEYS.items():
    key = "bench_" + secrets.token_hex(16)
    r.hset("keys", key, json.dumps({"app": app, "name": label[0] if label else name, "roles": roles}))
    out[name] = key
print(json.dumps(out))
