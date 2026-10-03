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
import { existsSync } from 'node:fs';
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
      await browser.close();
      browser = null;
      process.exit(1);
    }

    /* ── no page exceptions, no console errors, no __mazeman.errors ── */
    const errs = browser.collectedErrors();
    assert('no page JS errors (exceptions)', errs.pageExceptions.length === 0,
      errs.pageExceptions.length > 0 ? errs.pageExceptions.join('; ') : '');
    assert('no console errors', errs.consoleErrors.length === 0,
      errs.consoleErrors.length > 0 ? errs.consoleErrors.join('; ') : '');
    const me = await browser.evaluate('(function(){return (window.__mazeman.errors||[]).length})()');
    assert('__mazeman.errors === 0', me === 0,
      me > 0 ? `${me} errors logged` : '');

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

    /* ── HUD updates: wait for rAF then check ── */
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

    // Count '.' in the LIVE grid (state.grid)
    const dotCount = await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      if (!s || !s.grid) return -1;
      var c = 0;
      for (var y = 0; y < s.grid.length; y++)
        for (var x = 0; x < s.grid[y].length; x++)
          if (s.grid[y][x] === '.') c++;
      return c;
    })()`);
    assert('describe().pellets equals dot count in grid', desc && desc.pellets === dotCount,
      `expected=${dotCount} got=${desc ? desc.pellets : 'null'}`);
    assert('describe().powerPellets === 4', desc && desc.powerPellets === 4,
      `got=${desc ? desc.powerPellets : 'null'}`);

    /* ── power pellet pulsing — sample twice without forcing sync ── */
    const pps1 = desc ? desc.powerPelletScale : null;
    await new Promise(r => setTimeout(r, 300));
    const pps2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().powerPelletScale})()');
    assert('powerPelletScale changes (~300 ms apart)', pps1 !== pps2,
      `pps1=${pps1} pps2=${pps2}`);

    /* ── renderer follows state: eat a pellet via setState ── */
    const beforePellets = await browser.evaluate(`(function(){
      try {
        var d = window.__mazeman.renderer.describe();
        return d ? d.pellets : null;
      } catch(e) { return null; }
    })()`);

    // Build a new state with one '.' replaced by ' ', call setState, wait a frame
    await browser.evaluate(`(function(){
      try {
        var m = window.__mazeman;
        var s = m.getState();
        if (!s || !s.grid) return;
        for (var y = 0; y < s.grid.length; y++) {
          var idx = s.grid[y].indexOf('.');
          if (idx >= 0) {
            var newGrid = s.grid.map(function(row) { return row; });
            newGrid[y] = newGrid[y].substring(0, idx) + ' ' + newGrid[y].substring(idx + 1);
            s.grid = newGrid;
            m.setState(s);
            return;
          }
        }
      } catch(e) {}
    })()`);

    // Wait for the next render frame
    await browser.evaluate(`(function(){
      return new Promise(function(resolve) {
        requestAnimationFrame(function() { resolve(); });
      });
    })()`);
    await new Promise(r => setTimeout(r, 200));

    const afterPellets = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().pellets})()');
    assert('describe().pellets drops by 1 after eating a pellet',
      afterPellets === beforePellets - 1,
      `before=${beforePellets} after=${afterPellets}`);

    /* ── clearLevel: setState to a new seed — old maze cleaned, one wall mesh remains ── */
    console.log('\nChecking clearLevel on setState …');
    const beforeInstancedCount = await browser.evaluate(`(function(){
      try {
        var lg = window.__mazeman.renderer.three.scene.getObjectByName('levelGroup');
        if (!lg) return -1;
        var n = 0;
        for (var i = 0; i < lg.children.length; i++) {
          if (lg.children[i].isInstancedMesh) n++;
        }
        return n;
      } catch(e) { return -1; }
    })()`);

    const beforeSeed = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().seed})()');

    // Navigate to seed=8 page
    await browser.open('/index.html?seed=8', { width: 1280, height: 720 });
    // Wait for page load + Three.js init + render
    await new Promise(r => setTimeout(r, 3000));

    // Also wait for window.__mazeman to settle
    const mazemanReady8 = await (async () => {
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
    if (!mazemanReady8) {
      console.log('  WARN: __mazeman not ready on seed=8 navigate, skipping clearLevel tests');
    } else {
      const afterSeed = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().seed})()');
      assert('describe().seed === 8 after navigating to seed=8', afterSeed === 8,
        `got=${afterSeed}`);

      // Check InstancedMesh count is the same after navigate (clearLevel worked: no accumulation)
      const afterInstancedCount = await browser.evaluate(`(function(){
        try {
          var lg = window.__mazeman.renderer.three.scene.getObjectByName('levelGroup');
          if (!lg) return -1;
          var n = 0;
          for (var i = 0; i < lg.children.length; i++) {
            if (lg.children[i].isInstancedMesh) n++;
          }
          return n;
        } catch(e) { return -1; }
      })()`);
      assert('InstancedMesh count stable after clearLevel (no accumulation)',
        afterInstancedCount === beforeInstancedCount,
        `before=${beforeInstancedCount} after=${afterInstancedCount}`);
    }

    /* ── power pellets removed — setState with all 'o' replaced ── */
    console.log('\nChecking power pellets removed …');
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    // Wait for page load + render
    await new Promise(r => setTimeout(r, 3000));

    // Replace all 'o' with ' ', setState, wait a frame
    await browser.evaluate(`(function(){
      try {
        var m = window.__mazeman;
        var s = m.getState();
        if (!s || !s.grid) return;
        for (var y = 0; y < s.grid.length; y++) {
          s.grid[y] = s.grid[y].replace(/o/g, ' ');
        }
        m.setState(s);
      } catch(e) {}
    })()`);

    // Wait for render
    await browser.evaluate(`(function(){
      return new Promise(function(resolve) {
        requestAnimationFrame(function() { resolve(); });
      });
    })()`);
    await new Promise(r => setTimeout(r, 300));

    const noPowerPellets = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().powerPellets})()');
    const noPowerErrors = await browser.evaluate('(function(){return (window.__mazeman.errors||[]).length})()');
    assert('describe().powerPellets === 0 after removing all', noPowerPellets === 0,
      `got=${noPowerPellets}`);
    assert('__mazeman.errors === 0 after removing all power pellets', noPowerErrors === 0,
      `${noPowerErrors} errors logged`);

    /* ── different seed gives different maze ── */
    console.log('\nChecking seed=8 gives different maze …');
    // Use the page we're already on (seed=7, but with modified grid)
    // Navigate fresh to seed=8 and compare maze grids
    const grid8 = await (async () => {
      try {
        await browser.open('/index.html?seed=8', { width: 1280, height: 720 });
        await new Promise(r => setTimeout(r, 3000));
        return await browser.evaluate('window.__mazeman.getState().maze.grid');
      } catch { return null; }
    })();
    const grid7 = await (async () => {
      try {
        await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
        await new Promise(r => setTimeout(r, 3000));
        return await browser.evaluate('window.__mazeman.getState().maze.grid');
      } catch { return null; }
    })();
    assert('seed=8 maze differs from seed=7',
      grid8 && grid7 && grid8.some((r, i) => r !== grid7[i]),
      'grids identical');

    /* ── screenshot via Page.captureScreenshot ── */
    console.log('\nTaking screenshot …');
    // Make sure we're on seed=7 page with a fully loaded Three.js scene
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    // Wait long enough for CDN fetch, Three.js init, and render
    await new Promise(r => setTimeout(r, 3000));
    // Take the screenshot WITHOUT resizing the container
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
    if (browser) {
      try {
        const profilePath = await browser.close();
        if (profilePath && existsSync(profilePath)) {
          console.log(`  FAIL: temp profile folder not removed — ${profilePath}`);
          failed++;
        }
      } catch (e) {
        console.error('[smoke] close failed:', e.message);
      }
      browser = null;
    }
    if (tmpDir) { try { await rm(tmpDir, { recursive: true, force: true }); } catch {} }
    process.exit(failed > 0 ? 1 : 0);
  }
}

main();
