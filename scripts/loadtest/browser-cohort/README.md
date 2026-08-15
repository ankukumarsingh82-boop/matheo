# Browser cohort (Playwright)

Runs up to **5 real Chromium sessions** against the SPA (local Vite or Azure SWA) while k6 drives API load.

## Install browsers once

```bash
# from repo root
npx playwright install chromium
```

## Dry-run (2 browsers, no submit)

```bash
export SPA_BASE_URL='http://127.0.0.1:5173'   # or Azure SWA URL
export CLASS_ID=loadtest-class-50
export BROWSER_COUNT=2
export ENABLE_SUBMIT=false
export HOLD_MS=20000
npm run loadtest:browsers
```

## Full cohort (5 browsers)

```bash
export SPA_BASE_URL='https://<swa-hostname>'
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

Accounts used: students `16–19`, teacher `loadtest.teacher@vedora.load` (must be seeded).
