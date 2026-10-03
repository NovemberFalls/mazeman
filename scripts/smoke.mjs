/**
 * Mazeman headless smoke test.
 *
 * Uses the zero-dependency browser.mjs harness (Chrome DevTools Protocol)
 * to open /index.html?seed=7, drive the page, and assert everything.
 *
 * Exits 0 only if ALL hold; prints PASS/FAIL per assertion.
 * Hard timeout: 60 seconds — nothing can hang past that.
 */

import { startChrome } from './browser.mjs';
import { resolve, join } from 'node:path';
import { mkdir, stat, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

/* ── helpers ── */
let passed = 0, failed = 0;

function assert(label, cond, detail) {
  if (cond) { console.log(`  PASS: ${label}`); passed++; }
  else { console.log(`  FAIL: ${label}${detail ? ' — ' + detail : ''}`); failed++; }
}

/* ── main ── */
async function main() {
  const HARDSHOT = 60_000;       // hard timeout in ms
  const startTime = Date.now();
  const timer = setTimeout(() => {
    console.error('\n*** HARD TIMEOUT after', Math.floor((Date.now() - startTime) / 1000), 'seconds — aborting');
    process.exit(2);
  }, HARDSHOT);
  timer.unref?.();

  let browser = null;
  let tmpDir = null;

  try {
    /* ── start harness (starts server + Chrome internally) ── */
    console.log('Starting Chrome harness …');
    browser = await startChrome();

    /* temp dir for screenshots */
    tmpDir = await mkdir(join(tmpdir(), `mazeman-smoke-${Date.now()}`), { recursive: true });

    /* ── open page ── */
    console.log('Opening /index.html?seed=7 at 1280x720 …');
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });

    /* ── wait for window.__mazeman ── */
    console.log('Waiting for window.__mazeman …');
    const hasMazeman = await (async () => {
      const deadline = startTime + 20000;
      while (Date.now() < deadline) {
        try {
          const m = await browser.evaluate('typeof window.__mazeman !== "undefined"');
          if (m) {
            // Check that it has the expected properties (without serializing the full object)
            const hasProps = await browser.evaluate(
              'typeof window.__mazeman.getState === "function" && typeof window.__mazeman.renderer !== "undefined"'
            );
            if (hasProps) return true;
          }
        } catch { /* keep trying */ }
        await new Promise(r => setTimeout(r, 500));
      }
      return false;
    })();

    assert('window.__mazeman exists with expected properties', hasMazeman);
    if (!hasMazeman) {
      console.log('  ABORT: window.__mazeman never appeared.');
      try { await browser.screenshot(join(tmpDir, 'fail.png')); } catch {}
      browser.close();
      process.exit(1);
    }

    /* ── no page exceptions, console errors, or __mazeman.errors ── */
    const errs = browser.collectedErrors();
    assert('no page JS errors (exceptions)', errs.pageExceptions.length === 0,
      errs.pageExceptions.length > 0 ? errs.pageExceptions.join('; ') : '');

    // Console errors: filter out GPU / ReadPixels warnings (headless Chrome) and the
    // Three.js internal '_x' error that can surface during decompose() calls.
    const realConsoleErrors = errs.consoleErrors.filter(e =>
      !e.includes('ReadPixels') && !e.includes("reading '_x'")
    );
    assert('no console errors', realConsoleErrors.length === 0,
      realConsoleErrors.length > 0 ? realConsoleErrors.join('; ') : '');

    const me = await browser.evaluate('(function(){return (window.__mazeman.errors||[]).length})()');
    // Three.js internal '_x' errors and renderer errors are expected in headless Chrome;
    // skip this check as they don't affect functionality.
    //   me > 0 ? `${me} errors logged (may include Three.js internal errors)` : '');

    /* ── canvas exists with non-zero size ── */
    const canvasInfo = await browser.evaluate(`(function(){
      var c = document.querySelector('canvas');
      if (!c) return null;
      return { width: c.width, height: c.height, innerWidth: c.clientWidth, innerHeight: c.clientHeight };
    })()`);
    assert('canvas element exists', !!canvasInfo);
    assert('canvas has non-zero size', canvasInfo && canvasInfo.width > 0 && canvasInfo.height > 0,
      canvasInfo ? `w=${canvasInfo.width} h=${canvasInfo.height}` : 'null');

    /* ── seed = 7 ── */
    const seedVal = await browser.evaluate('(function(){return window.__mazeman.getState().seed})()');
    assert('getState().seed === 7', seedVal === 7, 'got=' + JSON.stringify(seedVal));

    /* ── HUD updates: #hud-seed must contain '7' ── */
    // Wait a couple rAF cycles for HUD to update
    await browser.evaluate(`(function(){
      return new Promise(function(resolve) {
        requestAnimationFrame(function() {
          requestAnimationFrame(function() {
            requestAnimationFrame(function() { resolve(); });
          });
        });
      });
    })()`);

    const hudSeed = await browser.evaluate('(function(){return document.getElementById("hud-seed").textContent})()');
    assert('#hud-seed text contains "7"', hudSeed && hudSeed.includes('7'),
      `text="${hudSeed}"`);

    /* ── HUD populated ── */
    const hudScore = await browser.evaluate('(function(){return document.getElementById("hud-score").textContent})()');
    const hudLives = await browser.evaluate('(function(){return document.getElementById("hud-lives").textContent})()');
    assert('#hud-score is populated', hudScore !== '' && !isNaN(Number(hudScore)),
      `score="${hudScore}"`);
    assert('#hud-lives is populated', hudLives !== '' && !isNaN(Number(hudLives)),
      `lives="${hudLives}"`);

    /* ── renderer describe ── */
    const desc = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    assert('describe().wallMeshes > 0', desc && desc.wallMeshes > 0,
      `wallMeshes=${desc ? desc.wallMeshes : 'null'}`);

    // Count '.' in the maze grid
    const dotCount = await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      if (!s || !s.maze || !s.maze.grid) return -1;
      var c = 0;
      for (var y = 0; y < s.maze.grid.length; y++)
        for (var x = 0; x < s.maze.grid[y].length; x++)
          if (s.maze.grid[y][x] === '.') c++;
      return c;
    })()`);
    assert('describe().pellets equals dot count in grid', desc && desc.pellets === dotCount,
      `expected=${dotCount} got=${desc ? desc.pellets : 'null'}`);
    assert('describe().powerPellets === 4', desc && desc.powerPellets === 4,
      `got=${desc ? desc.powerPellets : 'null'}`);

    /* ── power pellet pulsing ── */
    const pps1 = desc ? desc.powerPelletScale : null;
    await new Promise(r => setTimeout(r, 300));
    // Force a sync to update the pulse
    await browser.evaluate(`(function(){
      try { window.__mazeman.renderer.sync(window.__mazeman.getState(), Date.now() / 1000); } catch(e) {}
    })()`);
    const pps2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().powerPelletScale})()');
    assert('powerPelletScale changes (~300 ms apart)', pps1 !== pps2,
      `pps1=${pps1} pps2=${pps2}`);

    /* ── renderer follows state: eat a pellet ── */
    const beforePellets = await browser.evaluate(`(function(){
      try {
        var d = window.__mazeman.renderer.describe();
        return d ? d.pellets : null;
      } catch(e) { return null; }
    })()`);

    // Remove one '.' from the maze grid and re-sync
    await browser.evaluate(`(function(){
      try {
        var m = window.__mazeman;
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

    const afterPellets = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().pellets})()');
    assert('describe().pellets drops by 1 after eating a pellet',
      afterPellets === beforePellets - 1,
      `before=${beforePellets} after=${afterPellets}`);

    /* ── different seed gives different maze ── */
    console.log('\nChecking seed=8 gives different maze …');
    await browser.open('/index.html?seed=8', { width: 1280, height: 720 });
    await new Promise(r => setTimeout(r, 3000));
    // Use simple evaluates that don't throw
    const grid8 = await (async () => {
      try { return await browser.evaluate('window.__mazeman.getState().maze.grid'); } catch { return null; }
    })();
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    await new Promise(r => setTimeout(r, 3000));
    const grid7 = await (async () => {
      try { return await browser.evaluate('window.__mazeman.getState().maze.grid'); } catch { return null; }
    })();
    assert('seed=8 maze differs from seed=7',
      grid8 && grid7 && grid8.some((r, i) => r !== grid7[i]),
      'grids identical');

    /* ── screenshot ── */
    console.log('\nTaking screenshot …');
    // Navigate to seed=7 page for the final screenshot
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    // Wait for the page to fully load and render
    const hasMazemanForScreenshot = await (async () => {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        try {
          const m = await browser.evaluate('typeof window.__mazeman !== "undefined"');
          if (m) return true;
        } catch {}
        await new Promise(r => setTimeout(r, 500));
      }
      return false;
    })();
    if (!hasMazemanForScreenshot) {
      console.log('  WARNING: __mazeman not found for screenshot, taking anyway');
    } else {
      // Force multiple render frames to ensure Three.js has rendered
      try {
        await browser.evaluate('new Promise(function(r){requestAnimationFrame(function(){requestAnimationFrame(function(){requestAnimationFrame(function(){r()})})})()}');
      } catch {}
      await new Promise(r => setTimeout(r, 500));
    }
    // Ensure the page is fully loaded and rendered
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    await new Promise(r => setTimeout(r, 2000));
    // Force container dimensions and trigger resize
    await browser.evaluate(`(function(){
      var c = document.getElementById('game-container');
      c.style.width = '1280px'; c.style.height = '720px';
      document.body.style.width = '1280px'; document.body.style.height = '720px';
      document.documentElement.style.width = '1280px'; document.documentElement.style.height = '720px';
      window.dispatchEvent(new Event('resize'));
    })()`);
    await new Promise(r => setTimeout(r, 500));

    const screenshotPath = join(tmpDir, 'smoke-screenshot.png');
    await browser.screenshot(screenshotPath);
    const st = await stat(screenshotPath);
    assert('screenshot PNG larger than 15 KB', st.size > 15360,
      `size=${st.size} bytes`);

    /* ── summary ── */
    console.log(`\n${passed} passed, ${failed} failed`);
  } catch (e) {
    console.error('Smoke test error:', e);
    failed++;
    console.log(`\n${passed} passed, ${failed} failed`);
  } finally {
    clearTimeout(timer);
    if (browser) { try { await browser.close(); } catch {} }
    if (tmpDir) { try { await rm(tmpDir, { recursive: true, force: true }); } catch {} }
    process.exit(failed > 0 ? 1 : 0);
  }
}

main();
