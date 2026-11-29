#!/usr/bin/env bash
# Deploys the Prime Health showcase (nine apps) to the local server and
# creates the demo's API keys. Run it from anywhere; needs `aiapp serve`
# running, with the prime-chat model in its gateway.yaml (see README.md).
#
#   bash apps/prime-health/deploy.sh            # deploy and print the demo keys
#   bash apps/prime-health/deploy.sh --no-keys  # redeploy only
set -euo pipefail
cd "$(dirname "$0")"
for app in prime-core prior-auth fulfillment claims quality privacy supply-chain coordinator customer-care; do
  (cd "$app" && aiapp deploy >/dev/null) && echo "deployed $app"
done
[ "${1:-}" = "--no-keys" ] && exit 0

key() { aiapp key create "$1" --name "$2" "${@:3}" | grep -o 'aiapp_[A-Za-z0-9_-]*' | head -1; }
# Members are untrusted; staff are trusted (mesh.trusted_roles). Each member
# key is issued to one member (named member:ID): customer care takes the
# member from the key, never from the request. With sign-in (OIDC), the
# member_id claim does the same. "member" is Rosa Delgado's key. Approvers
# decide calls waiting on prime-core: each needs the approver role plus the
# skill's role.
cat > demo-keys.json <<JSON
{
  "member":            "$(key customer-care member:M-10234 --role member)",
  "member_M-10577":    "$(key customer-care member:M-10577 --role member)",
  "member_M-11002":    "$(key customer-care member:M-11002 --role member)",
  "staff":             "$(key customer-care staff --role staff)",
  "quality_staff":     "$(key quality staff --role staff)",
  "claims_staff":      "$(key claims staff --role staff)",
  "core_staff":        "$(key prime-core staff --role staff)",
  "supply_staff":      "$(key supply-chain staff --role staff)",
  "hospital_partner":  "$(key supply-chain lakeshore-purchasing --role partner)",
  "ops_staff":         "$(key coordinator staff --role staff)",
  "nurse_reviewer":    "$(key prime-core nurse --role approver --role nurse-reviewer)",
  "fulfillment_lead":  "$(key prime-core fulfillment-lead --role approver --role fulfillment-lead)",
  "claims_supervisor": "$(key prime-core claims-supervisor --role approver --role claims-supervisor)",
  "quality_lead":      "$(key prime-core quality-lead --role approver --role quality-lead)",
  "privacy_officer":   "$(key prime-core privacy-officer --role approver --role privacy-officer)",
  "supply_director":   "$(key prime-core supply-director --role approver --role supply-chain-director)",
  "operations_director": "$(key prime-core operations-director --role approver --role operations-director)"
}
JSON
chmod 600 demo-keys.json
echo
echo "Demo keys are in $(pwd)/demo-keys.json (keep it private; it isn't committed)."
echo "Open http://127.0.0.1:8080/apps/customer-care/ and paste the file into the page's Keys box."
