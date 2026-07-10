const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';

function readDatabaseUrlFromEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    return null;
  }

  const match = fs.readFileSync(envPath, 'utf8').match(/^DATABASE_URL=(.+)$/m);
  if (!match) {
    return null;
  }

  return match[1].trim().replace(/^["']|["']$/g, '');
}

function resolveDatabaseConfig() {
  const connectionString = readDatabaseUrlFromEnv();
  if (!connectionString) {
    return { host: HOST, port: 5432, user: 'mathema', database: 'mathema', password: 'mathema' };
  }

  try {
    const url = new URL(connectionString);
    return {
      host: url.hostname || HOST,
      port: url.port ? Number(url.port) : 5432,
      user: decodeURIComponent(url.username || 'mathema'),
      database: (url.pathname || '/mathema').replace(/^\//, '') || 'mathema',
      password: decodeURIComponent(url.password || 'mathema'),
    };
  } catch {
    return { host: HOST, port: 5432, user: 'mathema', database: 'mathema', password: 'mathema' };
  }
}

const databaseConfig = resolveDatabaseConfig();
const PORT = databaseConfig.port;
const isWindows = process.platform === 'win32';
const mode = process.argv[2] === 'web' ? 'web' : 'full';

function npmCommand() {
  return isWindows ? 'npm.cmd' : 'npm';
}

function shouldUseShell(command) {
  return isWindows && command.toLowerCase().endsWith('.cmd');
}

function resolveFromPath(name) {
  const result = spawnSync(isWindows ? 'where' : 'which', [name], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: isWindows,
    windowsHide: true,
  });

  if (result.status !== 0) {
    return null;
  }

  const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return first || null;
}

function resolvePgBinary(name) {
  const filename = isWindows ? `${name}.exe` : name;
  const envDir = process.env.PG_BIN_DIR;
  const candidates = [];

  if (envDir) {
    candidates.push(path.join(envDir, filename));
  }

  const fromPath = resolveFromPath(name);
  if (fromPath) {
    candidates.push(fromPath);
  }

  if (isWindows) {
    for (const version of ['17', '16', '15', '14', '13', '12']) {
      candidates.push(path.join('C:\\Program Files\\PostgreSQL', version, 'bin', filename));
      candidates.push(path.join('C:\\Program Files (x86)\\PostgreSQL', version, 'bin', filename));
    }
  }

  return candidates.find((candidate) => candidate && fs.existsSync(candidate)) ?? null;
}

function killTree(pid) {
  if (!pid) {
    return;
  }

  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }
}

function listeningPid(port) {
  if (isWindows) {
    const result = spawnSync('powershell', [
      '-NoProfile',
      '-Command',
      `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -First 1)`,
    ], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 3000,
      windowsHide: true,
    });

    if (result.error || result.status !== 0) {
      return null;
    }

    const value = result.stdout.trim();
    return value ? Number(value) : null;
  }

  return null;
}

function listeningPidFast(port) {
  if (!isWindows) {
    return listeningPid(port);
  }

  const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 3000,
    windowsHide: true,
  });

  if (result.error || result.status !== 0) {
    return listeningPid(port);
  }

  const marker = `:${port}`;
  const line = result.stdout
    .split(/\r?\n/)
    .find((entry) => entry.includes(marker) && /\bLISTENING\b/i.test(entry));

  const match = line?.trim().match(/\s(\d+)$/);
  return match ? Number(match[1]) : null;
}

function isPortOpen() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port: PORT });

    const finish = (result) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function clearStaleDevPorts() {
  console.log('[dev] checking stale dev ports');
  for (const port of [4000, 5173, 8020]) {
    const pid = listeningPidFast(port);
    if (!pid) {
      continue;
    }

    console.log(`[dev] clearing stale listener on port ${port} (pid ${pid})`);
    killTree(pid);
    await wait(500);
  }
  console.log('[dev] stale port check complete');
}

function canQueryDatabase() {
  const psql = resolvePgBinary('psql');
  if (!psql) {
    return false;
  }

  const result = spawnSync(
    psql,
    [
      '-h', databaseConfig.host,
      '-p', String(databaseConfig.port),
      '-U', databaseConfig.user,
      '-d', databaseConfig.database,
      '-tAc', 'SELECT 1',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe',
      windowsHide: true,
      env: {
        ...process.env,
        PGPASSWORD: databaseConfig.password,
      },
    },
  );

  return result.status === 0 && result.stdout.trim() === '1';
}

function runNodeScript(scriptName) {
  const result = spawnSync(process.execPath, [path.join('scripts', scriptName)], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function ensureDatabase() {
  if (canQueryDatabase()) {
    console.log(`[dev] postgres ready on ${databaseConfig.host}:${databaseConfig.port}`);
    return;
  }

  const infra = spawn(process.execPath, [path.join('scripts', 'dev-infra.cjs'), 'up'], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
  });

  let exited = false;
  let exitCode = 0;

  infra.once('exit', (code) => {
    exited = true;
    exitCode = code ?? 0;
  });

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (canQueryDatabase()) {
      console.log(`[dev] postgres ready on ${databaseConfig.host}:${databaseConfig.port}`);
      if (!exited) {
        killTree(infra.pid);
      }
      return;
    }

    if (exited) {
      process.exit(exitCode || 1);
    }

    await wait(500);
  }

  if (!exited) {
    killTree(infra.pid);
  }

  throw new Error(`Timed out waiting for postgres on ${databaseConfig.host}:${databaseConfig.port}`);
}

async function main() {
  await ensureDatabase();
  runNodeScript('sync-env.cjs');
  await clearStaleDevPorts();

  const scriptName = mode === 'web' ? 'dev:web:stack' : 'dev:stack';
  console.log(`[dev] starting ${scriptName}`);
  const child = spawn(npmCommand(), ['run', scriptName], {
    cwd: ROOT,
    stdio: 'inherit',
    windowsHide: true,
    shell: shouldUseShell(npmCommand()),
  });

  child.once('spawn', () => {
    console.log(`[dev] ${scriptName} spawned (pid ${child.pid})`);
  });

  child.once('error', (error) => {
    console.error(`[dev] failed to start ${scriptName}: ${error.message}`);
    process.exit(1);
  });

  child.once('exit', (code) => {
    process.exit(code ?? 0);
  });

  process.once('SIGINT', () => killTree(child.pid));
  process.once('SIGTERM', () => killTree(child.pid));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
