#!/usr/bin/env node
/**
 * Local smoke checks for the p150 login + class-hub harness (no Azure required).
 *
 * Usage: npm run loadtest:p150:smoke
 */
const { existsSync, writeFileSync, unlinkSync, mkdirSync } = require('fs');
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

console.log('p150 login-hub smoke checks\n');

const required = [
  'login-hub-load.js',
  'issue-loadtest-tokens.cjs',
  'seed-loadtest-users.ts',
  'live-monitor.cjs',
  'snapshot-azure.sh',
  'scale-backend.sh',
  'traces/spa-api-sequences.md',
];
for (const rel of required) {
  const p = join(root, rel);
  if (existsSync(p)) ok(`found ${rel}`);
  else bad(`missing ${rel}`);
}

const k6Candidates = [process.env.K6_BIN, 'k6', join(repoRoot, 'artifacts/bin/k6')].filter(Boolean);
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
} else {
  const storm = spawnSync(
    k6Bin,
    ['inspect', '--execution-requirements', 'login-hub-load.js'],
    {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        MODE: 'login-storm',
        VUS: '10',
        RAMP: '10s',
        HOLD: '20s',
      },
    },
  );
  if (storm.status === 0) ok('k6 inspect login-hub-load.js MODE=login-storm OK');
  else bad(`k6 inspect login-storm failed:\n${storm.stderr || storm.stdout}`);

  const stubPath = join(root, 'tokens.p150-smoke.json');
  const stub = {
    generatedAt: new Date().toISOString(),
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
    students: Array.from({ length: 10 }, (_, i) => ({
      email: `loadtest.student.${String(i + 1).padStart(2, '0')}@vedora.load`,
      deviceId: `loadtest-k6-vu-${i + 1}`,
      accessToken: 'stub',
      refreshToken: null,
    })),
  };
  writeFileSync(stubPath, JSON.stringify(stub, null, 2));
  const hub = spawnSync(k6Bin, ['inspect', '--execution-requirements', 'login-hub-load.js'], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      MODE: 'hub',
      VUS: '10',
      RAMP: '10s',
      HOLD: '20s',
      LOADTEST_TOKENS_PATH: 'tokens.p150-smoke.json',
    },
  });
  unlinkSync(stubPath);
  if (hub.status === 0) ok('k6 inspect login-hub-load.js MODE=hub OK');
  else bad(`k6 inspect hub failed:\n${hub.stderr || hub.stdout}`);
}

mkdirSync(join(repoRoot, 'artifacts/load-tests'), { recursive: true });
ok('artifacts/load-tests/ ready');

console.log('');
if (failed) {
  console.error(`p150 smoke FAILED (${failed} issue(s))`);
  process.exitCode = 1;
} else {
  console.log('p150 smoke PASSED — next: seed 155 on Azure, then MODE=login-storm and MODE=hub.');
}
