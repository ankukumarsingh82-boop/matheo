#!/usr/bin/env node
/**
 * Prefetch JWTs for load-test users.
 *
 * Auth login is throttled to ~5 requests/minute/IP on the Nest API.
 * This script spaces logins so you do not get 429s, then writes tokens.json
 * for k6 to consume (so the load test itself does not burn the login budget).
 *
 * IMPORTANT: Each login sends X-Device-Id matching what k6 will use on refresh
 * (`loadtest-k6-vu-N` / `loadtest-k6-teacher` / `loadtest-k6-teacher2`).
 *
 * Usage:
 *   BASE_URL=https://<fqdn>/api/v1 LOADTEST_STUDENT_COUNT=20 LOADTEST_PASSWORD='...' \
 *     node scripts/loadtest/prefetch-tokens.cjs
 */
const { writeFileSync } = require('fs');
const { join } = require('path');

const baseUrl = (process.env.BASE_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');
const password = process.env.LOADTEST_PASSWORD ?? 'LoadTestPass1234';
const teacherEmail = process.env.LOADTEST_TEACHER_EMAIL ?? 'loadtest.teacher@vedora.load';
const teacher2Email = process.env.LOADTEST_TEACHER2_EMAIL ?? 'loadtest.teacher2@vedora.load';
const studentCount = Number(process.env.LOADTEST_STUDENT_COUNT ?? 20);
const gapMs = Number(process.env.LOADTEST_LOGIN_GAP_MS ?? 13_000);
const outPath = process.env.LOADTEST_TOKENS_PATH ?? join(__dirname, 'tokens.json');

function studentEmail(index) {
  return `loadtest.student.${String(index + 1).padStart(2, '0')}@vedora.load`;
}

function studentDeviceId(index) {
  return `loadtest-k6-vu-${index + 1}`;
}

function teacherDeviceId() {
  return 'loadtest-k6-teacher';
}

function teacher2DeviceId() {
  return 'loadtest-k6-teacher2';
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
  console.log(`Students: ${studentCount}; teachers: 2`);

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

  await sleep(gapMs);
  const teacher2Device = teacher2DeviceId();
  process.stdout.write(`  teacher2 ${teacher2Email} (${teacher2Device}) ... `);
  const teacher2 = await login(teacher2Email, teacher2Device);
  console.log('ok');

  const payload = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    teacher,
    teacher2,
    students,
  };
  writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`\nWrote ${outPath}`);
  console.log(`students=${students.length} teacher=${teacher.email} teacher2=${teacher2.email}`);
  console.log('Pass LOADTEST_TOKENS_PATH to k6 via env or keep default path.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
