const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SERVER_DIR = path.join(ROOT, 'server');
const isWindows = process.platform === 'win32';

function npmCommand() {
  return isWindows ? 'npm.cmd' : 'npm';
}

function shouldUseShell(command) {
  return isWindows && command.toLowerCase().endsWith('.cmd');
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

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: SERVER_DIR,
    stdio: 'inherit',
    windowsHide: true,
    shell: shouldUseShell(command),
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(npmCommand(), ['run', 'predev']);
run(npmCommand(), ['run', 'build']);

const app = spawn(process.execPath, ['dist/main.js'], {
  cwd: SERVER_DIR,
  stdio: 'inherit',
  windowsHide: true,
});

app.once('exit', (code) => {
  process.exit(code ?? 0);
});

process.once('SIGINT', () => killTree(app.pid));
process.once('SIGTERM', () => killTree(app.pid));
