# Matheo — GitHub Actions → Azure CI/CD

Pushes to **`main`** deploy changed parts to **`matheo-prod`** (Central India).

| Component | Azure target | Triggers on changes to |
|-----------|--------------|-------------------------|
| Backend | `mathema-backend` Container App | `server/**`, root `package*.json` |
| Frontend | `mathema-swa` Static Web App | `app/**`, root `package*.json` |
| Math-helper | `mathema-math-helper` Container App | `services/math-helper/**` |

Workflow file: **`.github/workflows/azure-deploy.yml`**

## One-time setup (you)

### 1. Create Azure ↔ GitHub OIDC trust

From the repo root (Azure CLI logged in):

```bash
chmod +x infra/scripts/setup-github-oidc.sh
./infra/scripts/setup-github-oidc.sh
```

### 2. Add GitHub secrets

[Repository secrets](https://github.com/howzadoing-1927/matheomycopy/settings/secrets/actions):

| Secret | Value |
|--------|--------|
| `AZURE_CLIENT_ID` | From script output |
| `AZURE_TENANT_ID` | From script output |
| `AZURE_SUBSCRIPTION_ID` | Your subscription ID |
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | From script output |
| `KB_DATABASE_URL` | Supabase Session pooler URL for the KB Postgres (Quick Generate question bank) |
| `SARVAM_API_KEY` | Sarvam API key for student Hinglish homework feedback (English/Hinglish toggle). Without this the toggle stays hidden. Deploy also sets `SARVAM_FEEDBACK_TIMEOUT_MS=90000`. |
| `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` | Document Intelligence resource endpoint (worksheet layout-first extract) |
| `AZURE_DOCUMENT_INTELLIGENCE_KEY` | Document Intelligence API key |

### 3. First deploy (manual)

After Bicep infra is deployed:

1. Push this repo to `main` (includes the workflow file), **or**
2. **Actions** → **Deploy to Azure** → **Run workflow** → enable all three checkboxes → **Run**

That builds Docker images, updates Container Apps, and uploads the frontend to SWA.

### 4. Verify

```bash
FQDN=$(az containerapp show -n mathema-backend -g matheo-prod --query properties.configuration.ingress.fqdn -o tsv)
curl -s "https://${FQDN}/api/v1/health/ready" | head
```

## Day-to-day

- **Push to `main`** → only jobs for changed paths run.
- **Manual full redeploy** → Actions → Deploy to Azure → Run workflow.

## Seed production content (no laptop firewall)

**Actions → Seed production database (Azure) → Run workflow**

Runs a one-shot Container Apps Job inside Azure (uses the same DB URL as the backend from Key Vault). Safe to re-run — seed uses upserts.

Do **not** run `npm run db:seed` from your Mac against Azure Postgres unless you add a firewall rule for your IP.
