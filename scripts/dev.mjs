import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const children = [];
const env = { ...process.env, API_HOST: '127.0.0.1', API_PORT: '4174', PITCHREEL_AI_ORIGIN: 'http://127.0.0.1:8787' };
let stopping = false;

function launch(label, args, extraEnv = {}) {
  const child = spawn(process.execPath, args, { cwd: root, env: { ...env, ...extraEnv }, stdio: 'inherit', windowsHide: true });
  children.push(child);
  child.on('exit', code => {
    if (!stopping && code !== 0 && code !== null) {
      console.error(`${label} stopped with exit code ${code}.`);
      stop(1);
    }
  });
  return child;
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (!child.killed) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 250).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

if (!(await fs.stat(wranglerBin).catch(() => null))) throw new Error('Wrangler is not installed. Run SETUP_PITCHREEL.ps1 first.');
if (!(await fs.stat(viteBin).catch(() => null))) throw new Error('Vite is not installed. Run SETUP_PITCHREEL.ps1 first.');
if (!(await fs.stat(path.join(root, '.dev.vars')).catch(() => null))) throw new Error('Speechify credentials are missing. Run SETUP_PITCHREEL.ps1 and enter your API key.');
await fs.mkdir(path.join(root, 'dist'), { recursive: true });
if (!(await fs.stat(path.join(root, 'dist', 'index.html')).catch(() => null))) await fs.writeFile(path.join(root, 'dist', 'index.html'), '<!doctype html><title>PitchReel local API</title>');

console.log('\nPitchReel development environment');
console.log('1. Cloudflare Wrangler Worker: http://127.0.0.1:8787 (native AI binding + Speechify)');
console.log('2. Local API: http://127.0.0.1:4174 (Playwright capture + FFmpeg)');
console.log('3. Web app: http://localhost:5173');
console.log('The browser UI calls the local API; API keys remain server-side.\n');

const worker = launch('Cloudflare Wrangler Worker', [wranglerBin, 'dev', '--port', '8787', '--ip', '127.0.0.1']);
const deadline = Date.now() + 90000;
let ready = false;
while (Date.now() < deadline && !stopping) {
  if (worker.exitCode !== null) throw new Error('Wrangler Worker exited before becoming ready. Check Cloudflare login and wrangler.toml.');
  try {
    const response = await fetch('http://127.0.0.1:8787/api/health', { signal: AbortSignal.timeout(2500) });
    if (response.ok) { ready = true; break; }
  } catch { /* wait for Wrangler */ }
  await new Promise(resolve => setTimeout(resolve, 700));
}
if (!ready) throw new Error('Cloudflare Worker did not become ready within 90 seconds. Check Cloudflare login and the Wrangler output above.');
console.log('PASS: local Wrangler Worker is responding.');
launch('Local Node API', [path.join(root, 'server', 'index.mjs')]);
launch('Vite web app', [viteBin, '--host', '0.0.0.0']);
for (const [name, entries] of Object.entries(os.networkInterfaces())) {
  for (const entry of entries || []) if (entry.family === 'IPv4' && !entry.internal) console.log(`LAN address: http://${entry.address}:5173`);
}
