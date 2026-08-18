#!/usr/bin/env node
/**
 * Playwright browser cohort for p20 hybrid load (~5 Chromium sessions).
 *
 * Env:
 *   SPA_BASE_URL          https://www.vedoraai.tech  (or http://127.0.0.1:5173)
 *   CLASS_ID              default loadtest-class-50
 *   ASSIGNMENT_ID         optional; used to deep-link homework attempt
 *   LOADTEST_PASSWORD     default LoadTestPass1234
 *   BROWSER_COUNT         1–5 (default 5); use 2 for dry-run
 *   ENABLE_SUBMIT         true/false — browser #4 submits a PDF when true
 *   ENABLE_TEACHER_HEAVY  true/false — teacher browser clicks Quick Generate area if visible
 *   LOGIN_STAGGER_MS      default 15000 (auth ~5/min/IP)
 *   HOLD_MS               how long to keep browsing after landing (default 120000)
 *   SOLUTION_PDF          path to PDF for submit (default ../fixtures/solution-a.pdf)
 *   OUT_JSON              report path (default ../../../artifacts/load-tests/browser-cohort-report.json)
 *
 * Usage (from repo root):
 *   node scripts/loadtest/browser-cohort/run-cohort.mjs
 *
 * Requires Playwright chromium (from app workspace):
 *   npm -w app exec -- playwright install chromium
 */
import { createRequire } from 'module';
import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(__dirname, '../../../package.json'));
const { chromium } = require('playwright');

const SPA_BASE_URL = (process.env.SPA_BASE_URL || 'http://127.0.0.1:5173').replace(/\/$/, '');
const CLASS_ID = process.env.CLASS_ID || 'loadtest-class-50';
const ASSIGNMENT_ID = process.env.ASSIGNMENT_ID || '';
const PASSWORD = process.env.LOADTEST_PASSWORD || 'LoadTestPass1234';
const BROWSER_COUNT = Math.min(5, Math.max(1, Number(process.env.BROWSER_COUNT || 5)));
const BROWSER_STUDENT_START = Number(process.env.BROWSER_STUDENT_START || 16);
const ENABLE_SUBMIT = (process.env.ENABLE_SUBMIT || 'false').toLowerCase() === 'true';
const ENABLE_TEACHER_HEAVY = (process.env.ENABLE_TEACHER_HEAVY || 'false').toLowerCase() === 'true';
const LOGIN_STAGGER_MS = Number(process.env.LOGIN_STAGGER_MS || 15_000);
const HOLD_MS = Number(process.env.HOLD_MS || 120_000);
const SOLUTION_PDF = resolve(
  process.env.SOLUTION_PDF || join(__dirname, '../fixtures/solution-a.pdf'),
);
const OUT_JSON = resolve(
  process.env.OUT_JSON ||
    join(__dirname, '../../../artifacts/load-tests/browser-cohort-report.json'),
);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function studentEmail(n) {
  // Use students 16–19 for browsers 1–4 so they don't collide with k6 01–11 slots as much
  return `loadtest.student.${String(n).padStart(2, '0')}@vedora.load`;
}

/** Personas for up to 5 browsers. p20 uses 16–19; p150 uses BROWSER_STUDENT_START=153. */
function buildPersonas(count) {
  const start = BROWSER_STUDENT_START;
  const all = [
    { id: 'student-browse-1', role: 'student', email: studentEmail(start), submit: false },
    { id: 'student-browse-2', role: 'student', email: studentEmail(start + 1), submit: false },
    { id: 'student-browse-3', role: 'student', email: studentEmail(start + 2), submit: false },
    {
      id: 'student-submit',
      role: 'student',
      email: studentEmail(start + 3),
      submit: ENABLE_SUBMIT,
    },
    {
      id: 'teacher',
      role: 'teacher',
      email: process.env.LOADTEST_TEACHER_EMAIL || 'loadtest.teacher@vedora.load',
      submit: false,
      heavy: ENABLE_TEACHER_HEAVY,
    },
  ];
  return all.slice(0, count);
}

async function login(page, email, password) {
  const t0 = Date.now();
  await page.goto(`${SPA_BASE_URL}/login`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('Enter your password').fill(password);
  await page.getByRole('button', { name: /^Sign in$/i }).click();
  await page.waitForURL(/\/app(\/|$)/, { timeout: 60_000 });
  return Date.now() - t0;
}

async function runStudent(page, persona, report) {
  const steps = [];
  const push = (name, ok, ms, detail = '') => steps.push({ name, ok, ms, detail });

  try {
    let ms = await login(page, persona.email, PASSWORD);
    push('login', true, ms);

    const tClass = Date.now();
    await page.goto(`${SPA_BASE_URL}/app/classes/${CLASS_ID}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await page.waitForTimeout(1500);
    push('open_class', true, Date.now() - tClass);

    if (ASSIGNMENT_ID) {
      const tHw = Date.now();
      await page.goto(
        `${SPA_BASE_URL}/app/classes/${CLASS_ID}/homework/${ASSIGNMENT_ID}/attempt`,
        { waitUntil: 'domcontentloaded', timeout: 60_000 },
      );
      await page.waitForTimeout(1500);
      push('open_homework_attempt', true, Date.now() - tHw);
    } else {
      // Stay on class portal — homework list is often embedded here
      const homework = page.getByRole('region', { name: /Homework assignments/i });
      const visible = await homework.isVisible().catch(() => false);
      push('homework_region', visible, 0, visible ? 'visible' : 'not found');
    }

    if (persona.submit && existsSync(SOLUTION_PDF)) {
      const tSub = Date.now();
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(SOLUTION_PDF);
      const submitBtn = page.getByRole('button', { name: /^Submit$/i }).first();
      await submitBtn.click({ timeout: 15_000 });
      await page.waitForTimeout(3000);
      push('submit_answer', true, Date.now() - tSub);
    }

    await page.waitForTimeout(Math.min(HOLD_MS, 30_000));
    push('hold', true, Math.min(HOLD_MS, 30_000));
    report.ok = true;
  } catch (err) {
    push('error', false, 0, String(err?.message || err));
    report.ok = false;
    report.error = String(err?.message || err);
    const shot = join(dirname(OUT_JSON), `browser-${persona.id}-fail.png`);
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    report.screenshot = shot;
  }
  report.steps = steps;
}

async function runTeacher(page, persona, report) {
  const steps = [];
  const push = (name, ok, ms, detail = '') => steps.push({ name, ok, ms, detail });

  try {
    let ms = await login(page, persona.email, PASSWORD);
    push('login', true, ms);

    const tWs = Date.now();
    await page.goto(`${SPA_BASE_URL}/app/teacher/classes/${CLASS_ID}/worksheets`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await page.waitForTimeout(2000);
    push('open_worksheets', true, Date.now() - tWs);

    if (ASSIGNMENT_ID) {
      const tHub = Date.now();
      await page.goto(
        `${SPA_BASE_URL}/app/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/grading`,
        { waitUntil: 'domcontentloaded', timeout: 60_000 },
      );
      await page.waitForTimeout(2000);
      push('open_grading_hub', true, Date.now() - tHub);
    }

    if (persona.heavy) {
      const tHeavy = Date.now();
      // Best-effort: navigate worksheets and click anything labeled Quick Generate
      await page.goto(`${SPA_BASE_URL}/app/teacher/classes/${CLASS_ID}/worksheets`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });
      const quick = page.getByRole('button', { name: /quick\s*generate/i }).first();
      if (await quick.isVisible().catch(() => false)) {
        await quick.click();
        await page.waitForTimeout(5000);
        push('teacher_heavy_click', true, Date.now() - tHeavy);
      } else {
        push('teacher_heavy_click', false, Date.now() - tHeavy, 'Quick Generate button not found');
      }
    }

    await page.waitForTimeout(Math.min(HOLD_MS, 30_000));
    push('hold', true, Math.min(HOLD_MS, 30_000));
    report.ok = true;
  } catch (err) {
    push('error', false, 0, String(err?.message || err));
    report.ok = false;
    report.error = String(err?.message || err);
    const shot = join(dirname(OUT_JSON), `browser-${persona.id}-fail.png`);
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    report.screenshot = shot;
  }
  report.steps = steps;
}

async function main() {
  const personas = buildPersonas(BROWSER_COUNT);
  console.log(`Browser cohort → ${SPA_BASE_URL}`);
  console.log(`Personas (${personas.length}): ${personas.map((p) => p.id).join(', ')}`);
  console.log(`Login stagger ${LOGIN_STAGGER_MS}ms; ENABLE_SUBMIT=${ENABLE_SUBMIT}; BROWSER_STUDENT_START=${BROWSER_STUDENT_START}`);

  mkdirSync(dirname(OUT_JSON), { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const reports = [];
  const jobs = [];

  for (let i = 0; i < personas.length; i += 1) {
    const persona = personas[i];
    const delay = i * LOGIN_STAGGER_MS;
    jobs.push(
      (async () => {
        await sleep(delay);
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          ignoreHTTPSErrors: true,
        });
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('pageerror', (e) => consoleErrors.push(String(e)));
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });

        const report = {
          id: persona.id,
          role: persona.role,
          email: persona.email,
          startedAt: new Date().toISOString(),
          ok: false,
          steps: [],
          consoleErrors,
        };
        console.log(`[${persona.id}] starting ${persona.email}`);
        if (persona.role === 'teacher') await runTeacher(page, persona, report);
        else await runStudent(page, persona, report);
        report.finishedAt = new Date().toISOString();
        report.consoleErrors = consoleErrors.slice(0, 20);
        reports.push(report);
        console.log(`[${persona.id}] done ok=${report.ok}`);
        await context.close();
      })(),
    );
  }

  await Promise.all(jobs);
  await browser.close();

  const summary = {
    generatedAt: new Date().toISOString(),
    spaBaseUrl: SPA_BASE_URL,
    classId: CLASS_ID,
    assignmentId: ASSIGNMENT_ID || null,
    browserCount: personas.length,
    enableSubmit: ENABLE_SUBMIT,
    okCount: reports.filter((r) => r.ok).length,
    failCount: reports.filter((r) => !r.ok).length,
    reports,
  };
  writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2));
  console.log(`\nWrote ${OUT_JSON}`);
  console.log(`ok=${summary.okCount} fail=${summary.failCount}`);
  if (summary.failCount > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
