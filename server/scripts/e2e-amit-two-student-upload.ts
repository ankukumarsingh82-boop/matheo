/**
 * Agent-driven AmitSir two-student E2E:
 * teacher upload → publish → start monitor → student1/2 submit.
 *
 * Usage (from matheo/server):
 *   npx ts-node scripts/e2e-amit-two-student-upload.ts
 *   npx ts-node scripts/e2e-amit-two-student-upload.ts --run-id amit-2026-08-05T12-00-00Z
 */

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

const API = process.env.E2E_API_BASE ?? 'http://127.0.0.1:4000/api/v1';
const CLASS_ID = 'local-class-12a';
const PASSWORD = 'password1234';
const DEVICE = 'e2e-amit-agent';

const QUESTION_PDF =
  process.env.E2E_QUESTION_PDF ??
  '/Users/ankitkumarsingh/Downloads/AmitSirQuestionPaper.pdf';
const STUDENT1_PDF =
  process.env.E2E_STUDENT1_PDF ?? '/Users/ankitkumarsingh/Downloads/AmitSirStudent.pdf';
const STUDENT2_PDF =
  process.env.E2E_STUDENT2_PDF ?? '/Users/ankitkumarsingh/Downloads/AmitSirSolutions.pdf';

function parseArgs(argv: string[]) {
  let runId = `amit-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}Z`;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--run-id') runId = argv[++i];
  }
  return { runId };
}

async function login(email: string): Promise<string> {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': DEVICE,
    },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = (await res.json()) as any;
  if (!res.ok) {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(body)}`);
  }
  const token = body?.data?.accessToken ?? body?.accessToken;
  if (!token) throw new Error(`no accessToken for ${email}: ${JSON.stringify(body)}`);
  return token as string;
}

function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'X-Device-Id': DEVICE,
  };
}

async function uploadAndExtractWorksheet(token: string, pdfPath: string, title: string) {
  const buf = fs.readFileSync(pdfPath);
  const form = new FormData();
  form.append(
    'files',
    new File([buf], path.basename(pdfPath), { type: 'application/pdf' }),
  );
  form.set('title', title);
  form.set('sourceKind', 'TEACHER_UPLOAD');
  form.set('gradeLevel', 'CLASS_12');

  const res = await fetch(
    `${API}/teacher/classes/${CLASS_ID}/worksheets/upload/extract-stream`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: form,
    },
  );
  if (!res.ok || !res.body) {
    const text = await res.text();
    throw new Error(`extract-stream failed: ${res.status} ${text}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let worksheet: Record<string, unknown> | null = null;
  let lastError: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let event: { type?: string; data?: unknown; message?: string; stage?: string };
      try {
        event = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (event.type === 'stage' || event.type === 'heartbeat') {
        console.log(`[extract] ${event.stage ?? event.type}`);
      } else if (event.type === 'error') {
        lastError = event.message ?? 'extract error';
        console.error(`[extract] error: ${lastError}`);
      } else if (event.type === 'worksheet_draft_result' && event.data) {
        worksheet = event.data as Record<string, unknown>;
      }
    }
  }

  if (!worksheet) {
    throw new Error(lastError ?? 'Stream ended without worksheet_draft_result');
  }
  return worksheet;
}

async function publishWorksheet(token: string, worksheetId: string) {
  const prepRes = await fetch(
    `${API}/teacher/classes/${CLASS_ID}/worksheets/${worksheetId}/publish-prep`,
    { headers: authHeaders(token) },
  );
  const prepBody = (await prepRes.json()) as any;
  if (!prepRes.ok) {
    throw new Error(`publish-prep failed: ${prepRes.status} ${JSON.stringify(prepBody)}`);
  }
  const prep = prepBody?.data ?? prepBody;
  const questions = (prep.questions ?? []) as Array<{
    id: string;
    marks?: number;
    suggestedMarks?: number;
  }>;
  if (!questions.length) throw new Error('publish-prep returned no questions');

  const marks = questions.map((q) => ({
    worksheetQuestionId: q.id,
    maxMarks: q.marks ?? q.suggestedMarks ?? 1,
  }));

  const pubRes = await fetch(
    `${API}/teacher/classes/${CLASS_ID}/worksheets/${worksheetId}/publish`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        marks,
        autoReleaseGrades: true,
        note: 'AmitSir E2E agent publish',
      }),
    },
  );
  const pubBody = (await pubRes.json()) as any;
  if (!pubRes.ok) {
    throw new Error(`publish failed: ${pubRes.status} ${JSON.stringify(pubBody)}`);
  }
  return (pubBody?.data ?? pubBody) as { id: string; title?: string };
}

async function submitStudentAnswer(token: string, assignmentId: string, pdfPath: string) {
  const buf = fs.readFileSync(pdfPath);
  const form = new FormData();
  form.append(
    'files',
    new File([buf], path.basename(pdfPath), { type: 'application/pdf' }),
  );

  const res = await fetch(
    `${API}/student/classes/${CLASS_ID}/assignments/${assignmentId}/submit`,
    {
      method: 'POST',
      headers: authHeaders(token),
      body: form,
    },
  );
  const body = (await res.json()) as any;
  if (!res.ok) {
    throw new Error(`submit failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return body?.data ?? body;
}

function startMonitor(opts: { runId: string; assignmentId: string }): Promise<number> {
  const args = [
    'run',
    'e2e:monitor',
    '--',
    '--fine',
    '--students',
    'student1@vedora.local,student2@vedora.local',
    '--assignment',
    opts.assignmentId,
    '--run-id',
    opts.runId,
    '--max-wait-ms',
    '7200000',
  ];
  console.log(`[agent] starting monitor: npm ${args.join(' ')}`);
  const child = spawn('npm', args, {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    env: process.env,
  });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main() {
  const { runId } = parseArgs(process.argv.slice(2));
  for (const p of [QUESTION_PDF, STUDENT1_PDF, STUDENT2_PDF]) {
    if (!fs.existsSync(p)) throw new Error(`Missing PDF: ${p}`);
  }

  console.log(`[agent] runId=${runId}`);
  console.log('[agent] teacher login…');
  const teacherToken = await login('teacher@vedora.local');

  const title = `AmitSir-${runId}`;
  console.log(`[agent] uploading question PDF as "${title}"…`);
  const worksheet = await uploadAndExtractWorksheet(teacherToken, QUESTION_PDF, title);
  const worksheetId = String(worksheet.id);
  const qCount = Array.isArray(worksheet.questions) ? worksheet.questions.length : 0;
  console.log(`[agent] worksheet ${worksheetId} with ${qCount} questions`);
  if (!qCount) throw new Error('Worksheet extracted with 0 questions');

  console.log('[agent] publishing worksheet…');
  const assignment = await publishWorksheet(teacherToken, worksheetId);
  console.log(`[agent] published assignment ${assignment.id} (${assignment.title ?? title})`);

  const monitorDone = startMonitor({ runId, assignmentId: assignment.id });
  // Give monitor a moment to open DB connections before submits land.
  await new Promise((r) => setTimeout(r, 2500));

  console.log('[agent] student1 login + submit…');
  const s1 = await login('student1@vedora.local');
  const sub1 = await submitStudentAnswer(s1, assignment.id, STUDENT1_PDF);
  const sub1Id = sub1?.submission?.id ?? sub1?.id ?? null;
  console.log(`[agent] student1 submission: ${sub1Id ?? JSON.stringify(sub1)}`);

  console.log('[agent] student2 login + submit…');
  const s2 = await login('student2@vedora.local');
  const sub2 = await submitStudentAnswer(s2, assignment.id, STUDENT2_PDF);
  const sub2Id = sub2?.submission?.id ?? sub2?.id ?? null;
  console.log(`[agent] student2 submission: ${sub2Id ?? JSON.stringify(sub2)}`);

  const metaPath = path.resolve(
    __dirname,
    '../../services/corrector/tmp_e2e',
    runId,
    'AGENT_META.json',
  );
  fs.mkdirSync(path.dirname(metaPath), { recursive: true });
  fs.writeFileSync(
    metaPath,
    JSON.stringify(
      {
        runId,
        worksheetId,
        assignmentId: assignment.id,
        assignmentTitle: assignment.title ?? title,
        questionPdf: QUESTION_PDF,
        student1Pdf: STUDENT1_PDF,
        student2Pdf: STUDENT2_PDF,
        student1SubmissionId: sub1Id,
        student2SubmissionId: sub2Id,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('[agent] waiting for monitor to finish…');
  const code = await monitorDone;
  if (code !== 0) {
    throw new Error(`monitor exited with code ${code}`);
  }
  console.log(`[agent] done. meta=${metaPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
