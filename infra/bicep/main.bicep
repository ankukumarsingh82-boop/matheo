// =============================================================
//  Mathēma — Azure infrastructure (Bicep)
//
//  배포 자원 (Central India 권장):
//    - Log Analytics + Application Insights
//    - Azure Container Registry (ACR)
//    - Azure Container Apps Environment + Container App (backend NestJS)
//    - PostgreSQL Flexible Server 16 + 'mathema' database
//    - Azure Managed Redis (Balanced_B0 — PoC)
//    - Azure Key Vault (secrets: DB url, Redis key, JWT secrets, LLM keys)
//    - Azure Static Web App (frontend Vite SPA)
//    - Azure OpenAI account (opt-in — provisionAzureOpenAi=true)
//
//  배포:
//    az deployment group create \
//      --resource-group mathema-rg \
//      --template-file infra/bicep/main.bicep \
//      --parameters @infra/bicep/main.parameters.json
//
//  PoC 예상 월 비용 (Central India, sustained):
//    Container Apps (1 replica, 0.5 vCPU/1Gi):  ~$25
//    PostgreSQL Flexible B1ms 32GB:             ~$25
//    Cache for Redis Basic C0:                  ~$16
//    Static Web App Free:                       $0
//    Application Insights (5 GB/mo):            ~$10
//    Azure OpenAI (GPT-4o, 1M tokens/mo):       ~$15
//    ACR Basic:                                 ~$5
//    Total:                                     ~$96 → $10k 크레딧으로 100개월
// =============================================================

@description('Resource prefix — also used as DNS-safe parts of resource names.')
param namePrefix string = 'mathema'

@description('Azure region. Central India recommended for India PoC.')
param location string = 'centralindia'

@description('Container image tag (set by CI: e.g. \\$(Build.BuildId) or git short SHA).')
param containerImageTag string = 'latest'

@description('Bootstrap mode — first deploy when ACR has no image yet. When true, the Container App runs a Microsoft hello-world placeholder so the resource can be provisioned. After you push the real mathema-backend image to ACR, redeploy with bootstrapMode=false (or run `az containerapp update --image ...`).')
param bootstrapMode bool = true

@description('PostgreSQL admin login.')
param dbAdminUsername string = 'mathemaadmin'

@secure()
@description('PostgreSQL admin password — must satisfy Azure complexity rules. IMPORTANT: avoid the URL-reserved characters @ : / ? # & % since this value is interpolated directly into the database-url KeyVault secret; Bicep has no URL-encoding helper. If you must use them, manually URL-encode the password in the KeyVault secret after deploy.')
param dbAdminPassword string

@description('Initial backend container CPU. 1.0 is the p150 login-rush floor (bcrypt).')
param containerCpu string = '1.0'

@description('Initial backend container memory. Pair with 1.0 vCPU.')
param containerMemory string = '2.0Gi'

@description('Min replicas — day-to-day always-on=1. Before a same-minute Sign-in spike, set live minReplicas=5 (see scripts/loadtest/scale-backend.sh), then back to 1.')
param minReplicas int = 1

@description('Application Insights sampling percentage (0-100). Lower = less Log Analytics cost.')
param appInsightsSamplingPercentage int = 10

@description('Log Analytics daily ingestion cap in GB (-1 = unlimited). 1 GB/day ≈ 30 GB/mo max.')
param logAnalyticsDailyQuotaGb int = 1

@description('Max replicas — auto-scale ceiling on HTTP concurrency.')
param maxReplicas int = 5

@description('Static Web Apps region — must be one of: centralus, eastus2, westus2, westeurope, eastasia. SWA is not yet available in Central India.')
@allowed([
  'centralus'
  'eastus2'
  'westus2'
  'westeurope'
  'eastasia'
])
param swaLocation string = 'eastasia'

@description('Provision Azure OpenAI account in this RG. Default false — we use platform.openai.com directly.')
param provisionAzureOpenAi bool = false

@description('Azure OpenAI account region. Other resources stay in `location`.')
param aoaiLocation string = 'southindia'

@description('OpenAI platform API key (sk-proj-...). Used when provisionAzureOpenAi=false. Leave empty when using Azure OpenAI only.')
@secure()
param openaiApiKey string = ''

@description('Anthropic API key (optional — fallback LLM provider).')
@secure()
param anthropicApiKey string = ''

@description('Sarvam API key for student Hinglish homework feedback. Leave empty to hide the English/Hinglish toggle. Live production usually sets this via GitHub Actions (SARVAM_API_KEY) instead of a Bicep redeploy.')
@secure()
param sarvamApiKey string = ''

@description('JWT access token secret (32+ chars, random).')
@secure()
param jwtAccessSecret string

@description('JWT refresh token secret (32+ chars, random — different from access).')
@secure()
param jwtRefreshSecret string

@description('Bootstrap mode for math-helper Container App — true on first deploy (placeholder image), false after the real Python image is pushed to ACR.')
param mathHelperBootstrap bool = true

@description('Bootstrap mode for corrector Container App — true on first deploy (placeholder image), false after the real Python image is pushed to ACR.')
param correctorBootstrap bool = true

var uniqueSuffix = uniqueString(resourceGroup().id)
var registryName = toLower('${namePrefix}acr${uniqueSuffix}')
var logAnalyticsName = '${namePrefix}-logs'
var appInsightsName = '${namePrefix}-ai'
var containerEnvName = '${namePrefix}-cae'
var backendAppName = '${namePrefix}-backend'
var mathHelperAppName = '${namePrefix}-math-helper'
var correctorAppName = '${namePrefix}-corrector'
var dbServerName = '${namePrefix}-pg-${uniqueSuffix}'
var dbName = 'mathema'
var redisName = '${namePrefix}-redis-${uniqueSuffix}'
var keyVaultName = '${namePrefix}-kv-${take(uniqueSuffix, 6)}'
var aoaiName = '${namePrefix}-aoai-${take(uniqueSuffix, 4)}'
var swaName = '${namePrefix}-swa'
var storageAccountName = toLower('${namePrefix}st${take(uniqueSuffix, 10)}')
var storageContainerName = 'vedora-files'

// LLM/OCR: Azure OpenAI when provisionAzureOpenAi=true, else platform OpenAI.
var backendLlmEnv = provisionAzureOpenAi ? [
  { name: 'AI_LLM_PROVIDER', value: 'azure-openai' }
  { name: 'LLM_PROVIDER', value: 'azure-openai' }
  { name: 'AI_LLM_MODEL', value: 'gpt-5.4-mini' }
  { name: 'AZURE_OPENAI_API_KEY', secretRef: 'openai-api-key' }
  { name: 'AZURE_OPENAI_INSTANCE', value: aoaiName }
  { name: 'AZURE_OPENAI_DEPLOYMENT', value: 'gpt-5.4-mini' }
  { name: 'AZURE_OPENAI_EMBEDDING_DEPLOYMENT', value: 'text-embedding-ada-002' }
  { name: 'AZURE_OPENAI_API_VERSION', value: '2024-10-21' }
  { name: 'OPENAI_MODEL', value: 'gpt-5.4-mini' }
  { name: 'AZURE_OPENAI_ENDPOINT', value: 'https://${aoaiName}.openai.azure.com/' }

] : [
  { name: 'AI_LLM_PROVIDER', value: 'openai' }
  { name: 'LLM_PROVIDER', value: 'openai' }
  { name: 'AI_LLM_MODEL', value: 'gpt-5-mini' }
  { name: 'AI_LLM_API_KEY', secretRef: 'openai-api-key' }
]

var backendOpenAiSecret = provisionAzureOpenAi ? [
  { name: 'aoai-api-key', keyVaultUrl: '${keyVault.properties.vaultUri}secrets/aoai-api-key', identity: 'system' }
] : []

// ---------- Log Analytics + Application Insights ----------

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logAnalyticsName
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: {
      dailyQuotaGb: logAnalyticsDailyQuotaGb
    }
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: appInsightsName
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logAnalytics.id
    SamplingPercentage: appInsightsSamplingPercentage
  }
}

// ---------- ACR ----------

resource acr 'Microsoft.ContainerRegistry/registries@2023-11-01-preview' = {
  name: registryName
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: true   // PoC 편의 — production 에서는 managed identity 권장
  }
}

// ---------- PostgreSQL Flexible Server ----------

resource pgServer 'Microsoft.DBforPostgreSQL/flexibleServers@2023-12-01-preview' = {
  name: dbServerName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    administratorLogin: dbAdminUsername
    administratorLoginPassword: dbAdminPassword
    version: '16'
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
    network: { publicNetworkAccess: 'Enabled' }
  }
}

resource pgFirewallAllowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2023-12-01-preview' = {
  parent: pgServer
  name: 'AllowAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'   // (special: Azure 내부 from any region)
  }
}

resource pgDatabase 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2023-12-01-preview' = {
  parent: pgServer
  name: dbName
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

resource pgExtensions 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2023-12-01-preview' = {
  parent: pgServer
  name: 'azure.extensions'
  properties: {
    value: 'PGCRYPTO,VECTOR'
    source: 'user-override'
  }
}

// ---------- Azure Managed Redis ----------

resource redis 'Microsoft.Cache/redisEnterprise@2025-04-01' = {
  name: redisName
  location: location
  sku: {
    name: 'Balanced_B0'
  }
  properties: {
    minimumTlsVersion: '1.2'
  }
}

resource redisDatabase 'Microsoft.Cache/redisEnterprise/databases@2025-04-01' = {
  parent: redis
  name: 'default'
  properties: {
    clientProtocol: 'Encrypted'
  }
}

// ---------- Azure OpenAI (optional) ----------

resource aoai 'Microsoft.CognitiveServices/accounts@2024-10-01' = if (provisionAzureOpenAi) {
  name: aoaiName
  location: aoaiLocation
  kind: 'OpenAI'
  sku: { name: 'S0' }
  properties: {
    customSubDomainName: aoaiName
    publicNetworkAccess: 'Enabled'
  }
}

resource aoaiGpt54Mini 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (provisionAzureOpenAi) {
  parent: aoai
  name: 'gpt-5.4-mini'
  sku: { name: 'GlobalStandard', capacity: 10 }
  properties: {
    model: { format: 'OpenAI', name: 'gpt-5.4-mini', version: '2026-03-17' }
  }
}

resource aoaiGpt5Mini 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (provisionAzureOpenAi) {
  parent: aoai
  name: 'gpt-5-mini'
  sku: { name: 'GlobalStandard', capacity: 10 }
  properties: {
    model: { format: 'OpenAI', name: 'gpt-5-mini', version: '2025-08-07' }
  }
  dependsOn: [
    aoaiGpt54Mini
  ]
}

resource aoaiEmbedding 'Microsoft.CognitiveServices/accounts/deployments@2024-10-01' = if (provisionAzureOpenAi) {
  parent: aoai
  name: 'text-embedding-ada-002'
  sku: { name: 'Standard', capacity: 10 }
  properties: {
    model: { format: 'OpenAI', name: 'text-embedding-ada-002', version: '2' }
  }
}

// ---------- Key Vault ----------

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  properties: {
    sku: { family: 'A', name: 'standard' }
    tenantId: subscription().tenantId
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
    publicNetworkAccess: 'Enabled'
  }
}

// Secrets (RBAC-protected — Container App 의 managed identity 가 읽음)
resource kvDbUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'database-url'
  properties: {
    value: 'postgresql://${dbAdminUsername}:${dbAdminPassword}@${pgServer.properties.fullyQualifiedDomainName}:5432/${dbName}?sslmode=require'
  }
}

resource kvRedisUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'redis-url'
  properties: {
    value: 'rediss://:${redisDatabase.listKeys().primaryKey}@${redis.properties.hostName}:${redisDatabase.properties.port}'
  }
}

resource kvJwtAccess 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'jwt-access-secret'
  properties: { value: jwtAccessSecret }
}

resource kvJwtRefresh 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'jwt-refresh-secret'
  properties: { value: jwtRefreshSecret }
}

resource kvOpenai 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'openai-api-key'
  properties: {
    value: provisionAzureOpenAi ? aoai!.listKeys().key1 : openaiApiKey
  }
}

resource kvAnthropic 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(anthropicApiKey)) {
  parent: keyVault
  name: 'anthropic-api-key'
  properties: { value: anthropicApiKey }
}

resource kvSarvam 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(sarvamApiKey)) {
  parent: keyVault
  name: 'sarvam-api-key'
  properties: { value: sarvamApiKey }
}

var backendSarvamSecret = !empty(sarvamApiKey) ? [
  { name: 'sarvam-api-key', keyVaultUrl: '${keyVault.properties.vaultUri}secrets/sarvam-api-key', identity: 'system' }
] : []

var backendSarvamEnv = !empty(sarvamApiKey) ? [
  { name: 'SARVAM_API_KEY', secretRef: 'sarvam-api-key' }
  { name: 'SARVAM_FEEDBACK_ENABLED', value: 'true' }
] : []

resource kvAoaiKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (provisionAzureOpenAi) {
  parent: keyVault
  name: 'aoai-api-key'
  properties: { value: aoai!.listKeys().key1 }
}

// ---------- Blob storage (durable uploads for homework submissions) ----------

resource storageAccount 'Microsoft.Storage/storageAccounts@2023-01-01' = {
  name: storageAccountName
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    accessTier: 'Hot'
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-01-01' = {
  parent: storageAccount
  name: 'default'
}

resource filesContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-01-01' = {
  parent: blobService
  name: storageContainerName
  properties: { publicAccess: 'None' }
}

resource kvStorageConn 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'azure-storage-connection-string'
  properties: {
    value: 'DefaultEndpointsProtocol=https;AccountName=${storageAccount.name};AccountKey=${storageAccount.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
  }
}

// ---------- Container Apps Environment ----------

resource containerEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: containerEnvName
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

// ---------- Backend Container App ----------

resource backendApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: backendAppName
  location: location
  identity: { type: 'SystemAssigned' }
  properties: {
    environmentId: containerEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 4000
        transport: 'auto'
        corsPolicy: {
          allowedOrigins: [
            'https://www.vedoraai.tech'
            'https://vedoraai.tech'
            'https://*.azurestaticapps.net'
            'http://localhost:5173'
          ]
          allowedMethods: [ 'GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          allowCredentials: true
        }
      }
      registries: [
        {
          server: acr.properties.loginServer
          username: acr.name
          passwordSecretRef: 'acr-password'
        }
      ]
      secrets: concat([
        { name: 'acr-password',         value: acr.listCredentials().passwords[0].value }
        { name: 'database-url',         keyVaultUrl: kvDbUrl.properties.secretUri,         identity: 'system' }
        { name: 'redis-url',            keyVaultUrl: kvRedisUrl.properties.secretUri,      identity: 'system' }
        { name: 'jwt-access-secret',    keyVaultUrl: kvJwtAccess.properties.secretUri,     identity: 'system' }
        { name: 'jwt-refresh-secret',   keyVaultUrl: kvJwtRefresh.properties.secretUri,    identity: 'system' }
        { name: 'openai-api-key',       keyVaultUrl: kvOpenai.properties.secretUri,        identity: 'system' }
        { name: 'azure-storage-connection-string', keyVaultUrl: kvStorageConn.properties.secretUri, identity: 'system' }
      ], backendOpenAiSecret, backendSarvamSecret)
    }
    template: {
      containers: [
        {
          name: 'backend'
          // First deploy: ACR is empty, so use a Microsoft hello-world image
          // to bootstrap the Container App. After `az acr build` pushes the
          // real mathema-backend image, redeploy with bootstrapMode=false
          // (or `az containerapp update --image ...`).
          image: bootstrapMode ? 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest' : '${acr.properties.loginServer}/mathema-backend:${containerImageTag}'
          resources: { cpu: json(containerCpu), memory: containerMemory }
          env: concat([
            { name: 'NODE_ENV',            value: 'production' }
            { name: 'PORT',                value: '4000' }
            { name: 'APP_URL',             value: 'https://${backendAppName}.${containerEnv.properties.defaultDomain}' }
            { name: 'DATABASE_URL',        secretRef: 'database-url' }
            { name: 'REDIS_URL',           secretRef: 'redis-url' }
            { name: 'JWT_ACCESS_SECRET',   secretRef: 'jwt-access-secret' }
            { name: 'JWT_REFRESH_SECRET',  secretRef: 'jwt-refresh-secret' }
            { name: 'APPINSIGHTS_CONNECTION_STRING', value: appInsights.properties.ConnectionString }
            // Azure Managed Redis is OSS-cluster; must match live Container App flag.
            { name: 'REDIS_CLUSTER', value: 'true' }
            { name: 'APPINSIGHTS_SAMPLING_PCT', value: string(appInsightsSamplingPercentage) }
            { name: 'UV_THREADPOOL_SIZE', value: '16' }
          ], backendLlmEnv, [
            { name: 'AI_VISION_PROVIDER',  value: provisionAzureOpenAi ? 'azure-openai' : 'openai' }
            { name: 'AI_VISION_MODEL',     value: 'gpt-5.4-mini' }
            { name: 'AZURE_OPENAI_VISION_DEPLOYMENT', value: 'gpt-5.4-mini' }
            { name: 'AI_VISION_API_KEY',   secretRef: 'openai-api-key' }
            { name: 'AI_EMBEDDING_PROVIDER', value: provisionAzureOpenAi ? 'azure-openai' : 'openai' }
            { name: 'AI_EMBEDDING_MODEL',    value: 'text-embedding-ada-002' }
            { name: 'AI_EMBEDDING_API_KEY',  secretRef: 'openai-api-key' }
            { name: 'ADMIN_EMAILS',        value: 'ankukumarsingh82@gmail.com,prakhar6217@gmail.com' }
            // Auto-load NCERT practice problems when DB has fewer than ~100 linked rows.
            { name: 'PRACTICE_SEED_MIN_COUNT', value: '100' }
            { name: 'STORAGE_DRIVER',      value: 'azure-blob' }
            { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'azure-storage-connection-string' }
            { name: 'AZURE_STORAGE_CONTAINER', value: storageContainerName }
            { name: 'LLM_DRAFT_CONCURRENCY', value: '5' }
            // SPA origins for Nest CORS allowlist (exact match of WEB_ORIGIN + ADMIN_ORIGIN).
            // Custom domain primary is www; defaultHostname kept only as fallback in older deploys.
            { name: 'WEB_ORIGIN',          value: 'https://www.vedoraai.tech' }
            { name: 'ADMIN_ORIGIN',        value: 'https://www.vedoraai.tech' }
            // Math-helper Python sidecar (internal ingress, same Container Apps Environment).
            // https:// 필수 — http 로 가면 ACA ingress 가 301 redirect 하고 Node fetch 가
            // redirect 시 POST→GET 으로 메서드 변환해 Python /solve 가 405 반환. ACA 내부
            // 호출도 TLS 자동 인증서 발급되므로 https 가 정상 경로.
            { name: 'MATH_HELPER_URL',         value: 'https://${mathHelperAppName}.internal.${containerEnv.properties.defaultDomain}' }
            { name: 'CORRECTOR_URL',           value: 'https://${correctorAppName}.internal.${containerEnv.properties.defaultDomain}' }
            { name: 'INLINE_ASSIGNMENT_GRADING', value: 'true' }
            { name: 'ASSIGNMENT_GRADING_CONCURRENCY', value: '2' }
            { name: 'GRADING_RECOVERY_CONCURRENCY', value: '2' }
            { name: 'CORRECTOR_TIMEOUT_MS',    value: '600000' }
            { name: 'CORRECTOR_STAGE_TIMEOUT_MS', value: '600000' }
            { name: 'CORRECTOR_OCR_TIMEOUT_MS', value: '480000' }
            { name: 'MATH_HELPER_TIMEOUT_MS',  value: '600000' }
            { name: 'MATH_OCR_MODEL',          value: 'gpt-5.4-mini' }
            { name: 'MATH_OCR_DEPLOYMENT',     value: 'gpt-5.4-mini' }
            { name: 'MATH_OCR_AZURE_API_VERSION', value: 'preview' }
            { name: 'MATH_OCR_TIMEOUT_MS',     value: '600000' }
          ], backendSarvamEnv)
          probes: [
            {
              type: 'liveness'
              httpGet: { path: '/api/v1/health/live', port: 4000 }
              initialDelaySeconds: 20
              periodSeconds: 30
            }
            {
              type: 'readiness'
              httpGet: { path: '/api/v1/health/live', port: 4000 }
              initialDelaySeconds: 10
              periodSeconds: 15
            }
          ]
        }
      ]
      scale: {
        minReplicas: minReplicas
        maxReplicas: maxReplicas
        rules: [
          {
            name: 'http-scale'
            http: { metadata: { concurrentRequests: '20' } }
          }
        ]
      }
    }
  }
}

// Key Vault 접근 권한 — managed identity 에 Key Vault Secrets User 부여
resource kvSecretsUserRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: keyVault
  name: guid(keyVault.id, backendApp.id, 'kv-secrets-user')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6') // Key Vault Secrets User
    principalId: backendApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------- Math-helper Container App (Python FastAPI · internal) ----------
//
// Karvy 의 LangGraph 서비스. /math-helper/solve, /assessments/* 호출 시
// NestJS backend 가 internal FQDN 으로 HTTP 호출.
//
// - ingress.external: false  → 인터넷 노출 X, 같은 ACA Environment 안에서만 도달.
// - minReplicas: 0          → idle 시 scale-to-zero (cold start ~3s).
// - OPENAI_API_KEY          → backend 와 동일한 KV secret 재사용 (Karvy llm.py 가
//                              langchain-openai.ChatOpenAI 로 호출).
resource mathHelperApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: mathHelperAppName
  location: location
  identity: { type: 'SystemAssigned' }
  properties: {
    environmentId: containerEnv.id
    configuration: {
      ingress: {
        external: false
        targetPort: 8000
        transport: 'http'
      }
      registries: [
        {
          server: acr.properties.loginServer
          username: acr.name
          passwordSecretRef: 'acr-password'
        }
      ]
      secrets: [
        { name: 'acr-password',  value: acr.listCredentials().passwords[0].value }
        { name: 'openai-api-key', keyVaultUrl: kvOpenai.properties.secretUri, identity: 'system' }
      ]
    }
    template: {
      containers: [
        {
          name: 'math-helper'
          // bootstrap: first deploy 시 ACR 에 mathema-math-helper 이미지가 없으니
          // hello-world 로 자원 provision 만 하고, az acr build 후 image 스왑.
          image: mathHelperBootstrap ? 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest' : '${acr.properties.loginServer}/mathema-math-helper:${containerImageTag}'
          resources: { cpu: json('0.5'), memory: '1.0Gi' }
          env: concat(backendLlmEnv, [
            { name: 'OPENAI_API_KEY',   secretRef: 'openai-api-key' }
            { name: 'MATH_OCR_MODEL',   value: 'gpt-5.4-mini' }
            { name: 'MATH_OCR_DEPLOYMENT', value: 'gpt-5.4-mini' }
            { name: 'MATH_OCR_AZURE_API_VERSION', value: 'preview' }
            { name: 'MATH_OCR_TIMEOUT_MS', value: '180000' }
            { name: 'AI_EMBEDDING_PROVIDER', value: provisionAzureOpenAi ? 'azure-openai' : 'openai' }
            { name: 'AI_EMBEDDING_MODEL',    value: 'text-embedding-ada-002' }
            { name: 'AI_EMBEDDING_API_KEY',  secretRef: 'openai-api-key' }
            { name: 'PYTHONUNBUFFERED', value: '1' }
          ])
          probes: [
            {
              type: 'liveness'
              httpGet: { path: '/health', port: 8000 }
              initialDelaySeconds: 20
              periodSeconds: 30
            }
            {
              type: 'readiness'
              httpGet: { path: '/health', port: 8000 }
              initialDelaySeconds: 5
              periodSeconds: 15
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 3
        rules: [
          {
            name: 'http-scale'
            http: { metadata: { concurrentRequests: '20' } }
          }
        ]
      }
    }
  }
}

// math-helper managed identity 에도 Key Vault Secrets User 부여 (OPENAI_API_KEY 읽기 위해)
resource kvSecretsUserRoleForMathHelper 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: keyVault
  name: guid(keyVault.id, mathHelperApp.id, 'kv-secrets-user')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
    principalId: mathHelperApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------- Corrector Container App (Python FastAPI · internal) ----------
resource correctorApp 'Microsoft.App/containerApps@2024-03-01' = {
  name: correctorAppName
  location: location
  identity: { type: 'SystemAssigned' }
  properties: {
    environmentId: containerEnv.id
    configuration: {
      ingress: {
        external: false
        targetPort: 8030
        transport: 'http'
      }
      registries: [
        {
          server: acr.properties.loginServer
          username: acr.name
          passwordSecretRef: 'acr-password'
        }
      ]
      secrets: [
        { name: 'acr-password',  value: acr.listCredentials().passwords[0].value }
        { name: 'openai-api-key', keyVaultUrl: kvOpenai.properties.secretUri, identity: 'system' }
      ]
    }
    template: {
      containers: [
        {
          name: 'corrector'
          image: correctorBootstrap ? 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest' : '${acr.properties.loginServer}/mathema-corrector:${containerImageTag}'
          // 1.0 vCPU / 2.5Gi is not a valid Consumption SKU; 1.25/2.5Gi is the match.
          resources: { cpu: json('1.25'), memory: '2.5Gi' }
          env: concat(backendLlmEnv, [
            { name: 'OPENAI_API_KEY', secretRef: 'openai-api-key' }
            { name: 'CORRECTOR_TIMEOUT_MS', value: '600000' }
            { name: 'EXTRACT_PIPELINE', value: 'layout-v2' }
            { name: 'TRANSCRIBE_CONCURRENCY', value: '5' }
            { name: 'MATH_OCR_DEPLOYMENT', value: 'gpt-5.4-mini' }
            { name: 'MATH_OCR_AZURE_API_VERSION', value: 'preview' }
            { name: 'MATH_OCR_TIMEOUT_MS', value: '600000' }
            { name: 'MATH_OCR_REASONING_TIMEOUT_MS', value: '90000' }
            { name: 'AZURE_OPENAI_CHAT_DEPLOYMENT', value: 'gpt-5-mini' }
            { name: 'AI_LLM_MODEL', value: 'gpt-5-mini' }
            { name: 'AZURE_OPENAI_API_VERSION', value: '2024-08-01-preview' }
            { name: 'MARKING_CONCURRENCY', value: '8' }
            { name: 'OCR_CONCURRENCY', value: '10' }
            { name: 'ANSWER_EXTRACT_CONCURRENCY', value: '8' }
            { name: 'ANSWER_EXTRACT_BATCH_PAUSE_S', value: '0' }
            { name: 'GRADING_MAX_CHAT_LLM_CALLS', value: '150' }
            { name: 'PYTHONUNBUFFERED', value: '1' }
          ])
          probes: [
            {
              type: 'liveness'
              httpGet: { path: '/health', port: 8030 }
              initialDelaySeconds: 20
              periodSeconds: 30
              timeoutSeconds: 10
              failureThreshold: 5
            }
            {
              type: 'readiness'
              httpGet: { path: '/health', port: 8030 }
              initialDelaySeconds: 5
              periodSeconds: 15
              timeoutSeconds: 10
              failureThreshold: 5
            }
            {
              type: 'startup'
              httpGet: { path: '/health', port: 8030 }
              initialDelaySeconds: 10
              periodSeconds: 5
              timeoutSeconds: 5
              failureThreshold: 10
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 3
        rules: [
          {
            name: 'http-scale'
            http: { metadata: { concurrentRequests: '3' } }
          }
        ]
      }
    }
  }
}

// Nest → corrector homework OCR can run 5–10 minutes on a 33-page booklet.
// Default Envoy/service-discovery timeout is 240s; this policy matches Nest's 600s stage budget.
resource correctorResiliency 'Microsoft.App/containerApps/resiliencyPolicies@2023-11-02-preview' = {
  parent: correctorApp
  name: 'long-ocr'
  properties: {
    timeoutPolicy: {
      responseTimeoutInSeconds: 600
      connectionTimeoutInSeconds: 30
    }
  }
}

resource kvSecretsUserRoleForCorrector 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: keyVault
  name: guid(keyVault.id, correctorApp.id, 'kv-secrets-user-corrector')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
    principalId: correctorApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------- Static Web App (frontend Vite SPA) ----------

resource swa 'Microsoft.Web/staticSites@2023-12-01' = {
  name: swaName
  // SWA is not available in centralindia (2026-05). Pinned to swaLocation
  // (default eastasia — closest to India). All other resources stay in
  // centralindia for DPDP data-residency on the user-data side.
  location: swaLocation
  sku: { name: 'Free', tier: 'Free' }
  properties: {
    repositoryUrl: 'https://github.com/howzadoing-1927/matheomycopy'
    branch: 'main'
    buildProperties: {
      appLocation: 'app'
      apiLocation: ''
      outputLocation: 'dist'
    }
  }
}

// ---------- Outputs ----------

output backendUrl       string = 'https://${backendApp.properties.configuration.ingress.fqdn}'
output mathHelperInternalUrl string = 'http://${mathHelperApp.properties.configuration.ingress.fqdn}'
output correctorInternalUrl string = 'http://${correctorApp.properties.configuration.ingress.fqdn}'
output appInsightsKey   string = appInsights.properties.ConnectionString
output acrLoginServer   string = acr.properties.loginServer
output keyVaultName     string = keyVault.name
output swaDefaultHostname string = swa.properties.defaultHostname
output azureOpenAiEnabled bool = provisionAzureOpenAi
output azureOpenAiInstanceName string = provisionAzureOpenAi ? aoaiName : ''
