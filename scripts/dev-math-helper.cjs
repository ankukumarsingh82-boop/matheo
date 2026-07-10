const { spawn } = require('node:child_process');
const path = require('node:path');

const port = process.env.MATH_HELPER_PORT || '8020';
const root = path.join(__dirname, '..', 'services', 'math-helper');
const cwd = path.join(root, 'app');
const venvPython =
  process.platform === 'win32'
    ? path.join(root, '.venv', 'Scripts', 'python.exe')
    : path.join(root, '.venv', 'bin', 'python');
const args = ['-m', 'uvicorn', 'main:app', '--reload', '--host', '0.0.0.0', '--port', String(port)];
const candidates =
  process.platform === 'win32'
    ? [venvPython, 'python', 'py']
    : [venvPython, 'python3', 'python'];

function run(index) {
  const cmd = candidates[index];
  if (!cmd) {
    console.error('[math-helper] Could not find a Python launcher. Install Python or add it to PATH.');
    process.exit(1);
  }

  const child = spawn(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: false,
    env: process.env,
  });

  child.on('error', (error) => {
    if (error && error.code === 'ENOENT') {
      run(index + 1);
      return;
    }
    console.error(`[math-helper] Failed to start with ${cmd}: ${error.message}`);
    process.exit(1);
  });

  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

run(0);
