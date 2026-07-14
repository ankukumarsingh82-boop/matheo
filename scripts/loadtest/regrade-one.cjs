#!/usr/bin/env node
/**
 * Re-submit + poll AI grading for one load-test student (serial recovery helper).
 *
 * Usage:
 *   BASE_URL=http://localhost:4000/api/v1 \
 *   CLASS_ID=loadtest-class-50 \
 *   STUDENT_EMAIL=loadtest.student.02@vedora.load \
 *   node scripts/loadtest/regrade-one.cjs
 */
const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID || 'loadtest-class-50';
const EMAIL = process.env.STUDENT_EMAIL;
const TOKENS_PATH = process.env.LOADTEST_TOKENS_PATH || path.join(__dirname, 'tokens.json');
const PDF_PATH = process.env.SOLUTION_PDF || path.join(__dirname, 'fixtures/solution-a.pdf');
const ASSIGNMENT_ID =
  process.env.ASSIGNMENT_ID ||
  JSON.parse(fs.readFileSync(path.join(__dirname, 'last-assignment.json'), 'utf8')).assignmentId;
const POLL_MS = Number(process.env.POLL_MS || 15_000);
const TIMEOUT_MS = Number(process.env.GRADING_TIMEOUT_MS || 1_800_000);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  if (!EMAIL) throw new Error('STUDENT_EMAIL required');
  const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  const row = (tokens.students || []).find((s) => s.email === EMAIL);
  if (!row?.accessToken) throw new Error(`No token for ${EMAIL}`);
  const deviceId = row.deviceId || 'loadtest-regrade';
  const headers = {
    Authorization: `Bearer ${row.accessToken}`,
    'X-Device-Id': deviceId,
  };

  const pdf = fs.readFileSync(PDF_PATH);
  const form = new FormData();
  form.append('answerText', `regrade ${EMAIL} ${new Date().toISOString()}`);
  form.append('files', new Blob([pdf], { type: 'application/pdf' }), 'solution-a.pdf');

  console.log(`Re-submitting ${EMAIL} → assignment ${ASSIGNMENT_ID}`);
  const submitRes = await fetch(
    `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submit`,
    { method: 'POST', headers, body: form },
  );
  const submitBody = await submitRes.text();
  if (!submitRes.ok) throw new Error(`Submit ${submitRes.status}: ${submitBody.slice(0, 400)}`);
  console.log(`Submit OK (${submitRes.status})`);

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const gradeRes = await fetch(
      `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/my-grading-result`,
      { headers: { ...headers, Accept: 'application/json' } },
    );
    if (gradeRes.status !== 200) {
      console.log(`poll http ${gradeRes.status}`);
      continue;
    }
    const body = await gradeRes.json();
    const data = body.data || body;
    const status = data.gradingStatus || data.status;
    const scored = data.marksScored ?? data.score ?? '-';
    const max = data.maxMarks ?? '-';
    console.log(`  status=${status} score=${scored}/${max}`);
    if (status === 'COMPLETED') {
      console.log(`SUCCESS ${EMAIL} ${scored}/${max}`);
      return;
    }
    if (status === 'FAILED') {
      throw new Error(`Grading FAILED for ${EMAIL}: ${JSON.stringify(data.gradingError || data).slice(0, 300)}`);
    }
  }
  throw new Error(`Timed out waiting for grading of ${EMAIL}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
