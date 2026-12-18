import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
const port = await freePort();
const child = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
child.stdout.on('data', chunk => { logs += chunk.toString(); });
child.stderr.on('data', chunk => { logs += chunk.toString(); });
let browser;
try {
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Vite stopped early. ${logs}`);
    try { const response = await fetch(base); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  assert.ok(ready, `Vite should serve the app. ${logs}`);
  const browserLaunchOptions = { headless: true };
if (process.env.PLAYWRIGHT_CHANNEL) browserLaunchOptions.channel = process.env.PLAYWRIGHT_CHANNEL;
browser = await chromium.launch(browserLaunchOptions);
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  assert.match(await page.title(), /PitchReel/i);
  assert.ok(await page.getByRole('heading', { name: /your product/i }).count(), 'hero headline should render');
  await page.getByRole('link', { name: /create your demo/i }).first().click();
  await page.waitForURL('**/create');
  try {
    await page.locator('main.app-page .create-layout').waitFor({ state: 'visible', timeout: 10000 });
  } catch (error) {
    const details = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      mainCount: document.querySelectorAll('main').length,
      bodyText: document.body.innerText.slice(0, 1200)
    }));
    throw new Error(`Create route did not render after navigation: ${JSON.stringify(details)}. ${error.message}`);
  }
  assert.ok(await page.locator('main.app-page .create-layout').count() === 1, 'Create route should render its project form');
  console.log('PASS: desktop landing page and Create route render in Chromium.');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /toggle navigation/i }).click();
  assert.ok(await page.getByRole('navigation').getByText('Overview').isVisible(), 'mobile menu should open');
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(width <= 392, `mobile page should not overflow horizontally (scroll width ${width}).`);
  assert.deepEqual(errors, [], `page should not throw runtime errors: ${errors.join('; ')}`);
  console.log('PASS: mobile navigation, viewport and horizontal-overflow checks.');
} finally {
  if (browser) await browser.close();
  child.kill('SIGTERM');
}
