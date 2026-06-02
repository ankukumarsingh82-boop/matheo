const { mkdirSync, writeFileSync } = require("fs");
const { join } = require("path");
const { spawnSync } = require("child_process");

const baseUrl = (
  process.env.LOADTEST_BASE_URL ?? "http://localhost:4000/api/v1"
).replace(/\/$/, "");
const durationSec = parsePositiveInt(process.env.LOADTEST_DURATION, 20);
const connections = parsePositiveInt(process.env.LOADTEST_CONNECTIONS, 25);
const workers = parsePositiveInt(process.env.LOADTEST_WORKERS, 1);
const requestTimeoutMs = parsePositiveInt(
  process.env.LOADTEST_REQUEST_TIMEOUT_MS,
  5000,
);

const scenarios = [
  { name: "health", method: "GET", path: "/health" },
  {
    name: "dashboard-summary",
    method: "GET",
    path: "/dashboard/summary",
    auth: true,
  },
  {
    name: "recommendations-today",
    method: "GET",
    path: "/recommendations/today",
    auth: true,
  },
  {
    name: "wrong-notes-recent",
    method: "GET",
    path: "/wrong-notes/recent?limit=3",
    auth: true,
  },
  {
    name: "mock-exams-summary",
    method: "GET",
    path: "/mock-exams/summary",
    auth: true,
  },
];

async function main() {
  await ensureReachable("/health/live");
  const token = await resolveAccessToken();

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outputDir = join(process.cwd(), "artifacts", "load-tests");
  mkdirSync(outputDir, { recursive: true });

  const results = [];
  for (const scenario of scenarios) {
    const result = runAutocannon({
      ...scenario,
      token: scenario.auth ? token : null,
    });
    results.push(result);
  }

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    durationSec,
    connections,
    workers,
    scenarios: results,
  };

  const filePath = join(outputDir, `backend-load-${timestamp}.json`);
  writeFileSync(filePath, JSON.stringify(report, null, 2));

  printSummary(results, filePath);
}

async function ensureReachable(pathname) {
  let response;
  try {
    response = await fetch(`${baseUrl}${pathname}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
  } catch (error) {
    throw new Error(
      `Backend is unreachable at ${baseUrl}. Start Postgres and the server first, then rerun the load test.\n${error.message}`,
    );
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(
      `Backend preflight failed for ${pathname}: ${response.status} ${trim(body)}`,
    );
  }
}

async function resolveAccessToken() {
  if (process.env.LOADTEST_ACCESS_TOKEN) {
    return process.env.LOADTEST_ACCESS_TOKEN;
  }

  try {
    const devLogin = await jsonRequest("/auth/dev-login", { method: "POST" });
    if (
      typeof devLogin?.accessToken === "string" &&
      devLogin.accessToken.length > 0
    ) {
      return devLogin.accessToken;
    }
  } catch (error) {
    if (!process.env.LOADTEST_EMAIL || !process.env.LOADTEST_PASSWORD) {
      throw new Error(
        `Unable to get an access token via /auth/dev-login and no LOADTEST_EMAIL/LOADTEST_PASSWORD fallback was provided.\n${error.message}`,
      );
    }
  }

  const login = await jsonRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: process.env.LOADTEST_EMAIL,
      password: process.env.LOADTEST_PASSWORD,
    }),
  });

  if (
    typeof login?.accessToken !== "string" ||
    login.accessToken.length === 0
  ) {
    throw new Error("Login response did not include an accessToken");
  }

  return login.accessToken;
}

async function jsonRequest(pathname, init = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(requestTimeoutMs),
  });

  const text = await response.text();
  const data = text ? tryParseJson(text) : null;

  if (!response.ok) {
    throw new Error(`${pathname} failed: ${response.status} ${trim(text)}`);
  }

  return data && typeof data === "object" && "data" in data ? data.data : data;
}

function runAutocannon({ name, method, path, token }) {
  const args = [
    "--yes",
    "autocannon@8.0.0",
    "-j",
    "--renderStatusCodes",
    "--workers",
    String(workers),
    "--connections",
    String(connections),
    "--duration",
    String(durationSec),
    "--method",
    method,
  ];

  args.push("-H", "Accept=application/json");
  if (token) {
    args.push("-H", `Authorization=Bearer ${token}`);
  }
  args.push(`${baseUrl}${path}`);

  const proc =
    process.platform === "win32"
      ? spawnSync(
          "powershell.exe",
          ["-NoProfile", "-Command", buildPowerShellAutocannonCommand(args)],
          {
            encoding: "utf8",
            cwd: process.cwd(),
            maxBuffer: 20 * 1024 * 1024,
          },
        )
      : spawnSync("npx", args, {
          encoding: "utf8",
          cwd: process.cwd(),
          maxBuffer: 20 * 1024 * 1024,
        });

  if (proc.status !== 0) {
    const errorText = trim(proc.stderr || proc.stdout || "autocannon failed");
    throw new Error(`Load test failed for ${name}: ${errorText}`);
  }

  const raw = tryParseJson(proc.stdout);
  if (!raw) {
    throw new Error(`Unable to parse autocannon JSON output for ${name}`);
  }

  return {
    name,
    method,
    path,
    requestsPerSecAvg: raw.requests?.average ?? null,
    latencyMsAvg: raw.latency?.average ?? null,
    latencyMsP97_5: raw.latency?.p97_5 ?? null,
    throughputBytesPerSecAvg: raw.throughput?.average ?? null,
    non2xx: raw.non2xx ?? 0,
    timeouts: raw.timeouts ?? 0,
    errors: raw.errors ?? 0,
    statusCodes:
      raw["1xx"] || raw["2xx"] || raw["3xx"] || raw["4xx"] || raw["5xx"]
        ? {
            "1xx": raw["1xx"] ?? 0,
            "2xx": raw["2xx"] ?? 0,
            "3xx": raw["3xx"] ?? 0,
            "4xx": raw["4xx"] ?? 0,
            "5xx": raw["5xx"] ?? 0,
          }
        : null,
    raw,
  };
}

function printSummary(results, filePath) {
  console.log(`Backend load test complete: ${filePath}`);
  console.log("");
  console.log(
    "Scenario                 RPS avg   Lat avg   P97.5    5xx   4xx   Timeouts",
  );
  console.log(
    "-----------------------  --------  --------  -------  ----  ----  --------",
  );
  for (const result of results) {
    const codes = result.statusCodes ?? {};
    console.log(
      [
        padRight(result.name, 23),
        padLeft(formatNumber(result.requestsPerSecAvg, 1), 8),
        padLeft(formatNumber(result.latencyMsAvg, 1), 8),
        padLeft(formatNumber(result.latencyMsP97_5, 1), 7),
        padLeft(String(codes["5xx"] ?? 0), 4),
        padLeft(String(codes["4xx"] ?? 0), 4),
        padLeft(String(result.timeouts ?? 0), 8),
      ].join("  "),
    );
  }
}

function tryParseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function trim(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function formatNumber(value, digits) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(digits)
    : "n/a";
}

function padLeft(value, width) {
  return String(value).padStart(width, " ");
}

function padRight(value, width) {
  return String(value).padEnd(width, " ");
}

function buildPowerShellAutocannonCommand(args) {
  return ["npx", ...args]
    .map((value) => {
      const text = String(value);
      return /[\s'"`]/.test(text) ? `'${text.replace(/'/g, "''")}'` : text;
    })
    .join(" ");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
