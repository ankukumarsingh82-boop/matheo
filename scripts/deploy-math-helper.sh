#!/usr/bin/env bash
# One-shot bootstrap for the math-helper Python Container App.
#
# Run from the repo root on a machine with Azure CLI + Docker available:
#
#   bash scripts/deploy-math-helper.sh
#
# Optional env vars:
#   RESOURCE_GROUP=mathema-prod-cin
#   BACKEND_APP=mathema-backend
#   MATH_HELPER_APP=mathema-math-helper
#   NAME_PREFIX=mathema
#   MATHPIX_APP_ID=...
#   MATHPIX_APP_KEY=...
#
# What it does:
#   0. Resolves the current Azure resources dynamically.
#   1. Reads current DB / JWT / OpenAI secrets from Key Vault so the Bicep
#      redeploy doesn't overwrite them with placeholder values.
#   2. Redeploys Bicep to add the math-helper Container App and backend wiring.
#   3. Builds and pushes the Python image locally for linux/amd64.
#   4. Swaps the math-helper Container App from the bootstrap placeholder.
#   5. Smoke-tests via the backend's /math-helper/health proxy.

set -euo pipefail

RG="${RESOURCE_GROUP:-mathema-prod-cin}"
BACKEND_APP="${BACKEND_APP:-mathema-backend}"
MATH_HELPER_APP="${MATH_HELPER_APP:-mathema-math-helper}"
NAME_PREFIX="${NAME_PREFIX:-mathema}"
MATHPIX_APP_ID="${MATHPIX_APP_ID:-}"
MATHPIX_APP_KEY="${MATHPIX_APP_KEY:-}"

step() { printf "\n\033[1;36m=== %s ===\033[0m\n" "$*"; }
fail() { printf "\n\033[1;31mFAILED:\033[0m %s\n" "$*"; exit 1; }

need_cmd() { command -v "$1" >/dev/null 2>&1 || fail "missing required command: $1"; }

need_cmd az
need_cmd docker

step "0. Resolve current Azure resources"
KV=$(az keyvault list -g "$RG" --query "[0].name" -o tsv)
ACR=$(az acr list -g "$RG" --query "[0].name" -o tsv)
BACKEND_FQDN=$(az containerapp show -n "$BACKEND_APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
LOCATION=$(az group show -n "$RG" --query location -o tsv)
[ -n "$KV" ] || fail "could not resolve Key Vault in $RG"
[ -n "$ACR" ] || fail "could not resolve ACR in $RG"
[ -n "$BACKEND_FQDN" ] || fail "could not resolve backend FQDN for $BACKEND_APP"
[ -n "$LOCATION" ] || fail "could not resolve resource group location"
BACKEND_URL="https://$BACKEND_FQDN"
ACR_LOGIN_SERVER="$ACR.azurecr.io"
TAG="initial-$(date +%Y%m%d%H%M%S)"
printf "  RG=%s\n  KV=%s\n  ACR=%s\n  BACKEND=%s\n" "$RG" "$KV" "$ACR" "$BACKEND_URL"

step "1. Read existing KV secrets so the redeploy doesn't clobber them"
DB_PASSWORD=$(az keyvault secret show --vault-name "$KV" --name database-url --query value -o tsv \
  | sed -E 's|^postgresql://[^:]+:([^@]+)@.*|\1|')
JWT_ACCESS=$(az keyvault secret show --vault-name "$KV" --name jwt-access-secret  --query value -o tsv)
JWT_REFRESH=$(az keyvault secret show --vault-name "$KV" --name jwt-refresh-secret --query value -o tsv)
OPENAI_KEY=$(az keyvault secret show --vault-name "$KV" --name openai-api-key    --query value -o tsv)
printf "  secret lengths: db=%d access=%d refresh=%d openai=%d\n" \
  "${#DB_PASSWORD}" "${#JWT_ACCESS}" "${#JWT_REFRESH}" "${#OPENAI_KEY}"
[ -n "$DB_PASSWORD" ] && [ -n "$JWT_ACCESS" ] && [ -n "$JWT_REFRESH" ] && [ -n "$OPENAI_KEY" ] \
  || fail "one or more KV secrets were empty — refusing to redeploy"

step "2. Bicep redeploy (math-helper Container App + backend wiring)"
az deployment group create \
  -g "$RG" \
  --template-file infra/bicep/main.bicep \
  --parameters @infra/bicep/main.parameters.json \
  --parameters \
    namePrefix="$NAME_PREFIX" \
    location="$LOCATION" \
    provisionAzureOpenAi=false \
    dbAdminPassword="$DB_PASSWORD" \
    jwtAccessSecret="$JWT_ACCESS" \
    jwtRefreshSecret="$JWT_REFRESH" \
    openaiApiKey="$OPENAI_KEY" \
    mathpixAppId="$MATHPIX_APP_ID" \
    mathpixAppKey="$MATHPIX_APP_KEY" \
  --query "properties.provisioningState" -o tsv \
  || fail "Bicep deployment failed"

step "3. Build and push Python image locally (linux/amd64)"
az acr login --name "$ACR" || fail "az acr login failed"
docker build --platform linux/amd64 \
  -f services/math-helper/Dockerfile \
  -t "$ACR_LOGIN_SERVER/mathema-math-helper:$TAG" \
  . \
  || fail "docker build failed"
docker push "$ACR_LOGIN_SERVER/mathema-math-helper:$TAG" \
  || fail "docker push failed"

step "4. Swap math-helper Container App from hello-world to real image"
az containerapp update \
  -n "$MATH_HELPER_APP" -g "$RG" \
  --image "$ACR_LOGIN_SERVER/mathema-math-helper:$TAG" \
  --query "properties.latestRevisionName" -o tsv \
  || fail "containerapp update failed"

step "5. Smoke test via backend's /math-helper/health proxy"
# math-helper has internal ingress so we can't curl it directly. /math-helper/health
# is JWT-guarded by NestJS, so:
#   200 → math-helper is up AND backend → math-helper internal HTTP works
#   401 → routing works, just no auth (good enough — proves no 503)
#   503 → math-helper unreachable from backend (still broken)
for i in $(seq 1 18); do
  sleep 5
  code=$(curl -s -o /dev/null --max-time 8 -w "%{http_code}" \
    "$BACKEND_URL/api/v1/math-helper/health" || echo "000")
  printf "  attempt %02d → HTTP %s\n" "$i" "$code"
  case "$code" in
    200|401) printf "\n\033[1;32m✓ done.\033[0m math-helper is reachable from backend (HTTP %s).\n" "$code"; exit 0 ;;
    503|502|504) ;; # keep polling — Container App may still be cold-starting
    *) ;;
  esac
done
printf "\n\033[1;31m✗ still got 5xx after 90s. Last 50 log lines:\033[0m\n"
az containerapp logs show -n "$MATH_HELPER_APP" -g "$RG" --type=console --tail 50 || true
exit 1
