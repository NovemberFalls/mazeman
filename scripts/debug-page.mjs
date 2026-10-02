import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = resolve(import.meta.dirname, '..');
console.log('ROOT:', ROOT);

const port = 8900;
const server = spawn('node', [resolve(ROOT, 'scripts', 'serve.mjs'), String(port)], {
  cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', d => console.log('SERVER:', d.toString().trim()));

// Wait for server
for (let i = 0; i < 40; i++) {
  await new Promise(r => setTimeout(r, 250));
  try {
    const r = await fetch('http://localhost:' + port + '/index.html', { signal: AbortSignal.timeout(1000) });
    if (r.ok) break;
  } catch {}
}
console.log('Server ready');

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage({ width: 1280, height: 720 });

const consoleMsgs = [];
page.on('console', msg => consoleMsgs.push({ type: msg.type(), text: msg.text() }));
page.on('pageerror', err => consoleMsgs.push({ type: 'error', text: err.message }));

try {
  await page.goto('http://localhost:' + port + '/index.html?seed=7', { waitUntil: 'networkidle', timeout: 15000 });
} catch (e) {
  console.log('Navigation error (might be OK):', e.message);
}

// Wait
await new Promise(r => setTimeout(r, 3000));

// Check
const hasCanvas = await page.evaluate(() => !!document.querySelector('canvas'));
const hasMazeman = await page.evaluate(() => typeof window.__mazeman !== 'undefined');
const errors = await page.evaluate(() => window.__mazeman?.errors || []);
const bodyHTML = await page.evaluate(() => document.body.innerHTML.substring(0, 1000));

console.log('=== Results ===');
console.log('Has canvas:', hasCanvas);
console.log('Has __mazeman:', hasMazeman);
console.log('Errors:', JSON.stringify(errors));
console.log('Console messages:', JSON.stringify(consoleMsgs.slice(0, 20), null, 2));
console.log('Body HTML:', bodyHTML);

await browser.close();
server.kill();
