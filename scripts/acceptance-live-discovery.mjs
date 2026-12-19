import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const base = (process.env.PITCHREEL_BASE_URL || 'https://pitchreel.misfaiy.workers.dev').replace(/\/+$/, '');
const repoUrl = 'https://github.com/GODGRACE07/PitchReel';
const reportDir = process.env.PITCHREEL_REPORT_DIR || path.resolve('test-output/discovery-live-acceptance');
await mkdir(reportDir, { recursive: true });
const checks = [];
const record = (name, status, details) => {
  checks.push({ name, status, details });
  console.log(`${status}: ${name} - ${details}`);
};
async function getJson(url, timeout = 45000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json' } });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `${url} returned HTTP ${response.status}: ${body.error || ''}`);
  return { response, body };
}
async function postJson(url, body, timeout = 180000) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const payload = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `${url} returned HTTP ${response.status}: ${payload.error || ''}`);
  return payload;
}
let browser;
let projectSummary = {};
try {
  const homeResponse = await fetch(`${base}/?discovery_acceptance=${Date.now()}`, { signal: AbortSignal.timeout(45000) });
  assert.equal(homeResponse.status, 200, `Live homepage returned HTTP ${homeResponse.status}`);
  const securityHeaders = ['x-content-type-options', 'referrer-policy', 'content-security-policy'];
  for (const header of securityHeaders) {
    assert.ok(homeResponse.headers.get(header), `Static homepage is missing ${header}`);
  }
  record('Static asset security headers', 'PASS', securityHeaders.join(', '));

  const { body: health } = await getJson(`${base}/api/health`);
  assert.equal(health.ok, true, 'Cloudflare health must report ok=true');
  assert.equal(health.cloudBrowser, true, 'Cloudflare Browser Run must be configured');
  assert.equal(health.workersAiConfigured, true, 'Workers AI must be configured');
  record('Live API health and provider bindings', 'PASS', `${health.aiProvider}; Browser Run and AI configured`);

  // This is one real Workers AI project analysis. It does not generate Speechify audio.
  const analysis = await postJson(`${base}/api/analyze`, {
    repoUrl,
    siteUrl: base,
    description: 'Discover the real product capabilities and actual repository visuals. Do not infer undocumented features.',
  });
  assert.ok(Array.isArray(analysis.features) && analysis.features.length > 0, 'Analysis should identify evidence-backed capabilities');
  assert.ok(analysis.features.length <= 12, 'Feature list should respect the twelve-item UI cap');
  assert.ok(Number(analysis.sourceFilesInspected) >= 5, 'Analysis should inspect multiple repository source files');
  const visualAssets = Array.isArray(analysis.visualAssets) ? analysis.visualAssets : [];
  assert.ok(visualAssets.length <= 24, 'Repository visual inventory must be capped at 24');
  for (const asset of visualAssets) {
    assert.ok(String(asset.url).startsWith('https://raw.githubusercontent.com/'), 'Repository asset URL must use raw.githubusercontent.com');
    assert.ok(!/(\.env|\.dev\.vars|private.?key|credentials?)/i.test(String(asset.path)), 'Secret-like paths must not be exposed');
  }
  record('Expanded repository analysis', 'PASS', `${analysis.sourceFilesInspected} source files; ${analysis.features.length} features; ${visualAssets.length} repository visual assets`);

  // This is one real Cloudflare Browser Run session, returning compressed screen evidence.
  const capture = await postJson(`${base}/api/capture`, { siteUrl: base }, 240000);
  const shots = Array.isArray(capture.screenshots) ? capture.screenshots : [];
  const siteImages = Array.isArray(capture.siteImages) ? capture.siteImages : [];
  assert.ok(siteImages.length <= 32, 'Live website image inventory must be capped at 32');
  assert.ok(shots.length >= 5, `Expected at least five real page/section captures; received ${shots.length}`);
  assert.ok(shots.some(shot => /features|how it works|problem|faq|studio/i.test(String(shot.title || ''))), 'Capture should include a meaningful homepage section, not only root and /create routes');
  assert.ok(shots.length <= 10, `Expected at most ten captures; received ${shots.length}`);
  const capturedUrls = shots.map(shot => String(shot.url || ''));
  assert.ok(capturedUrls.some(url => url.includes('#how-it-works')), 'The How it works homepage section must be captured.');
  assert.ok(capturedUrls.some(url => url.includes('#features')), 'The Features homepage section must be captured.');
  for (const shot of shots) {
    assert.ok(String(shot.image || '').startsWith('data:image/jpeg;base64,'), 'Each capture must contain a JPEG data URL');
    assert.ok(String(shot.image).length > 1000, 'Each screenshot must contain non-empty image data');
    assert.ok(String(shot.title || '').trim(), 'Each screenshot should have a useful title');
  }
  record('Multi-section Cloudflare website capture', 'PASS', `${shots.length} real screenshots including How it works and Features: ${shots.map(s => s.title).join(' | ')}`);
  record('Live website image discovery', 'PASS', `${siteImages.length} first-party images discovered; repository image count ${visualAssets.length}`);

  const narration = await postJson(`${base}/api/script`, {
    name: analysis.name || 'PitchReel',
    summary: analysis.summary || '',
    problem: analysis.problem || '',
    solution: analysis.solution || '',
    audience: analysis.audience || '',
    features: analysis.features,
    description: 'Demonstrate the real product using the inspected source and captured website sections.',
    screenshots: shots.map(({ url, title, description }) => ({ url, title, description })),
  }, 180000);
  assert.equal(narration.aiGenerated, true, 'Narration acceptance requires a real AI-generated script');
  assert.ok(typeof narration.script === 'string' && narration.script.length >= 800 && narration.script.length <= 1700,
    `AI narration must be 800-1,700 characters; received ${String(narration.script || '').length}`);
  record('Live AI narration script', 'PASS', `${narration.aiProvider || 'configured AI provider'}; ${narration.characters || narration.script.length} characters`);

  const project = {
    repoUrl, siteUrl: base, description: 'PitchReel self-demonstration acceptance project',
    name: analysis.name || 'PitchReel', summary: analysis.summary || '',
    problem: analysis.problem || '', solution: analysis.solution || '', audience: analysis.audience || '',
    features: analysis.features, technologies: analysis.technologies || [],
    visualAssets, siteImages, screenshots: shots, analysisProvider: analysis.analysisProvider || '',
    sourceFilesInspected: analysis.sourceFilesInspected || 0,
    warnings: [...(analysis.warnings || []), ...(capture.warning ? [capture.warning] : [])],
    script: narration.script,
    createdAt: Date.now(),
  };

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  assert.ok(await page.locator('h1').first().isVisible(), 'Live landing page heading should be visible');
  await page.evaluate(value => localStorage.setItem('pitchreel.project.v2', JSON.stringify(value)), project);

  await page.goto(`${base}/preview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(800);
  const screenshotCards = await page.locator('.screenshot-grid .screenshot-card').count();
  const featureCards = await page.locator('.discovery-feature-grid .discovery-feature-card').count();
  const assetCards = await page.locator('.discovery-asset-grid:not(.discovery-site-image-grid) .discovery-asset-card').count();
  const siteImageCards = await page.locator('.discovery-site-image-grid .discovery-asset-card').count();
  assert.equal(screenshotCards, shots.length, `Preview must display all ${shots.length} captured screens; displayed ${screenshotCards}`);
  assert.equal(featureCards, analysis.features.length, `Preview must display every identified feature; displayed ${featureCards}`);
  assert.equal(assetCards, visualAssets.length, `Preview must display every discovered repository image; displayed ${assetCards}`);
  assert.equal(siteImageCards, siteImages.length, `Preview must display every discovered first-party website image; displayed ${siteImageCards}`);
  await page.screenshot({ path: path.join(reportDir, '01-preview-all-evidence.png'), fullPage: true });
  record('Preview displays all discovered evidence', 'PASS', `${screenshotCards} screenshots; ${featureCards} features; ${assetCards} repository images; ${siteImageCards} live-site images`);

  await page.goto(`${base}/studio`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const studioText = await page.locator('body').innerText();
  assert.match(studioText, /Demo Studio/i, 'Studio route should load with the project');
  await page.screenshot({ path: path.join(reportDir, '02-demo-studio.png'), fullPage: true });
  record('Demo Studio route', 'PASS', 'Seeded project loaded into Studio');

  await page.goto(`${base}/export`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const exportText = await page.locator('body').innerText();
  assert.match(exportText, /export/i, 'Export route should render');
  assert.match(exportText, /narration|voice|video/i, 'Export route should expose media workflow');
  await page.screenshot({ path: path.join(reportDir, '03-export.png'), fullPage: true });
  record('Export route', 'PASS', 'Export UI loaded; no TTS generation or video render was initiated');

  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const size = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
    assert.ok(size.document <= size.viewport + 1, `Horizontal overflow at ${width}px: document=${size.document}`);
    record(`Responsive layout ${width}px`, 'PASS', `document width ${size.document}px`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const menuButton = page.locator('button[aria-label="Toggle navigation"]');
  assert.ok(await menuButton.isVisible(), 'Mobile menu button should be visible');
  await menuButton.click();
  const mobileCta = page.locator('.nav-links.open a.nav-mobile-cta');
  assert.ok(await mobileCta.isVisible(), 'Mobile Create CTA should be visible after opening the menu');
  await mobileCta.click();
  await page.waitForURL(url => url.pathname === '/create', { timeout: 15000 });
  record('Mobile navigation and Create CTA', 'PASS', 'Menu opens and navigates to /create');

  assert.equal(pageErrors.length, 0, `Browser page errors: ${pageErrors.join(' | ')}`);
  record('Browser runtime errors', 'PASS', 'No uncaught page errors');
  projectSummary = {
    ok: true, analysis: { sourceFilesInspected: analysis.sourceFilesInspected, features: analysis.features, visualAssets },
    capture: { count: shots.length, titles: shots.map(s => s.title), warning: capture.warning || '' },
    preview: { screenshots: screenshotCards, featureCards, repositoryImageCards: assetCards, liveWebsiteImageCards: siteImageCards },
    pageErrors, checks,
  };
  await writeFile(path.join(reportDir, 'live-discovery-acceptance.json'), JSON.stringify(projectSummary, null, 2));
  console.log(`LIVE_DISCOVERY_ACCEPTANCE_RESULT=${JSON.stringify({ ok: true, sourceFiles: analysis.sourceFilesInspected, features: analysis.features.length, repoImages: visualAssets.length, siteImages: siteImages.length, screenshots: shots.length, aiNarration: true, reportDir })}`);
} catch (error) {
  projectSummary = { ok: false, failure: error?.stack || String(error), checks };
  await writeFile(path.join(reportDir, 'live-discovery-acceptance.json'), JSON.stringify(projectSummary, null, 2)).catch(() => {});
  console.error(`LIVE_DISCOVERY_ACCEPTANCE_FAILED=${projectSummary.failure}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
}