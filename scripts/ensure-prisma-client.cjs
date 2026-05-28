/* eslint-disable */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SCHEMA = path.join(ROOT, 'server', 'prisma', 'schema.prisma');
const GENERATED = path.join(ROOT, 'node_modules', '.prisma', 'client', 'index.js');

function exists(file) {
  return fs.existsSync(file);
}

function mtime(file) {
  return fs.statSync(file).mtimeMs;
}

function shouldGenerate() {
  if (!exists(GENERATED)) return true;
  if (!exists(SCHEMA)) return false;
  return mtime(SCHEMA) > mtime(GENERATED);
}

if (!shouldGenerate()) {
  console.log('[prisma] using existing generated client');
  process.exit(0);
}

console.log('[prisma] generating client');

const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(command, ['-w', 'server', 'run', 'prisma:generate'], {
  cwd: ROOT,
  encoding: 'utf8',
  stdio: 'pipe',
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

if (result.status === 0) {
  process.exit(0);
}

const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
const lockedEngine =
  output.includes('EPERM: operation not permitted, rename') &&
  output.includes('query_engine-windows.dll.node');

if (lockedEngine && exists(GENERATED) && !shouldGenerate()) {
  console.warn('[prisma] query engine was locked, but an up-to-date client already exists; continuing');
  process.exit(0);
}

process.exit(result.status ?? 1);
