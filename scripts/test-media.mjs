import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
try { ffmpegPath = require('ffmpeg-static') || ffmpegPath; } catch { /* use system FFmpeg for package-preparation tests */ }
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function run(command, args) {
  return new Promise((resolve, reject) => {
    const useWindowsBridge = process.platform === 'win32' && /[\\/]ffmpeg\.exe$/i.test(command);
    const childCommand = useWindowsBridge ? 'powershell.exe' : command;
    const childArgs = useWindowsBridge
      ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'invoke-ffmpeg.ps1'), command, JSON.stringify(args)]
      : args;
    const child = spawn(childCommand, childArgs, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-5000); });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(stderr || `${command} exited ${code}`)));
  });
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pitchreel-media-test-'));
const webmPath = path.join(temp, 'sample.webm');
const port = await freePort();
let logs = '';
const server = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
  cwd: root,
  env: { ...process.env, API_HOST: '127.0.0.1', API_PORT: String(port), FFMPEG_PATH: ffmpegPath, GROQ_API_KEY: '', GEMINI_API_KEY: '', PITCHREEL_AI_ORIGIN: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
server.stdout.on('data', chunk => { logs += chunk.toString(); });
server.stderr.on('data', chunk => { logs += chunk.toString(); });
const base = `http://127.0.0.1:${port}`;
try {
  await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=12:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1', '-shortest', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', webmPath]);
  const source = await fs.readFile(webmPath);
  assert.ok(source.length > 500, 'sample WebM should contain encoded video');

  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Node API stopped early. ${logs}`);
    try { const response = await fetch(`${base}/api/health`); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready, `Node API should start. ${logs}`);
  const response = await fetch(`${base}/api/convert`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ video: source.toString('base64'), mimeType: 'video/webm' }),
  });
  const result = await response.json();
  assert.equal(response.status, 200, `FFmpeg conversion should succeed: ${result.error || ''}`);
  assert.equal(result.mimeType, 'video/mp4');
  const mp4 = Buffer.from(result.video, 'base64');
  assert.ok(mp4.length > 500, 'converted MP4 should contain media');
  assert.equal(mp4.toString('ascii', 4, 8), 'ftyp', 'converted MP4 should carry an ISO base media file header');
  console.log(`PASS: real FFmpeg WebM-to-MP4 conversion (${source.length} -> ${mp4.length} bytes).`);
} finally {
  server.kill('SIGTERM');
  await fs.rm(temp, { recursive: true, force: true });
}
