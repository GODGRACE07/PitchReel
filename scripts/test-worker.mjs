import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await fs.readFile(path.join(root, 'cloudflare', 'worker.ts'), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  reportDiagnostics: true,
});
const errors = (compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pitchreel-worker-test-'));
const moduleDir = path.join(temp, 'node_modules', '@cloudflare', 'puppeteer');
await fs.mkdir(moduleDir, { recursive: true });
await fs.writeFile(path.join(temp, 'package.json'), '{"type":"commonjs"}');
await fs.writeFile(path.join(moduleDir, 'index.js'), 'module.exports = {};');
const compiledPath = path.join(temp, 'worker.cjs');
await fs.writeFile(compiledPath, compiled.outputText);
const workerRequire = createRequire(compiledPath);
const workerModule = workerRequire(compiledPath);
const worker = workerModule.default;
assert.equal(typeof worker.fetch, 'function');

const backing = new Map();
const storage = {
  async get(key) { return backing.get(key); },
  async put(key, value) { backing.set(key, structuredClone(value)); },
  async delete(key) { return backing.delete(key); },
};
const durableState = { storage, async blockConcurrencyWhile(callback) { return callback(); } };
const usageObject = new workerModule.UsageQuota(durableState, {});
const quota = { idFromName(name) { return name; }, get() { return { fetch: request => usageObject.fetch(request) }; } };
const limiter = { async limit() { return { success: true }; } };
const scriptSentence = 'PitchReel reviews repository evidence, inspects the public website, and turns verified product capabilities into a clear demonstration for viewers. ';
const scriptSentence2 = 'Each section shows what the product does, how its main workflow operates, and which details can be confirmed from the available project evidence.';
const acceptedScript = [...Array.from({ length: 5 }, () => scriptSentence.trim()), ...Array.from({ length: 6 }, () => scriptSentence2), 'Viewers can follow every step with clear context.'].join(' ');
const shortAcceptedScript = Array.from({ length: 7 }, () => scriptSentence).join(' ').trim();
const overlongScript = `${acceptedScript} ${acceptedScript}`;
assert.ok(acceptedScript.length >= 700 && acceptedScript.length <= 1700);

const mockAudio = Buffer.from('ID3'.padEnd(220, 'P')).toString('base64');
let aiRunCalls = 0;
let speechCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.hostname === 'api.speechify.ai' && url.pathname === '/v1/voices') {
    return Response.json({ voices: [{ id: 'demo_voice', display_name: 'Demo Voice', gender: 'female', locale: 'en-US', preview_audio: 'https://example.test/preview.mp3' }] });
  }
  if (url.hostname === 'api.speechify.ai' && url.pathname === '/v1/audio/speech') {
    speechCalls += 1;
    const payload = JSON.parse(init.body);
    assert.equal(payload.model, 'simba-3.5');
    assert.equal(payload.audio_format, 'mp3');
    assert.equal(payload.voice_id, 'demo_voice');
    assert.equal(payload.language, 'en-GB');
    return new Response(JSON.stringify({
      audio_data: mockAudio,
      audio_format: 'mp3',
      billable_characters_count: [...payload.input].length,
      speech_marks: { chunks: [{ type: 'word', value: 'Hello', start_time: 0, end_time: 340 }], start_time: 0, end_time: 340 },
    }), { status: 200, headers: { 'content-type': 'application/json', 'Speechify-Request-Id': 'test-request-id' } });
  }
  throw new Error(`Unexpected outbound request in Worker test: ${url.href}`);
};

const env = {
  ASSETS: { async fetch() { return new Response('asset'); } },
  BROWSER: {},
  AI: {
    async run(model, input) {
      assert.equal(model, '@cf/zai-org/glm-4.7-flash');
      assert.ok(Array.isArray(input.messages));
      assert.equal(Object.prototype.hasOwnProperty.call(input, 'response_format'), false);
      if (input.messages.some((message) => String(message.content || '').includes('OVERLONG_TRIM_REGRESSION'))) {
        return { response: JSON.stringify({ script: overlongScript }) };
      }      if (input.messages.some((message) => String(message.content || '').includes('SHORT_NARRATION_800_REGRESSION'))) {
        return { response: JSON.stringify({ script: shortAcceptedScript }) };
      }      aiRunCalls += 1;
      if (aiRunCalls === 1) return { response: JSON.stringify({ script: 'This first draft is deliberately too short. It must be expanded into the complete product narration. '.repeat(4) }) };
      return { response: JSON.stringify({ script: acceptedScript }) };
    },
  },
  USAGE: quota,
  SPEECHIFY_API_KEY: 'test-speechify-key-never-real',
  API_LIMITER: limiter,
  CAPTURE_LIMITER: limiter,
  TTS_LIMITER: limiter,
};

async function call(pathname, { method = 'GET', body } = {}) {
  const request = new Request(`https://pitchreel.test${pathname}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await worker.fetch(request, env);
  const payload = await response.json();
  return { response, payload };
}

try {
  const health = await call('/api/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.payload.workersAiConfigured, true);
  assert.equal(health.payload.speechifyConfigured, true);
  assert.equal(health.payload.usage.monthlyCharacterBudget, 300000);
  console.log('PASS: Worker health reports the native AI binding, Speechify secret and conservative monthly budget.');

  const voices = await call('/api/voices');
  assert.equal(voices.response.status, 200);
  assert.equal(voices.payload.voices[0].id, 'demo_voice');
  console.log('PASS: Speechify voice catalogue request and response mapping.');

  const script = await call('/api/script', { method: 'POST', body: { name: 'PitchReel test product', summary: 'A product demo platform.' } });
  assert.equal(script.response.status, 200);
  assert.equal(script.payload.aiGenerated, true);
  assert.match(script.payload.aiProvider, /Cloudflare Workers AI/);
  assert.equal(aiRunCalls, 2, 'a short first draft must trigger exactly one expansion pass');
  assert.equal(script.payload.repairAttempted, true);
  assert.equal(script.payload.words, 241, 'a 241-word narration within the character budget must be accepted');
  assert.ok(script.payload.script.length >= 1300 && script.payload.script.length <= 1700);
  console.log('PASS: GLM-4.7-Flash binding is called and generated narration is validated.');
  const overlong = await call('/api/script', { method: 'POST', body: { name: 'OVERLONG_TRIM_REGRESSION', summary: 'An evidence-backed product demonstration.' } });
  assert.equal(overlong.response.status, 200);
  assert.equal(overlong.payload.aiGenerated, true);
  assert.ok([...overlong.payload.script].length >= 1300 && [...overlong.payload.script].length <= 1700);
  assert.ok(overlongScript.length > 1700, 'fixture must exercise the overlength path');
  assert.equal(overlong.payload.characters, [...overlong.payload.script].length);
  assert.match(overlong.payload.script, /[.!?]$/);
  console.log('PASS: overlong AI narration is trimmed to the character budget and remains AI-generated.');
  const concise = await call('/api/script', { method: 'POST', body: { name: 'SHORT_NARRATION_800_REGRESSION', summary: 'A verified product demonstration.' } });
  assert.equal(concise.response.status, 200);
  assert.equal(concise.payload.aiGenerated, true);
  assert.ok(concise.payload.characters >= 800 && concise.payload.characters < 1300);
  assert.equal(concise.payload.characters, [...concise.payload.script].length);
  console.log('PASS: concise 800-1,299-character GLM narration remains AI-generated.');

  for (let i = 0; i < 5; i += 1) {
    const result = await call('/api/tts', { method: 'POST', body: { script: `A real TTS integration test request number ${i + 1}.`, voice: 'demo_voice', language: 'en-GB' } });
    assert.equal(result.response.status, 200);
    assert.equal(result.payload.provider, 'Speechify');
    assert.equal(result.payload.mimeType, 'audio/mpeg');
    assert.equal(result.payload.requestId, 'test-request-id');
    assert.equal(result.payload.speechMarks.chunks[0].value, 'Hello');
  }
  assert.equal(speechCalls, 5);
  const sixth = await call('/api/tts', { method: 'POST', body: { script: 'This is an extra narration that must be stopped by the daily allowance.', voice: 'demo_voice' } });
  assert.equal(sixth.response.status, 429);
  assert.equal(speechCalls, 5, 'the blocked sixth request must not reach Speechify');
  console.log('PASS: Speechify MP3 synthesis, timing metadata and enforced five-per-UTC-day quota.');

  const usage = await call('/api/usage');
  assert.equal(usage.response.status, 200);
  assert.equal(usage.payload.dailyUsed, 5);
  assert.equal(usage.payload.dailyRemaining, 0);
  assert.ok(usage.payload.monthlyCharactersUsed < 300000);
  console.log('PASS: Durable Object quota accounting and usage endpoint.');

  const quotaBacking = new Map();
  const quotaStorage = {
    async get(key) { return quotaBacking.get(key); },
    async put(key, value) { quotaBacking.set(key, structuredClone(value)); },
    async delete(key) { return quotaBacking.delete(key); },
  };
  const isolatedQuota = new workerModule.UsageQuota({ storage: quotaStorage, async blockConcurrencyWhile(callback) { return callback(); } }, {});
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  quotaBacking.set('usage', { day: today, month, dailyCount: 0, dailyCharacters: 0, monthlyCharacters: 299000 });
  const monthlyReject = await isolatedQuota.fetch(new Request('https://usage.test/action', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'reserve', reservationId: 'monthly-limit-test', estimatedCharacters: 1700 }),
  }));
  assert.equal(monthlyReject.status, 429);
  console.log('PASS: the 300,000-character monthly budget blocks a request before exceeding the internal cap.');

  const releaseStore = new Map();
  const releaseQuota = new workerModule.UsageQuota({ storage: {
    async get(key) { return releaseStore.get(key); },
    async put(key, value) { releaseStore.set(key, structuredClone(value)); },
    async delete(key) { return releaseStore.delete(key); },
  }, async blockConcurrencyWhile(callback) { return callback(); } }, {});
  const reserveResponse = await releaseQuota.fetch(new Request('https://usage.test/action', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'reserve', reservationId: 'release-test', estimatedCharacters: 1500 }),
  }));
  assert.equal(reserveResponse.status, 200);
  const releaseResponse = await releaseQuota.fetch(new Request('https://usage.test/action', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'release', reservationId: 'release-test' }),
  }));
  assert.equal(releaseResponse.status, 200);
  const afterRelease = await releaseQuota.fetch(new Request('https://usage.test/action', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'status' }),
  }));
  const releasedStatus = await afterRelease.json();
  assert.equal(releasedStatus.dailyUsed, 0);
  assert.equal(releasedStatus.monthlyCharactersUsed, 0);
  console.log('PASS: failed/cancelled synthesis reservations can release both daily and monthly budget.');

  const tooLong = await call('/api/tts', { method: 'POST', body: { script: 'x'.repeat(1701), voice: 'demo_voice' } });
  assert.equal(tooLong.response.status, 400);
  console.log('PASS: narration length guard rejects scripts above 1,700 characters.');
  console.log('\nAll Cloudflare Worker runtime tests passed. Cloudflare AI and Speechify are mocked here; run the optional live checks in SETUP_PITCHREEL.ps1 to verify real accounts.');
} finally {
  globalThis.fetch = originalFetch;
  await fs.rm(temp, { recursive: true, force: true });
}
