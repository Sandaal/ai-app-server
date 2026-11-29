#!/usr/bin/env bash
# Creates Prime Health's demo API keys on your Azure deployment, the same keys
# deploy.sh creates locally, and writes them to demo-keys.json (keep it private).
# The server's admin commands run inside the container (az containerapp exec).
#
#   bash azure/keys.sh      # after azd up, from apps/prime-health
set -euo pipefail
cd "$(dirname "$0")/.."
RG=$(azd env get-value AZURE_RESOURCE_GROUP)
APP=$(azd env get-value SERVER_NAME)
key() {
  az containerapp exec -g "$RG" -n "$APP" --command "aiapp key create $*" 2>/dev/null \
    | grep -o 'aiapp_[A-Za-z0-9_-]*' | head -1
}
umask 077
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
if grep -q '""' demo-keys.json; then echo "some keys weren't created; check: az containerapp exec -g $RG -n $APP --command 'aiapp health'"; exit 1; fi
echo "Demo keys are in $(pwd)/demo-keys.json. Open $(azd env get-value DEMO_PAGE) and paste the file into the page's Keys box."
