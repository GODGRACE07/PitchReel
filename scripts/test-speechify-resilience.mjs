import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await fs.readFile(path.join(root, 'cloudflare', 'worker.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true }, reportDiagnostics: true });
const errors = (compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pitchreel-speechify-resilience-'));
const puppeteerDir = path.join(temp, 'node_modules', '@cloudflare', 'puppeteer');
await fs.mkdir(puppeteerDir, { recursive: true });
await fs.writeFile(path.join(temp, 'package.json'), '{"type":"commonjs"}');
await fs.writeFile(path.join(puppeteerDir, 'index.js'), 'module.exports = {};');

function loadWorker(name) {
  const compiledPath = path.join(temp, `${name}.cjs`);
  // A separate module file gives each scenario a fresh isolate-level voice cache.
  return fs.writeFile(compiledPath, compiled.outputText).then(() => {
    const loaded = createRequire(compiledPath)(compiledPath);
    return loaded.default;
  });
}
function makeEnv() {
  return {
    ASSETS: { async fetch() { return new Response('asset'); } },
    BROWSER: {},
    USAGE: {},
    SPEECHIFY_API_KEY: 'test-key-not-real',
    API_LIMITER: { async limit() { return { success: true }; } },
    CAPTURE_LIMITER: { async limit() { return { success: true }; } },
    TTS_LIMITER: { async limit() { return { success: true }; } },
  };
}
async function call(worker, env) {
  const response = await worker.fetch(new Request('https://pitchreel.test/api/voices'), env);
  const payload = await response.json();
  return { response, payload };
}

const originalFetch = globalThis.fetch;
try {
  // Scenario 1: two transient 502s then success; subsequent request should use cache.
  const worker = await loadWorker('worker-retry');
  const env = makeEnv();
  let attempts = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'api.speechify.ai');
    assert.equal(url.pathname, '/v1/voices');
    assert.equal(new Headers(init.headers).get('Speechify-Version'), '2026-06-28');
    assert.ok(new Headers(init.headers).get('Speechify-Request-Id'));
    attempts += 1;
    if (attempts < 3) return new Response(JSON.stringify({ error: { message: 'temporary upstream failure' } }), { status: 502, headers: { 'content-type': 'application/json', 'Speechify-Request-Id': `retry-${attempts}` } });
    return Response.json({ voices: [{ id: 'real_voice', display_name: 'Real Voice', locale: 'en-US', gender: 'female' }] });
  };
  const first = await call(worker, env);
  assert.equal(first.response.status, 200);
  assert.equal(first.payload.catalogueSource, 'live');
  assert.equal(first.payload.voices[0].id, 'real_voice');
  assert.equal(attempts, 3, 'two transient errors should trigger two retries');
  const second = await call(worker, env);
  assert.equal(second.response.status, 200);
  assert.equal(second.payload.catalogueSource, 'cache');
  assert.equal(attempts, 3, 'a valid cache should avoid another upstream request');
  console.log('PASS: transient 502 retry succeeds and voice catalogue is cached.');

  // Scenario 2: persistent 502s return a documented fallback rather than blocking the picker.
  const fallbackWorker = await loadWorker('worker-fallback');
  let fallbackAttempts = 0;
  globalThis.fetch = async () => {
    fallbackAttempts += 1;
    return new Response(JSON.stringify({ error: { message: 'temporary gateway error' } }), { status: 502, headers: { 'content-type': 'application/json', 'Speechify-Request-Id': `fallback-${fallbackAttempts}` } });
  };
  const fallback = await call(fallbackWorker, makeEnv());
  assert.equal(fallback.response.status, 200);
  assert.equal(fallback.payload.catalogueSource, 'fallback');
  assert.equal(fallback.payload.voices[0].id, 'geffen_32');
  assert.match(fallback.payload.warning, /Request ID/);
  assert.equal(fallbackAttempts, 3);
  console.log('PASS: persistent catalogue outage returns documented Simba 3.5 fallback voice and request diagnostics.');

  // Scenario 3: invalid credentials must not be hidden behind a fallback voice.
  const authWorker = await loadWorker('worker-auth');
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), { status: 401, headers: { 'content-type': 'application/json' } });
  const auth = await call(authWorker, makeEnv());
  assert.equal(auth.response.status, 401);
  assert.match(auth.payload.error, /Unauthorized/);
  console.log('PASS: 401 authentication errors remain visible and are not masked by fallback.');
} finally {
  globalThis.fetch = originalFetch;
  await fs.rm(temp, { recursive: true, force: true });
}