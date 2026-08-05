/**
 * Poll local-class submissions and write one detailed E2E report folder per student.
 *
 * Usage (from matheo/server):
 *   npx ts-node scripts/e2e-monitor-submissions.ts
 *   npx ts-node scripts/e2e-monitor-submissions.ts --assignment <id>
 *   npx ts-node scripts/e2e-monitor-submissions.ts --once
 *   npx ts-node scripts/e2e-monitor-submissions.ts --run-id 2026-08-05T10-40
 *   npx ts-node scripts/e2e-monitor-submissions.ts --fine   # also run fine dump when files available
 *   npx ts-node scripts/e2e-monitor-submissions.ts --students student1@vedora.local,student2@vedora.local
 *
 * Env:
 *   DATABASE_URL (from server .env)
 *   E2E_FINE_PYTHON  optional path to python with corrector venv
 */

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const CLASS_ID = 'local-class-12a';
const DEFAULT_STUDENT_EMAILS = [
  'student1@vedora.local',
  'student2@vedora.local',
];

const prisma = new PrismaClient();
const SERVER_ROOT = path.resolve(__dirname, '..');

type ProgressState = {
  node?: string;
  label?: string;
  markedCount?: number;
  totalCount?: number;
  startedAt?: string;
};

type StageSample = {
  node: string;
  label: string;
  at: string;
  markedCount?: number;
  totalCount?: number;
};

function parseArgs(argv: string[]) {
  const out: {
    assignmentId?: string;
    once: boolean;
    fine: boolean;
    runId: string;
    pollMs: number;
    maxWaitMs: number;
    students: string[];
  } = {
    once: false,
    fine: false,
    runId: new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19),
    pollMs: 1000,
    maxWaitMs: 2 * 60 * 60 * 1000,
    students: [...DEFAULT_STUDENT_EMAILS],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') out.once = true;
    else if (arg === '--fine') out.fine = true;
    else if (arg === '--assignment') out.assignmentId = argv[++i];
    else if (arg === '--run-id') out.runId = argv[++i];
    else if (arg === '--poll-ms') out.pollMs = Number(argv[++i]);
    else if (arg === '--max-wait-ms') out.maxWaitMs = Number(argv[++i]);
    else if (arg === '--students') {
      out.students = String(argv[++i] ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  if (!out.students.length) out.students = [...DEFAULT_STUDENT_EMAILS];
  return out;
}

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(filePath: string, value: unknown) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function writeText(filePath: string, value: string) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, value, 'utf8');
}

function rootOut(runId: string) {
  return path.resolve(__dirname, '../../services/corrector/tmp_e2e', runId);
}

function studentDir(runId: string, email: string) {
  return path.join(rootOut(runId), email);
}

function durationMs(fromIso: string, toIso: string): number {
  return Math.max(0, new Date(toIso).getTime() - new Date(fromIso).getTime());
}

function stageTimingTable(samples: StageSample[]): Array<{
  node: string;
  label: string;
  started_at: string;
  ended_at: string;
  duration_ms: number;
}> {
  const rows = [];
  for (let i = 0; i < samples.length; i += 1) {
    const cur = samples[i];
    const next = samples[i + 1];
    const ended = next?.at ?? cur.at;
    rows.push({
      node: cur.node,
      label: cur.label,
      started_at: cur.at,
      ended_at: ended,
      duration_ms: next ? durationMs(cur.at, next.at) : 0,
    });
  }
  return rows;
}

function looksLikeCaptionBleed(prompt: string | null | undefined): boolean {
  if (!prompt) return false;
  // Heuristic: long narrative geometry prose often appears as marker captions.
  const lower = prompt.toLowerCase();
  return (
    lower.includes('the figure shows') ||
    lower.includes('diagram description') ||
    /\n\nthe figure shows/i.test(prompt)
  );
}

async function fetchTrackedSubmissions(assignmentId: string | undefined, studentEmails: string[]) {
  return prisma.assignmentSubmission.findMany({
    where: {
      assignment: { classId: CLASS_ID, ...(assignmentId ? { id: assignmentId } : {}) },
      student: { email: { in: studentEmails } },
    },
    include: {
      student: { select: { id: true, email: true, name: true } },
      assignment: {
        select: {
          id: true,
          title: true,
          gradingSetup: true,
          classId: true,
        },
      },
      answerCopies: {
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          fileUrl: true,
          blobKey: true,
        },
      },
      questionGrades: {
        orderBy: { questionNumber: 'asc' },
        select: {
          questionNumber: true,
          prompt: true,
          maxMarks: true,
          awardedMarks: true,
          extractedAnswer: true,
          studentWork: true,
          confidence: true,
          needsReview: true,
          marking: true,
          worksheetQuestion: { select: { metadata: true, position: true } },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
}

function exportLiveArtifacts(
  runId: string,
  email: string,
  submission: Awaited<ReturnType<typeof fetchTrackedSubmissions>>[number],
  samples: StageSample[],
) {
  const base = studentDir(runId, email);
  const live = path.join(base, 'live');
  ensureDir(live);

  writeJson(path.join(live, 'gradingProgress.json'), submission.gradingProgress ?? null);
  writeJson(path.join(live, 'gradingSummary.json'), submission.gradingSummary ?? null);
  writeJson(path.join(live, 'studentReport.json'), submission.studentReport ?? null);
  writeJson(path.join(live, 'questionGrades.json'), submission.questionGrades);
  writeJson(path.join(live, 'answerCopies.json'), submission.answerCopies);
  writeJson(path.join(live, 'nestStageSamples.json'), samples);

  const artifacts = (submission.gradingArtifacts ?? {}) as Record<string, unknown>;
  const artDir = path.join(live, 'gradingArtifacts');
  ensureDir(artDir);
  if (typeof artifacts.rawAnswerSheetOcr === 'string') {
    writeText(path.join(artDir, 'rawAnswerSheetOcr.txt'), artifacts.rawAnswerSheetOcr);
  }
  writeJson(path.join(artDir, 'gradingArtifacts.json'), artifacts);
  const prompts = Array.isArray(artifacts.markingPrompts)
    ? (artifacts.markingPrompts as Array<{ questionNumber?: string; prompt?: string }>)
    : [];
  const promptDir = path.join(artDir, 'markingPrompts');
  ensureDir(promptDir);
  for (const item of prompts) {
    const q = String(item.questionNumber ?? 'unknown');
    writeText(path.join(promptDir, `q${q}.md`), item.prompt ?? '');
  }

  // Persist grading setup for fine dump.
  if (submission.assignment.gradingSetup) {
    writeJson(path.join(base, 'grading-setup.json'), submission.assignment.gradingSetup);
  }

  return { base, live, prompts };
}

function buildReportMd(opts: {
  email: string;
  submission: Awaited<ReturnType<typeof fetchTrackedSubmissions>>[number];
  samples: StageSample[];
  fineTimings?: Record<string, unknown> | null;
  fineRan: boolean;
  fineError?: string | null;
}): string {
  const { email, submission, samples, fineTimings, fineRan, fineError } = opts;
  const rows = stageTimingTable(samples);
  const summary = (submission.gradingSummary ?? {}) as Record<string, unknown>;
  const report = (submission.studentReport ?? {}) as Record<string, unknown>;
  const extraction = (summary.extraction ?? null) as Record<string, unknown> | null;
  const totalDuration =
    samples.length >= 2
      ? durationMs(samples[0].at, samples[samples.length - 1].at)
      : null;

  const lines: string[] = [];
  lines.push(`# E2E report — ${email}`);
  lines.push('');
  lines.push('## Identity');
  lines.push('');
  lines.push(`- Student: **${submission.student.name ?? email}** (\`${email}\`)`);
  lines.push(`- Submission id: \`${submission.id}\``);
  lines.push(`- Assignment id: \`${submission.assignment.id}\``);
  lines.push(`- Assignment title: ${submission.assignment.title}`);
  lines.push(`- Grading status: **${submission.gradingStatus}**`);
  lines.push(`- Marks: **${submission.marksScored ?? '—'}/${submission.maxMarks ?? '—'}**`);
  lines.push(
    `- Answer files: ${
      submission.answerCopies.map((c) => c.fileName || c.id).join(', ') || '(none)'
    }`,
  );
  lines.push(`- Wall start (first sample): ${samples[0]?.at ?? '—'}`);
  lines.push(`- Wall end (last sample): ${samples[samples.length - 1]?.at ?? '—'}`);
  lines.push(
    `- Total observed Nest span: ${
      totalDuration == null ? '—' : `${totalDuration} ms (${(totalDuration / 1000).toFixed(2)} s)`
    }`,
  );
  lines.push('');

  lines.push('## Nest stage timings');
  lines.push('');
  lines.push('| node | label | started_at | ended_at | duration_ms |');
  lines.push('|---|---|---|---|---:|');
  for (const row of rows) {
    lines.push(
      `| ${row.node} | ${row.label.replace(/\|/g, '/')} | ${row.started_at} | ${row.ended_at} | ${row.duration_ms} |`,
    );
  }
  if (!rows.length) {
    lines.push('| — | no gradingProgress samples captured | — | — | — |');
  }
  lines.push('');

  lines.push('## Live artifacts');
  lines.push('');
  lines.push('- `live/gradingProgress.json`');
  lines.push('- `live/gradingSummary.json`');
  lines.push('- `live/studentReport.json`');
  lines.push('- `live/questionGrades.json`');
  lines.push('- `live/gradingArtifacts/rawAnswerSheetOcr.txt` (if present)');
  lines.push('- `live/gradingArtifacts/markingPrompts/`');
  lines.push('');
  if (extraction) {
    lines.push('### Extraction telemetry');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(extraction, null, 2));
    lines.push('```');
    lines.push('');
  }

  lines.push('## Per-question mark detail (live)');
  lines.push('');
  lines.push(
    '| Q | awarded/max | confidence | needsReview | captionBleed? | diagramUrls | prompt has [DIAGRAM]? |',
  );
  lines.push('|---|---:|---:|---|---|---:|---|');
  const reportItems = Array.isArray((report as { items?: unknown[] }).items)
    ? ((report as { items: Array<Record<string, unknown>> }).items)
    : [];
  const reportByQ = new Map(reportItems.map((item) => [String(item.questionNumber), item]));
  for (const grade of submission.questionGrades) {
    const q = grade.questionNumber;
    const reportItem = reportByQ.get(q);
    const diagramUrls = Array.isArray(reportItem?.diagramImageUrls)
      ? (reportItem?.diagramImageUrls as string[]).length
      : 0;
    const prompt = String(grade.prompt ?? '');
    const marking = (grade.marking ?? {}) as Record<string, unknown>;
    const promptFromMarking = typeof marking.renderedPrompt === 'string' ? marking.renderedPrompt : '';
    lines.push(
      `| ${q} | ${grade.awardedMarks ?? 0}/${grade.maxMarks} | ${
        grade.confidence ?? '—'
      } | ${grade.needsReview ? 'yes' : 'no'} | ${
        looksLikeCaptionBleed(prompt) ? 'YES' : 'no'
      } | ${diagramUrls} | ${
        prompt.includes('[DIAGRAM]') || promptFromMarking.includes('[DIAGRAM]') ? 'yes' : 'no'
      } |`,
    );
  }
  lines.push('');

  lines.push('### Marking ledger / prompt checks');
  lines.push('');
  for (const grade of submission.questionGrades) {
    const marking = (grade.marking ?? {}) as Record<string, unknown>;
    const steps = Array.isArray(marking.stepResults)
      ? (marking.stepResults as Array<Record<string, unknown>>)
      : [];
    const halfClean = steps.every((step) => {
      const awarded = Number(step.awardedMarks ?? 0);
      const max = Number(step.maxMarks ?? 0);
      return Math.abs(awarded * 2 - Math.round(awarded * 2)) < 1e-9
        && Math.abs(max * 2 - Math.round(max * 2)) < 1e-9;
    });
    lines.push(
      `- **Q${grade.questionNumber}**: steps=${steps.length}, halfMarkClean=${halfClean ? 'yes' : 'NO'}, strengths=${
        Array.isArray(marking.strengths) ? marking.strengths.length : 0
      }`,
    );
  }
  lines.push('');

  lines.push('## Report checks');
  lines.push('');
  const captionBleedQs = submission.questionGrades
    .filter((g) => looksLikeCaptionBleed(g.prompt))
    .map((g) => g.questionNumber);
  const withDiagrams = reportItems.filter(
    (item) => Array.isArray(item.diagramImageUrls) && (item.diagramImageUrls as string[]).length > 0,
  ).length;
  lines.push(
    `- Caption bleed in stored grade.prompt: ${
      captionBleedQs.length ? `YES on Q${captionBleedQs.join(', Q')}` : 'none detected'
    }`,
  );
  lines.push(`- studentReport items with diagramImageUrls: **${withDiagrams}**`);
  lines.push(
    `- studentReport score: ${(report as { scoreEarned?: number }).scoreEarned ?? '—'}/${
      (report as { scorePossible?: number }).scorePossible ?? '—'
    }`,
  );
  lines.push('');

  lines.push('## Fine dump (offline re-run)');
  lines.push('');
  if (fineError) {
    lines.push(`- Fine dump error: \`${fineError}\``);
  } else if (!fineRan) {
    lines.push('- Fine dump not requested (`--fine` not set) or answer bytes unavailable.');
    lines.push('- Expected tree when run: `fine/01-preprocess/` … `fine/08-marks.json`, `fine/timings.json`, `fine/llm/`');
  } else if (fineTimings) {
    const t = (fineTimings.timingsSeconds ?? {}) as Record<string, number>;
    lines.push('| step | seconds |');
    lines.push('|---|---:|');
    for (const [key, value] of Object.entries(t)) {
      lines.push(`| ${key} | ${Number(value).toFixed(3)} |`);
    }
    lines.push('');
    lines.push('- Outputs: `fine/02-ocr.txt`, `fine/03-clean.txt`, `fine/04-slices.json`, `fine/05-extract.json`, `fine/06-coverage-grounding.json`, `fine/07-matched.json`, `fine/08-marks.json`');
    lines.push(`- Fine score: ${JSON.stringify(fineTimings.score ?? null)}`);
    lines.push(`- matchedBy: \`${JSON.stringify(fineTimings.matchedByCounts ?? {})}\``);
    lines.push(`- telemetry: \`${JSON.stringify(fineTimings.telemetry ?? {})}\``);
  }
  lines.push('');

  lines.push('## Failures / anomalies');
  lines.push('');
  if (submission.gradingStatus === 'FAILED') {
    lines.push(`- Grading FAILED: \`${JSON.stringify(summary.gradingError ?? summary)}\``);
  }
  const lowConf = submission.questionGrades.filter((g) => (g.confidence ?? 1) < 0.65);
  if (lowConf.length) {
    lines.push(`- Low confidence questions: Q${lowConf.map((g) => g.questionNumber).join(', Q')}`);
  }
  if (!captionBleedQs.length && !lowConf.length && submission.gradingStatus === 'COMPLETED') {
    lines.push('- No major anomalies flagged by the monitor heuristics.');
  }
  lines.push('');
  return lines.join('\n');
}

function runFineDump(opts: {
  setupPath: string;
  answerPaths: string[];
  outDir: string;
}): Promise<{ ok: boolean; timings?: Record<string, unknown>; error?: string }> {
  const python =
    process.env.E2E_FINE_PYTHON
    || path.resolve(__dirname, '../../services/corrector/.venv/bin/python');
  const script = path.resolve(__dirname, '../../services/corrector/scripts/e2e_fine_dump.py');
  const args = [script, '--setup', opts.setupPath, '--out', opts.outDir];
  for (const answer of opts.answerPaths) {
    args.push('--answer', answer);
  }
  return new Promise((resolve) => {
    if (!fs.existsSync(python)) {
      resolve({ ok: false, error: `python not found at ${python}` });
      return;
    }
    const child = spawn(python, args, {
      cwd: path.resolve(__dirname, '../../services/corrector'),
      env: { ...process.env, PYTHONPATH: path.resolve(__dirname, '../../services/corrector') },
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk);
    });
    child.on('close', (code) => {
      if (code !== 0) {
        resolve({ ok: false, error: stderr || `fine dump exited ${code}` });
        return;
      }
      const timingsPath = path.join(opts.outDir, 'timings.json');
      try {
        const timings = JSON.parse(fs.readFileSync(timingsPath, 'utf8')) as Record<string, unknown>;
        resolve({ ok: true, timings });
      } catch (error) {
        resolve({ ok: false, error: `fine dump succeeded but timings.json missing: ${error}` });
      }
    });
  });
}

function resolveLocalAnswerPath(ref: string): string | null {
  const stripped = ref
    .replace(/^file:\/\//, '')
    .replace(/^\/uploads\//, '')
    .replace(/^uploads\//, '');
  const uploadsDir = path.resolve(SERVER_ROOT, 'uploads');
  const candidates = [
    ref,
    ref.replace(/^file:\/\//, ''),
    stripped,
    path.resolve(process.cwd(), ref),
    path.resolve(process.cwd(), stripped),
    path.resolve(SERVER_ROOT, ref),
    path.resolve(SERVER_ROOT, stripped),
    path.resolve(uploadsDir, stripped),
    path.resolve(uploadsDir, path.basename(stripped)),
    path.resolve(__dirname, '../../', ref),
    path.resolve(__dirname, '../../', stripped),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith('http://') || candidate.startsWith('https://')) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // ignore
    }
  }
  return null;
}

async function tryDownloadAnswerCopies(
  submission: Awaited<ReturnType<typeof fetchTrackedSubmissions>>[number],
  destDir: string,
): Promise<string[]> {
  // Local storage may use file://, /uploads/<key>, or bare blobKey under server/uploads.
  ensureDir(destDir);
  const saved: string[] = [];
  for (const [index, copy] of submission.answerCopies.entries()) {
    const refs = [copy.blobKey, copy.fileUrl].filter((v): v is string => Boolean(v));
    let found: string | null = null;
    for (const ref of refs) {
      found = resolveLocalAnswerPath(ref);
      if (found) break;
    }
    if (!found) {
      console.warn(
        `[e2e] answer file not found for copy ${copy.id}: blobKey=${copy.blobKey} fileUrl=${copy.fileUrl}`,
      );
      continue;
    }
    const dest = path.join(destDir, copy.fileName || `answer-${index + 1}${path.extname(found)}`);
    fs.copyFileSync(found, dest);
    saved.push(dest);
  }
  return saved;
}

function clipText(value: string, max = 1200): string {
  const t = value.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n… (${t.length - max} more chars)`;
}

function readMaybe(filePath: string): string | null {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch {
    // ignore
  }
  return null;
}

function buildStepOutputsMd(opts: {
  email: string;
  submission: Awaited<ReturnType<typeof fetchTrackedSubmissions>>[number];
  samples: StageSample[];
  fineTimings: Record<string, unknown> | null;
  fineRan: boolean;
  fineError: string | null;
  base: string;
}): string {
  const { email, submission, samples, fineTimings, fineRan, fineError, base } = opts;
  const nestRows = stageTimingTable(samples);
  const fineDir = path.join(base, 'fine');
  const liveDir = path.join(base, 'live');
  const lines: string[] = [
    `# Step outputs — ${email}`,
    '',
    `- Assignment: ${submission.assignment.title} (\`${submission.assignment.id}\`)`,
    `- Submission: \`${submission.id}\``,
    `- Status: ${submission.gradingStatus}`,
    `- Score: ${submission.marksScored ?? '—'} / ${submission.maxMarks ?? '—'}`,
    `- Fine dump: ${fineRan ? 'yes' : 'no'}${fineError ? ` (${fineError})` : ''}`,
    '',
    '## Nest stage latencies',
    '',
    '| Stage | Label | Duration (ms) |',
    '| --- | --- | ---: |',
    ...nestRows.map((r) => `| \`${r.node}\` | ${r.label} | ${r.duration_ms} |`),
    '',
  ];

  const fineSeconds =
    fineTimings && typeof fineTimings === 'object' && fineTimings.timingsSeconds
      ? (fineTimings.timingsSeconds as Record<string, number>)
      : null;
  if (fineSeconds) {
    lines.push('## Fine dump step latencies', '', '| Step | Duration (s) | Duration (ms) |', '| --- | ---: | ---: |');
    for (const [key, seconds] of Object.entries(fineSeconds)) {
      if (typeof seconds !== 'number') continue;
      lines.push(`| \`${key}\` | ${seconds.toFixed(3)} | ${Math.round(seconds * 1000)} |`);
    }
    lines.push('');
  }

  const stepSpecs: Array<{
    title: string;
    durationKey?: string;
    inputs: Array<{ label: string; path: string }>;
    outputs: Array<{ label: string; path: string }>;
  }> = [
    {
      title: '01 Preprocess',
      durationKey: 'preprocess',
      inputs: [{ label: 'Answer PDFs', path: path.join(base, 'answers') }],
      outputs: [
        { label: 'Preprocess meta', path: path.join(fineDir, '01-preprocess') },
        { label: 'Page images', path: path.join(fineDir, '01-preprocess') },
      ],
    },
    {
      title: '02 OCR',
      durationKey: 'ocr',
      inputs: [{ label: 'Preprocess pages', path: path.join(fineDir, '01-preprocess') }],
      outputs: [
        { label: 'OCR text', path: path.join(fineDir, '02-ocr.txt') },
        { label: 'Live Nest OCR', path: path.join(liveDir, 'gradingArtifacts', 'rawAnswerSheetOcr.txt') },
      ],
    },
    {
      title: '03 Clean OCR',
      durationKey: 'clean',
      inputs: [{ label: 'Raw OCR', path: path.join(fineDir, '02-ocr.txt') }],
      outputs: [{ label: 'Cleaned OCR', path: path.join(fineDir, '03-clean.txt') }],
    },
    {
      title: '04 Slices',
      durationKey: 'slice',
      inputs: [{ label: 'Clean OCR', path: path.join(fineDir, '03-clean.txt') }],
      outputs: [{ label: 'Slices', path: path.join(fineDir, '04-slices.json') }],
    },
    {
      title: '05 Extract answers',
      durationKey: 'extract',
      inputs: [{ label: 'Slices', path: path.join(fineDir, '04-slices.json') }],
      outputs: [{ label: 'Extracted answers', path: path.join(fineDir, '05-extract.json') }],
    },
    {
      title: '06 Coverage / grounding',
      durationKey: 'coverage',
      inputs: [
        { label: 'Extracted', path: path.join(fineDir, '05-extract.json') },
        { label: 'Grading setup', path: path.join(base, 'grading-setup.json') },
      ],
      outputs: [{ label: 'Coverage grounding', path: path.join(fineDir, '06-coverage-grounding.json') }],
    },
    {
      title: '07 Match to questions',
      durationKey: 'match',
      inputs: [{ label: 'Coverage grounding', path: path.join(fineDir, '06-coverage-grounding.json') }],
      outputs: [
        { label: 'Matched Q/A', path: path.join(fineDir, '07-matched.json') },
        { label: 'Live question grades', path: path.join(liveDir, 'questionGrades.json') },
      ],
    },
    {
      title: '08 Marks / report',
      durationKey: 'mark',
      inputs: [{ label: 'Matched Q/A', path: path.join(fineDir, '07-matched.json') }],
      outputs: [
        { label: 'Marks summary', path: path.join(fineDir, '08-marks.json') },
        { label: 'Live grading summary', path: path.join(liveDir, 'gradingSummary.json') },
        { label: 'Student report', path: path.join(liveDir, 'studentReport.json') },
      ],
    },
  ];

  lines.push('## Pipeline steps (latency + I/O)', '');
  for (const step of stepSpecs) {
    let durationNote = '—';
    const durationAliases: Record<string, string[]> = {
      preprocess: ['preprocess'],
      ocr: ['ocr'],
      clean: ['clean'],
      slice: ['slicer', 'slice'],
      extract: ['extract'],
      coverage: ['coverage_grounding', 'coverage'],
      match: ['map', 'match'],
      mark: ['mark'],
    };
    if (fineSeconds && step.durationKey) {
      const keys = durationAliases[step.durationKey] ?? [step.durationKey];
      for (const key of keys) {
        const seconds = fineSeconds[key];
        if (typeof seconds === 'number') {
          durationNote = `${seconds.toFixed(3)} s (${Math.round(seconds * 1000)} ms)`;
          break;
        }
      }
    }
    lines.push(`### ${step.title}`, '', `- **Duration:** ${durationNote}`, '', '**Inputs**', '');
    for (const input of step.inputs) {
      const content = readMaybe(input.path);
      if (content != null) {
        lines.push(`- ${input.label} (\`${path.relative(base, input.path)}\`):`, '', '```', clipText(content), '```', '');
      } else if (fs.existsSync(input.path)) {
        const listing = fs.readdirSync(input.path).slice(0, 40).join(', ');
        lines.push(`- ${input.label} (\`${path.relative(base, input.path)}\`): ${listing || '(empty dir)'}`, '');
      } else {
        lines.push(`- ${input.label}: _(missing)_`, '');
      }
    }
    lines.push('**Outputs**', '');
    for (const output of step.outputs) {
      const content = readMaybe(output.path);
      if (content != null) {
        lines.push(`- ${output.label} (\`${path.relative(base, output.path)}\`):`, '', '```', clipText(content), '```', '');
      } else if (fs.existsSync(output.path)) {
        const listing = fs.readdirSync(output.path).slice(0, 40).join(', ');
        lines.push(`- ${output.label} (\`${path.relative(base, output.path)}\`): ${listing || '(empty dir)'}`, '');
      } else {
        lines.push(`- ${output.label}: _(missing)_`, '');
      }
    }
  }

  return lines.join('\n');
}

async function finalizeStudent(
  runId: string,
  email: string,
  submission: Awaited<ReturnType<typeof fetchTrackedSubmissions>>[number],
  samples: StageSample[],
  fine: boolean,
) {
  const { base } = exportLiveArtifacts(runId, email, submission, samples);
  writeJson(path.join(base, 'timings.json'), {
    nestStages: stageTimingTable(samples),
    samples,
    gradingStatus: submission.gradingStatus,
    marksScored: submission.marksScored,
    maxMarks: submission.maxMarks,
  });

  let fineRan = false;
  let fineTimings: Record<string, unknown> | null = null;
  let fineError: string | null = null;
  if (fine && (submission.gradingStatus === 'COMPLETED' || submission.gradingStatus === 'FAILED')) {
    const setupPath = path.join(base, 'grading-setup.json');
    const answersDir = path.join(base, 'answers');
    const answerPaths = await tryDownloadAnswerCopies(submission, answersDir);
    if (!fs.existsSync(setupPath)) {
      fineError = 'grading-setup.json missing';
    } else if (!answerPaths.length) {
      fineError =
        'Could not locate local answer files for fine dump (blob storage may be remote). Live artifacts were still exported.';
    } else {
      const fineOut = path.join(base, 'fine');
      const result = await runFineDump({ setupPath, answerPaths, outDir: fineOut });
      fineRan = result.ok;
      fineTimings = result.timings ?? null;
      fineError = result.error ?? null;
    }
  }

  const report = buildReportMd({
    email,
    submission,
    samples,
    fineTimings,
    fineRan,
    fineError,
  });
  writeText(path.join(base, 'REPORT.md'), report);
  const stepOutputs = buildStepOutputsMd({
    email,
    submission,
    samples,
    fineTimings,
    fineRan,
    fineError,
    base,
  });
  writeText(path.join(base, 'STEP_OUTPUTS.md'), stepOutputs);
  console.log(`[e2e] wrote ${path.join(base, 'REPORT.md')}`);
  console.log(`[e2e] wrote ${path.join(base, 'STEP_OUTPUTS.md')}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const studentEmails = args.students;
  const outRoot = rootOut(args.runId);
  ensureDir(outRoot);
  writeText(
    path.join(outRoot, 'README.md'),
    [
      `# E2E run ${args.runId}`,
      '',
      'Per-student reports (open each `REPORT.md` / `STEP_OUTPUTS.md`):',
      '',
      ...studentEmails.map((email) => `- [${email}](./${email}/REPORT.md)`),
      '',
      args.assignmentId ? `Assignment filter: \`${args.assignmentId}\`` : 'Assignment filter: (latest matching class submissions)',
      '',
    ].join('\n'),
  );

  console.log(`[e2e] monitoring class ${CLASS_ID}`);
  console.log(`[e2e] output ${outRoot}`);
  console.log(`[e2e] students: ${studentEmails.join(', ')}`);
  if (args.assignmentId) console.log(`[e2e] assignment: ${args.assignmentId}`);

  const samplesBySubmission = new Map<string, StageSample[]>();
  const finalized = new Set<string>();
  const started = Date.now();
  /** Prefer the newest submission per student when no assignment filter is set. */
  const trackedSubmissionByEmail = new Map<string, string>();

  while (true) {
    const submissions = await fetchTrackedSubmissions(args.assignmentId, studentEmails);
    const nowIso = new Date().toISOString();

    // Group by email; keep the most recently updated submission when unfiltered.
    const byEmail = new Map<string, (typeof submissions)[number]>();
    for (const submission of submissions) {
      const email = submission.student.email;
      if (!email || !studentEmails.includes(email)) continue;
      const prev = byEmail.get(email);
      if (!prev || submission.updatedAt > prev.updatedAt) byEmail.set(email, submission);
    }

    for (const [email, submission] of byEmail) {
      if (!trackedSubmissionByEmail.has(email)) {
        trackedSubmissionByEmail.set(email, submission.id);
      }
      // Stick to the first submission id we saw for this email in this run
      // unless --assignment pins the set (then all matching are fine).
      if (!args.assignmentId && trackedSubmissionByEmail.get(email) !== submission.id) {
        // If a newer submission appears (fresh upload), switch tracking.
        if (submission.createdAt > new Date(Date.now() - args.maxWaitMs)) {
          const prevId = trackedSubmissionByEmail.get(email)!;
          if (prevId !== submission.id) {
            console.log(`[e2e] ${email} tracking newer submission ${submission.id} (was ${prevId})`);
            trackedSubmissionByEmail.set(email, submission.id);
            samplesBySubmission.delete(prevId);
            finalized.delete(prevId);
          }
        } else {
          continue;
        }
      }

      const progress = (submission.gradingProgress ?? {}) as ProgressState;
      const node = progress.node || submission.gradingStatus;
      const label = progress.label || submission.gradingStatus;
      const list = samplesBySubmission.get(submission.id) ?? [];
      const last = list[list.length - 1];
      if (!last || last.node !== node || last.label !== label) {
        list.push({
          node: String(node),
          label: String(label),
          at: nowIso,
          markedCount: progress.markedCount,
          totalCount: progress.totalCount,
        });
        samplesBySubmission.set(submission.id, list);
        console.log(`[e2e] ${email} → ${node} (${label})`);
      }

      const terminal =
        submission.gradingStatus === 'COMPLETED' || submission.gradingStatus === 'FAILED';
      // Skip stale COMPLETED rows that existed before this monitor run unless
      // --assignment pins the set or we observed a non-terminal grading stage.
      const observedLive = list.some(
        (s) => s.node !== 'COMPLETED' && s.node !== 'FAILED' && s.node !== 'PENDING',
      );

      if (terminal && !finalized.has(submission.id)) {
        if (!args.assignmentId && !observedLive) {
          continue;
        }
        finalized.add(submission.id);
        await finalizeStudent(
          args.runId,
          email,
          submission,
          samplesBySubmission.get(submission.id) ?? [],
          args.fine,
        );
      }
    }

    const doneCount = finalized.size;
    if (args.once) {
      break;
    }
    if (doneCount >= studentEmails.length) {
      console.log(`[e2e] all ${studentEmails.length} students finalized`);
      break;
    }
    if (Date.now() - started > args.maxWaitMs) {
      console.warn('[e2e] max wait reached; writing partial reports for in-flight submissions');
      for (const submission of byEmail.values()) {
        const email = submission.student.email;
        if (!email || finalized.has(submission.id)) continue;
        await finalizeStudent(
          args.runId,
          email,
          submission,
          samplesBySubmission.get(submission.id) ?? [],
          false,
        );
        finalized.add(submission.id);
      }
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, args.pollMs));
  }

  console.log(`[e2e] done. Reports under ${outRoot}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
