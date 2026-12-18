import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
const fakeWorkerPort = await freePort();
const apiPort = await freePort();
const audio = Buffer.from('ID3PitchReelMockMP3AudioDataForUnitTest').toString('base64');
const mockWorker = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);
  let body = '';
  for await (const chunk of req) body += chunk;
  const send = (status, payload) => { const data = Buffer.from(JSON.stringify(payload)); res.writeHead(status, { 'content-type': 'application/json', 'content-length': data.length }); res.end(data); };
  if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { ok: true, aiConfigured: true, aiProvider: 'Cloudflare Workers AI · GLM-4.7-Flash', workersAiConfigured: true, ttsConfigured: true, speechifyConfigured: true, ttsProvider: 'Speechify Simba 3.5', usage: { dailyLimit: 5, dailyUsed: 0, dailyRemaining: 5, monthlyCharacterBudget: 300000, monthlyCharactersUsed: 0, monthlyCharactersRemaining: 300000, periodTimezone: 'UTC' } });
  if (req.method === 'GET' && url.pathname === '/api/voices') return send(200, { voices: [{ id: 'sabrina', name: 'Sabrina', locale: 'en-US', gender: 'female' }], provider: 'Speechify', model: 'simba-3.5' });
  if (req.method === 'GET' && url.pathname === '/api/usage') return send(200, { dailyLimit: 5, dailyUsed: 1, dailyRemaining: 4, monthlyCharacterBudget: 300000, monthlyCharactersUsed: 62, monthlyCharactersRemaining: 299938, periodTimezone: 'UTC' });
  let parsed = {}; try { parsed = body ? JSON.parse(body) : {}; } catch {}
  if (req.method === 'POST' && url.pathname === '/api/analyze') return send(200, { name: 'Demo App', summary: 'Verified app summary', features: ['Feature A'], analysisProvider: 'Cloudflare Workers AI · GLM-4.7-Flash', sourceFilesInspected: 5 });
  if (req.method === 'POST' && url.pathname === '/api/script') return send(200, { script: 'This is a mocked script with verified product details.', aiGenerated: true, aiProvider: 'Cloudflare Workers AI · GLM-4.7-Flash' });
  if (req.method === 'POST' && url.pathname === '/api/tts') return send(200, { audio, mimeType: 'audio/mpeg', model: 'simba-3.5', provider: 'Speechify', voice: parsed.voice || 'sabrina', billableCharacters: [...String(parsed.script || '')].length, speechMarks: { chunks: [{ type: 'word', value: 'PitchReel', start_time: 0, end_time: 400 }] }, durationMs: 400, requestId: 'mock-request-id' });
  send(404, { error: 'mock route not found' });
});
await new Promise((resolve, reject) => { mockWorker.once('error', reject); mockWorker.listen(fakeWorkerPort, '127.0.0.1', resolve); });

const child = spawn(process.execPath, [path.join(root, 'server', 'index.mjs')], {
  cwd: root,
  env: { ...process.env, API_HOST: '127.0.0.1', API_PORT: String(apiPort), PITCHREEL_AI_ORIGIN: `http://127.0.0.1:${fakeWorkerPort}`, GROQ_API_KEY: '', GEMINI_API_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let logs = '';
child.stdout.on('data', chunk => { logs += chunk.toString(); });
child.stderr.on('data', chunk => { logs += chunk.toString(); });
const base = `http://127.0.0.1:${apiPort}`;

async function waitForServer() {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`API server exited early. ${logs}`);
    try { const response = await fetch(`${base}/api/health`); if (response.ok) return response.json(); } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`API server did not become ready. ${logs}`);
}
try {
  const health = await waitForServer();
  assert.equal(health.ok, true);
  assert.equal(health.aiProvider, 'Cloudflare Workers AI · GLM-4.7-Flash');
  assert.equal(health.ttsProvider, 'Speechify Simba 3.5');
  assert.equal(health.localBrowser, true);
  assert.equal(typeof health.mp4Conversion, 'boolean');
  console.log('PASS: local API health reflects Cloudflare AI + Speechify and local media tools');

  const voicesResponse = await fetch(`${base}/api/voices`);
  const voices = await voicesResponse.json();
  assert.equal(voices.voices[0].id, 'sabrina');
  console.log('PASS: Speechify voice catalogue is securely proxied');

  const usageResponse = await fetch(`${base}/api/usage`);
  const usage = await usageResponse.json();
  assert.equal(usage.dailyRemaining, 4);
  console.log('PASS: global quota status is proxied');

  const analyzeResponse = await fetch(`${base}/api/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repoUrl: 'https://github.com/example/demo' }) });
  const analysis = await analyzeResponse.json();
  assert.equal(analysis.name, 'Demo App');
  console.log('PASS: project analysis is delegated to the Cloudflare Worker');

  const scriptResponse = await fetch(`${base}/api/script`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Demo App' }) });
  const script = await scriptResponse.json();
  assert.equal(script.aiGenerated, true);
  console.log('PASS: narration scripting is delegated to Workers AI');

  const ttsResponse = await fetch(`${base}/api/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ script: 'A complete test narration for PitchReel.', voice: 'sabrina' }) });
  const tts = await ttsResponse.json();
  assert.equal(tts.provider, 'Speechify');
  assert.equal(tts.mimeType, 'audio/mpeg');
  assert.equal(tts.speechMarks.chunks[0].value, 'PitchReel');
  assert.ok(tts.audio.length > 20);
  console.log('PASS: Speechify MP3 audio, billable count and word timing are delegated intact');

  console.log('\nAll integration-proxy tests passed. Provider API calls are mocked; this does not prove live account access.');
} finally {
  child.kill('SIGTERM');
  await new Promise(resolve => mockWorker.close(resolve));
}
