# Mathēma — Azure 배포 가이드

> Production resource group: **`matheo-prod`** in **Central India**.

## 1) 사전 준비

```bash
# Azure CLI 로그인
az login
az account set --subscription <SUBSCRIPTION_ID>

# Resource group
az group create -n matheo-prod -l centralindia
```

## 2) 시크릿 생성 (배포 1회만)

```bash
# JWT secrets — 32+ chars random
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
# 2개 생성 (access / refresh)

# PostgreSQL admin password — 영문 대소 + 숫자 + 특수문자 8자 이상
```

`infra/bicep/main.parameters.json` 의 다음 값을 채우거나, 명령행 `--parameters key=value` 로 주입.

## 3) 인프라 배포 (Bicep)

```bash
az deployment group create \
  --resource-group matheo-prod \
  --template-file infra/bicep/main.bicep \
  --parameters @infra/bicep/main.parameters.json \
  --parameters dbAdminPassword='<paste>' jwtAccessSecret='<paste>' jwtRefreshSecret='<paste>'
```

배포되는 자원:
- Log Analytics + Application Insights
- ACR (mathemaacr<unique>)
- PostgreSQL Flexible 16 (B1ms, 32 GB)
- Cache for Redis (Basic C0)
- Container Apps Environment + backend Container App
- Key Vault (DB url, Redis url, JWT, AOAI key)
- Azure OpenAI account + gpt-5.4-mini deployment
- Static Web App (frontend Vite SPA)

출력값:
- `backendUrl` — 백엔드 API base
- `swaDefaultHostname` — 프론트 도메인
- `acrLoginServer` — CI 가 푸시할 ACR 주소
- `keyVaultName`, `appInsightsKey`

## 4) GitHub Actions OIDC 페더레이션 설정

```bash
# App registration (Federated identity 용)
APP_ID=$(az ad app create --display-name mathema-github-deploy --query appId -o tsv)
SP_ID=$(az ad sp create --id $APP_ID --query id -o tsv)

# Resource group 에 Contributor 권한
az role assignment create --assignee $APP_ID --role Contributor --scope $(az group show -n matheo-prod --query id -o tsv)

# Federated credential — main 브랜치에 push 트리거 허용
az ad app federated-credential create --id $APP_ID --parameters '{
  "name": "github-main",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:ankukumarsingh82-boop/matheo:ref:refs/heads/main",
  "audiences": ["api://AzureADTokenExchange"]
}'

echo "AZURE_CLIENT_ID = $APP_ID"
echo "AZURE_TENANT_ID = $(az account show --query tenantId -o tsv)"
echo "AZURE_SUBSCRIPTION_ID = $(az account show --query id -o tsv)"
```

위 3개 값을 GitHub repo `Settings → Secrets and variables → Actions` 에 등록:

- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`
- `AZURE_STATIC_WEB_APPS_API_TOKEN`  (`az staticwebapp secrets list -n mathema-swa -g matheo-prod --query properties.apiKey -o tsv`)

Or run: `./infra/scripts/setup-github-oidc.sh` (prints all values).

## 5) CI/CD (GitHub Actions)

See **`.github/workflows/README.md`**.

- Push to `main` → **Deploy to Azure** workflow (backend / frontend / math-helper by changed paths)
- First time: run the OIDC script above, add secrets, then **Actions → Deploy to Azure → Run workflow** (all components)

## 6) 검증

```bash
BACKEND=$(az containerapp show -n mathema-backend -g matheo-prod --query properties.configuration.ingress.fqdn -o tsv)
curl https://$BACKEND/api/v1/health/ready
# → {"status":"ready","checks":{"db":"ok","redis":"ok"},...}
```

## 7) 운영 명령어

```bash
# 실시간 로그
az containerapp logs show -n mathema-backend -g matheo-prod --follow

# 스케일 변경
az containerapp update -n mathema-backend -g matheo-prod --min-replicas 1 --max-replicas 5

# Same-minute Sign-in spike (150+ students): pre-warm 10–15 min before class, then cool down
npm run loadtest:prewarm    # minReplicas=5, wait until 5 are running
# ... class / p150 retest ...
npm run loadtest:cooldown   # minReplicas=1

# DB 접속 (psql)
az postgres flexible-server connect -n <db-server> -u mathemaadmin -d mathema

# Key Vault secret 갱신
az keyvault secret set --vault-name <kv-name> --name anthropic-api-key --value <new-key>
az keyvault secret set --vault-name <kv-name> --name sarvam-api-key --value <new-key>
# Then point the backend at it (CI also does this on each backend deploy):
az containerapp secret set -n mathema-backend -g matheo-prod --secrets sarvam-api-key=<new-key>
az containerapp update -n mathema-backend -g matheo-prod --set-env-vars SARVAM_API_KEY=secretref:sarvam-api-key SARVAM_FEEDBACK_ENABLED=true
```

## 8) 비용 통제

- Container Apps backend: **1.0 vCPU / 2Gi**, day-to-day `minReplicas=1`, `maxReplicas=5`, HTTP scale at **20** concurrent requests. Do **not** leave `minReplicas=1` for a bell-spike login rush — Azure will not 1→5 in 30s. Use `npm run loadtest:prewarm` (min=5) 10–15 minutes before class, then `npm run loadtest:cooldown`.
- Application Insights 샘플링: `SamplingPercentage` / `APPINSIGHTS_SAMPLING_PCT=10` (기본) → AI 테이블 ingestion 절감
  - **주의:** AI 샘플링은 Container Apps **콘솔 로그**를 줄이지 않음. stdout/stderr 는 그대로 Log Analytics `ContainerAppConsoleLogs` 로 감
- Log Analytics `workspaceCapping.dailyQuotaGb=1` → 일일 하드 캡 (Jul 8 의 Redis `MOVED` 스팸 재발 시 상한)
- Backend 필수: Azure Managed Redis 사용 시 `REDIS_CLUSTER=true` (또는 `REDIS_URL` port `10000`). 미설정 시 standalone 클라이언트가 `MOVED` 루프 → 로그 폭주
- Cold-start recovery caps (scale-to-zero 재시작 시 AOAI 폭주 방지):
  - Assignment grading: recovers `QUEUED`, stale `PROCESSING` (>15m), and `FAILED` only while `gradingSummary.recoveryAttempts` < 2; concurrency `GRADING_RECOVERY_CONCURRENCY` (default 2)
  - Offline math-helper: resets only stale `PROCESSING`; drains `QUEUED` with `OFFLINE_RECOVERY_CONCURRENCY` (default 3)
  - Corrector: `OCR_MAX_ATTEMPTS` / `MARKING_LLM_MAX_ATTEMPTS` default 3; PDF page split capped at 10 before OCR
- PostgreSQL: 야간 자동 정지 (Burstable B 계열만 지원 X — 향후 Stop on schedule 적용 시)

### Log Analytics ingestion 알림 (권장)

Portal 또는 CLI로 daily ingestion 급증을 감시하세요. 예:

```bash
# Workspace resource ID
WS_ID=$(az monitor log-analytics workspace show -g matheo-prod -n mathema-logs --query id -o tsv)

# Scheduled query alert: billable GB in last 24h > 0.5 (cap is 1 GB/day)
az monitor scheduled-query create \
  --name mathema-logs-ingestion-spike \
  --resource-group matheo-prod \
  --scopes "$WS_ID" \
  --condition "count 'Placeholder' > 0" \
  --condition-query "Usage | where TimeGenerated > ago(24h) | where IsBillable == true | summarize GB = sum(Quantity)/1024.0 | where GB > 0.5" \
  --evaluation-frequency 1h \
  --window-size 24h \
  --severity-severity-group-name mathema-logs-ops \
  --description "Log Analytics billable ingestion exceeded 0.5 GB in 24h (daily cap is 1 GB)"
```

Create an action group (`mathema-logs-ops`) with email/SMS first; adjust the `az monitor scheduled-query` flags to your CLI version if needed. Also watch `workspaceCapping.dataIngestionStatus` — `OverQuota` means the 1 GB/day cap tripped.
