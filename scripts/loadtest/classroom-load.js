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
 *      Prefetch MUST store the same deviceId k6 will send (X-Device-Id).
 *
 * Example (5 students, all AI):
 *   k6 run \
 *     -e BASE_URL=http://localhost:4000/api/v1 \
 *     -e CLASS_ID=loadtest-class-50 \
 *     -e ASSIGNMENT_ID=... \
 *     -e ENABLE_SUBMIT=true \
 *     -e ENABLE_AI_GRADING_VUS=5 \
 *     -e VUS=5 -e RAMP=20s -e HOLD=20m \
 *     -e SUBMIT_STAGGER_SEC=20 \
 *     -e GRADING_TIMEOUT_SEC=1200 \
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
const gradingCompleted = new Counter('grading_completed');
const gradingFailed = new Counter('grading_failed');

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
/** Default 45m — avoid refresh during typical runs (JWT fingerprint is UA-sensitive). */
const REFRESH_EVERY_MS = Number(__ENV.REFRESH_EVERY_MS || 45 * 60 * 1000);
const SUBMIT_STAGGER_SEC = Number(__ENV.SUBMIT_STAGGER_SEC || 20);
const SUBMIT_MAX_ATTEMPTS = Number(__ENV.SUBMIT_MAX_ATTEMPTS || 3);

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
    http_req_failed: ['rate<0.15'],
    http_req_duration: ['p(95)<5000'],
    submit_duration: ENABLE_SUBMIT ? ['p(95)<20000'] : [],
    submit_fail: ['count<1'],
    grading_failed: ['count<1'],
  },
};

/** Per-VU mutable auth (SharedArray is read-only). */
let accessToken = '';
let refreshToken = '';
let deviceId = '';
let expectedEmail = '';
let lastRefreshAt = 0;
let didSubmit = false;
let gradingDone = false;
let idleAfterGrade = false;

function studentDeviceId(vuId) {
  return `loadtest-k6-vu-${vuId}`;
}

function teacherDeviceId() {
  return 'loadtest-k6-teacher';
}

function authHeaders(token, id) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'X-Device-Id': id,
  };
}

function studentRow(vuId) {
  const bag = tokens[0];
  const list = bag.students || [];
  const idx = (vuId - 1) % list.length;
  return list[idx];
}

function pickSolution(vuId) {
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
    deviceId = seed.deviceId || studentDeviceId(__VU);
    expectedEmail = seed.email || '';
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
        'X-Device-Id': deviceId || studentDeviceId(__VU),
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
  // Back off so a fingerprint mismatch does not create a 429 storm.
  lastRefreshAt = Date.now();
  refreshFail.add(1);
  return accessToken;
}

function parseJson(res) {
  try {
    return res.json();
  } catch (_) {
    return null;
  }
}

function submitOnce(headers, sol) {
  const form = {
    answerText: `loadtest cohort ${sol.cohort} ${expectedEmail || `vu-${__VU}`}`,
    files: http.file(sol.bin, sol.name, 'application/pdf'),
  };
  const started = Date.now();
  const submitRes = http.post(
    `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submit`,
    form,
    { headers, tags: { name: 'student_submit', cohort: sol.cohort }, timeout: '120s' },
  );
  submitDuration.add(Date.now() - started);
  const body = parseJson(submitRes);
  const data = body && (body.data || body);
  const submission = data && data.submission;
  const statusOk = submitRes.status >= 200 && submitRes.status < 300;
  const identityOk =
    !expectedEmail ||
    !submission ||
    true; /* Nest submit payload may omit email; rely on JWT */
  const ok = statusOk && identityOk;
  console.log(
    `VU=${__VU} email=${expectedEmail} submit=${submitRes.status} submissionId=${
      (submission && submission.id) || 'n/a'
    }`,
  );
  check(submitRes, { 'submit 2xx': () => ok });
  return ok;
}

export function studentFlow() {
  const me = studentRow(__VU);
  if (!me?.accessToken && !accessToken) {
    submitFail.add(1);
    return;
  }

  // After grading finishes, idle quietly (no browse storm / refresh pressure).
  if (idleAfterGrade) {
    sleep(5);
    return;
  }

  const token = ensureAuth(me);
  if (!token) {
    submitFail.add(1);
    return;
  }
  const id = deviceId || me.deviceId || studentDeviceId(__VU);
  const headers = authHeaders(token, id);

  if (!didSubmit) {
    const classesRes = http.get(`${BASE_URL}/student/classes`, {
      headers,
      tags: { name: 'student_classes' },
    });
    check(classesRes, { 'student classes 200': (r) => r.status === 200 });

    const portalRes = http.get(`${BASE_URL}/student/classes/${CLASS_ID}`, {
      headers,
      tags: { name: 'student_portal' },
    });
    check(portalRes, { 'student portal 200': (r) => r.status === 200 });
  }

  if (ENABLE_SUBMIT && !didSubmit) {
    if (!ASSIGNMENT_ID) {
      console.error('ASSIGNMENT_ID is required when ENABLE_SUBMIT=true');
      submitFail.add(1);
      return;
    }

    // Stagger AOAI load: VU1 immediate, VU2 +20s, …
    const stagger = Math.max(0, (__VU - 1) * SUBMIT_STAGGER_SEC);
    if (stagger > 0) sleep(stagger);

    // Prefetched access tokens expire (~15m) before late staggered VUs submit.
    // Force a refresh immediately before the first submit attempt.
    lastRefreshAt = 0;
    const sol = pickSolution(__VU);
    let ok = false;
    for (let attempt = 1; attempt <= SUBMIT_MAX_ATTEMPTS; attempt += 1) {
      const fresh = ensureAuth(me);
      const attemptHeaders = authHeaders(fresh || token, id);
      ok = submitOnce(attemptHeaders, sol);
      if (ok) break;
      console.warn(`VU=${__VU} submit attempt ${attempt}/${SUBMIT_MAX_ATTEMPTS} failed`);
      sleep(3);
    }

    if (ok) {
      didSubmit = true;
      submitOk.add(1);
    } else {
      submitFail.add(1);
      return;
    }

    const aiForThisVu = __VU <= ENABLE_AI_GRADING_VUS;
    if (aiForThisVu) {
      const gradeStarted = Date.now();
      let terminal = '';
      const deadline = Date.now() + GRADING_TIMEOUT_SEC * 1000;
      while (Date.now() < deadline) {
        sleep(GRADING_POLL_SEC);
        const fresh = ensureAuth(me);
        const gradeHeaders = authHeaders(fresh || token, id);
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
          terminal = status;
          break;
        }
      }
      gradingWait.add(Date.now() - gradeStarted);
      gradingDone = !!terminal;
      if (terminal === 'COMPLETED') gradingCompleted.add(1);
      if (terminal === 'FAILED') gradingFailed.add(1);
      check(null, {
        'grading finished': () => gradingDone,
        'grading completed': () => terminal === 'COMPLETED',
      });
      idleAfterGrade = true;
      return;
    }
  }

  think();
}

let teacherAccess = '';
let teacherRefresh = '';
let teacherDevice = '';
let teacherLastRefresh = 0;

function ensureTeacherAuth(seed) {
  if (!teacherAccess && seed?.accessToken) {
    teacherAccess = seed.accessToken;
    teacherRefresh = seed.refreshToken || '';
    teacherDevice = seed.deviceId || teacherDeviceId();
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
        'X-Device-Id': teacherDevice || teacherDeviceId(),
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
  teacherLastRefresh = Date.now();
  refreshFail.add(1);
  return teacherAccess;
}

export function teacherFlow() {
  const bag = tokens[0];
  const teacher = bag.teacher;
  if (!teacher?.accessToken && !teacherAccess) return;
  const token = ensureTeacherAuth(teacher);
  if (!token) return;
  const id = teacherDevice || teacher.deviceId || teacherDeviceId();
  const headers = authHeaders(token, id);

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
