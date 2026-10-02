/**
 * Mazeman headless smoke test.
 *
 * Starts a static server on a free port, launches a headless Chromium
 * browser via Playwright, navigates to /index.html?seed=7, and asserts everything.
 *
 * Exits 0 only if ALL hold; prints PASS/FAIL per assertion.
 */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';

const ROOT = resolve(import.meta.dirname, '..');

/* ── find a free port ── */
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

/* ── helpers ── */
let passed = 0, failed = 0;

function assert(label, cond) {
  if (cond) { console.log(`  PASS: ${label}`); passed++; }
  else { console.log(`  FAIL: ${label}`); failed++; }
}

/* ── main ── */
async function main() {
  const port = await freePort();
  let serverProc = null;
  let browser = null;
  let page = null;
  let tmpDir = null;

  try {
    /* start static server */
    serverProc = spawn('node', [join(ROOT, 'scripts', 'serve.mjs'), String(port)], {
      cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProc.stderr.on('data', () => {}); // silence server log

    /* wait for server to be ready */
    console.log('Waiting for server on port ' + port + ' ...');
    let serverReady = false;
    for (let i = 0; i < 40; i++) {
      await new Promise(r => setTimeout(r, 250));
      try {
        const r = await fetch(`http://localhost:${port}/index.html`, { signal: AbortSignal.timeout(1000) });
        if (r.ok) { serverReady = true; break; }
      } catch { /* keep trying */ }
    }
    if (!serverReady) throw new Error('Server failed to start on port ' + port);
    console.log('Server ready');

    /* temp dir for screenshots */
    tmpDir = await mkdir(join(tmpdir(), `mazeman-smoke-${Date.now()}`), { recursive: true });

    /* start headless browser */
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
    });
    page = await browser.newPage({ width: 1280, height: 720 });

    /* ── open page ── */
    console.log('Opening /index.html?seed=7 at 1280x720 ...');
    await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'networkidle', timeout: 20000 });
    // Wait for ES module to execute and set __mazeman
    await new Promise(r => setTimeout(r, 1500));

    /* ── wait for __mazeman ── */
    console.log('Checking window.__mazeman ...');
    let mazeman = null;
    const startWait = Date.now();
    while (!mazeman && Date.now() - startWait < 20000) {
      try {
        mazeman = await page.evaluate('() => window.__mazeman');
      } catch { /* keep trying */ }
      if (!mazeman) await new Promise(r => setTimeout(r, 500));
    }
    assert('__mazeman exists within 20 s', !!mazeman);
    if (!mazeman) { console.log('\nAborting: __mazeman never appeared.'); process.exit(1); }

    /* ── no errors ── */
    const errs = await page.evaluate('() => window.__mazeman.errors');
    assert('no page exceptions', errs.length === 0);

    /* ── canvas exists with non-zero size ── */
    const canvasInfo = await page.evaluate(`() => {
      const c = document.querySelector('canvas');
      return c ? { width: c.width, height: c.height, exists: true } : { exists: false };
    }`);
    assert('canvas element exists', canvasInfo?.exists);
    assert('canvas has non-zero size', canvasInfo?.width > 0 && canvasInfo?.height > 0);

    /* ── seed = 7 ── */
    const seedVal = await page.evaluate('() => __mazeman.getState().seed');
    assert('getState().seed === 7', seedVal === 7);
    const hudSeed = await page.evaluate('() => document.getElementById("hud-seed")?.textContent || ""');
    assert('#hud-seed contains 7', hudSeed.includes('7'));

    /* ── HUD populated ── */
    const hudScore = await page.evaluate('() => document.getElementById("hud-score")?.textContent || ""');
    const hudLives = await page.evaluate('() => document.getElementById("hud-lives")?.textContent || ""');
    assert('#hud-score is populated', hudScore !== '' && !isNaN(Number(hudScore)));
    assert('#hud-lives is populated', hudLives !== '' && !isNaN(Number(hudLives)));

    /* ── renderer describe ── */
    const desc = await page.evaluate('() => __mazeman.renderer.describe()');
    assert('describe().wallMeshes > 0', desc?.wallMeshes > 0);
    const gridStr = await page.evaluate('() => __mazeman.getState().maze.grid.join("")');
    const dotCount = (gridStr.match(/\./g) || []).length;
    assert('describe().pellets == dot count in grid', desc?.pellets === dotCount, `expected ${dotCount}, got ${desc?.pellets}`);
    assert('describe().powerPellets === 4', desc?.powerPellets === 4);

    /* ── power pellet pulsing ── */
    const pps1 = await page.evaluate('() => __mazeman.renderer.describe().powerPelletScale');
    await new Promise(r => setTimeout(r, 300));
    const pps2 = await page.evaluate('() => __mazeman.renderer.describe().powerPelletScale');
    assert('powerPelletScale changes (~300 ms apart)', pps1 !== pps2, `pps1=${pps1}, pps2=${pps2}`);

    /* ── renderer follows state: eat a pellet ── */
    const before = await page.evaluate('() => __mazeman.renderer.describe().pellets');
    const grid = await page.evaluate('() => JSON.parse(JSON.stringify(__mazeman.getState().grid))');
    // Find a '.' tile and replace with ' '
    let found = false;
    for (let y = 0; y < grid.length && !found; y++) {
      for (let x = 0; x < grid[y].length && !found; x++) {
        if (grid[y][x] === '.') {
          grid[y] = grid[y].substring(0, x) + ' ' + grid[y].substring(x + 1);
          found = true;
        }
      }
    }
    await page.evaluate(`() => {
      const s = __mazeman.getState();
      s.grid = ${JSON.stringify(grid)};
      __mazeman.setState(s);
      __mazeman.renderer.sync(s, Date.now() / 1000);
    }`);
    const after = await page.evaluate('() => __mazeman.renderer.describe().pellets');
    assert('describe().pellets drops by 1 after eating a pellet', after === before - 1, `before=${before}, after=${after}`);

    /* ── different seed gives different maze ── */
    console.log('\nChecking seed=8 gives different maze ...');
    await page.goto(`http://localhost:${port}/index.html?seed=8`, { waitUntil: 'networkidle', timeout: 15000 });
    // Wait for ES module to execute
    await new Promise(r => setTimeout(r, 1500));
    const seed8Grid = await page.evaluate('() => window.__mazeman?.getState()?.maze?.grid');
    assert('seed=8 maze differs from seed=7', seed8Grid && seed8Grid.some((r, i) => r !== gridStr?.split('').slice(i * 28, (i + 1) * 28).join('')), 'grid comparison');

    /* ── screenshot ── */
    console.log('\nTaking screenshot ...');
    // Re-navigate to seed=7 for clean screenshot
    await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'networkidle', timeout: 15000 });
    await new Promise(r => setTimeout(r, 1500));
    const screenshotPath = join(tmpDir, 'smoke-screenshot.png');
    await page.screenshot({ path: screenshotPath, type: 'png' });
    const fs = await import('node:fs');
    const stat = fs.statSync(screenshotPath);
    assert('screenshot is a PNG > 15 KB', stat.size > 15000, `size=${stat.size} bytes`);

    /* ── summary ── */
    console.log(`\n${passed} passed, ${failed} failed`);
  } catch (e) {
    console.error('Smoke test error:', e);
    process.exit(1);
  } finally {
    if (page) { try { await page.close(); } catch {} }
    if (browser) { try { await browser.close(); } catch {} }
    if (serverProc) serverProc.kill();
  }

  process.exit(failed > 0 ? 1 : 0);
}

main();
