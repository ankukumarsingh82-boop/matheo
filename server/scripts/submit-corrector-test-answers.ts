/**
 * Submit OS_CorrectorTest PDFs as students 1–N of the Corrector Test class.
 *
 * Run after the teacher has published the question paper:
 *   npm run submit:corrector-test -- --count 10
 *   npm run submit:corrector-test -- --pdf-dir /path/to/OS_CorrectorTest
 *   npm run submit:corrector-test -- --assignment-id <id>
 *
 * Env: E2E_API_BASE (default http://127.0.0.1:4000/api/v1)
 */

import fs from 'fs';
import path from 'path';

const API = process.env.E2E_API_BASE ?? 'http://127.0.0.1:4000/api/v1';
const CLASS_ID = 'corrector-test-class';
const PASSWORD = 'password1234';
const DEVICE = 'corrector-test-submit';
const DEFAULT_SUBMIT_COUNT = 10;
const REPO_ROOT = path.resolve(__dirname, '../..');

function studentEmail(index: number) {
  return `student${String(index).padStart(2, '0')}.corrector@vedora.demo`;
}

function studentPdfName(index: number) {
  return `Student${index}_CorrectorTest.pdf`;
}

function parseArgs(argv: string[]) {
  let pdfDir: string | undefined;
  let assignmentId: string | undefined;
  let count = DEFAULT_SUBMIT_COUNT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--pdf-dir') pdfDir = argv[++i];
    else if (argv[i] === '--assignment-id') assignmentId = argv[++i];
    else if (argv[i] === '--count') count = Number(argv[++i]);
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`--count must be a positive integer (got ${count})`);
  }
  return { pdfDir, assignmentId, count };
}

function resolvePdfDir(cliDir?: string) {
  const candidates = [
    cliDir,
    path.join(REPO_ROOT, 'OS_CorrectorTest'),
    path.join(REPO_ROOT, '..', 'OS_CorrectorTest'),
  ].filter((value): value is string => Boolean(value));

  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      return resolved;
    }
  }

  throw new Error(
    `Could not find OS_CorrectorTest PDF folder. Tried:\n${candidates.map((d) => `  ${path.resolve(d)}`).join('\n')}\nPass --pdf-dir /path/to/OS_CorrectorTest`,
  );
}

function unwrap<T>(body: unknown): T {
  if (body && typeof body === 'object' && 'data' in body && (body as { data: T }).data !== undefined) {
    return (body as { data: T }).data;
  }
  return body as T;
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
  const body = (await res.json()) as unknown;
  if (!res.ok) {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(body)}`);
  }
  const data = unwrap<{ accessToken?: string }>(body);
  const token = data?.accessToken;
  if (!token) throw new Error(`no accessToken for ${email}: ${JSON.stringify(body)}`);
  return token;
}

function authHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'X-Device-Id': DEVICE,
  };
}

async function findPublishedAssignment(token: string, explicitId?: string): Promise<string> {
  if (explicitId) return explicitId;

  const res = await fetch(`${API}/student/classes/${CLASS_ID}`, {
    headers: authHeaders(token),
  });
  const body = (await res.json()) as unknown;
  if (!res.ok) {
    throw new Error(`GET class failed: ${res.status} ${JSON.stringify(body)}`);
  }
  const data = unwrap<{
    assignments?: Array<{ id: string; title?: string; status?: string; publishedAt?: string | null }>;
  }>(body);
  const assignments = data?.assignments ?? [];
  const published = assignments.filter(
    (row) => row.status === 'PUBLISHED' || row.status === 'CLOSED',
  );
  if (!published.length) {
    throw new Error(
      'No published assignment in class Testing. Upload and publish the question paper as the teacher first.',
    );
  }
  const chosen = [...published].sort((a, b) => {
    const ta = Date.parse(a.publishedAt ?? '') || 0;
    const tb = Date.parse(b.publishedAt ?? '') || 0;
    return tb - ta;
  })[0];
  console.log(`[submit] using assignment ${chosen.id}${chosen.title ? ` (${chosen.title})` : ''}`);
  return chosen.id;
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
  const body = (await res.json()) as unknown;
  if (!res.ok) {
    throw new Error(`submit failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return unwrap<{ submission?: { id?: string }; id?: string; gradingQueued?: boolean }>(body);
}

async function main() {
  const { pdfDir: cliPdfDir, assignmentId: cliAssignmentId, count } = parseArgs(process.argv.slice(2));
  const pdfDir = resolvePdfDir(cliPdfDir);
  console.log(`[submit] API=${API}`);
  console.log(`[submit] class=${CLASS_ID}`);
  console.log(`[submit] count=${count}`);
  console.log(`[submit] pdfDir=${pdfDir}`);

  const missing: string[] = [];
  const pdfPaths: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    const pdfPath = path.join(pdfDir, studentPdfName(i));
    if (!fs.existsSync(pdfPath)) missing.push(pdfPath);
    else pdfPaths.push(pdfPath);
  }
  if (missing.length) {
    throw new Error(`Missing ${missing.length} student PDF(s):\n${missing.map((p) => `  ${p}`).join('\n')}`);
  }

  console.log(`[submit] logging in ${studentEmail(1)} to discover assignment…`);
  const firstToken = await login(studentEmail(1));
  const assignmentId = await findPublishedAssignment(firstToken, cliAssignmentId);

  let failed = 0;
  for (let i = 1; i <= count; i += 1) {
    const email = studentEmail(i);
    const pdfPath = pdfPaths[i - 1];
    try {
      const token = i === 1 ? firstToken : await login(email);
      const result = await submitStudentAnswer(token, assignmentId, pdfPath);
      const submissionId = result?.submission?.id ?? result?.id ?? '?';
      const queued = result?.gradingQueued ? ' gradingQueued' : '';
      console.log(`[submit] ${email} → ${path.basename(pdfPath)} submission=${submissionId}${queued}`);
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[submit] FAILED ${email}: ${message}`);
    }
  }

  if (failed) {
    throw new Error(`Finished with ${failed}/${count} failed submissions`);
  }
  console.log(`[submit] done. ${count} PDFs submitted. Remaining roster students have no answers.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
