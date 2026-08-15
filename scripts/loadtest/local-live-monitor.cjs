#!/usr/bin/env node
/**
 * Local-only live monitor (no Azure CLI). Writes artifacts/load-tests/live-status.json
 * in a shape the live-dashboard.html understands, plus the full hub snapshot.
 */
const { readFileSync, writeFileSync, mkdirSync, existsSync } = require('fs');
const { join } = require('path');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID ?? 'loadtest-class-50';
const ASSIGNMENT_ID = process.env.ASSIGNMENT_ID ?? '';
const INTERVAL_MS = Number(process.env.LOADTEST_MONITOR_INTERVAL_MS ?? 5_000);
const TOKENS_PATH = process.env.LOADTEST_TOKENS_PATH ?? join(__dirname, 'tokens.json');
const OUT_DIR = process.env.LOADTEST_SNAPSHOT_DIR ?? join(process.cwd(), 'artifacts/load-tests');
const OUT_JSON = join(OUT_DIR, 'live-status.json');

function loadTeacherAuth() {
  const bag = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
  const teacher = bag.teacher ?? {};
  return {
    accessToken: teacher.accessToken,
    refreshToken: teacher.refreshToken ?? null,
    // Must match the device used at login/prefetch or refresh + hub calls 401.
    deviceId: teacher.deviceId || 'loadtest-k6-teacher',
  };
}

async function refreshAuth(auth) {
  if (!auth.refreshToken) return auth;
  const res = await fetch(`${BASE_URL}/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Device-Id': auth.deviceId || 'loadtest-k6-teacher',
    },
    body: JSON.stringify({ refreshToken: auth.refreshToken }),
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

async function apiGet(auth, path) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${auth.accessToken}`,
      Accept: 'application/json',
      'X-Device-Id': auth.deviceId || 'loadtest-k6-teacher',
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function tick(auth) {
  auth = await refreshAuth(auth);
  let hubRes = await apiGet(
    auth,
    `/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/grading`,
  );
  // Prefetch may rotate teacher JWTs while the monitor is running.
  if (hubRes.status === 401) {
    Object.assign(auth, loadTeacherAuth());
    hubRes = await apiGet(
      auth,
      `/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/grading`,
    );
  }
  const hubData = hubRes.body.data ?? hubRes.body;
  const submissions = hubData.submissions ?? [];
  const counts = { QUEUED: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 };
  for (const row of submissions) {
    const s = row.gradingStatus || 'UNKNOWN';
    if (counts[s] != null) counts[s] += 1;
    else counts[s] = (counts[s] || 0) + 1;
  }

  const reports = [];
  for (const row of submissions.slice(0, 30)) {
    const sid = row.id;
    if (!sid) continue;
    const { status, body } = await apiGet(
      auth,
      `/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submissions/${sid}/grading-result`,
    );
    const data = body.data ?? body;
    reports.push({
      id: sid,
      studentName: row.student?.name ?? data.student?.name ?? null,
      email: row.student?.email ?? data.student?.email ?? null,
      gradingStatus: data.gradingStatus ?? row.gradingStatus ?? null,
      gradingProgress: row.gradingProgress ?? data.gradingProgress ?? null,
      marksScored: row.marksScored ?? data.marksScored ?? null,
      maxMarks: row.maxMarks ?? data.maxMarks ?? null,
      gradingError: data.gradingError ?? null,
      resultHttp: status,
    });
  }

  const snapshot = {
    updatedAt: new Date().toISOString(),
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    classId: CLASS_ID,
    assignmentId: ASSIGNMENT_ID,
    hubStatus: hubRes.status,
    counts,
    submissions: reports,
    hub: {
      total: submissions.length,
      byStatus: counts,
      submissions,
    },
    reports,
  };

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_JSON, JSON.stringify(snapshot, null, 2));

  console.clear?.();
  console.log(`Live monitor @ ${snapshot.updatedAt}`);
  console.log(`Assignment ${ASSIGNMENT_ID}  hubHTTP=${hubRes.status}`);
  console.log(`counts ${JSON.stringify(counts)}`);
  for (const r of reports) {
    console.log(
      `  ${(r.email || '?').padEnd(36)} ${String(r.gradingStatus || '?').padEnd(12)} ${
        r.marksScored != null ? `${r.marksScored}/${r.maxMarks ?? '?'}` : '—'
      }`,
    );
  }
  console.log(`Wrote ${OUT_JSON}`);
  return auth;
}

async function main() {
  if (!ASSIGNMENT_ID) {
    console.error('Set ASSIGNMENT_ID');
    process.exitCode = 1;
    return;
  }
  if (!existsSync(TOKENS_PATH)) {
    console.error('Missing tokens.json');
    process.exitCode = 1;
    return;
  }
  let auth = loadTeacherAuth();
  console.log(`Local monitor → ${OUT_JSON} every ${INTERVAL_MS}ms`);
  while (true) {
    try {
      auth = await tick(auth);
    } catch (e) {
      console.error('[monitor]', e.message || e);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

main();
