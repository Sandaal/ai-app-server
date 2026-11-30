#!/usr/bin/env bash
# Creates Prime Health's demo API keys on your Azure deployment, the same keys
# deploy.sh creates locally, and writes them to demo-keys.json (keep it private).
# The server's admin commands run inside the container (az containerapp exec).
#
#   bash azure/keys.sh      # after azd up, from apps/prime-health; run it again to fill in any it missed
set -euo pipefail
cd "$(dirname "$0")/.."
RG=$(azd env get-value AZURE_RESOURCE_GROUP)
APP=$(azd env get-value SERVER_NAME)

# name in demo-keys.json, app, key name, roles
KEYS="member customer-care member:M-10234 --role member
member_M-10577 customer-care member:M-10577 --role member
member_M-11002 customer-care member:M-11002 --role member
staff customer-care staff --role staff
quality_staff quality staff --role staff
claims_staff claims staff --role staff
core_staff prime-core staff --role staff
supply_staff supply-chain staff --role staff
hospital_partner supply-chain lakeshore-purchasing --role partner
ops_staff coordinator staff --role staff
nurse_reviewer prime-core nurse --role approver --role nurse-reviewer
fulfillment_lead prime-core fulfillment-lead --role approver --role fulfillment-lead
claims_supervisor prime-core claims-supervisor --role approver --role claims-supervisor
quality_lead prime-core quality-lead --role approver --role quality-lead
privacy_officer prime-core privacy-officer --role approver --role privacy-officer
supply_director prime-core supply-director --role approver --role supply-chain-director
operations_director prime-core operations-director --role approver --role operations-director"

# az containerapp exec sometimes loses a command's output, so each key is
# retried, and a second run only creates the keys that are still missing. A key
# whose output was lost may exist on the server, unused: `aiapp key list APP`
# and `aiapp key revoke APP ID` tidy up.
key() {
  local k=""
  for attempt in 1 2 3 4 5; do
    k=$(az containerapp exec -g "$RG" -n "$APP" --command "aiapp key create $1 --name $2 ${*:3}" 2>/dev/null \
      | grep -o 'aiapp_[A-Za-z0-9_-]*' | head -1 || true)
    [ -n "$k" ] && break
    sleep 3
  done
  echo "$k"
}

umask 077
touch demo-keys.json
out="{" missing=0 sep=""
while read -r name app rest; do
  k=$(grep -o "\"$name\": *\"aiapp_[A-Za-z0-9_-]*\"" demo-keys.json | grep -o 'aiapp_[A-Za-z0-9_-]*' || true)
  [ -n "$k" ] || k=$(key "$app" $rest)
  [ -n "$k" ] || missing=$((missing + 1))
  out="$out$sep
  \"$name\": \"$k\""
  sep=","
done <<< "$KEYS"
printf '%s\n}\n' "$out" > demo-keys.json
if [ "$missing" -gt 0 ]; then
  echo "$missing keys weren't created (az containerapp exec lost the output); run azure/keys.sh again to fill them in."
  exit 1
fi
echo "Demo keys are in $(pwd)/demo-keys.json. Open $(azd env get-value DEMO_PAGE) and paste the file into the page's Keys box."
