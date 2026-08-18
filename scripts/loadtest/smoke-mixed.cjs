#!/usr/bin/env node
/**
 * Local smoke checks for the p20 hybrid harness (no Azure required).
 *
 * - Verifies required files exist
 * - Ensures tokens.json shape (or writes a dry stub if MISSING and SMOKE_STUB_TOKENS=1)
 * - Runs `k6 inspect` on mixed-site-load.js when k6 is on PATH
 *
 * Usage: npm run loadtest:mixed:smoke
 */
const { existsSync, readFileSync, writeFileSync, mkdirSync } = require('fs');
const { join } = require('path');
const { spawnSync } = require('child_process');

const root = join(__dirname);
const repoRoot = join(__dirname, '../..');
let failed = 0;

function ok(msg) {
  console.log(`  ✓ ${msg}`);
}
function bad(msg) {
  console.error(`  ✗ ${msg}`);
  failed += 1;
}

console.log('p20 hybrid smoke checks\n');

const required = [
  'mixed-site-load.js',
  'classroom-load.js',
  'login-hub-load.js',
  'issue-loadtest-tokens.cjs',
  'seed-loadtest-users.ts',
  'prefetch-tokens.cjs',
  'traces/spa-api-sequences.md',
  'browser-cohort/run-cohort.mjs',
  'browser-cohort/README.md',
  'fixtures/solution-a.pdf',
  'fixtures/solution-b.pdf',
];
for (const rel of required) {
  const p = join(root, rel);
  if (existsSync(p)) ok(`found ${rel}`);
  else bad(`missing ${rel}`);
}

const tokensPath = join(root, 'tokens.json');
if (process.env.SMOKE_STUB_TOKENS === '1') {
  const stub = {
    generatedAt: new Date().toISOString(),
    baseUrl: 'http://127.0.0.1:4000/api/v1',
    teacher: {
      email: 'loadtest.teacher@vedora.load',
      deviceId: 'loadtest-k6-teacher',
      accessToken: 'stub',
      refreshToken: null,
    },
    teacher2: {
      email: 'loadtest.teacher2@vedora.load',
      deviceId: 'loadtest-k6-teacher2',
      accessToken: 'stub',
      refreshToken: null,
    },
    students: Array.from({ length: 20 }, (_, i) => ({
      email: `loadtest.student.${String(i + 1).padStart(2, '0')}@vedora.load`,
      deviceId: `loadtest-k6-vu-${i + 1}`,
      accessToken: 'stub',
      refreshToken: null,
    })),
  };
  writeFileSync(tokensPath, JSON.stringify(stub, null, 2));
  ok('wrote stub tokens.json (SMOKE_STUB_TOKENS=1) for inspect');
} else if (existsSync(tokensPath)) {
  try {
    const t = JSON.parse(readFileSync(tokensPath, 'utf8'));
    if (!t.teacher?.accessToken) bad('tokens.json missing teacher.accessToken');
    else ok('tokens.json has teacher');
    if (!t.teacher2?.accessToken) bad('tokens.json missing teacher2.accessToken (re-run prefetch)');
    else ok('tokens.json has teacher2');
    const n = (t.students || []).length;
    if (n < 11) bad(`tokens.json students=${n} (want ≥11 for hybrid; prefer 20)`);
    else ok(`tokens.json students=${n}`);
  } catch (e) {
    bad(`tokens.json parse error: ${e.message}`);
  }
} else {
  bad('tokens.json missing — run npm run loadtest:prefetch (or SMOKE_STUB_TOKENS=1 for inspect-only)');
}

const k6Candidates = [
  process.env.K6_BIN,
  'k6',
  join(repoRoot, 'artifacts/bin/k6'),
].filter(Boolean);

let k6Bin = null;
for (const c of k6Candidates) {
  const r = spawnSync(c, ['version'], { encoding: 'utf8' });
  if (r.status === 0) {
    k6Bin = c;
    ok(`k6 available (${c}): ${(r.stdout || r.stderr || '').split('\n')[0]}`);
    break;
  }
}
if (!k6Bin) {
  bad('k6 not found on PATH (install k6 or set K6_BIN) — script syntax not inspected');
} else if (existsSync(tokensPath)) {
  const r = spawnSync(
    k6Bin,
    ['inspect', '--execution-requirements', 'mixed-site-load.js'],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        LOADTEST_TOKENS_PATH: 'tokens.json',
        // Browse-only inspect profile (avoid zero-VU ramping scenario errors)
        ENABLE_SUBMIT: 'false',
        ENABLE_TEACHER_HEAVY: 'false',
        VUS_BROWSE: '3',
        VUS_SUBMIT: '0',
        VUS_TEACHER_LIGHT: '2',
        VUS_TEACHER_HEAVY: '0',
        RAMP: '10s',
        HOLD: '1m',
      },
    },
  );
  if (r.status === 0) ok('k6 inspect mixed-site-load.js OK');
  else {
    bad(`k6 inspect failed:\n${r.stderr || r.stdout}`);
  }
}

// Playwright resolve
try {
  require.resolve('playwright', { paths: [repoRoot] });
  ok('playwright module resolvable from repo root');
} catch {
  bad('playwright not installed — npm install at repo root / npx playwright install chromium');
}

mkdirSync(join(repoRoot, 'artifacts/load-tests'), { recursive: true });
ok('artifacts/load-tests/ ready');

console.log('');
if (failed) {
  console.error(`Smoke FAILED (${failed} issue(s))`);
  process.exitCode = 1;
} else {
  console.log('Smoke PASSED — next: local k6 HOLD with ENABLE_SUBMIT=false, then Azure hybrid.');
}
