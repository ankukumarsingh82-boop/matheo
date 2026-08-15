#!/usr/bin/env node
/**
 * Publish Class 6 unit-test images (multi-page) for the live load test.
 */
const fs = require('fs');
const path = require('path');

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID || 'loadtest-class-50';
const TOKENS_PATH = process.env.LOADTEST_TOKENS_PATH || path.join(__dirname, 'tokens.json');
const TITLE = process.env.ASSIGNMENT_TITLE || 'Class 6 Unit Test (2026-27) MM10';
const FILES = (
  process.env.ASSIGNMENT_IMAGES ||
  [
    path.join(__dirname, 'fixtures/unit-test-class6/qpaper-p1.png'),
    path.join(__dirname, 'fixtures/unit-test-class6/qpaper-p2.png'),
  ].join(',')
)
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

function deviceId() {
  return 'loadtest-publish-unit-test';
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
      if (event.type === 'error') throw new Error(event.message || 'Extraction error');
      if (event.type === 'worksheet_draft_result') worksheet = event.data;
    }
  }
  process.stdout.write('\n');
  if (!worksheet?.id) throw new Error('No worksheet_draft_result in extract stream');
  return worksheet;
}

async function main() {
  const tokens = JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  const accessToken = tokens.teacher?.accessToken;
  if (!accessToken) throw new Error('tokens.json missing teacher.accessToken — run prefetch');

  for (const f of FILES) {
    if (!fs.existsSync(f)) throw new Error(`Missing ${f}`);
  }

  console.log(`Publishing ${FILES.length} page(s) → ${BASE_URL} class ${CLASS_ID}`);
  const form = new FormData();
  for (const f of FILES) {
    const buf = fs.readFileSync(f);
    form.append('files', new Blob([buf], { type: 'image/png' }), path.basename(f));
  }
  form.append('title', TITLE);
  form.append('sourceKind', 'TEACHER_UPLOAD');
  form.append('subject', 'Mathematics');
  // Local DB may not yet include CLASS_6 enum — use class grade (loadtest = CLASS_12).
  form.append('gradeLevel', process.env.ASSIGNMENT_GRADE_LEVEL || 'CLASS_12');
  form.append('chapterLabel', 'Unit Test Patterns Geometry Angles');

  console.log('1) Upload + extract (several minutes)…');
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
  console.log(`   worksheet ${worksheet.id}`);

  console.log('2) publish-prep…');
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
  if (!prepRes.ok) throw new Error(`publish-prep ${prepRes.status}: ${await prepRes.text()}`);
  const prep = (await prepRes.json()).data ?? (await prepRes.json());
  const questions = prep.questions || [];
  if (!questions.length) throw new Error('No questions from extract');

  // Use suggested marks when present (paper is MM 10 across ~8 Qs)
  const marks = questions.map((q) => ({
    worksheetQuestionId: q.id,
    maxMarks: Number(q.suggestedMarks ?? q.marks ?? 1) || 1,
  }));
  const total = marks.reduce((s, m) => s + m.maxMarks, 0);
  console.log(`   ${questions.length} questions, totalMarks=${total}`);

  console.log('3) Publish…');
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
        note: 'Live load test — Class 6 unit test photos',
      }),
    },
  );
  if (!publishRes.ok) throw new Error(`publish ${publishRes.status}: ${await publishRes.text()}`);
  const assignment = (await publishRes.json()).data;
  const out = {
    classId: CLASS_ID,
    worksheetId: worksheet.id,
    assignmentId: assignment.id,
    title: assignment.title || TITLE,
    questionCount: questions.length,
    totalMarks: total,
    publishedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(__dirname, 'last-assignment.json'), JSON.stringify(out, null, 2));
  console.log('\nPublished.');
  console.log(`ASSIGNMENT_ID=${assignment.id}`);
}

main().catch((err) => {
  console.error('Publish failed:', err.message || err);
  process.exit(1);
});
