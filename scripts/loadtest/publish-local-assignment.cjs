#!/usr/bin/env node
/**
 * Local helper: upload question paper → extract → publish for load-test class.
 *
 * Usage:
 *   BASE_URL=http://localhost:4000/api/v1 \
 *   CLASS_ID=loadtest-class-50 \
 *   node scripts/loadtest/publish-local-assignment.cjs
 */
const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID || 'loadtest-class-50';
const TOKENS_PATH = process.env.LOADTEST_TOKENS_PATH
  || path.join(__dirname, 'tokens.json');
const PDF_PATH = process.env.ASSIGNMENT_PDF
  || path.join(__dirname, 'fixtures/assignment.pdf');
const TITLE = process.env.ASSIGNMENT_TITLE || 'AmitSir Load Test Worksheet';

function deviceId() {
  return 'loadtest-publish-local';
}

async function readNdjson(response) {
  if (!response.ok || !response.body) {
    const text = await response.text();
    throw new Error(`Extract stream failed (${response.status}): ${text.slice(0, 500)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let worksheet = null;
  let lastStage = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let event;
      try {
        event = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (event.type === 'stage' || event.type === 'heartbeat') {
        lastStage = event.stage || event.node || lastStage;
        process.stdout.write(`\r  extract: ${lastStage}`.padEnd(80));
      }
      if (event.type === 'error') {
        throw new Error(event.message || 'Extraction error');
      }
      if (event.type === 'worksheet_draft_result') {
        worksheet = event.data;
      }
    }
  }

  if (buffer.trim()) {
    try {
      const event = JSON.parse(buffer.trim());
      if (event.type === 'worksheet_draft_result') worksheet = event.data;
      if (event.type === 'error') throw new Error(event.message || 'Extraction error');
    } catch (err) {
      if (err instanceof SyntaxError) {
        // ignore trailing junk
      } else {
        throw err;
      }
    }
  }

  process.stdout.write('\n');
  if (!worksheet?.id) throw new Error('No worksheet_draft_result in extract stream');
  return worksheet;
}

async function main() {
  if (!fs.existsSync(TOKENS_PATH)) {
    throw new Error(`Missing tokens at ${TOKENS_PATH}. Run npm run loadtest:prefetch first.`);
  }
  if (!fs.existsSync(PDF_PATH)) {
    throw new Error(`Missing assignment PDF at ${PDF_PATH}`);
  }

  const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  const accessToken = tokens.teacher?.accessToken;
  if (!accessToken) throw new Error('tokens.json has no teacher.accessToken');

  console.log(`Publishing from ${PDF_PATH}`);
  console.log(`API ${BASE_URL} class ${CLASS_ID}`);

  const pdf = fs.readFileSync(PDF_PATH);
  const form = new FormData();
  form.append('file', new Blob([pdf], { type: 'application/pdf' }), path.basename(PDF_PATH));
  form.append('title', TITLE);
  form.append('sourceKind', 'TEACHER_UPLOAD');
  form.append('subject', 'Mathematics');
  form.append('gradeLevel', 'CLASS_12');
  form.append('chapterLabel', 'AmitSir Load Test');

  console.log('1) Uploading + extracting questions (this can take several minutes)…');
  const extractRes = await fetch(
    `${BASE_URL}/teacher/classes/${CLASS_ID}/worksheets/upload/extract-stream`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-Device-Id': deviceId(),
      },
      body: form,
    },
  );
  const worksheet = await readNdjson(extractRes);
  console.log(`   worksheet id: ${worksheet.id}`);

  console.log('2) Fetching publish-prep…');
  const prepRes = await fetch(
    `${BASE_URL}/teacher/classes/${CLASS_ID}/worksheets/${worksheet.id}/publish-prep`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'X-Device-Id': deviceId(),
      },
    },
  );
  if (!prepRes.ok) {
    throw new Error(`publish-prep failed (${prepRes.status}): ${await prepRes.text()}`);
  }
  const prepPayload = await prepRes.json();
  const prep = prepPayload.data ?? prepPayload;
  const questions = prep.questions || [];
  if (!questions.length) throw new Error('publish-prep returned no questions');

  const MARKS_PER_Q = Number(process.env.FORCE_MARKS_PER_QUESTION || 5) || 5;
  const marks = questions.map((q) => ({
    worksheetQuestionId: q.id,
    maxMarks: MARKS_PER_Q,
  }));
  console.log(`   ${questions.length} questions, total marks ${marks.reduce((s, m) => s + m.maxMarks, 0)}`);

  console.log('3) Publishing to class…');
  const publishRes = await fetch(
    `${BASE_URL}/teacher/classes/${CLASS_ID}/worksheets/${worksheet.id}/publish`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Device-Id': deviceId(),
      },
      body: JSON.stringify({
        marks,
        autoReleaseGrades: true,
        note: 'Local load test — AmitSir fixtures',
      }),
    },
  );
  if (!publishRes.ok) {
    throw new Error(`publish failed (${publishRes.status}): ${await publishRes.text()}`);
  }
  const publishPayload = await publishRes.json();
  const assignment = publishPayload.data ?? publishPayload;
  const assignmentId = assignment.id;
  if (!assignmentId) throw new Error(`Unexpected publish response: ${JSON.stringify(publishPayload).slice(0, 400)}`);

  const out = {
    classId: CLASS_ID,
    worksheetId: worksheet.id,
    assignmentId,
    title: assignment.title || TITLE,
    publishedAt: new Date().toISOString(),
  };
  const outPath = path.join(__dirname, 'last-assignment.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log('\nPublished successfully.');
  console.log(`ASSIGNMENT_ID=${assignmentId}`);
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error('\nPublish failed:', err.message || err);
  process.exit(1);
});
