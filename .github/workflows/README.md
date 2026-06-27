# Matheo — GitHub Actions → Azure CI/CD

Pushes to **`main`** deploy changed parts to **`mathema-prod-cin`** (Central India).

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

[Repository secrets](https://github.com/ankukumarsingh82-boop/matheo/settings/secrets/actions):

| Secret | Value |
|--------|--------|
| `AZURE_CLIENT_ID` | From script output |
| `AZURE_TENANT_ID` | From script output |
| `AZURE_SUBSCRIPTION_ID` | `acec7d31-3275-47c0-97de-18829a16705b` |
| `AZURE_STATIC_WEB_APPS_API_TOKEN` | From script output |

### 3. First deploy (manual)

Infra is already deployed; Container Apps may still be on **bootstrap** placeholder images.

1. Push this repo to `main` (includes the workflow file), **or**
2. **Actions** → **Deploy to Azure** → **Run workflow** → enable all three checkboxes → **Run**

That builds Docker images, updates Container Apps, and uploads the frontend to SWA.

### 4. Verify

```bash
export PATH="$HOME/Library/Python/3.9/bin:$PATH"
FQDN=$(az containerapp show -n mathema-backend -g mathema-prod-cin --query properties.configuration.ingress.fqdn -o tsv)
curl -s "https://${FQDN}/api/v1/health/ready" | head
```

Frontend: `https://victorious-hill-0d0491b00.7.azurestaticapps.net` (or current SWA hostname from Azure).

## Day-to-day

- **Push to `main`** → only jobs for changed paths run.
- **Manual full redeploy** → Actions → Deploy to Azure → Run workflow.

## Production URLs (current)

- **API:** `https://mathema-backend.wonderfulmeadow-53ec6c31.centralindia.azurecontainerapps.io/api/v1`
- **Web:** `https://victorious-hill-0d0491b00.7.azurestaticapps.net`

### Seed production content (no laptop firewall)

**Actions → Seed production database (Azure) → Run workflow**

Runs a one-shot Container Apps Job inside Azure (uses the same DB URL as the backend from Key Vault). Safe to re-run — seed uses upserts.

Do **not** run `npm run db:seed` from your Mac against Azure Postgres unless you add a firewall rule for your IP.

### Seed teacher demo data in GitHub Actions

**Actions → Seed teacher demo database → Run workflow**

This workflow creates an ephemeral PostgreSQL service inside GitHub Actions, runs:

- `npm -w server run prisma:generate`
- `npx prisma migrate deploy`
- `npm -w server run db:seed-teacher-demo`

It is meant for validating the Vedora teacher demo seed in CI, not for seeding Azure production.

Demo accounts created by the workflow:

- `kavita.teacher@vedora.demo` / `password1234`
- `raghav.teacher@vedora.demo` / `password1234`
