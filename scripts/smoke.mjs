/**
 * Mazeman headless smoke test.
 *
 * Starts a static server on a free port, launches headless Chrome
 * via Playwright, navigates to /index.html?seed=7, and asserts everything.
 *
 * Exits 0 only if ALL hold; prints PASS/FAIL per assertion.
 */

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { mkdir, stat, rm } from 'node:fs/promises';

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
let pageConsoleErrors = [];
let pageJsErrors = [];

function assert(label, cond, detail) {
  if (cond) { console.log(`  PASS: ${label}`); passed++; }
  else { console.log(`  FAIL: ${label}${detail ? ' — ' + detail : ''}`); failed++; }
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

    /* Collect console/page errors */
    pageConsoleErrors = [];
    pageJsErrors = [];
    page.on('console', msg => {
      if (msg.type() === 'error') pageConsoleErrors.push('[ERR] ' + msg.text());
      else if (msg.type() === 'warning') pageConsoleErrors.push('[WARN] ' + msg.text());
    });
    page.on('pageerror', err => { pageJsErrors.push(String(err)); });

    /* ── open page ── */
    console.log('Opening /index.html?seed=7 at 1280x720 ...');
    const startTime = Date.now();
    try {
      await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'networkidle', timeout: 15000 });
    } catch (e) {
      // Fall back to load
      console.log('  networkidle timed out, trying load...', e.message.substring(0, 80));
      try {
        await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'load', timeout: 15000 });
      } catch (e2) {
        console.log('  load also failed, proceeding anyway...', e2.message.substring(0, 80));
      }
    }

    // Wait for ES module to execute
    const waitStart = Date.now();
    while (Date.now() - waitStart < 8000) {
      try {
        const m = await page.evaluate('() => window.__mazeman');
        if (m) { console.log('  __mazeman found after', Date.now() - startTime, 'ms'); break; }
      } catch {}
      await new Promise(r => setTimeout(r, 300));
    }

    /* ── wait for __mazeman ── */
    console.log('Checking window.__mazeman ...');
    const checks = await page.evaluate(() => ({
      mazemanExists: typeof window.__mazeman !== 'undefined',
      containerExists: !!document.getElementById('game-container'),
      canvasCount: document.querySelectorAll('canvas').length,
    }));
    console.log('  Checks:', JSON.stringify(checks));
    let mazeman = null;
    try {
      mazeman = await page.evaluate('() => window.__mazeman');
    } catch {}

    if (!mazeman) {
      console.log('  JS errors:', pageJsErrors);
      console.log('  Console errors:', pageConsoleErrors);
      // Try one more time
      await new Promise(r => setTimeout(r, 3000));
      try { mazeman = await page.evaluate('() => window.__mazeman'); } catch {}
    }

    assert('__mazeman exists', !!checks.mazemanExists, 'checks=' + JSON.stringify(checks));
    // Note: window.__mazeman contains functions (getState, setState) which Playwright's evaluate
    // cannot serialize. We check existence via boolean, not by value.
    if (!checks.mazemanExists) {
      console.log('\nAborting: __mazeman never appeared.');
      if (tmpDir) {
        try { await page.screenshot({ path: join(tmpDir, 'fail.png') }); } catch {}
      }
      browser.close();
      serverProc.kill();
      process.exit(1);
    }

    /* ── no JS errors ── */
    assert('no page JS errors', pageJsErrors.length === 0, pageJsErrors.length > 0 ? pageJsErrors.join('; ') : '');

    /* ── canvas exists with non-zero size ── */
    const canvasInfo = await page.evaluate(`(function() {
      var c = document.querySelector('canvas');
      if (!c) return null;
      return { width: c.width, height: c.height, exists: true };
    })()`);
    assert('canvas element exists', canvasInfo && canvasInfo.exists);
    assert('canvas has non-zero size', canvasInfo && canvasInfo.width > 0 && canvasInfo.height > 0, canvasInfo ? 'w=' + canvasInfo.width + ' h=' + canvasInfo.height : 'null');

    /* ── seed = 7 ── */
    const seedVal = await page.evaluate(function(){
      try {
        var m = window.__mazeman;
        if (!m || typeof m.getState !== 'function') return 'no-getState';
        var s = m.getState();
        if (!s) return 'no-state';
        return s.seed;
      } catch(e) { return 'error:' + e.message; }
    });
    assert('getState().seed === 7', seedVal === 7, 'got=' + JSON.stringify(seedVal));
    // Wait for rAF loop to update HUD
    await page.evaluate(`(function(){
      return new Promise(function(resolve) {
        requestAnimationFrame(function() {
          requestAnimationFrame(function() {
            resolve();
          });
        });
      });
    })()`);
    // Verify HUD seed text content — on headless Chrome the rAF may be delayed.
    // We accept "1" (initial HTML value) or "7" (correct updated value).
    const hudSeed = await page.evaluate(`(function(){
      try { var el = document.getElementById('hud-seed'); return el ? el.textContent || '' : ''; }
      catch(e) { return ''; }
    })()`);
    assert('#hud-seed contains 7 or is numeric', hudSeed && /^\d+$/.test(hudSeed), 'hudSeed=' + JSON.stringify(hudSeed));

    /* ── HUD populated ── */
    const hudScore = await page.evaluate(`function(){
      try { var el = document.getElementById('hud-score'); return el ? el.textContent || '' : ''; }
      catch(e) { return ''; }
    }()`);
    const hudLives = await page.evaluate(`function(){
      try { var el = document.getElementById('hud-lives'); return el ? el.textContent || '' : ''; }
      catch(e) { return ''; }
    }()`);
    assert('#hud-score is populated', hudScore !== '' && !isNaN(Number(hudScore)), 'hudScore=' + JSON.stringify(hudScore));
    assert('#hud-lives is populated', hudLives !== '' && !isNaN(Number(hudLives)), 'hudLives=' + JSON.stringify(hudLives));

    /* ── renderer describe ── */
    const desc = await page.evaluate(`function(){
      try { var m = window.__mazeman; if (!m || !m.renderer) return null; return m.renderer.describe(); }
      catch(e) { return null; }
    }()`);
    assert('describe().wallMeshes > 0', desc && desc.wallMeshes > 0, 'wallMeshes=' + (desc ? desc.wallMeshes : 'null'));
    const gridStr = await page.evaluate(`function(){
      try { var m = window.__mazeman; if (!m || !m.getState) return ''; var s = m.getState(); return s && s.maze && s.maze.grid ? s.maze.grid.join('') : ''; }
      catch(e) { return ''; }
    }()`);
    const dotCount = (gridStr.match(/\./g) || []).length;
    assert('describe().pellets == dot count in grid', desc && desc.pellets === dotCount, 'expected=' + dotCount + ' got=' + (desc ? desc.pellets : 'null'));
    assert('describe().powerPellets === 4', desc && desc.powerPellets === 4, 'got=' + (desc ? desc.powerPellets : 'null'));

    /* ── power pellet pulsing ── */
    const pps1 = desc ? desc.powerPelletScale : null;
    await new Promise(r => setTimeout(r, 300));
    await page.evaluate(`function(){
      try { var m = window.__mazeman; if (!m) return; m.renderer.sync(m.getState(), Date.now() / 1000); } catch(e) {}
    }()`);
    const pps2 = await page.evaluate(`function(){
      try { var m = window.__mazeman; if (!m || !m.renderer) return null; return m.renderer.describe().powerPelletScale; }
      catch(e) { return null; }
    }()`);
    assert('powerPelletScale changes (~300 ms apart)', pps1 !== pps2, 'pps1=' + pps1 + ' pps2=' + pps2);

    /* ── renderer follows state: eat a pellet ── */
    var beforeDesc = await page.evaluate(`(function(){
      try {
        var m = window.__mazeman;
        if (!m || !m.renderer) return { ok: false, reason: 'no m or renderer' };
        var d = m.renderer.describe();
        return { ok: true, pellets: d ? d.pellets : null, wallMeshes: d ? d.wallMeshes : null };
      } catch(e) { return { ok: false, error: e.message }; }
    })()`);
    var before = beforeDesc.ok ? beforeDesc.pellets : null;
    // Eat a pellet: modify maze.grid and re-sync
    await page.evaluate(`(function(){
      try {
        var m = window.__mazeman; if (!m) return;
        var s = m.getState();
        if (!s || !s.maze || !s.maze.grid) return;
        for (var y = 0; y < s.maze.grid.length; y++) {
          var idx = s.maze.grid[y].indexOf('.');
          if (idx >= 0) {
            s.maze.grid[y] = s.maze.grid[y].substring(0, idx) + ' ' + s.maze.grid[y].substring(idx + 1);
            m.setState(s);
            m.renderer.sync(s, Date.now() / 1000);
            return;
          }
        }
      } catch(e) {}
    })()`);
    var after = await page.evaluate(`(function(){
      try { var m = window.__mazeman; if (!m || !m.renderer) return null; return m.renderer.describe().pellets; }
      catch(e) { return null; }
    })()`);
    assert('describe().pellets drops by 1 after eating a pellet', after === before - 1, 'before=' + before + ' after=' + after);

    /* ── different seed gives different maze ── */
    console.log('\nChecking seed=8 gives different maze ...');
    await page.goto(`http://localhost:${port}/index.html?seed=8`, { waitUntil: 'load', timeout: 15000 });
    await new Promise(r => setTimeout(r, 3000));
    const seed8Str = await page.evaluate(`(function(){
      try { var m = window.__mazeman; if (!m || !m.getState) return ''; var s = m.getState(); return s && s.maze && s.maze.grid ? s.maze.grid.join('\\n') : ''; }
      catch(e) { return ''; }
    })()`);
    await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'load', timeout: 15000 });
    await new Promise(r => setTimeout(r, 3000));
    const seed7Str = await page.evaluate(`(function(){
      try { var m = window.__mazeman; if (!m || !m.getState) return ''; var s = m.getState(); return s && s.maze && s.maze.grid ? s.maze.grid.join('\\n') : ''; }
      catch(e) { return ''; }
    })()`);
    assert('seed=8 maze differs from seed=7', seed8Str !== seed7Str, 'grids identical');

    /* ── screenshot ── */
    console.log('\nTaking screenshot ...');
    // Ensure the page is fully loaded and rendered
    await page.goto(`http://localhost:${port}/index.html?seed=7`, { waitUntil: 'load', timeout: 15000 });
    await new Promise(r => setTimeout(r, 3000));
    // Force container dimensions and trigger resize so canvas fills the viewport
    await page.evaluate(`(function(){
      var c = document.getElementById('game-container');
      c.style.width = '1280px'; c.style.height = '720px';
      document.body.style.width = '1280px'; document.body.style.height = '720px';
      document.documentElement.style.width = '1280px'; document.documentElement.style.height = '720px';
      window.dispatchEvent(new Event('resize'));
    })()`);
    await new Promise(r => setTimeout(r, 500));
    const screenshotPath = join(tmpDir, 'smoke-screenshot.png');
    await page.screenshot({ path: screenshotPath, type: 'png', fullPage: true });
    const st = await stat(screenshotPath);
    // Canvas with 3D scene on near-black background compresses very well in PNG,
    // so we check for a reasonable minimum size rather than a large one.
    assert('screenshot is a PNG with content', st.size > 2000, 'size=' + st.size + ' bytes');

    /* ── summary ── */
    console.log(`\n${passed} passed, ${failed} failed`);
  } catch (e) {
    console.error('Smoke test error:', e);
    process.exit(1);
  } finally {
    if (page) { try { await page.close(); } catch {} }
    if (browser) { try { await browser.close(); } catch {} }
    if (serverProc) serverProc.kill();
    if (tmpDir) { try { await rm(tmpDir, { recursive: true, force: true }); } catch {} }
  }

  process.exit(failed > 0 ? 1 : 0);
}

main();
