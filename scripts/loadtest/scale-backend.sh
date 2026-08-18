#!/usr/bin/env bash
# Scale mathema-backend min replicas and wait until at least that many are listed.
# Day-to-day: 1. 10–15 min before a same-minute Sign-in spike: 5. After class: 1.
#
#   bash scripts/loadtest/scale-backend.sh 5
#   bash scripts/loadtest/scale-backend.sh 1
set -euo pipefail

if [[ "${1:-}" == "" ]]; then
  echo "usage: $0 <minReplicas>   # 5 before a Sign-in spike, 1 after" >&2
  exit 1
fi

MIN="$1"
RG="${RESOURCE_GROUP:-matheo-prod}"
APP="${BACKEND_APP:-mathema-backend}"
MAX="${MAX_REPLICAS:-5}"

echo "Setting $APP minReplicas=$MIN maxReplicas=$MAX (rg=$RG)"
az containerapp update \
  -n "$APP" \
  -g "$RG" \
  --min-replicas "$MIN" \
  --max-replicas "$MAX" \
  --output none

echo "Waiting for at least $MIN replica(s)..."
for i in $(seq 1 36); do
  COUNT=$(az containerapp replica list -n "$APP" -g "$RG" --query "length(@)" -o tsv 2>/dev/null || echo 0)
  echo "  replicas=${COUNT} (want >= ${MIN}) attempt ${i}/36"
  if [[ "${COUNT}" =~ ^[0-9]+$ ]] && [[ "${COUNT}" -ge "${MIN}" ]]; then
    echo "Ready: ${COUNT} replica(s)"
    exit 0
  fi
  sleep 10
done

echo "Timed out waiting for ${MIN} replica(s)" >&2
exit 1
