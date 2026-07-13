/**
 * k6 classroom load — teacher + N students against Azure/local API.
 *
 * Default monitored scenario: 10 students, all submit + AI poll.
 * Half submit solution-a.pdf, half solution-b.pdf (VU index split).
 *
 * Prerequisites:
 *   1. Seed users (seed-loadtest-users.ts)
 *   2. Publish assignment; set CLASS_ID + ASSIGNMENT_ID
 *   3. Drop real PDFs into fixtures/ (or use placeholders)
 *   4. Prefetch tokens (prefetch-tokens.cjs) → tokens.json
 *
 * Example (10 students, all AI):
 *   k6 run \
 *     -e BASE_URL=https://xxx/api/v1 \
 *     -e CLASS_ID=loadtest-class-50 \
 *     -e ASSIGNMENT_ID=... \
 *     -e ENABLE_SUBMIT=true \
 *     -e ENABLE_AI_GRADING_VUS=10 \
 *     -e VUS=10 -e RAMP=1m -e HOLD=15m \
 *     -e GRADING_TIMEOUT_SEC=900 \
 *     -e LOADTEST_TOKENS_PATH=tokens.json \
 *     -e SOLUTION_A=fixtures/solution-a.pdf \
 *     -e SOLUTION_B=fixtures/solution-b.pdf \
 *     scripts/loadtest/classroom-load.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';

const submitDuration = new Trend('submit_duration', true);
const gradingWait = new Trend('grading_wait', true);
const submitOk = new Counter('submit_ok');
const submitFail = new Counter('submit_fail');
const refreshOk = new Counter('refresh_ok');
const refreshFail = new Counter('refresh_fail');

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const CLASS_ID = __ENV.CLASS_ID || 'loadtest-class-50';
const ASSIGNMENT_ID = __ENV.ASSIGNMENT_ID || '';
const ENABLE_SUBMIT = (__ENV.ENABLE_SUBMIT || 'false').toLowerCase() === 'true';
const ENABLE_AI_GRADING_VUS = Number(__ENV.ENABLE_AI_GRADING_VUS || 0);
const VUS = Number(__ENV.VUS || 10);
const RAMP = __ENV.RAMP || '1m';
const HOLD = __ENV.HOLD || '15m';
const THINK_MIN = Number(__ENV.THINK_MIN || 1);
const THINK_MAX = Number(__ENV.THINK_MAX || 5);
const GRADING_POLL_SEC = Number(__ENV.GRADING_POLL_SEC || 10);
const GRADING_TIMEOUT_SEC = Number(__ENV.GRADING_TIMEOUT_SEC || 900);
const REFRESH_EVERY_MS = Number(__ENV.REFRESH_EVERY_MS || 10 * 60 * 1000);

const tokens = new SharedArray('tokens', () => {
  const path = __ENV.LOADTEST_TOKENS_PATH || 'tokens.json';
  const raw = open(path);
  return [JSON.parse(raw)];
});

const solutionA = open(__ENV.SOLUTION_A || 'fixtures/solution-a.pdf', 'b');
const solutionB = open(__ENV.SOLUTION_B || 'fixtures/solution-b.pdf', 'b');

export const options = {
  scenarios: {
    students: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: RAMP, target: VUS },
        { duration: HOLD, target: VUS },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '30s',
      exec: 'studentFlow',
    },
    teacher: {
      executor: 'constant-vus',
      vus: 1,
      duration: HOLD,
      startTime: RAMP,
      exec: 'teacherFlow',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<5000'],
    submit_duration: ENABLE_SUBMIT ? ['p(95)<20000'] : [],
  },
};

/** Per-VU mutable auth (SharedArray is read-only). */
let accessToken = '';
let refreshToken = '';
let lastRefreshAt = 0;
let didSubmit = false;

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'X-Device-Id': `loadtest-k6-vu-${__VU}`,
  };
}

function studentRow(vuId) {
  const bag = tokens[0];
  const list = bag.students || [];
  const idx = (vuId - 1) % list.length;
  return list[idx];
}

function pickSolution(vuId) {
  // For VUS=10: VU 1–5 → A, 6–10 → B. Scales for larger VUS too.
  const zero = (vuId - 1) % Math.max(VUS, 1);
  const mid = Math.ceil(Math.max(VUS, 1) / 2);
  return zero < mid
    ? { bin: solutionA, name: 'solution-a.pdf', cohort: 'A' }
    : { bin: solutionB, name: 'solution-b.pdf', cohort: 'B' };
}

function think() {
  const span = Math.max(0, THINK_MAX - THINK_MIN);
  sleep(THINK_MIN + Math.random() * span);
}

function ensureAuth(seed) {
  if (!accessToken && seed?.accessToken) {
    accessToken = seed.accessToken;
    refreshToken = seed.refreshToken || '';
    lastRefreshAt = Date.now();
  }
  if (!refreshToken) return accessToken;
  if (Date.now() - lastRefreshAt < REFRESH_EVERY_MS && accessToken) return accessToken;

  const res = http.post(
    `${BASE_URL}/auth/refresh`,
    JSON.stringify({ refreshToken }),
    {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Device-Id': `loadtest-k6-vu-${__VU}`,
      },
      tags: { name: 'auth_refresh' },
    },
  );
  if (res.status >= 200 && res.status < 300) {
    try {
      const body = res.json();
      const data = body.data || body;
      if (data.accessToken) {
        accessToken = data.accessToken;
        if (data.refreshToken) refreshToken = data.refreshToken;
        lastRefreshAt = Date.now();
        refreshOk.add(1);
        return accessToken;
      }
    } catch (_) {
      /* ignore */
    }
  }
  refreshFail.add(1);
  return accessToken;
}

export function studentFlow() {
  const me = studentRow(__VU);
  if (!me?.accessToken && !accessToken) {
    submitFail.add(1);
    return;
  }
  const token = ensureAuth(me);
  if (!token) {
    submitFail.add(1);
    return;
  }
  const headers = authHeaders(token);

  const classesRes = http.get(`${BASE_URL}/student/classes`, { headers, tags: { name: 'student_classes' } });
  check(classesRes, { 'student classes 200': (r) => r.status === 200 });

  const portalRes = http.get(`${BASE_URL}/student/classes/${CLASS_ID}`, {
    headers,
    tags: { name: 'student_portal' },
  });
  check(portalRes, { 'student portal 200': (r) => r.status === 200 });

  if (ENABLE_SUBMIT && !didSubmit) {
    didSubmit = true;
    if (!ASSIGNMENT_ID) {
      console.error('ASSIGNMENT_ID is required when ENABLE_SUBMIT=true');
      submitFail.add(1);
      return;
    }
    const sol = pickSolution(__VU);
    const form = {
      answerText: `loadtest cohort ${sol.cohort}`,
      files: http.file(sol.bin, sol.name, 'application/pdf'),
    };
    const started = Date.now();
    const submitRes = http.post(
      `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submit`,
      form,
      { headers, tags: { name: 'student_submit', cohort: sol.cohort }, timeout: '120s' },
    );
    submitDuration.add(Date.now() - started);
    const ok = check(submitRes, {
      'submit 2xx': (r) => r.status >= 200 && r.status < 300,
    });
    if (ok) submitOk.add(1);
    else submitFail.add(1);

    const aiForThisVu = __VU <= ENABLE_AI_GRADING_VUS;
    if (ok && aiForThisVu) {
      const gradeStarted = Date.now();
      let done = false;
      const deadline = Date.now() + GRADING_TIMEOUT_SEC * 1000;
      while (Date.now() < deadline) {
        sleep(GRADING_POLL_SEC);
        const fresh = ensureAuth(me);
        const gradeHeaders = authHeaders(fresh || token);
        const gradeRes = http.get(
          `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/my-grading-result`,
          { headers: gradeHeaders, tags: { name: 'student_grading_poll' } },
        );
        if (gradeRes.status !== 200) continue;
        let status = '';
        try {
          const body = gradeRes.json();
          status = (body.data && body.data.gradingStatus) || body.gradingStatus || '';
        } catch (_) {
          /* ignore */
        }
        if (status === 'COMPLETED' || status === 'FAILED') {
          done = true;
          break;
        }
      }
      gradingWait.add(Date.now() - gradeStarted);
      check(null, { 'grading finished': () => done });
    }
  }

  think();
}

let teacherAccess = '';
let teacherRefresh = '';
let teacherLastRefresh = 0;

function ensureTeacherAuth(seed) {
  if (!teacherAccess && seed?.accessToken) {
    teacherAccess = seed.accessToken;
    teacherRefresh = seed.refreshToken || '';
    teacherLastRefresh = Date.now();
  }
  if (!teacherRefresh) return teacherAccess;
  if (Date.now() - teacherLastRefresh < REFRESH_EVERY_MS && teacherAccess) return teacherAccess;

  const res = http.post(
    `${BASE_URL}/auth/refresh`,
    JSON.stringify({ refreshToken: teacherRefresh }),
    {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Device-Id': 'loadtest-k6-teacher',
      },
      tags: { name: 'auth_refresh' },
    },
  );
  if (res.status >= 200 && res.status < 300) {
    try {
      const body = res.json();
      const data = body.data || body;
      if (data.accessToken) {
        teacherAccess = data.accessToken;
        if (data.refreshToken) teacherRefresh = data.refreshToken;
        teacherLastRefresh = Date.now();
        refreshOk.add(1);
        return teacherAccess;
      }
    } catch (_) {
      /* ignore */
    }
  }
  refreshFail.add(1);
  return teacherAccess;
}

export function teacherFlow() {
  const bag = tokens[0];
  const teacher = bag.teacher;
  if (!teacher?.accessToken && !teacherAccess) return;
  const token = ensureTeacherAuth(teacher);
  if (!token) return;
  const headers = authHeaders(token);

  const classesRes = http.get(`${BASE_URL}/teacher/classes`, {
    headers,
    tags: { name: 'teacher_classes' },
  });
  check(classesRes, { 'teacher classes 200': (r) => r.status === 200 });

  if (ASSIGNMENT_ID) {
    const hub = http.get(
      `${BASE_URL}/teacher/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/grading`,
      { headers, tags: { name: 'teacher_grading_hub' } },
    );
    check(hub, { 'teacher grading hub not 5xx': (r) => r.status < 500 });
  }

  sleep(5);
}
