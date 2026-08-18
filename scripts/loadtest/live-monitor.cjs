#!/usr/bin/env node
/**
 * Live war-room monitor for Azure load tests.
 *
 * Always polls Postgres / ACA / Log Analytics proxies.
 * If ASSIGNMENT_ID is set (p10/p20), also polls the teacher grading hub.
 * If ASSIGNMENT_ID is empty (p150 login+hub), Azure infra only — does not
 * call POST /auth/login (would steal the 5/min/IP login budget).
 *
 * Usage (repo root):
 *   BASE_URL=https://.../api/v1 \
 *   CLASS_ID=loadtest-class-50 \
 *   ASSIGNMENT_ID=... \          # optional
 *   npm run loadtest:monitor
 */
const { execFileSync } = require('child_process');
const { readFileSync, writeFileSync, mkdirSync, existsSync } = require('fs');
const { join } = require('path');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID ?? 'loadtest-class-50';
const ASSIGNMENT_ID = process.env.ASSIGNMENT_ID ?? '';
const INTERVAL_MS = Number(process.env.LOADTEST_MONITOR_INTERVAL_MS ?? 10_000);
const RG = process.env.RESOURCE_GROUP ?? 'matheo-prod';
const BACKEND = process.env.BACKEND_APP ?? 'mathema-backend';
const CORRECTOR = process.env.CORRECTOR_APP ?? 'mathema-corrector';
const LOGS_WS = process.env.LOG_ANALYTICS_NAME ?? 'mathema-logs';
const PG_SERVER = process.env.POSTGRES_SERVER ?? 'mathema-pg-mpcjrbbnq3n5s';
const TOKENS_PATH = process.env.LOADTEST_TOKENS_PATH ?? join(__dirname, 'tokens.json');
const OUT_DIR = process.env.LOADTEST_SNAPSHOT_DIR ?? join(process.cwd(), 'artifacts/load-tests');
const OUT_JSON = join(OUT_DIR, 'live-status.json');

function azJson(args) {
  try {
    const out = execFileSync('az', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function azTsv(args) {
  try {
    return execFileSync('az', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function loadTeacherAuth() {
  if (!existsSync(TOKENS_PATH)) {
    throw new Error(`Missing ${TOKENS_PATH} — run prefetch first`);
  }
  const bag = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
  if (!bag.teacher?.accessToken) throw new Error('tokens.json missing teacher.accessToken');
  return {
    accessToken: bag.teacher.accessToken,
    refreshToken: bag.teacher.refreshToken ?? null,
    // Must match the deviceId used at login/prefetch (fingerprint), not a monitor-only id.
    deviceId: bag.teacher.deviceId || 'loadtest-k6-teacher',
    email: bag.teacher.email || process.env.LOADTEST_TEACHER_EMAIL || 'loadtest.teacher@vedora.load',
  };
}

async function loginTeacher(auth) {
  const password = process.env.LOADTEST_PASSWORD || 'LoadTestPass1234';
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Device-Id': auth.deviceId || 'loadtest-k6-teacher',
    },
    body: JSON.stringify({ email: auth.email, password }),
  });
  if (!res.ok) return auth;
  const body = await res.json().catch(() => ({}));
  const data = body.data ?? body;
  if (data.accessToken) {
    auth.accessToken = data.accessToken;
    if (data.refreshToken) auth.refreshToken = data.refreshToken;
  }
  return auth;
}

async function refreshAuth(auth) {
  if (!auth.refreshToken) return loginTeacher(auth);
  const res = await fetch(`${BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Device-Id': auth.deviceId || 'loadtest-k6-teacher',
    },
    body: JSON.stringify({ refreshToken: auth.refreshToken }),
  });
  if (!res.ok) {
    // Refresh fingerprint mismatch / expired refresh → re-login so monitor keeps working.
    return loginTeacher(auth);
  }
  const body = await res.json().catch(() => ({}));
  const data = body.data ?? body;
  if (data.accessToken) {
    auth.accessToken = data.accessToken;
    if (data.refreshToken) auth.refreshToken = data.refreshToken;
  }
  return auth;
}

async function apiGet(auth, path) {
  const deviceId = auth.deviceId || 'loadtest-k6-teacher';
  let res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      Accept: 'application/json',
      'X-Device-Id': deviceId,
    },
  });
  if (res.status === 401) {
    auth = await refreshAuth(auth);
    res = await fetch(`${BASE_URL}${path}`, {
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        Accept: 'application/json',
        'X-Device-Id': deviceId,
      },
    });
  }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body, auth };
}

function metricLatest(metricName) {
  const end = new Date();
  const start = new Date(end.getTime() - 15 * 60 * 1000);
  const data = azJson([
    'monitor',
    'metrics',
    'list',
    '--resource',
    `/subscriptions/${azTsv(['account', 'show', '--query', 'id', '-o', 'tsv'])}/resourceGroups/${RG}/providers/Microsoft.DBforPostgreSQL/flexibleServers/${PG_SERVER}`,
    '--metric',
    metricName,
    '--interval',
    'PT1M',
    '--start-time',
    start.toISOString(),
    '--end-time',
    end.toISOString(),
    '--aggregation',
    'Average',
    '-o',
    'json',
  ]);
  try {
    const ts = data?.value?.[0]?.timeseries?.[0]?.data ?? [];
    for (let i = ts.length - 1; i >= 0; i -= 1) {
      if (ts[i].average != null) return Number(ts[i].average);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function replicaCount(appName) {
  const rows = azJson(['containerapp', 'replica', 'list', '-g', RG, '-n', appName, '-o', 'json']) ?? [];
  return Array.isArray(rows) ? rows.length : null;
}

function laUsageGbLastHour() {
  const wsId = azTsv([
    'monitor',
    'log-analytics',
    'workspace',
    'list',
    '-g',
    RG,
    '--query',
    `[?name=='${LOGS_WS}'].customerId|[0]`,
    '-o',
    'tsv',
  ]);
  if (!wsId) return null;
  const token = azTsv([
    'account',
    'get-access-token',
    '--resource',
    'https://api.loganalytics.io',
    '--query',
    'accessToken',
    '-o',
    'tsv',
  ]);
  if (!token) return null;
  try {
    const res = execFileSync(
      'curl',
      [
        '-sS',
        '-X',
        'POST',
        `https://api.loganalytics.io/v1/workspaces/${wsId}/query`,
        '-H',
        `Authorization: Bearer ${token}`,
        '-H',
        'Content-Type: application/json',
        '-d',
        JSON.stringify({
          query:
            'Usage | where TimeGenerated > ago(1h) | where IsBillable == true | summarize GB=round(sum(Quantity)/1024.0, 4)',
        }),
      ],
      { encoding: 'utf8' },
    );
    const d = JSON.parse(res);
    const row = d?.tables?.[0]?.rows?.[0];
    return row ? Number(row[0]) : null;
  } catch {
    return null;
  }
}

function postgresCostMtd() {
  // Cost Management is delayed — label clearly in output.
  const sub = azTsv(['account', 'show', '--query', 'id', '-o', 'tsv']);
  if (!sub) return null;
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const body = {
    type: 'ActualCost',
    timeframe: 'Custom',
    timePeriod: {
      from: start.toISOString().slice(0, 10),
      to: now.toISOString().slice(0, 10),
    },
    dataset: {
      granularity: 'None',
      aggregation: { totalCost: { name: 'Cost', function: 'Sum' } },
      filter: {
        dimensions: {
          name: 'ResourceType',
          operator: 'In',
          values: ['Microsoft.DBforPostgreSQL/flexibleServers'],
        },
      },
    },
  };
  try {
    const out = execFileSync(
      'az',
      [
        'cost',
        'management',
        'query',
        '--type',
        'ActualCost',
        '--scope',
        `/subscriptions/${sub}/resourceGroups/${RG}`,
        '--timeframe',
        'MonthToDate',
        '--dataset-aggregation',
        'totalCost=Sum',
        '-o',
        'json',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    // Fallback: az cost management query shape varies by CLI version — try parse
    const parsed = JSON.parse(out);
    const rows = parsed?.properties?.rows ?? parsed?.rows ?? [];
    if (rows.length && Array.isArray(rows[0])) {
      return { amount: Number(rows[0][0]), currency: 'USD', note: 'MonthToDate RG total (not Postgres-only; lag hours–day)', rawScope: 'resourceGroup' };
    }
  } catch {
    /* ignore */
  }
  void body;
  return {
    amount: null,
    currency: null,
    note: 'Cost Management query unavailable — use Portal Cost Analysis for PostgreSQL (lags hours–day)',
    portalHint: `RG ${RG} → Cost Analysis → filter Flexible Server ${PG_SERVER}`,
  };
}

function summarizeHub(hub) {
  const submissions = hub?.submissions ?? [];
  const byStatus = {};
  for (const row of submissions) {
    const s = row.gradingStatus || row.status || 'UNKNOWN';
    byStatus[s] = (byStatus[s] || 0) + 1;
  }
  return { total: submissions.length, byStatus, submissions };
}

async function enrichReports(auth, submissions) {
  const out = [];
  for (const row of submissions.slice(0, 20)) {
    const sid = row.id;
    if (!sid) continue;
    const result = await apiGet(
      auth,
      `/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submissions/${sid}/grading-result`,
    );
    auth = result.auth || auth;
    const { status, body } = result;
    const data = body.data ?? body;
    out.push({
      submissionId: sid,
      studentEmail: row.student?.email ?? data.student?.email ?? null,
      studentName: row.student?.name ?? data.student?.name ?? null,
      hubGradingStatus: row.gradingStatus ?? null,
      hubStatus: row.status ?? null,
      marksScored: row.marksScored ?? data.marksScored ?? null,
      maxMarks: row.maxMarks ?? data.maxMarks ?? null,
      resultHttp: status,
      gradingStatus: data.gradingStatus ?? row.gradingStatus ?? null,
      briefReport:
        typeof data.briefReport === 'string'
          ? data.briefReport.slice(0, 400)
          : data.briefReport ?? null,
      gradingError: data.gradingError ?? null,
    });
  }
  return { auth, out };
}

function azureInfra() {
  return {
    postgres: {
      cpu_percent: metricLatest('cpu_percent'),
      active_connections: metricLatest('active_connections'),
      memory_percent: metricLatest('memory_percent'),
      storage_percent: metricLatest('storage_percent'),
      cpu_credits_remaining: metricLatest('cpu_credits_remaining'),
    },
    aca: {
      backendReplicas: replicaCount(BACKEND),
      correctorReplicas: replicaCount(CORRECTOR),
    },
    logAnalytics: {
      billableGbLastHour: laUsageGbLastHour(),
    },
    postgresCost: postgresCostMtd(),
  };
}

function printTable(snapshot) {
  const hub = snapshot.hub;
  console.clear?.();
  console.log(`\n=== Load-test live monitor @ ${snapshot.generatedAt} ===`);
  console.log(
    snapshot.assignmentId
      ? `Assignment ${snapshot.assignmentId}  Class ${CLASS_ID}`
      : `Infra-only (no ASSIGNMENT_ID)  Class ${CLASS_ID}`,
  );
  if (hub) {
    console.log(
      `Hub submissions: ${hub.total}  statuses: ${JSON.stringify(hub.byStatus)}`,
    );
  } else {
    console.log('Grading hub: skipped (p150 login/hub — no submit/AI).');
  }
  console.log(
    `Postgres cpu%=${snapshot.postgres.cpu_percent} conn=${snapshot.postgres.active_connections} mem%=${snapshot.postgres.memory_percent} storage%=${snapshot.postgres.storage_percent} credits=${snapshot.postgres.cpu_credits_remaining}`,
  );
  console.log(
    `ACA backendReplicas=${snapshot.aca.backendReplicas} correctorReplicas=${snapshot.aca.correctorReplicas}  LA_1h_GB=${snapshot.logAnalytics.billableGbLastHour}`,
  );
  console.log(`DB cost (lagged): ${JSON.stringify(snapshot.postgresCost)}`);
  if (snapshot.reports && snapshot.reports.length) {
    console.log('\nStudents / reports:');
    for (const r of snapshot.reports) {
      const marks =
        r.marksScored != null ? `${r.marksScored}/${r.maxMarks ?? '?'}` : '—';
      const snippet = (r.briefReport || r.gradingError || '').replace(/\s+/g, ' ').slice(0, 80);
      console.log(
        `  ${(r.studentEmail || r.submissionId || '?').padEnd(36)} ${String(r.gradingStatus || r.hubGradingStatus || '?').padEnd(12)} ${marks.padEnd(10)} ${snippet}`,
      );
    }
  }
  console.log(`\nWrote ${OUT_JSON}`);
  console.log(`${snapshot.humanUxReminder}\n`);
}

async function tick(auth) {
  const infra = azureInfra();
  let hub = null;
  let hubHttp = null;
  let reports = [];

  if (ASSIGNMENT_ID && auth) {
    auth = await refreshAuth(auth);
    const hubRes = await apiGet(
      auth,
      `/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/grading`,
    );
    auth = hubRes.auth || auth;
    hubHttp = hubRes.status;
    const hubData = hubRes.body.data ?? hubRes.body;
    hub = summarizeHub(hubData);
    const enriched = await enrichReports(auth, hub.submissions);
    auth = enriched.auth;
    reports = enriched.out;
  }

  const snapshot = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    classId: CLASS_ID,
    assignmentId: ASSIGNMENT_ID || null,
    hubHttp,
    hub,
    reports,
    ...infra,
    humanUxReminder: ASSIGNMENT_ID
      ? 'At peak PROCESSING, submit in the SPA as loadtest.student.11@vedora.load (not used by k6).'
      : 'p150: human SPA as loadtest.student.151@vedora.load (Run A login feel; Run B class hub). Do not use 01–150.',
  };

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(snapshot, null, 2));
  printTable(snapshot);
  return auth;
}

async function main() {
  let auth = null;
  if (ASSIGNMENT_ID) {
    auth = loadTeacherAuth();
    console.log(`Monitoring grading hub + Azure infra every ${INTERVAL_MS}ms → ${OUT_JSON}`);
  } else {
    console.log(`Monitoring Azure infra only (no ASSIGNMENT_ID) every ${INTERVAL_MS}ms → ${OUT_JSON}`);
    console.log('Will not call /auth/login so p150 login-storm keeps the 5/min/IP budget.');
  }
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      auth = await tick(auth);
    } catch (error) {
      console.error(`[monitor] ${(error && error.message) || error}`);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
