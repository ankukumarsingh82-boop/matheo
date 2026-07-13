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
| `seed-loadtest-users.ts` | Upsert teacher + students + class (gated) |
| `prefetch-tokens.cjs` | Slow login → `tokens.json` (default 10 students) |
| `classroom-load.js` | k6 scenarios + JWT refresh + A/B PDF split |
| `live-monitor.cjs` | Live hub / Azure proxies |
| `snapshot-azure.sh` | Before/after Azure snapshot |
| `fixtures/*.pdf` | Assignment + solution papers |
| `.env.example` | Env reference |
| `.gitignore` | Ignores `tokens.json`, `.env`, local manifests |

## npm helpers

```bash
npm run loadtest:seed       # needs ALLOW_AZURE_LOADTEST_SEED=1 + DATABASE_URL
npm run loadtest:prefetch   # LOADTEST_STUDENT_COUNT=10
npm run loadtest:snapshot   # before | after
npm run loadtest:monitor    # needs ASSIGNMENT_ID + tokens.json
```

## Scaling note

Seed creates 50 students. Default monitored scenario is **VUS=10**. For larger runs, raise `LOADTEST_STUDENT_COUNT` / `VUS` / `ENABLE_AI_GRADING_VUS` carefully — AI cost and AOAI rate limits scale with concurrent grading.
