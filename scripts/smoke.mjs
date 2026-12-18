import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reservation = net.createServer();
await new Promise((resolve, reject) => {
  reservation.once('error', reject);
  reservation.listen(0, '127.0.0.1', resolve);
});
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));

const child = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
  cwd: root,
  env: { ...process.env, API_HOST: '127.0.0.1', API_PORT: String(port), GEMINI_API_KEY: '', GROQ_API_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let logs = '';
child.stdout.on('data', chunk => { logs += chunk.toString(); });
child.stderr.on('data', chunk => { logs += chunk.toString(); });
const base = `http://127.0.0.1:${port}`;

async function waitForServer() {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API server exited early. ${logs}`);
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return response.json();
    } catch { /* server is starting */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error(`API server did not become ready. ${logs}`);
}

try {
  const health = await waitForServer();
  assert.equal(health.ok, true, 'health endpoint should return ok');
  assert.equal(health.localBrowser, true, 'local backend should identify local capture');
  assert.equal(health.aiProvider, 'Rules-based', 'health should report rules-based mode when no AI key is configured');
  assert.equal(health.ttsConfigured, false, 'TTS should report unavailable when no provider key is configured');
  console.log('PASS health endpoint and provider status');

  const badRepo = await fetch(`${base}/api/analyze`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ repoUrl: 'https://example.com/not-a-repo' }),
  });
  assert.equal(badRepo.status, 400, 'non-GitHub repository should be rejected as a client error');
  console.log('PASS public GitHub URL validation');

  const oversizedTts = await fetch(`${base}/api/tts`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ script: 'x'.repeat(2001) }),
  });
  assert.equal(oversizedTts.status, 400, 'narration over 2,000 characters should be rejected before a provider call');
  console.log('PASS narration length guard');

  const missingTts = await fetch(`${base}/api/tts`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ script: 'This is a sufficiently long narration test for PitchReel.' }),
  });
  assert.equal(missingTts.status, 503, 'TTS should fail clearly when no provider is configured');
  console.log('PASS narration provider configuration guard');

  const blocked = await fetch(`${base}/api/capture`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ siteUrl: 'http://127.0.0.1/' }),
  });
  assert.equal(blocked.status, 400, 'loopback website should be blocked');
  console.log('PASS local/private network capture block');

  const tooLargeOrEmpty = await fetch(`${base}/api/convert`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ video: '' }),
  });
  assert.equal(tooLargeOrEmpty.status, 413, 'empty video payload should be rejected before FFmpeg');
  console.log('PASS video conversion payload validation');

  for (let i = 0; i < 8; i += 1) {
    await fetch(`${base}/api/capture`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ siteUrl: 'http://127.0.0.1/' }),
    });
  }
  const limited = await fetch(`${base}/api/capture`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ siteUrl: 'http://127.0.0.1/' }),
  });
  assert.equal(limited.status, 429, 'capture requests should be throttled after the configured local limit');
  console.log('PASS local capture rate limit');

  console.log('\nSmoke checks passed. This does not replace browser capture, AI, or video-export tests.');
} finally {
  child.kill('SIGTERM');
}
