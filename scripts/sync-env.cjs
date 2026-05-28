/* eslint-disable */
/**
 * Copy the root `.env` into both workspaces (server/.env and app/.env) so that
 * NestJS (dotenv inside ConfigModule) and Vite each pick it up from their own
 * working directory.
 *
 * Runs automatically after `npm install` (via the `postinstall` hook) and
 * before any db:* script. Safe to call when no root .env exists — it just
 * prints a hint.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, '.env');

if (!fs.existsSync(SRC)) {
  console.log('[sync-env] No root .env yet — copy .env.example to .env first.');
} else {
  for (const sub of ['server', 'app']) {
    const dst = path.join(ROOT, sub, '.env');
    fs.copyFileSync(SRC, dst);
    console.log(`[sync-env] .env -> ${sub}/.env`);
  }
}

const rootRxjsPkg = path.join(ROOT, 'node_modules', 'rxjs', 'package.json');
const serverRxjsDir = path.join(ROOT, 'server', 'node_modules', 'rxjs');
const serverRxjsPkg = path.join(serverRxjsDir, 'package.json');

if (fs.existsSync(rootRxjsPkg) && fs.existsSync(serverRxjsPkg)) {
  const rootVersion = JSON.parse(fs.readFileSync(rootRxjsPkg, 'utf8')).version;
  const serverVersion = JSON.parse(fs.readFileSync(serverRxjsPkg, 'utf8')).version;
  if (rootVersion !== serverVersion) {
    fs.rmSync(serverRxjsDir, { recursive: true, force: true });
    console.log(`[sync-env] removed server/node_modules/rxjs ${serverVersion} in favor of root ${rootVersion}`);
  }
}
