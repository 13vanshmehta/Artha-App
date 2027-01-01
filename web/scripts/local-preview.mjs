#!/usr/bin/env node
/**
 * Build the PWA exactly like production, but talking to your local backend,
 * and serve it. Use this to try the PWA on the iOS simulator or a phone.
 *
 *   npm run web:local          # http://127.0.0.1:4174 (simulator, this Mac)
 *   npm run web:local -- --lan # http://<your Mac's Wi-Fi IP>:4174 (a phone on the same Wi-Fi)
 *
 * Output goes to web-dist-local/, so the real web-dist/ is never touched.
 * The backend must allow the page's address in CORS_ORIGINS (backend/.env.local).
 */
import { spawnSync, spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '..', '..');
const lan = process.argv.includes('--lan');
const port = 4174;

function readEnv(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*(ARTHA_[A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

function lanIp() {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return null;
}

const local = readEnv(path.join(frontend, '.env.local'));
if (!local.ARTHA_API_BASE_URL) {
  console.error('frontend/.env.local has no ARTHA_API_BASE_URL. Add your local backend address first.');
  process.exit(1);
}

const ip = lan ? lanIp() : null;
if (lan && !ip) {
  console.error('Could not find this Mac\'s Wi-Fi address. Are you connected to Wi-Fi?');
  process.exit(1);
}
// A phone cannot reach "localhost" on this Mac, so point it at the Mac's IP.
const apiBase = ip ? local.ARTHA_API_BASE_URL.replace(/\/\/(localhost|127\.0\.0\.1)/, `//${ip}`) : local.ARTHA_API_BASE_URL;
const host = ip ?? '127.0.0.1';
const outDir = path.join(frontend, 'web-dist-local');

// Values in the environment win over .env.production when Vite loads env files.
const env = { ...process.env, ...local, ARTHA_API_BASE_URL: apiBase };
const vite = path.join(frontend, 'node_modules', '.bin', 'vite');
const config = path.join(frontend, 'web', 'vite.config.ts');

console.log(`\nBuilding the PWA against ${apiBase} ...\n`);
const build = spawnSync(vite, ['build', '--config', config, '--outDir', outDir], { cwd: frontend, env, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

const url = `http://${host}:${port}/`;
console.log(`\nPWA ready: ${url}`);
if (!ip) console.log(`       also: http://localhost:${port}/  (use this one for Google sign-in)`);
console.log(`Backend CORS_ORIGINS must include http://${host}:${port}${ip ? '' : ` and http://localhost:${port}`}`);
if (ip) {
  console.log('Open that address in Safari or Chrome on a phone on the same Wi-Fi. The backend must listen on all interfaces.');
  console.log('Google sign-in will not work here: Google only accepts localhost or an HTTPS address. Use the deployed PWA for that.');
} else {
  console.log(`Google sign-in: the Web OAuth client needs http://localhost:${port} as a JavaScript origin and http://localhost:${port}/ as a redirect URI.`);
}
console.log('');

spawn(vite, ['preview', '--config', config, '--outDir', outDir, '--host', host, '--port', String(port), '--strictPort'], {
  cwd: frontend,
  env,
  stdio: 'inherit',
});
