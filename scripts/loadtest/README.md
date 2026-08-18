# Azure classroom load test

Drive the **same Nest `/api/v1` APIs** the SPA uses: **10 automated students** submit homework and poll AI grading, plus **one human** who submits in the real website during peak PROCESSING.

This folder is **tooling only**. Committing or cloning it does **not** change production app behavior. Running the harness **will** hit Azure (auth, Postgres, Blob, AOAI) and can incur cost.

---

## TL;DR (already seeded)

From the **repo root** (`matheomycopy/`), with Azure CLI logged in and k6 installed:

```bash
# 1) Resolve backend + env
export BASE_URL="https://$(az containerapp show -g matheo-prod -n mathema-backend --query properties.configuration.ingress.fqdn -o tsv)/api/v1"
export LOADTEST_PASSWORD='LoadTestPass1234'
export LOADTEST_STUDENT_COUNT=10
export CLASS_ID=loadtest-class-50

# 2) Prefetch JWTs (~2–3 min; auth is ~5 logins/min/IP)
npm run loadtest:prefetch

# 3) As loadtest.teacher@vedora.load — publish a FRESH worksheet from
#    scripts/loadtest/fixtures/assignment.pdf (AI grading on).
#    Copy ASSIGNMENT_ID from:
#    /app/teacher/classes/loadtest-class-50/assignments/<ASSIGNMENT_ID>/grading
export ASSIGNMENT_ID='paste-uuid-here'

# 4) Stage human SPA (do not submit yet):
#    loadtest.student.11@vedora.load / LoadTestPass1234
#    Classes → Load Test Class 50 → Homework → this assignment

# 5) Terminal A — monitor
npm run loadtest:snapshot -- before
npm run loadtest:monitor

# 6) Terminal B — k6 (paths are relative to scripts/loadtest/)
K6_BIN="${K6_BIN:-k6}"   # or ./artifacts/bin/k6
mkdir -p artifacts/load-tests
OUT="artifacts/load-tests/p10-$(date -u +%Y%m%dT%H%M%SZ).json"
(
  cd scripts/loadtest &&
  "$K6_BIN" run \
    -e BASE_URL="$BASE_URL" \
    -e CLASS_ID="$CLASS_ID" \
    -e ASSIGNMENT_ID="$ASSIGNMENT_ID" \
    -e ENABLE_SUBMIT=true \
    -e ENABLE_AI_GRADING_VUS=10 \
    -e VUS=10 -e RAMP=1m -e HOLD=15m \
    -e GRADING_TIMEOUT_SEC=900 \
    -e LOADTEST_TOKENS_PATH=tokens.json \
    -e SOLUTION_A=fixtures/solution-a.pdf \
    -e SOLUTION_B=fixtures/solution-b.pdf \
    --out "json=../../$OUT" \
    classroom-load.js
)

# 7) When monitor shows many PROCESSING → submit as student.11 in the browser
# 8) After k6 ends:
npm run loadtest:snapshot -- after
```

Inspect `artifacts/load-tests/live-status.json` and the k6 summary (`submit_ok` should be 10).

---

## What this exercises

| Same as real students | Not the same |
|-----------------------|--------------|
| JWT auth, student portal, multipart homework submit | 50-browser farm |
| Postgres, Redis, Blob, ACA scale | Diverse mobile networks |
| AI grading pipeline (10×) | Google OAuth (password login) |
| Your SPA UX under load (manual probe) | Automated browser timing |

---

## Prerequisites checklist

- [ ] Repo checked out; `npm install` done at repo root
- [ ] [Azure CLI](https://learn.microsoft.com/cli/azure/) logged in (`az account show`) with access to resource group **`matheo-prod`**
- [ ] [k6](https://k6.io/docs/get-started/installation/) on `PATH`, or `./artifacts/bin/k6` (install locally if missing)
- [ ] Laptop IP allowed on Azure Postgres **if seeding** (see [Seed](#1-seed-once-skip-if-users-already-exist))
- [ ] Fixture PDFs present under [`fixtures/`](./fixtures/) (committed: `assignment.pdf`, `solution-a.pdf`, `solution-b.pdf`)
- [ ] Frontend URL for SPA probe (Azure Static Web App), e.g.  
  `https://gray-hill-05c500100.7.azurestaticapps.net`  
  Confirm current hostname via Portal or:
  ```bash
  az staticwebapp show -g matheo-prod -n mathema-swa --query defaultHostname -o tsv
  ```

---

## Accounts and class

| Who | Account | Role |
|-----|---------|------|
| k6 VUs 1–5 | `loadtest.student.01` … `05` | Submit `fixtures/solution-a.pdf` |
| k6 VUs 6–10 | `loadtest.student.06` … `10` | Submit `fixtures/solution-b.pdf` |
| Human SPA | `loadtest.student.11@vedora.load` | Manual submit at peak — **do not** use 01–10 |
| Teacher | `loadtest.teacher@vedora.load` | Publish worksheet; monitor uses teacher JWT |

**Password (all load-test users):** `LoadTestPass1234`

| | |
|--|--|
| Class ID | `loadtest-class-50` |
| Join code | `LOAD-50` |
| Class name in UI | Load Test Class 50 |

These are disposable `@vedora.load` test accounts, not real customer users.

---

## Env (copy-paste)

See also [`.env.example`](./.env.example). Typical exports:

```bash
export RESOURCE_GROUP=matheo-prod
export BACKEND_APP=mathema-backend
export BASE_URL="https://$(az containerapp show -g "$RESOURCE_GROUP" -n "$BACKEND_APP" --query properties.configuration.ingress.fqdn -o tsv)/api/v1"
export LOADTEST_PASSWORD='LoadTestPass1234'
export LOADTEST_STUDENT_COUNT=10
export CLASS_ID=loadtest-class-50
export ASSIGNMENT_ID=''   # set after publish
```

`tokens.json` is written next to these scripts by prefetch. It is **gitignored** (live JWTs). Do not commit it.

---

## Step-by-step

### 1. Seed (once — skip if users already exist)

Creates 1 teacher + 50 students + class enrollment. k6 default uses 01–10; human uses 11.

```bash
# Allow your IP on Postgres Flexible Server (use -s / --server-name, not -n)
MYIP=$(curl -sS https://ifconfig.me)
az postgres flexible-server firewall-rule create \
  -g matheo-prod -s mathema-pg-mpcjrbbnq3n5s \
  -n AllowLoadTestSeed \
  --start-ip-address "$MYIP" --end-ip-address "$MYIP" \
  || az postgres flexible-server firewall-rule update \
  -g matheo-prod -s mathema-pg-mpcjrbbnq3n5s \
  -n AllowLoadTestSeed \
  --start-ip-address "$MYIP" --end-ip-address "$MYIP"

# Prefer Container App secret (may differ from Key Vault)
export DATABASE_URL="$(az containerapp secret show -g matheo-prod -n mathema-backend --secret-name database-url --query value -o tsv)"
export ALLOW_AZURE_LOADTEST_SEED=1
export LOADTEST_PASSWORD='LoadTestPass1234'
npm run loadtest:seed
```

Seed **refuses** to run unless `ALLOW_AZURE_LOADTEST_SEED=1`.

Re-seed only if users/class are missing or you intentionally reset passwords.

### 2. Prefetch JWTs (~2–3 min)

```bash
export BASE_URL LOADTEST_PASSWORD LOADTEST_STUDENT_COUNT=10
npm run loadtest:prefetch
```

Writes `scripts/loadtest/tokens.json` (teacher + students 01–10).  
If a login fails with `ECONNRESET` or `429`, wait ~30s and re-run prefetch.

### 3. Publish a **fresh** graded worksheet

Reuse of an old assignment mixes prior COMPLETED/FAILED rows into the grading hub and muddies monitoring. Prefer a **new** publish each monitored run.

1. Open the SWA → log in as `loadtest.teacher@vedora.load` / `LoadTestPass1234`.
2. Open **Load Test Class 50**.
3. Upload / create worksheet from `scripts/loadtest/fixtures/assignment.pdf`, enable AI grading, **Publish to class**.
4. OCR/extract can take several minutes.
5. Copy `ASSIGNMENT_ID` from the URL:  
   `/app/teacher/classes/loadtest-class-50/assignments/<ASSIGNMENT_ID>/grading`

```bash
export ASSIGNMENT_ID='paste-uuid-here'
export CLASS_ID=loadtest-class-50
```

### 4. Human SPA — stage only (do not submit yet)

1. Incognito / separate browser: `loadtest.student.11@vedora.load` / `LoadTestPass1234`.
2. Go **Classes → Load Test Class 50 → Homework** (not the home dashboard alone).
3. Open the **new** assignment. Stay on the attempt page. **Do not submit** until the monitor shows **PROCESSING**.

### 5. Snapshot + live monitor (terminal A)

```bash
mkdir -p artifacts/load-tests
npm run loadtest:snapshot -- before

export BASE_URL CLASS_ID ASSIGNMENT_ID
npm run loadtest:monitor
```

Monitor polls the teacher grading hub + Postgres/ACA proxies every ~10s → `artifacts/load-tests/live-status.json`.

### 6. k6 (terminal B)

Run k6 from `scripts/loadtest/` so `tokens.json` and `fixtures/*.pdf` resolve (k6 opens paths relative to the script).

```bash
K6_BIN="${K6_BIN:-k6}"
mkdir -p artifacts/load-tests
OUT="artifacts/load-tests/p10-$(date -u +%Y%m%dT%H%M%SZ).json"

cd scripts/loadtest
$K6_BIN run \
  -e BASE_URL="$BASE_URL" \
  -e CLASS_ID="$CLASS_ID" \
  -e ASSIGNMENT_ID="$ASSIGNMENT_ID" \
  -e ENABLE_SUBMIT=true \
  -e ENABLE_AI_GRADING_VUS=10 \
  -e VUS=10 -e RAMP=1m -e HOLD=15m \
  -e GRADING_TIMEOUT_SEC=900 \
  -e LOADTEST_TOKENS_PATH=tokens.json \
  -e SOLUTION_A=fixtures/solution-a.pdf \
  -e SOLUTION_B=fixtures/solution-b.pdf \
  --out "json=../../$OUT" \
  classroom-load.js
```

k6 refreshes JWTs periodically (~10m) to avoid access-token expiry during the hold.

### 7. Human submit at peak

When `loadtest:monitor` shows several **PROCESSING** (or submits done and AI running):

1. Upload your PDF as student.11 and submit.
2. Note lag: portal feel, upload/submit spinner, grading progress UI, errors/hangs.

### 8. Snapshot after

```bash
npm run loadtest:snapshot -- after
```

Stop the monitor (Ctrl+C) when finished.

---

## Success criteria

| Signal | Target |
|--------|--------|
| k6 `submit_ok` | **10 / 10** |
| Hub for this `ASSIGNMENT_ID` | ~11 focus rows (10 k6 + human); others may stay NOT_SUBMITTED |
| AI grading | Prefer mostly **COMPLETED**; inspect `gradingError` on FAILED |
| Postgres | CPU/connections stable; no crash loops |
| Log Analytics | Under daily cap (`RespectQuota`, not `OverQuota`) |

### Known noise (usually OK)

- Elevated `http_req_failed` during the browse hold (often JWT refresh / 401 on portal GETs).
- High `refresh_fail` counters while still getting **10/10 submits** and grading finishing.
- Prior Test1 runs had ~half FAILED with “Failed to get structured output after 3 attempts” under AOAI pressure; a **fresh** worksheet and healthy TPM make COMPLETED more likely.

---

## Troubleshooting

| Symptom | What to try |
|---------|-------------|
| Prefetch `429` | Increase gap (`LOADTEST_LOGIN_GAP_MS=15000`) or wait a minute; auth is ~5/min/IP |
| Prefetch `ECONNRESET` | Retry prefetch; check backend ACA is up |
| Login hang / cold start | Backend may be recovering; wait or check ACA revisions |
| Seed can’t connect to Postgres | Update firewall rule with `-s mathema-pg-mpcjrbbnq3n5s` and your current IP |
| `tokens.json` missing / expired | Re-run `npm run loadtest:prefetch` shortly before k6 |
| k6 can’t open PDF / tokens | `cd scripts/loadtest` before `k6 run` (relative paths) |
| Human sees no homework | Use **Classes → Load Test Class 50 → Homework**, not only home |
| Many AI FAILED / OCR 429 | Raise TPM on marking (`gpt-5-mini`) and OCR (`gpt-5.4-mini`) deployments; prefer fresh assignment; avoid overlapping huge grading recovery |
| Monitor hub empty / 401 | Teacher token expired — refresh via prefetch or wait for monitor refresh; confirm `ASSIGNMENT_ID` |
| LA `OverQuota` | Stop the test; raise or wait for daily reset |

---

## Live monitoring surfaces

| Surface | What |
|---------|------|
| `npm run loadtest:monitor` | Hub status counts, per-student snippets, Postgres CPU/connections, ACA replicas, LA GB |
| `live-status.json` | Machine-readable snapshot |
| `snapshot-azure.sh` | Before/after Postgres + LA (+ cost query if CLI supports it) |

Cost Management $ for Postgres often **lags hours–day**; live CPU/connections are the useful wartime signals.

---

## Files

| Path | Purpose |
|------|---------|
| `seed-loadtest-users.ts` | Upsert **2 teachers** + students + classes (gated) |
| `prefetch-tokens.cjs` | Slow login → `tokens.json` (teacher + teacher2 + N students) |
| `issue-loadtest-tokens.cjs` | Mint ~2h access JWTs from DB + `JWT_ACCESS_SECRET` (p150 hub; no login) |
| `classroom-load.js` | Legacy p10 k6 submit + grade poll |
| `mixed-site-load.js` | **p20 hybrid** k6: browse / submit / teacher light / teacher heavy |
| `login-hub-load.js` | **p150** k6: `MODE=login-storm` or `MODE=hub` (no submit/AI) |
| `traces/spa-api-sequences.md` | SPA-equivalent API call order encoded in k6 |
| `browser-cohort/` | Playwright 5-session SPA cohort |
| `smoke-mixed.cjs` | Local harness smoke (`npm run loadtest:mixed:smoke`) |
| `smoke-p150.cjs` | p150 file + k6 inspect (`npm run loadtest:p150:smoke`) |
| `live-monitor.cjs` | Live hub / Azure proxies (`ASSIGNMENT_ID` optional) |
| `snapshot-azure.sh` | Before/after Azure snapshot |
| `fixtures/*.pdf` | Assignment + solution papers |
| `.env.example` | Env reference |
| `.gitignore` | Ignores `tokens.json`, `.env`, local manifests |

## npm helpers

```bash
npm run loadtest:seed         # needs ALLOW_AZURE_LOADTEST_SEED=1 + DATABASE_URL
npm run loadtest:prefetch     # LOADTEST_STUDENT_COUNT=20 for hybrid
npm run loadtest:issue-tokens # p150 hub JWTs (DATABASE_URL + JWT_ACCESS_SECRET)
npm run loadtest:mixed:smoke  # file + k6 inspect checks
npm run loadtest:p150:smoke   # p150 file + k6 inspect
npm run loadtest:browsers     # Playwright cohort
npm run loadtest:snapshot     # before | after
npm run loadtest:monitor      # Azure infra; grading hub only if ASSIGNMENT_ID set
```

## Scaling note

Seed creates up to 50 students (configurable). Default monitored **p10** scenario is **VUS=10**. For **p20 hybrid**, use the section below — AI cost and AOAI rate limits still scale with concurrent grading (keep submitters ≤4–5).

---

## p20 hybrid (mixed site load — recommended)

Simulates ~**20 concurrent people**: **15 k6 API VUs** (SPA-equivalent sequences + optional SWA asset warm) plus **5 Playwright browsers** on the real website. Submit/AI is a minority.

### Persona mix

| Actor | Count | Channel |
|-------|-------|---------|
| Student browse | 7 k6 + 3 browsers | API + UI |
| Student submit | 4 k6 + 1 browser | API + UI (staggered) |
| Teacher light | 2 k6 | teacher1 on class-50, teacher2 on class-teacher2 |
| Teacher heavy | 1 k6 | one `quick-generate` on class-50 |

### How to know it succeeded vs failed

| Signal | Success | Problem |
|--------|---------|---------|
| `npm run loadtest:mixed:smoke` | prints `Smoke PASSED` | missing files / k6 / tokens shape |
| k6 summary | `http_req_failed < 15%`, light API p95 under threshold, `submit_ok` ≈ submitters when enabled | high fail rate, many `submit_fail` / `teacher_heavy_fail` |
| `artifacts/load-tests/p20-hybrid-*.json` | written by k6 `--out json=` | k6 crashed / wrong cwd |
| `browser-cohort-report.json` | `okCount` = `BROWSER_COUNT`, steps `login`/`open_*` ok | `failCount > 0`, screenshots `browser-*-fail.png` |
| `live-status.json` (Azure) | hub shows PROCESSING→COMPLETED without Nest 5xx storm | auth 401/429, empty hub, ACA/Postgres red |

### 1) Seed + prefetch (once / when adding teacher2)

```bash
export ALLOW_AZURE_LOADTEST_SEED=1
export DATABASE_URL='...'   # local or Azure
export LOADTEST_STUDENT_COUNT=20
npm run loadtest:seed

export BASE_URL='http://127.0.0.1:4000/api/v1'   # or Azure API
npm run loadtest:prefetch
npm run loadtest:mixed:smoke
```

### 2) Local API smoke (no AI submit)

```bash
# Nest + Vite running locally; tokens.json present
export BASE_URL='http://127.0.0.1:4000/api/v1'
export SPA_BASE_URL='http://127.0.0.1:5173'
export CLASS_ID=loadtest-class-50
export CLASS2_ID=loadtest-class-teacher2
export ASSIGNMENT_ID=''          # optional for browse-only
export ENABLE_SUBMIT=false
export ENABLE_TEACHER_HEAVY=false
K6_BIN="${K6_BIN:-k6}"
(
  cd scripts/loadtest &&
  "$K6_BIN" run \
    -e BASE_URL="$BASE_URL" \
    -e SPA_BASE_URL="$SPA_BASE_URL" \
    -e CLASS_ID="$CLASS_ID" \
    -e CLASS2_ID="$CLASS2_ID" \
    -e ENABLE_SUBMIT=false \
    -e ENABLE_TEACHER_HEAVY=false \
    -e VUS_BROWSE=3 -e VUS_SUBMIT=0 -e VUS_TEACHER_LIGHT=2 -e VUS_TEACHER_HEAVY=0 \
    -e RAMP=10s -e HOLD=1m \
    -e LOADTEST_TOKENS_PATH=tokens.json \
    mixed-site-load.js
)
```

Optional local browsers (2):

```bash
BROWSER_COUNT=2 ENABLE_SUBMIT=false HOLD_MS=15000 SPA_BASE_URL="$SPA_BASE_URL" \
  CLASS_ID="$CLASS_ID" npm run loadtest:browsers
```

### 3) Azure full hybrid

```bash
export BASE_URL="https://$(az containerapp show -g matheo-prod -n mathema-backend --query properties.configuration.ingress.fqdn -o tsv)/api/v1"
export SPA_BASE_URL="https://$(az staticwebapp show -g matheo-prod -n mathema-swa --query defaultHostname -o tsv)"
export LOADTEST_STUDENT_COUNT=20
npm run loadtest:prefetch

# Publish worksheet on Load Test Class 50 (SPA or publish-local-assignment.cjs)
export CLASS_ID=loadtest-class-50
export ASSIGNMENT_ID='paste-uuid'

mkdir -p artifacts/load-tests
npm run loadtest:snapshot -- before
# Terminal A
npm run loadtest:monitor

# Terminal B — k6 (~15 VUs)
OUT="artifacts/load-tests/p20-hybrid-$(date -u +%Y%m%dT%H%M%SZ).json"
(
  cd scripts/loadtest &&
  k6 run \
    -e BASE_URL="$BASE_URL" \
    -e SPA_BASE_URL="$SPA_BASE_URL" \
    -e CLASS_ID="$CLASS_ID" \
    -e CLASS2_ID=loadtest-class-teacher2 \
    -e ASSIGNMENT_ID="$ASSIGNMENT_ID" \
    -e ENABLE_SUBMIT=true \
    -e ENABLE_TEACHER_HEAVY=true \
    -e VUS_BROWSE=7 -e VUS_SUBMIT=4 -e VUS_TEACHER_LIGHT=2 -e VUS_TEACHER_HEAVY=1 \
    -e RAMP=1m -e HOLD=15m \
    -e SUBMIT_STAGGER_SEC=20 \
    -e GRADING_TIMEOUT_SEC=900 \
    -e LOADTEST_TOKENS_PATH=tokens.json \
    -e SOLUTION_A=fixtures/solution-a.pdf \
    -e SOLUTION_B=fixtures/solution-b.pdf \
    --out "json=../../$OUT" \
    mixed-site-load.js
)

# Terminal C — after k6 ramp (~1m), start browsers
BROWSER_COUNT=5 ENABLE_SUBMIT=true HOLD_MS=120000 \
  SPA_BASE_URL="$SPA_BASE_URL" CLASS_ID="$CLASS_ID" ASSIGNMENT_ID="$ASSIGNMENT_ID" \
  npm run loadtest:browsers

npm run loadtest:snapshot -- after
```

Accounts: teachers `loadtest.teacher@vedora.load` + `loadtest.teacher2@vedora.load`; browsers use students **16–19**; password `LoadTestPass1234`.

---

## p150 login + class-hub (bell spike)

Replicates a school-lab **Sign-in rush**: **~150 students hit Sign in in ~30–60 seconds**, then sit on the **class hub / homework list**. **No** homework submit, **no** AI grading.

Students use **https://www.vedoraai.tech** only. Nest CORS allowlists that origin; the gray-hill `*.azurestaticapps.net` host will CORS-fail.

Two runs are required (one k6 job cannot tell the whole story):

| Run | What it measures | How |
|-----|------------------|-----|
| **A `login-storm`** | Same-minute login spike (school Wi‑Fi / this laptop) | 150 VUs `POST /auth/login` in ~30s then hub browse on 200 |
| **B `hub`** | 150 concurrent class-hub sessions once people are in | Mint ~2h JWTs (skip login) + 150 VUs browsing hub + SPA |

`POST /auth/login` is **5 requests/min per IP+email**. A 150-person NAT must **not** share one IP bucket. **429s only** if the same email retries too fast.

Prefetching 150 logins at ~13s gap takes ~33 minutes, and access tokens last **15 minutes**, so Run B **must not** use `loadtest:prefetch`. Use `loadtest:issue-tokens` instead.

### Event runbook (replicas)

Day-to-day backend is **1.0 vCPU / 2Gi**, `minReplicas=1`, `maxReplicas=5`. Azure will **not** jump 1→5 in the first 30 seconds. Before class or this retest:

```bash
npm run loadtest:prewarm    # minReplicas=5; wait until 5 are running
# 10–15 min before the bell is enough; do not start k6 until this returns
```

After class / after the test:

```bash
npm run loadtest:cooldown   # minReplicas=1
```

### Accounts

| Who | Account |
|-----|---------|
| k6 VUs 1–150 | `loadtest.student.01` … `150` |
| Human SPA | `loadtest.student.151` (and `.152`) |
| Playwright (optional) | `BROWSER_STUDENT_START=153` (students 153–155) |
| Password | `LoadTestPass1234` |

### Success vs failure

**Run A (login-storm)** — 5 warm replicas, custom domain:

| Signal | Pass | Fail |
|--------|------|------|
| Most logins first try | `login_ok` near 150; p95 **under ~8–10s** | p95 ~30s, many timeouts (`login_other_fail`) |
| `login_429` | ~0, or only the same email hammering | School-wide 429 storm |
| Human `/login` on www.vedoraai.tech | Reaches `/app`; busy copy + retry if 429/timeout | Spinner forever / CORS / blank page |
| Backend | No crash loop | Crash loop |

**Run B (hub)**

| Signal | Success | Failure |
|--------|---------|---------|
| Hub GET failure rate | under ~5–10% | lots of 401/5xx/timeouts |
| p95 `users/me`, `student/classes` | under ~2s | multi-second / growing |
| p95 class portal | under ~3s | multi-second / growing |
| Human class hub | usable | long spinners / blank hub |
| ACA replicas | stay at 5 without 5xx storm | crash loop |
| Postgres `B1ms` | CPU not pegged | CPU ~100%, connections climbing |

### 1) Smoke + seed 155

```bash
npm run loadtest:p150:smoke

MYIP=$(curl -sS https://ifconfig.me)
az postgres flexible-server firewall-rule create \
  -g matheo-prod -s mathema-pg-mpcjrbbnq3n5s \
  -n AllowLoadTestSeed \
  --start-ip-address "$MYIP" --end-ip-address "$MYIP" \
  || az postgres flexible-server firewall-rule update \
  -g matheo-prod -s mathema-pg-mpcjrbbnq3n5s \
  -n AllowLoadTestSeed \
  --start-ip-address "$MYIP" --end-ip-address "$MYIP"

export DATABASE_URL="$(az containerapp secret show -g matheo-prod -n mathema-backend --secret-name database-url --query value -o tsv)"
export ALLOW_AZURE_LOADTEST_SEED=1
export LOADTEST_PASSWORD='LoadTestPass1234'
export LOADTEST_STUDENT_COUNT=155
npm run loadtest:seed
```

### 2) Resolve URLs, pre-warm 5 replicas, snapshot, monitor

```bash
export RESOURCE_GROUP=matheo-prod
export BACKEND_APP=mathema-backend
export BASE_URL="https://$(az containerapp show -g "$RESOURCE_GROUP" -n "$BACKEND_APP" --query properties.configuration.ingress.fqdn -o tsv)/api/v1"
export SPA_BASE_URL='https://www.vedoraai.tech'
export CLASS_ID=loadtest-class-50
unset ASSIGNMENT_ID

npm run loadtest:prewarm

curl -sS "$BASE_URL/health/live" || curl -sS "${BASE_URL%/api/v1}/api/v1/health/live"

mkdir -p artifacts/load-tests
npm run loadtest:snapshot -- before
# Terminal A — infra only (does not log in)
npm run loadtest:monitor
```

### 3) Run A — login-storm (30–60s spike)

Human (or Playwright): `loadtest.student.151@vedora.load` on **https://www.vedoraai.tech/login** during the rush.

```bash
K6_BIN="${K6_BIN:-k6}"
OUT="artifacts/load-tests/p150-login-storm-$(date -u +%Y%m%dT%H%M%SZ).json"
(
  cd scripts/loadtest &&
  "$K6_BIN" run \
    -e BASE_URL="$BASE_URL" \
    -e SPA_BASE_URL="$SPA_BASE_URL" \
    -e CLASS_ID="$CLASS_ID" \
    -e MODE=login-storm \
    -e VUS=150 \
    -e RAMP=30s \
    -e HOLD=90s \
    -e LOADTEST_PASSWORD="$LOADTEST_PASSWORD" \
    --out "json=../../$OUT" \
    login-hub-load.js
)
```

Scorecard: `artifacts/load-tests/p150-scorecard.json` plus the k6 JSON.

### 4) Run B — 150 concurrent hub

Mint tokens (no `/auth/login`), then hub load. Optional 3 Playwright sessions on students 153–155 against the **custom domain**.

```bash
export JWT_ACCESS_SECRET="$(az containerapp secret show -g matheo-prod -n mathema-backend --secret-name jwt-access-secret --query value -o tsv)"
export LOADTEST_K6_COUNT=150
export LOADTEST_STUDENT_COUNT=155
npm run loadtest:issue-tokens

OUT="artifacts/load-tests/p150-hub-$(date -u +%Y%m%dT%H%M%SZ).json"
(
  cd scripts/loadtest &&
  "$K6_BIN" run \
    -e BASE_URL="$BASE_URL" \
    -e SPA_BASE_URL="$SPA_BASE_URL" \
    -e CLASS_ID="$CLASS_ID" \
    -e MODE=hub \
    -e VUS=150 \
    -e RAMP=1m \
    -e HOLD=5m \
    -e LOADTEST_TOKENS_PATH=tokens.json \
    --out "json=../../$OUT" \
    login-hub-load.js
)
```

Optional browsers (do not overlap k6 01–150). Login is per-email, so stagger can be short:

```bash
BROWSER_COUNT=3 ENABLE_SUBMIT=false BROWSER_STUDENT_START=153 HOLD_MS=120000 \
  LOGIN_STAGGER_MS=2000 SPA_BASE_URL="$SPA_BASE_URL" CLASS_ID="$CLASS_ID" \
  npm run loadtest:browsers
```

Human: already-logged-in feel as `loadtest.student.151` / `.152` on Classes → Load Test Class 50.

```bash
npm run loadtest:snapshot -- after
npm run loadtest:cooldown
```
