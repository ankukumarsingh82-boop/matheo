#!/usr/bin/env bash
# One-time: wire GitHub Actions (ankukumarsingh82-boop/matheo) to Azure via OIDC.
# Requires: az CLI, logged in (az login), Contributor on the subscription/RG.
set -euo pipefail

RESOURCE_GROUP="${RESOURCE_GROUP:-mathema-prod-cin}"
GITHUB_ORG="${GITHUB_ORG:-ankukumarsingh82-boop}"
GITHUB_REPO="${GITHUB_REPO:-matheo}"
GITHUB_BRANCH="${GITHUB_BRANCH:-main}"
APP_DISPLAY_NAME="${APP_DISPLAY_NAME:-matheo-github-deploy}"

SUBSCRIPTION_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)
RG_ID=$(az group show -n "$RESOURCE_GROUP" --query id -o tsv)

echo "Subscription: $SUBSCRIPTION_ID"
echo "Resource group: $RESOURCE_GROUP"
echo "GitHub repo:    $GITHUB_ORG/$GITHUB_REPO (branch: $GITHUB_BRANCH)"
echo ""

APP_ID=$(az ad app create --display-name "$APP_DISPLAY_NAME" --query appId -o tsv)
az ad sp create --id "$APP_ID" >/dev/null

az role assignment create \
  --assignee "$APP_ID" \
  --role Contributor \
  --scope "$RG_ID" \
  --only-show-errors

KV_ID=$(az keyvault list -g "$RESOURCE_GROUP" --query "[0].id" -o tsv 2>/dev/null || true)
if [ -n "$KV_ID" ]; then
  az role assignment create \
    --assignee "$APP_ID" \
    --role "Key Vault Secrets User" \
    --scope "$KV_ID" \
    --only-show-errors
fi

CRED_NAME="github-${GITHUB_REPO}-${GITHUB_BRANCH}"
az ad app federated-credential create --id "$APP_ID" --parameters "{
  \"name\": \"$CRED_NAME\",
  \"issuer\": \"https://token.actions.githubusercontent.com\",
  \"subject\": \"repo:${GITHUB_ORG}/${GITHUB_REPO}:ref:refs/heads/${GITHUB_BRANCH}\",
  \"audiences\": [\"api://AzureADTokenExchange\"]
}" >/dev/null

SWA_TOKEN=""
if az staticwebapp show -n mathema-swa -g "$RESOURCE_GROUP" &>/dev/null; then
  SWA_TOKEN=$(az staticwebapp secrets list -n mathema-swa -g "$RESOURCE_GROUP" --query properties.apiKey -o tsv)
fi

cat <<EOF

=== Add these GitHub repository secrets ===
Repo: https://github.com/${GITHUB_ORG}/${GITHUB_REPO}/settings/secrets/actions

  AZURE_CLIENT_ID          = $APP_ID
  AZURE_TENANT_ID          = $TENANT_ID
  AZURE_SUBSCRIPTION_ID    = $SUBSCRIPTION_ID
  AZURE_STATIC_WEB_APPS_API_TOKEN = ${SWA_TOKEN:-<run: az staticwebapp secrets list -n mathema-swa -g $RESOURCE_GROUP --query properties.apiKey -o tsv>}

=== Then trigger first deploy ===
  GitHub → Actions → "Deploy to Azure" → Run workflow
  (check all three components for the first run)

EOF
