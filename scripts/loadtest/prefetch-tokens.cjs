#!/usr/bin/env node
/**
 * Prefetch JWTs for load-test users.
 *
 * Auth login is throttled to ~5 requests/minute/IP on the Nest API.
 * This script spaces logins so you do not get 429s, then writes tokens.json
 * for k6 to consume (so the load test itself does not burn the login budget).
 *
 * IMPORTANT: Each login sends X-Device-Id matching what k6 will use on refresh
 * (`loadtest-k6-vu-N` / `loadtest-k6-teacher`). Refresh fingerprints include
 * deviceId; mismatched device ids cause 401 refresh storms.
 *
 * Usage:
 *   BASE_URL=https://<fqdn>/api/v1 LOADTEST_PASSWORD='...' node scripts/loadtest/prefetch-tokens.cjs
 */
const { writeFileSync } = require('fs');
const { join } = require('path');

const baseUrl = (process.env.BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const password = process.env.LOADTEST_PASSWORD ?? 'LoadTestPass1234';
const teacherEmail = process.env.LOADTEST_TEACHER_EMAIL ?? 'loadtest.teacher@vedora.load';
const studentCount = Number(process.env.LOADTEST_STUDENT_COUNT ?? 10);
const gapMs = Number(process.env.LOADTEST_LOGIN_GAP_MS ?? 13_000);
const outPath = process.env.LOADTEST_TOKENS_PATH ?? join(__dirname, 'tokens.json');

function studentEmail(index) {
  return `loadtest.student.${String(index + 1).padStart(2, '0')}@vedora.load`;
}

function studentDeviceId(index) {
  // k6 VU ids are 1-based and map to students[0].. via (vu-1) % length
  return `loadtest-k6-vu-${index + 1}`;
}

function teacherDeviceId() {
  return 'loadtest-k6-teacher';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function login(email, deviceId) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Device-Id': deviceId,
    },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message ?? body?.message ?? JSON.stringify(body);
    throw new Error(`Login failed for ${email}: HTTP ${res.status} ${msg}`);
  }
  const data = body.data ?? body;
  if (!data.accessToken) {
    throw new Error(`Login response missing accessToken for ${email}`);
  }
  return {
    email,
    deviceId,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken ?? null,
  };
}

async function main() {
  console.log(`Prefetching tokens from ${baseUrl}`);
  console.log(`Gap between logins: ${gapMs}ms (auth throttle is ~5/min/IP)`);

  const students = [];
  for (let i = 0; i < studentCount; i += 1) {
    const email = studentEmail(i);
    const deviceId = studentDeviceId(i);
    process.stdout.write(`  [${i + 1}/${studentCount}] ${email} (${deviceId}) ... `);
    const row = await login(email, deviceId);
    students.push(row);
    console.log('ok');
    if (i < studentCount - 1) await sleep(gapMs);
  }

  await sleep(gapMs);
  const teacherDevice = teacherDeviceId();
  process.stdout.write(`  teacher ${teacherEmail} (${teacherDevice}) ... `);
  const teacher = await login(teacherEmail, teacherDevice);
  console.log('ok');

  const payload = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    teacher,
    students,
  };
  writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`\nWrote ${outPath}`);
  console.log('Pass LOADTEST_TOKENS_PATH to k6 via env or keep default path.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
