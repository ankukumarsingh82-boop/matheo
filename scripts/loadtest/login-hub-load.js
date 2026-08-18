/**
 * k6 p150 login + class-hub load.
 *
 * MODE=login-storm (default):
 *   150 VUs POST /auth/login over a 30–60s bell spike (shared IP, unique emails),
 *   then browse the student class hub on success. Login is 5/min per IP+email,
 *   so a school NAT should not 429 the class. 429s mean the same email retried too fast.
 *
 * MODE=hub:
 *   150 VUs with pre-issued JWTs (issue-loadtest-tokens.cjs) browse
 *   GET /users/me, /student/classes, /student/classes/:classId for HOLD.
 *   No submit, no AI grading.
 *
 * Run from scripts/loadtest/ so tokens.json resolves.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Counter } from 'k6/metrics';
import { SharedArray } from 'k6/data';

const MODE = (__ENV.MODE || 'login-storm').toLowerCase();
const IS_HUB = MODE === 'hub';

const loginDuration = new Trend('login_duration', true);
const usersMeDuration = new Trend('users_me_duration', true);
const studentClassesDuration = new Trend('student_classes_duration', true);
const studentPortalDuration = new Trend('student_portal_duration', true);
const lightDuration = new Trend('light_api_duration', true);
const loginOk = new Counter('login_ok');
const login429 = new Counter('login_429');
const loginOtherFail = new Counter('login_other_fail');
const hubBrowseOk = new Counter('hub_browse_ok');
const hubBrowseFail = new Counter('hub_browse_fail');
const spaWarmOk = new Counter('spa_warm_ok');

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:4000/api/v1').replace(/\/$/, '');
const SPA_BASE_URL = (__ENV.SPA_BASE_URL || '').replace(/\/$/, '');
const CLASS_ID = __ENV.CLASS_ID || 'loadtest-class-50';
const PASSWORD = __ENV.LOADTEST_PASSWORD || 'LoadTestPass1234';
const VUS = Number(__ENV.VUS || 150);
const RAMP = __ENV.RAMP || (IS_HUB ? '1m' : '30s');
const HOLD = __ENV.HOLD || (IS_HUB ? '5m' : '90s');
const THINK_MIN = Number(__ENV.THINK_MIN || 2);
const THINK_MAX = Number(__ENV.THINK_MAX || 8);
const LOGIN_RETRY_COUNT = Number(__ENV.LOGIN_RETRY_COUNT || 2);
const LOGIN_RETRY_SLEEP_SEC = Number(__ENV.LOGIN_RETRY_SLEEP_SEC || 3);

const tokens = IS_HUB
  ? new SharedArray('tokens', () => {
      const path = __ENV.LOADTEST_TOKENS_PATH || 'tokens.json';
      return [JSON.parse(open(path))];
    })
  : null;

const loginExpected = http.expectedStatuses(200, 401, 403, 429);

const scenarios = IS_HUB
  ? {
      classHub: {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: [
          { duration: RAMP, target: VUS },
          { duration: HOLD, target: VUS },
          { duration: '30s', target: 0 },
        ],
        gracefulRampDown: '30s',
        exec: 'hubFlow',
      },
    }
  : {
      loginStorm: {
        executor: 'ramping-vus',
        startVUs: 0,
        stages: [
          { duration: RAMP, target: VUS },
          { duration: HOLD, target: VUS },
          { duration: '30s', target: 0 },
        ],
        gracefulRampDown: '30s',
        exec: 'loginStormFlow',
      },
    };

export const options = {
  scenarios,
  thresholds: IS_HUB
    ? {
        http_req_failed: ['rate<0.10'],
        users_me_duration: ['p(95)<2000'],
        student_classes_duration: ['p(95)<2000'],
        student_portal_duration: ['p(95)<3000'],
        hub_browse_fail: ['count<30'],
      }
    : {
        // 429s should only appear when the same email hammers login.
        login_other_fail: ['count<80'],
        login_duration: ['p(95)<12000'],
      },
};

let accessToken = '';
let deviceId = '';
let expectedEmail = '';
let didSpaWarm = false;
let loggedIn = false;

function studentEmail(oneBased) {
  return `loadtest.student.${String(oneBased).padStart(2, '0')}@vedora.load`;
}

function studentDeviceId(oneBased) {
  return `loadtest-k6-vu-${oneBased}`;
}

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
  return tokens ? tokens[0] : { students: [] };
}

function studentSeed() {
  const list = bag().students || [];
  if (!list.length) return null;
  return list[(__VU - 1) % list.length];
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
  http.get(`${SPA_BASE_URL}/login`, { tags: { name: 'spa_login' }, redirects: 5 });
}

function timedGet(url, headers, name, trend) {
  const started = Date.now();
  const res = http.get(url, { headers, tags: { name } });
  const ms = Date.now() - started;
  lightDuration.add(ms);
  if (trend) trend.add(ms);
  return res;
}

function studentBrowseOnce(headers) {
  const me = timedGet(`${BASE_URL}/users/me`, headers, 'users_me', usersMeDuration);
  const meOk = check(me, { 'users/me 200': (r) => r.status === 200 });

  const classes = timedGet(
    `${BASE_URL}/student/classes`,
    headers,
    'student_classes',
    studentClassesDuration,
  );
  const classesOk = check(classes, { 'student classes 200': (r) => r.status === 200 });

  const portal = timedGet(
    `${BASE_URL}/student/classes/${CLASS_ID}`,
    headers,
    'student_portal',
    studentPortalDuration,
  );
  const portalOk = check(portal, { 'student portal 200': (r) => r.status === 200 });

  if (meOk && classesOk && portalOk) hubBrowseOk.add(1);
  else hubBrowseFail.add(1);
}

function tryLogin(email, id) {
  const started = Date.now();
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email, password: PASSWORD }),
    {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Device-Id': id,
      },
      timeout: '25s',
      tags: { name: 'auth_login' },
      responseCallback: loginExpected,
    },
  );
  loginDuration.add(Date.now() - started);

  if (res.status >= 200 && res.status < 300) {
    try {
      const body = res.json();
      const data = body.data || body;
      if (data.accessToken) {
        accessToken = data.accessToken;
        loginOk.add(1);
        check(res, { 'login 200': () => true });
        return true;
      }
    } catch (_) {
      /* fall through */
    }
    loginOtherFail.add(1);
    return false;
  }
  if (res.status === 429) {
    login429.add(1);
    return false;
  }
  loginOtherFail.add(1);
  return false;
}

export function loginStormFlow() {
  const oneBased = __VU;
  expectedEmail = studentEmail(oneBased);
  deviceId = studentDeviceId(oneBased);
  warmSpa();

  if (!loggedIn) {
    let ok = tryLogin(expectedEmail, deviceId);
    for (let i = 0; !ok && i < LOGIN_RETRY_COUNT; i += 1) {
      sleep(LOGIN_RETRY_SLEEP_SEC);
      ok = tryLogin(expectedEmail, deviceId);
    }
    loggedIn = ok;
    if (!ok) {
      think();
      return;
    }
  }

  studentBrowseOnce(authHeaders(accessToken, deviceId));
  think();
}

export function hubFlow() {
  const seed = studentSeed();
  if (!seed?.accessToken) {
    hubBrowseFail.add(1);
    return;
  }
  if (!accessToken) {
    accessToken = seed.accessToken;
    deviceId = seed.deviceId || studentDeviceId(__VU);
    expectedEmail = seed.email || studentEmail(__VU);
  }
  warmSpa();
  studentBrowseOnce(authHeaders(accessToken, deviceId));
  think();
}

export function handleSummary(data) {
  const countOf = (name) => (data.metrics[name] && data.metrics[name].values.count) || 0;
  const valOf = (name, key) => {
    const m = data.metrics[name];
    if (!m || !m.values) return null;
    return m.values[key] ?? null;
  };
  const lines = [
    '',
    `=== p150 ${MODE} scorecard ===`,
    `login_ok=${countOf('login_ok')} login_429=${countOf('login_429')} login_other_fail=${countOf('login_other_fail')}`,
    `hub_browse_ok=${countOf('hub_browse_ok')} hub_browse_fail=${countOf('hub_browse_fail')}`,
    `login_p95_ms=${valOf('login_duration', 'p(95)')} users_me_p95_ms=${valOf('users_me_duration', 'p(95)')} classes_p95_ms=${valOf('student_classes_duration', 'p(95)')} portal_p95_ms=${valOf('student_portal_duration', 'p(95)')}`,
    `http_req_failed_rate=${valOf('http_req_failed', 'rate')} http_reqs=${valOf('http_reqs', 'count')} http_req_duration_p95=${valOf('http_req_duration', 'p(95)')}`,
    IS_HUB
      ? 'Event pass if hub GETs stay under p95 targets and failure rate is low.'
      : 'Event pass if most of 150 log in (p95 a few to ~10s). 429s only if the same email retries too fast.',
    '',
    '--- k6 metrics ---',
  ];
  const names = Object.keys(data.metrics || {}).sort();
  for (const name of names) {
    const v = data.metrics[name].values || {};
    const bits = [];
    if (v.count != null) bits.push(`count=${v.count}`);
    if (v.rate != null) bits.push(`rate=${Number(v.rate).toFixed(4)}`);
    if (v['p(95)'] != null) bits.push(`p95=${Number(v['p(95)']).toFixed(1)}`);
    if (v.avg != null) bits.push(`avg=${Number(v.avg).toFixed(1)}`);
    lines.push(`  ${name}: ${bits.join(' ')}`);
  }
  lines.push('');
  const scorecard = {
    mode: MODE,
    generatedAt: new Date().toISOString(),
    login_ok: countOf('login_ok'),
    login_429: countOf('login_429'),
    login_other_fail: countOf('login_other_fail'),
    hub_browse_ok: countOf('hub_browse_ok'),
    hub_browse_fail: countOf('hub_browse_fail'),
    http_req_failed_rate: valOf('http_req_failed', 'rate'),
    users_me_p95_ms: valOf('users_me_duration', 'p(95)'),
    student_classes_p95_ms: valOf('student_classes_duration', 'p(95)'),
    student_portal_p95_ms: valOf('student_portal_duration', 'p(95)'),
    login_p95_ms: valOf('login_duration', 'p(95)'),
  };
  return {
    stdout: lines.join('\n'),
    '../../artifacts/load-tests/p150-scorecard.json': `${JSON.stringify(scorecard, null, 2)}\n`,
  };
}
