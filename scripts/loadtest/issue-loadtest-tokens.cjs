#!/usr/bin/env node
/**
 * Mint ~2h access JWTs for load-test users WITHOUT hitting POST /auth/login.
 *
 * Use for p150 MODE=hub so 150 concurrent class-hub sessions are not blocked by
 * the 5/min/IP login throttle or the 15-minute access TTL (prefetching 150
 * logins takes ~33 minutes).
 *
 * Safety: refuses unless ALLOW_AZURE_LOADTEST_SEED=1.
 * Needs DATABASE_URL + JWT_ACCESS_SECRET (same secret Nest verifies).
 *
 * Usage (repo root):
 *   ALLOW_AZURE_LOADTEST_SEED=1 \
 *   DATABASE_URL='...' JWT_ACCESS_SECRET='...' \
 *   LOADTEST_K6_COUNT=150 \
 *   npm run loadtest:issue-tokens
 */
const { createHmac } = require('crypto');
const { writeFileSync } = require('fs');
const { join } = require('path');

const serverRoot = join(__dirname, '../../server');
const { PrismaClient } = require(require.resolve('@prisma/client', { paths: [serverRoot] }));

const STUDENT_COUNT = Number(process.env.LOADTEST_STUDENT_COUNT ?? 155);
const K6_COUNT = Number(process.env.LOADTEST_K6_COUNT ?? 150);
const ACCESS_TTL_SEC = Number(process.env.LOADTEST_ACCESS_TTL_SEC ?? 2 * 60 * 60);
const TEACHER_EMAIL = process.env.LOADTEST_TEACHER_EMAIL ?? 'loadtest.teacher@vedora.load';
const TEACHER2_EMAIL = process.env.LOADTEST_TEACHER2_EMAIL ?? 'loadtest.teacher2@vedora.load';
const OUT_PATH = process.env.LOADTEST_TOKENS_PATH ?? join(__dirname, 'tokens.json');
const SECRET = process.env.JWT_ACCESS_SECRET || '';

function studentEmail(index) {
  return `loadtest.student.${String(index + 1).padStart(2, '0')}@vedora.load`;
}

function studentDeviceId(index) {
  return `loadtest-k6-vu-${index + 1}`;
}

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buf.toString('base64url');
}

function signAccessToken(userId) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ sub: userId, iat: now, exp: now + ACCESS_TTL_SEC }));
  const sig = b64url(createHmac('sha256', SECRET).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${sig}`;
}

function tokenRow(email, deviceId, userId) {
  return {
    email,
    deviceId,
    userId,
    accessToken: signAccessToken(userId),
    refreshToken: null,
    minted: true,
    expiresInSec: ACCESS_TTL_SEC,
  };
}

async function main() {
  if (process.env.ALLOW_AZURE_LOADTEST_SEED !== '1') {
    console.error(
      'Refusing to mint tokens. Set ALLOW_AZURE_LOADTEST_SEED=1 to confirm you intend to issue load-test JWTs.',
    );
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required.');
    process.exitCode = 1;
    return;
  }
  if (!SECRET) {
    console.error('JWT_ACCESS_SECRET is required (az containerapp secret show … jwt-access-secret).');
    process.exitCode = 1;
    return;
  }
  if (!Number.isFinite(K6_COUNT) || K6_COUNT < 1 || K6_COUNT > 200) {
    console.error('LOADTEST_K6_COUNT must be between 1 and 200.');
    process.exitCode = 1;
    return;
  }
  if (K6_COUNT > STUDENT_COUNT) {
    console.error(`LOADTEST_K6_COUNT (${K6_COUNT}) cannot exceed LOADTEST_STUDENT_COUNT (${STUDENT_COUNT}).`);
    process.exitCode = 1;
    return;
  }

  const prisma = new PrismaClient();
  try {
    const emails = [];
    for (let i = 0; i < K6_COUNT; i += 1) emails.push(studentEmail(i));
    emails.push(TEACHER_EMAIL, TEACHER2_EMAIL);

    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true, email: true, role: true, deletedAt: true },
    });
    const byEmail = new Map(users.map((u) => [u.email, u]));

    const missing = emails.filter((e) => !byEmail.get(e) || byEmail.get(e).deletedAt);
    if (missing.length) {
      console.error(`Missing or deactivated users (${missing.length}). Re-run loadtest:seed.`);
      console.error(missing.slice(0, 20).join('\n'));
      process.exitCode = 1;
      return;
    }

    const students = [];
    for (let i = 0; i < K6_COUNT; i += 1) {
      const email = studentEmail(i);
      const user = byEmail.get(email);
      students.push(tokenRow(email, studentDeviceId(i), user.id));
    }

    const teacher = tokenRow(TEACHER_EMAIL, 'loadtest-k6-teacher', byEmail.get(TEACHER_EMAIL).id);
    const teacher2 = tokenRow(TEACHER2_EMAIL, 'loadtest-k6-teacher2', byEmail.get(TEACHER2_EMAIL).id);

    const payload = {
      generatedAt: new Date().toISOString(),
      source: 'issue-loadtest-tokens',
      accessTtlSec: ACCESS_TTL_SEC,
      k6StudentCount: K6_COUNT,
      seededStudentCount: STUDENT_COUNT,
      teacher,
      teacher2,
      students,
    };
    writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2));
    console.log(`Wrote ${OUT_PATH}`);
    console.log(`students=${students.length} ttlSec=${ACCESS_TTL_SEC} teacher=${teacher.email}`);
    console.log('These JWTs skip /auth/login. Do not commit tokens.json.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
