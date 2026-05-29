const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const LOCAL_ROOT = path.join(ROOT, '.local', 'postgres');
const DATA_DIR = path.join(LOCAL_ROOT, 'data');
const LOG_FILE = path.join(LOCAL_ROOT, 'postgres.log');
const PORT = '5432';
const HOST = '127.0.0.1';
const ROLE = 'mathema';
const PASSWORD = 'mathema';
const DATABASE = 'mathema';
const action = process.argv[2] ?? 'up';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: false,
    ...options,
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const message = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    throw new Error(message || `${command} exited with status ${result.status}`);
  }

  return result.stdout.trim();
}

function runOptional(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: false,
    ...options,
  });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function hasDocker() {
  const result = spawnSync('docker', ['--version'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  return result.status === 0;
}

function runDockerCompose(args) {
  const result = spawnSync('docker', ['compose', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function resolveFromPath(name) {
  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });

  if (result.status !== 0) {
    return null;
  }

  const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return first || null;
}

function resolvePgBinary(name) {
  const filename = process.platform === 'win32' ? `${name}.exe` : name;
  const envDir = process.env.PG_BIN_DIR;
  const candidates = [];

  if (envDir) {
    candidates.push(path.join(envDir, filename));
  }

  const fromPath = resolveFromPath(name);
  if (fromPath) {
    candidates.push(fromPath);
  }

  if (process.platform === 'win32') {
    for (const version of ['17', '16', '15', '14', '13', '12']) {
      candidates.push(path.join('C:\\Program Files\\PostgreSQL', version, 'bin', filename));
      candidates.push(path.join('C:\\Program Files (x86)\\PostgreSQL', version, 'bin', filename));
    }
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(`Could not find ${filename}. Set PG_BIN_DIR or install PostgreSQL locally.`);
}

function getPgTools() {
  return {
    createdb: resolvePgBinary('createdb'),
    initdb: resolvePgBinary('initdb'),
    pgCtl: resolvePgBinary('pg_ctl'),
    psql: resolvePgBinary('psql'),
  };
}

function ensureConfigFile() {
  const configPath = path.join(DATA_DIR, 'postgresql.conf');
  let config = fs.readFileSync(configPath, 'utf8');
  const desired = `listen_addresses = '${HOST}'\nport = ${PORT}`;

  if (!config.includes(desired)) {
    config = `${config.trimEnd()}\n\n${desired}\n`;
    fs.writeFileSync(configPath, config);
  }
}

function isClusterInitialized() {
  return fs.existsSync(path.join(DATA_DIR, 'PG_VERSION'));
}

function initCluster(tools) {
  if (isClusterInitialized()) {
    return;
  }

  fs.mkdirSync(LOCAL_ROOT, { recursive: true });
  run(tools.initdb, ['-D', DATA_DIR, '-U', 'postgres', '--auth=trust', '-E', 'UTF8']);
  ensureConfigFile();
}

function statusCluster(tools) {
  if (!isClusterInitialized()) {
    return false;
  }

  return runOptional(tools.pgCtl, ['-D', DATA_DIR, 'status']).status === 0;
}

function startCluster(tools) {
  initCluster(tools);

  if (statusCluster(tools)) {
    console.log(`[dev-infra] local postgres already running on ${HOST}:${PORT}`);
    return;
  }

  if (canConnect(tools)) {
    console.log(`[dev-infra] local postgres already reachable on ${HOST}:${PORT}`);
    return;
  }

  fs.mkdirSync(LOCAL_ROOT, { recursive: true });
  run(tools.pgCtl, ['-D', DATA_DIR, '-l', LOG_FILE, 'start', '-W']);
  waitForDatabase(tools);
  console.log(`[dev-infra] local postgres started on ${HOST}:${PORT}`);
}

function stopCluster(tools) {
  if (!isClusterInitialized()) {
    console.log('[dev-infra] no local postgres cluster to stop');
    return;
  }

  if (!statusCluster(tools)) {
    console.log('[dev-infra] local postgres already stopped');
    return;
  }

  run(tools.pgCtl, ['-D', DATA_DIR, 'stop', '-m', 'fast']);
  console.log('[dev-infra] local postgres stopped');
}

function query(tools, sql) {
  return run(tools.psql, ['-h', HOST, '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-tAc', sql]);
}

function execSql(tools, sql) {
  run(tools.psql, ['-h', HOST, '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
}

function canConnect(tools) {
  const result = runOptional(tools.psql, ['-h', HOST, '-p', PORT, '-U', 'postgres', '-d', 'postgres', '-tAc', 'SELECT 1']);
  return result.status === 0 && result.stdout.trim() === '1';
}

function waitForDatabase(tools, timeoutMs = 20000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (canConnect(tools)) {
      return;
    }

    sleep(500);
  }

  throw new Error(`Timed out waiting for local postgres on ${HOST}:${PORT}`);
}

function ensureRoleAndDatabase(tools) {
  const roleExists = query(tools, `SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}'`) === '1';
  if (!roleExists) {
    execSql(tools, `CREATE ROLE ${ROLE} WITH LOGIN PASSWORD '${PASSWORD}'`);
  } else {
    execSql(tools, `ALTER ROLE ${ROLE} WITH LOGIN PASSWORD '${PASSWORD}'`);
  }

  const dbExists = query(tools, `SELECT 1 FROM pg_database WHERE datname = '${DATABASE}'`) === '1';
  if (!dbExists) {
    run(tools.createdb, ['-h', HOST, '-p', PORT, '-U', 'postgres', '-O', ROLE, DATABASE]);
  }
}

function resetLocalCluster(tools) {
  if (statusCluster(tools)) {
    stopCluster(tools);
  }
  if (fs.existsSync(LOCAL_ROOT)) {
    fs.rmSync(LOCAL_ROOT, { recursive: true, force: true });
  }
  startCluster(tools);
  ensureRoleAndDatabase(tools);
}

function runLocal(actionName) {
  const tools = getPgTools();

  if (actionName === 'up') {
    startCluster(tools);
    ensureRoleAndDatabase(tools);
    return;
  }

  if (actionName === 'down') {
    stopCluster(tools);
    return;
  }

  if (actionName === 'reset') {
    resetLocalCluster(tools);
    return;
  }

  throw new Error(`Unknown action: ${actionName}`);
}

if (hasDocker()) {
  if (action === 'up') runDockerCompose(['up', '-d']);
  else if (action === 'down') runDockerCompose(['down']);
  else if (action === 'reset') {
    runDockerCompose(['down', '-v']);
    runDockerCompose(['up', '-d']);
  } else {
    throw new Error(`Unknown action: ${action}`);
  }
} else {
  runLocal(action);
}
