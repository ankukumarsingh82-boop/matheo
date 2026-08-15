/**
 * k6 mixed-site load — SPA-equivalent API mix for ~15 VUs (pair with Playwright cohort).
 *
 * Personas (defaults):
 *   studentBrowsers   ×7  — classes + portal (+ occasional grading result)
 *   studentSubmitters ×4  — browse + one staggered submit + AI poll
 *   teacherLight      ×2  — worksheets / assignments / hub (teacher + teacher2)
 *   teacherHeavy      ×1  — light loop + one quick-generate (teacher1 only)
 *
 * Prerequisites:
 *   1. Seed (2 teachers + ≥20 students)
 *   2. Prefetch tokens → tokens.json (includes teacher2)
 *   3. Publish assignment on loadtest-class-50; set ASSIGNMENT_ID for submit path
 *   4. Optional SPA_BASE_URL for Static Web App asset warm
 *
 * See traces/spa-api-sequences.md for the SPA call order this script mirrors.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';

const lightDuration = new Trend('light_api_duration', true);
const submitDuration = new Trend('submit_duration', true);
const gradingWait = new Trend('grading_wait', true);
const submitOk = new Counter('submit_ok');
const submitFail = new Counter('submit_fail');
const refreshOk = new Counter('refresh_ok');
const refreshFail = new Counter('refresh_fail');
const gradingCompleted = new Counter('grading_completed');
const gradingFailed = new Counter('grading_failed');
const teacherHeavyOk = new Counter('teacher_heavy_ok');
const teacherHeavyFail = new Counter('teacher_heavy_fail');
const spaWarmOk = new Counter('spa_warm_ok');

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const SPA_BASE_URL = (__ENV.SPA_BASE_URL || '').replace(/\/$/, '');
const CLASS_ID = __ENV.CLASS_ID || 'loadtest-class-50';
const CLASS2_ID = __ENV.CLASS2_ID || 'loadtest-class-teacher2';
const ASSIGNMENT_ID = __ENV.ASSIGNMENT_ID || '';
const ENABLE_SUBMIT = (__ENV.ENABLE_SUBMIT || 'false').toLowerCase() === 'true';
const ENABLE_TEACHER_HEAVY = (__ENV.ENABLE_TEACHER_HEAVY || 'true').toLowerCase() === 'true';

const VUS_BROWSE = Number(__ENV.VUS_BROWSE || 7);
const VUS_SUBMIT = Number(__ENV.VUS_SUBMIT || 4);
const VUS_TEACHER_LIGHT = Number(__ENV.VUS_TEACHER_LIGHT || 2);
const VUS_TEACHER_HEAVY = Number(__ENV.VUS_TEACHER_HEAVY || 1);

const RAMP = __ENV.RAMP || '1m';
const HOLD = __ENV.HOLD || '15m';
const THINK_MIN = Number(__ENV.THINK_MIN || 2);
const THINK_MAX = Number(__ENV.THINK_MAX || 8);
const GRADING_POLL_SEC = Number(__ENV.GRADING_POLL_SEC || 10);
const GRADING_TIMEOUT_SEC = Number(__ENV.GRADING_TIMEOUT_SEC || 900);
const REFRESH_EVERY_MS = Number(__ENV.REFRESH_EVERY_MS || 45 * 60 * 1000);
const SUBMIT_STAGGER_SEC = Number(__ENV.SUBMIT_STAGGER_SEC || 20);
const SUBMIT_MAX_ATTEMPTS = Number(__ENV.SUBMIT_MAX_ATTEMPTS || 3);

const tokens = new SharedArray('tokens', () => {
  const path = __ENV.LOADTEST_TOKENS_PATH || 'tokens.json';
  return [JSON.parse(open(path))];
});

const solutionA = open(__ENV.SOLUTION_A || 'fixtures/solution-a.pdf', 'b');
const solutionB = open(__ENV.SOLUTION_B || 'fixtures/solution-b.pdf', 'b');

const scenarios = {};
if (VUS_BROWSE > 0) {
  scenarios.studentBrowsers = {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: RAMP, target: VUS_BROWSE },
      { duration: HOLD, target: VUS_BROWSE },
      { duration: '1m', target: 0 },
    ],
    gracefulRampDown: '30s',
    exec: 'studentBrowseFlow',
  };
}
if (ENABLE_SUBMIT && VUS_SUBMIT > 0) {
  scenarios.studentSubmitters = {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: [
      { duration: RAMP, target: VUS_SUBMIT },
      { duration: HOLD, target: VUS_SUBMIT },
      { duration: '1m', target: 0 },
    ],
    gracefulRampDown: '30s',
    exec: 'studentSubmitFlow',
  };
}
if (VUS_TEACHER_LIGHT > 0) {
  scenarios.teacherLight = {
    executor: 'constant-vus',
    vus: VUS_TEACHER_LIGHT,
    duration: HOLD,
    startTime: RAMP,
    exec: 'teacherLightFlow',
  };
}
if (ENABLE_TEACHER_HEAVY && VUS_TEACHER_HEAVY > 0) {
  scenarios.teacherHeavy = {
    executor: 'constant-vus',
    vus: VUS_TEACHER_HEAVY,
    duration: HOLD,
    startTime: RAMP,
    exec: 'teacherHeavyFlow',
  };
}

export const options = {
  scenarios,
  thresholds: {
    http_req_failed: ['rate<0.15'],
    light_api_duration: ['p(95)<2000'],
    http_req_duration: ['p(95)<5000'],
    submit_fail: ENABLE_SUBMIT ? ['count<3'] : [],
    teacher_heavy_fail: ENABLE_TEACHER_HEAVY ? ['count<2'] : [],
  },
};

let accessToken = '';
let refreshToken = '';
let deviceId = '';
let expectedEmail = '';
let lastRefreshAt = 0;
let didSpaWarm = false;
let didSubmit = false;
let idleAfterGrade = false;
let didTeacherHeavy = false;

function authHeaders(token, id) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'X-Device-Id': id,
  };
}

function think() {
  const span = Math.max(0, THINK_MAX - THINK_MIN);
  sleep(THINK_MIN + Math.random() * span);
}

function bag() {
  return tokens[0];
}

function studentByScenarioIndex(scenarioOffset) {
  const list = bag().students || [];
  if (!list.length) return null;
  // scenarioOffset is 0-based within the scenario; map to absolute student slot
  const idx = scenarioOffset % list.length;
  return list[idx];
}

function ensureAuth(seed, fallbackDeviceId) {
  if (!accessToken && seed?.accessToken) {
    accessToken = seed.accessToken;
    refreshToken = seed.refreshToken || '';
    deviceId = seed.deviceId || fallbackDeviceId;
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
        'X-Device-Id': deviceId || fallbackDeviceId,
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
  lastRefreshAt = Date.now();
  refreshFail.add(1);
  return accessToken;
}

function timedGet(url, headers, name) {
  const started = Date.now();
  const res = http.get(url, { headers, tags: { name } });
  lightDuration.add(Date.now() - started);
  return res;
}

function warmSpa() {
  if (didSpaWarm || !SPA_BASE_URL) return;
  didSpaWarm = true;
  const home = http.get(`${SPA_BASE_URL}/`, { tags: { name: 'spa_home' }, redirects: 5 });
  check(home, { 'spa home not 5xx': (r) => r.status < 500 });
  if (home.status >= 200 && home.status < 400) spaWarmOk.add(1);

  const html = home.body || '';
  const assetRe = /\/assets\/[^"'()\s]+\.(?:js|css)/g;
  const seen = {};
  let m;
  let count = 0;
  while ((m = assetRe.exec(html)) !== null && count < 8) {
    const path = m[0];
    if (seen[path]) continue;
    seen[path] = true;
    count += 1;
    const abs = path.startsWith('http') ? path : `${SPA_BASE_URL}${path}`;
    http.get(abs, { tags: { name: 'spa_asset' } });
  }
  // Always hit login shell once (common SPA entry).
  http.get(`${SPA_BASE_URL}/login`, { tags: { name: 'spa_login' }, redirects: 5 });
}

function studentBrowseOnce(headers) {
  const me = timedGet(`${BASE_URL}/users/me`, headers, 'users_me');
  check(me, { 'users/me 200': (r) => r.status === 200 });

  const classes = timedGet(`${BASE_URL}/student/classes`, headers, 'student_classes');
  check(classes, { 'student classes 200': (r) => r.status === 200 });

  const portal = timedGet(`${BASE_URL}/student/classes/${CLASS_ID}`, headers, 'student_portal');
  check(portal, { 'student portal 200': (r) => r.status === 200 });

  if (ASSIGNMENT_ID && Math.random() < 0.35) {
    timedGet(
      `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/my-grading-result`,
      headers,
      'student_grading_peek',
    );
  }
}

function pickSolution(vuId) {
  return vuId % 2 === 0
    ? { bin: solutionA, name: 'solution-a.pdf', cohort: 'A' }
    : { bin: solutionB, name: 'solution-b.pdf', cohort: 'B' };
}

function submitOnce(headers, sol) {
  const form = {
    answerText: `mixed-load cohort ${sol.cohort} ${expectedEmail || `vu-${__VU}`}`,
    files: http.file(sol.bin, sol.name, 'application/pdf'),
  };
  const started = Date.now();
  const submitRes = http.post(
    `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/submit`,
    form,
    { headers, tags: { name: 'student_submit', cohort: sol.cohort }, timeout: '120s' },
  );
  submitDuration.add(Date.now() - started);
  const ok = submitRes.status >= 200 && submitRes.status < 300;
  console.log(`VU=${__VU} email=${expectedEmail} submit=${submitRes.status}`);
  check(submitRes, { 'submit 2xx': () => ok });
  return ok;
}

function pollGrading(headersSeed, me) {
  const gradeStarted = Date.now();
  let terminal = '';
  const deadline = Date.now() + GRADING_TIMEOUT_SEC * 1000;
  while (Date.now() < deadline) {
    sleep(GRADING_POLL_SEC);
    const fresh = ensureAuth(me, deviceId);
    const gradeHeaders = authHeaders(fresh || accessToken, deviceId);
    const gradeRes = http.get(
      `${BASE_URL}/student/classes/${CLASS_ID}/assignments/${ASSIGNMENT_ID}/my-grading-result`,
      { headers: gradeHeaders, tags: { name: 'student_grading_poll' } },
    );
    if (gradeRes.status !== 200) continue;
    try {
      const body = gradeRes.json();
      const status = (body.data && body.data.gradingStatus) || body.gradingStatus || '';
      if (status === 'COMPLETED' || status === 'FAILED') {
        terminal = status;
        break;
      }
    } catch (_) {
      /* ignore */
    }
  }
  gradingWait.add(Date.now() - gradeStarted);
  if (terminal === 'COMPLETED') gradingCompleted.add(1);
  if (terminal === 'FAILED') gradingFailed.add(1);
  return terminal;
}

export function studentBrowseFlow() {
  // Reserve students 01–07 for browse (VU 1..VUS_BROWSE)
  const me = studentByScenarioIndex(__VU - 1);
  if (!me?.accessToken && !accessToken) return;
  warmSpa();
  const token = ensureAuth(me, me.deviceId || `loadtest-k6-vu-${__VU}`);
  if (!token) return;
  const headers = authHeaders(token, deviceId || me.deviceId);
  studentBrowseOnce(headers);
  think();
}

export function studentSubmitFlow() {
  // Map submit VUs onto students after browse cohort (offset 7 → student 08+)
  const me = studentByScenarioIndex(VUS_BROWSE + (__VU - 1));
  if (!me?.accessToken && !accessToken) {
    submitFail.add(1);
    return;
  }
  if (idleAfterGrade) {
    sleep(5);
    return;
  }

  warmSpa();
  const token = ensureAuth(me, me.deviceId || `loadtest-k6-vu-submit-${__VU}`);
  if (!token) {
    submitFail.add(1);
    return;
  }
  const headers = authHeaders(token, deviceId || me.deviceId);
  studentBrowseOnce(headers);

  if (!ENABLE_SUBMIT || didSubmit) {
    think();
    return;
  }
  if (!ASSIGNMENT_ID) {
    console.error('ASSIGNMENT_ID required when ENABLE_SUBMIT=true');
    submitFail.add(1);
    return;
  }

  const stagger = Math.max(0, (__VU - 1) * SUBMIT_STAGGER_SEC);
  if (stagger > 0) sleep(stagger);

  const sol = pickSolution(__VU);
  let ok = false;
  for (let attempt = 1; attempt <= SUBMIT_MAX_ATTEMPTS; attempt += 1) {
    const fresh = ensureAuth(me, deviceId);
    ok = submitOnce(authHeaders(fresh || token, deviceId), sol);
    if (ok) break;
    sleep(3);
  }
  if (!ok) {
    submitFail.add(1);
    return;
  }
  didSubmit = true;
  submitOk.add(1);
  pollGrading(headers, me);
  idleAfterGrade = true;
}

function teacherLightOnce(headers, classId) {
  const me = timedGet(`${BASE_URL}/users/me`, headers, 'users_me');
  check(me, { 'teacher me 200': (r) => r.status === 200 });

  const classes = timedGet(`${BASE_URL}/teacher/classes`, headers, 'teacher_classes');
  check(classes, { 'teacher classes 200': (r) => r.status === 200 });

  timedGet(`${BASE_URL}/teacher/classes/${classId}`, headers, 'teacher_class');
  timedGet(`${BASE_URL}/teacher/classes/${classId}/worksheets`, headers, 'teacher_worksheets');
  timedGet(`${BASE_URL}/teacher/classes/${classId}/assignments`, headers, 'teacher_assignments');

  if (ASSIGNMENT_ID && classId === CLASS_ID) {
    timedGet(
      `${BASE_URL}/teacher/classes/${classId}/assignments/${ASSIGNMENT_ID}/grading`,
      headers,
      'teacher_grading_hub',
    );
    timedGet(
      `${BASE_URL}/teacher/classes/${classId}/assignments/${ASSIGNMENT_ID}/submissions`,
      headers,
      'teacher_submissions',
    );
  }
}

export function teacherLightFlow() {
  const t1 = bag().teacher;
  const t2 = bag().teacher2;
  // VU1 → teacher1/class-50; VU2 → teacher2/class-teacher2
  const usePrimary = __VU === 1 || !t2?.accessToken;
  const seed = usePrimary ? t1 : t2;
  const classId = usePrimary ? CLASS_ID : CLASS2_ID;
  const fallbackDevice = usePrimary ? 'loadtest-k6-teacher' : 'loadtest-k6-teacher2';
  if (!seed?.accessToken && !accessToken) return;

  warmSpa();
  const token = ensureAuth(seed, seed.deviceId || fallbackDevice);
  if (!token) return;
  const headers = authHeaders(token, deviceId || seed.deviceId || fallbackDevice);
  teacherLightOnce(headers, classId);
  sleep(5);
}

export function teacherHeavyFlow() {
  const seed = bag().teacher;
  if (!seed?.accessToken && !accessToken) return;
  warmSpa();
  const token = ensureAuth(seed, seed.deviceId || 'loadtest-k6-teacher');
  if (!token) return;
  const headers = authHeaders(token, deviceId || seed.deviceId || 'loadtest-k6-teacher');
  teacherLightOnce(headers, CLASS_ID);

  if (!ENABLE_TEACHER_HEAVY || didTeacherHeavy) {
    sleep(5);
    return;
  }

  // One heavy action per VU for the whole test
  const payload = JSON.stringify({
    classLevel: '12',
    subject: 'Mathematics',
    difficulty: 'easy',
    title: `Loadtest quick-gen ${Date.now()}`,
    chapterNumbers: [1],
    sections: [
      {
        id: 'sec-short',
        label: 'Very short',
        questionType: 'very_short',
        questionCount: 1,
        marksPerQuestion: 1,
      },
    ],
  });

  const started = Date.now();
  const res = http.post(`${BASE_URL}/teacher/classes/${CLASS_ID}/worksheets/quick-generate`, payload, {
    headers: { ...headers, 'Content-Type': 'application/json' },
    tags: { name: 'teacher_quick_generate' },
    timeout: '180s',
  });
  lightDuration.add(Date.now() - started);
  didTeacherHeavy = true;
  if (res.status >= 200 && res.status < 300) {
    teacherHeavyOk.add(1);
    console.log(`teacher heavy ok status=${res.status}`);
  } else {
    teacherHeavyFail.add(1);
    console.warn(`teacher heavy failed status=${res.status} body=${String(res.body).slice(0, 200)}`);
  }
  sleep(8);
}
