# Browser cohort (Playwright)

Runs up to **5 real Chromium sessions** against the SPA (local Vite or Azure SWA) while k6 drives API load.

## Install browsers once

```bash
# from repo root
npx playwright install chromium
```

## Dry-run (2 browsers, no submit)

```bash
export SPA_BASE_URL='https://www.vedoraai.tech'   # p150 Azure; local: http://127.0.0.1:5173
export CLASS_ID=loadtest-class-50
export BROWSER_COUNT=2
export ENABLE_SUBMIT=false
export HOLD_MS=20000
npm run loadtest:browsers
```

## Full cohort (5 browsers)

```bash
export SPA_BASE_URL='https://www.vedoraai.tech'
export CLASS_ID=loadtest-class-50
export ASSIGNMENT_ID='<uuid>'
export BROWSER_COUNT=5
export ENABLE_SUBMIT=true          # browser #4 uploads fixtures/solution-a.pdf
export ENABLE_TEACHER_HEAVY=false  # optional Quick Generate click
export LOGIN_STAGGER_MS=15000
export HOLD_MS=120000
npm run loadtest:browsers
```

Report: `artifacts/load-tests/browser-cohort-report.json`  
On failure: `artifacts/load-tests/browser-*-fail.png`

Accounts used: students starting at `BROWSER_STUDENT_START` (default **16–19** for p20). For p150 set `BROWSER_STUDENT_START=153` so k6 01–150 are free. Teacher is `loadtest.teacher@vedora.load` when `BROWSER_COUNT=5`.
