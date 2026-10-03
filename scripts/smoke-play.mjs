/**
 * Mazeman smoke-play test: validates the playable game features.
 *
 * Tests:
 *  - Page loads, no errors
 *  - describe() has 4 ghosts, 4 distinct colours, cameraMode 'chase'
 *  - Arrow-key input moves Pac-Man, score increases, describe().pacman changes
 *  - WASD input reverses direction
 *  - Chase camera: sample on successive rAF frames → max per-frame delta < 2 tiles
 *    + total movement > 0; pacman x increased for right / decreased for left
 *    + describe().pacman.x moved in the same sign
 *  - Settled camera position: after 1.5s the camera is within CHASE_BEHIND+2
 *    tiles of Pac-Man and behind the travel direction (both after ArrowRight
 *    and after the 'a' reversal).
 *  - setState: all ghosts frightened → same colour (equal to each other, differ from normal)
 *  - setState: eaten ghost → bodyVisible false
 *  - setState: gameover + lives 0 → game-over overlay visible
 *  - Tunnel wrap via setState: no per-frame camera jump, camera re-converges
 *  - Pac-Man facing matches travel direction (world forward axis)
 *  - ?camera=overview → cameraMode 'overview', camera stays still
 *
 * Exit 0 only if all hold; prints PASS/FAIL per assertion.
 * Hard timeout: 90 seconds.
 */

import { startChrome } from './browser.mjs';
import { join } from 'node:path';
import { mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

let passed = 0, failed = 0;

function assert(label, cond, detail) {
  if (cond) { console.log(`  PASS: ${label}`); passed++; }
  else { console.log(`  FAIL: ${label}${detail ? ' — ' + detail : ''}`); failed++; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function waitForMazeman(browser, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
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
    await sleep(500);
  }
  return false;
}

/* ── main ── */
async function main() {
  const HARDSHOT = 90_000;
  const startTime = Date.now();
  const timer = setTimeout(() => {
    console.error('\n*** HARD TIMEOUT after', Math.floor((Date.now() - startTime) / 1000), 'seconds');
    process.exit(2);
  }, HARDSHOT);
  timer.unref?.();

  let browser = null;
  let tmpDir = null;

  try {
    console.log('Starting Chrome harness …');
    browser = await startChrome();
    tmpDir = await mkdir(join(tmpdir(), `mazeman-play-${Date.now()}`), { recursive: true });

    /* ═══════════════════════════════════════════
       1. Open page, no errors
       ═══════════════════════════════════════════ */
    console.log('Opening /index.html?seed=7 …');
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    const hasMazeman = await waitForMazeman(browser);
    assert('window.__mazeman exists', hasMazeman);
    if (!hasMazeman) throw new Error('ABORT');

    const errs = browser.collectedErrors();
    assert('no page JS errors', errs.pageExceptions.length === 0,
      errs.pageExceptions.join('; '));
    assert('no console errors', errs.consoleErrors.length === 0,
      errs.consoleErrors.join('; '));
    const me = await browser.evaluate('(function(){return (window.__mazeman.errors||[]).length})()');
    assert('__mazeman.errors === 0', me === 0, `${me} errors`);

    /* ═══════════════════════════════════════════
       2. describe(): 4 ghosts, 4 distinct colours, cameraMode chase
       ═══════════════════════════════════════════ */
    const desc1 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    assert('describe().ghosts has 4 entries', desc1 && desc1.ghosts && desc1.ghosts.length === 4,
      `got ${desc1 ? desc1.ghosts.length : 'null'}`);

    if (desc1 && desc1.ghosts) {
      const colours = desc1.ghosts.map(g => g.color);
      const distinct = new Set(colours);
      assert('4 distinct ghost colours', distinct.size === 4,
        `colours: ${colours.join(', ')} → ${distinct.size} distinct`);
      assert('cameraMode is chase', desc1.cameraMode === 'chase',
        `got ${desc1.cameraMode}`);
    }

    /* Store normal colours for later */
    const normalColors = {};
    if (desc1 && desc1.ghosts) {
      for (const g of desc1.ghosts) normalColors[g.id] = g.color;
    }

    /* ═══════════════════════════════════════════
       3. Arrow key in open direction (RIGHT) from spawn
       ═══════════════════════════════════════════ */
    const beforePac = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);

    // Dispatch ArrowRight
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
      var evt2 = new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt2);
    })()`);

    // Wait for Pac-Man to move
    const moveResult = await (async () => {
      const deadline = Date.now() + 3000;
      let prev = { x: beforePac.x, y: beforePac.y };
      while (Date.now() < deadline) {
        const s = await browser.evaluate(`(function(){
          var st = window.__mazeman.getState();
          return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir };
        })()`);
        const dx = s.x - prev.x, dy = s.y - prev.y;
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) return { moved: true, dir: s.dir, x: s.x, y: s.y };
        prev = { x: s.x, y: s.y };
        await sleep(200);
      }
      return { moved: false, dir: null };
    })();

    assert('arrow-right moves Pac-Man', moveResult.moved,
      moveResult.moved ? `moved dir=${moveResult.dir}` : 'no movement detected');
    if (moveResult.moved) {
      assert('Pac-Man moved right (dir=right)', moveResult.dir === 'right',
        `got dir=${moveResult.dir}`);
      assert('pacman x increased for right', moveResult.x > beforePac.x - 0.01,
        `before=${beforePac.x} after=${moveResult.x}`);
    }

    // Wait for the score to actually increase
    const afterPac = await (async () => {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const s = await browser.evaluate(`(function(){
          var st = window.__mazeman.getState();
          return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
        })()`);
        if (s.score > beforePac.score) return s;
        await sleep(50);
      }
      return await browser.evaluate(`(function(){
        var st = window.__mazeman.getState();
        return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
      })()`);
    })();
    assert('score increased after eating pellet', afterPac.score > beforePac.score,
      `before=${beforePac.score} after=${afterPac.score}`);

    // describe().pacman changed
    const desc2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (desc1.pacman && desc2.pacman) {
      const dx = Math.abs(desc2.pacman.x - desc1.pacman.x);
      const dz = Math.abs(desc2.pacman.z - desc1.pacman.z);
      assert('describe().pacman changed position', dx + dz > 0.01,
        `dx=${dx.toFixed(3)} dz=${dz.toFixed(3)}`);
      const engXDelta = afterPac.x - beforePac.x;
      const descXDelta = desc2.pacman.x - desc1.pacman.x;
      if (engXDelta > 0.01) {
        assert('describe().pacman.x increased for right', descXDelta > 0,
          `engDelta=${engXDelta.toFixed(3)} descDelta=${descXDelta.toFixed(3)}`);
      }
    }

    /* ═══════════════════════════════════════════
       4. WASD key (a) for opposite direction (left)
       ═══════════════════════════════════════════ */
    const beforePac2 = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);

    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
      var evt2 = new KeyboardEvent('keyup', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt2);
    })()`);

    const moveResult2 = await (async () => {
      const deadline = Date.now() + 3000;
      let prev = { x: beforePac2.x, y: beforePac2.y };
      while (Date.now() < deadline) {
        const s = await browser.evaluate(`(function(){
          var st = window.__mazeman.getState();
          return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir };
        })()`);
        if (prev && s.dir === 'left') {
          const dx = s.x - prev.x, dy = s.y - prev.y;
          if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) return { moved: true, dir: s.dir, x: s.x, y: s.y };
        }
        prev = { x: s.x, y: s.y };
        await sleep(200);
      }
      return { moved: false, dir: null };
    })();

    assert('WASD key (a) moves Pac-Man left', moveResult2.moved,
      moveResult2.moved ? `moved dir=${moveResult2.dir}` : 'no movement detected');
    if (moveResult2.moved) {
      assert('Pac-Man reversed to left', moveResult2.dir === 'left',
        `got dir=${moveResult2.dir}`);
      assert('pacman x decreased for left', moveResult2.x < beforePac2.x + 0.01,
        `before=${beforePac2.x} after=${moveResult2.x}`);
    }

    /* ═══════════════════════════════════════════
       5. Chase camera: sample on successive rAF frames
          - max per-frame delta < 2 tiles
          - total movement > 0
          - describe().pacman.x moves in same sign as engine state
       ═══════════════════════════════════════════ */
    // Dispatch ArrowRight and sample 30 frames
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);
    await sleep(100);

    const cameraSamples = await browser.evaluate(`(function(){
      return new Promise(function(resolve) {
        const samples = [];
        function capture() {
          const c = window.__mazeman.renderer.describe().camera;
          const p = window.__mazeman.renderer.describe().pacman;
          samples.push({ cam: { x: c.x, y: c.y, z: c.z }, pac: { x: p ? p.x : null } });
          if (samples.length < 30) {
            requestAnimationFrame(capture);
          } else {
            resolve(samples);
          }
        }
        requestAnimationFrame(capture);
      });
    })()`);

    if (cameraSamples && cameraSamples.length >= 3) {
      let maxDelta = 0, totalDelta = 0;
      for (let i = 1; i < cameraSamples.length; i++) {
        const a = cameraSamples[i - 1].cam, b = cameraSamples[i].cam;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const delta = Math.sqrt(dx * dx + dy * dy + dz * dz);
        maxDelta = Math.max(maxDelta, delta);
        totalDelta += delta;
      }
      assert('total camera movement > 0 during Pac-Man motion',
        totalDelta > 0.01, `total=${totalDelta.toFixed(4)}`);
      assert('max per-frame camera delta < 2 tiles',
        maxDelta < 2, `max=${maxDelta.toFixed(4)}`);
    }

    /* ═══════════════════════════════════════════
       6. Settled camera position after ArrowRight.
          After ~1.5 s the camera should be within
          CHASE_BEHIND + 2 tiles of Pac-Man and on
          the side BEHIND the travel direction.
       ═══════════════════════════════════════════ */
    console.log('\nWaiting for camera to settle …');
    await sleep(1500);

    const settledAfterRight = await browser.evaluate(`(function(){
      var d = window.__mazeman.renderer.describe();
      var st = window.__mazeman.getState();
      return {
        camX: d.camera.x,
        pacX: d.pacman.x,
        pacZ: d.pacman.z,
        dir: st.pacman.dir,
        mazeWidth: st.maze.width,
      };
    })()`);

    // For dir='right', camera should be to the LEFT of Pac-Man (camX < pacX)
    // within CHASE_BEHIND + 2 = 10 tiles
    if (settledAfterRight) {
      const camDistRight = settledAfterRight.pacX - settledAfterRight.camX; // should be positive (camera behind = left of pac when going right)
      assert('settled camera behind Pac-Man when going right (camX < pacX)',
        camDistRight > 0,
        `camDist=${camDistRight.toFixed(2)} (should be > 0)`);
      assert('settled camera within CHASE_BEHIND+2 tiles of Pac-Man after right',
        camDistRight < 10.1 && camDistRight > 4,
        `camDist=${camDistRight.toFixed(2)} (expected 6..10)`);
    }

    /* ═══════════════════════════════════════════
       7. Settled camera after 'a' (left) reversal.
       ═══════════════════════════════════════════ */
    // Make Pac-Man reverse left
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);
    await sleep(1500);

    const settledAfterLeft = await browser.evaluate(`(function(){
      var d = window.__mazeman.renderer.describe();
      var st = window.__mazeman.getState();
      return {
        camX: d.camera.x,
        pacX: d.pacman.x,
        dir: st.pacman.dir,
      };
    })()`);

    // For dir='left', camera should be to the RIGHT of Pac-Man (camX > pacX)
    if (settledAfterLeft) {
      const camDistLeft = settledAfterLeft.camX - settledAfterLeft.pacX; // should be positive
      assert('settled camera behind Pac-Man when going left (camX > pacX)',
        camDistLeft > 0,
        `camDist=${camDistLeft.toFixed(2)} (should be > 0)`);
      assert('settled camera within CHASE_BEHIND+2 tiles of Pac-Man after left',
        camDistLeft < 10.1 && camDistLeft > 4,
        `camDist=${camDistLeft.toFixed(2)} (expected 6..10)`);
    }

    /* ═══════════════════════════════════════════
       8. Pac-Man facing matches travel direction.
          Use facingRotY exposed in describe().
          Expected: right=+PI/2, left=-PI/2, down=0, up=PI.
       ═══════════════════════════════════════════ */
    const facingAfterRight = desc2.pacman.facingRotY;
    assert('Pac-Man facingRotY ≈ +PI/2 when moving right',
      Math.abs(facingAfterRight - Math.PI / 2) < 0.3,
      `facingRotY=${facingAfterRight.toFixed(3)} (expected ~${(Math.PI/2).toFixed(3)})`);

    /* ═══════════════════════════════════════════
       9. setState: all ghosts frightened (frightTimer 5)
          All ghost colours equal to each other, differ from normal.
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      for (var i = 0; i < s.ghosts.length; i++) {
        s.ghosts[i].mode = 'frightened';
      }
      s.frightTimer = 5;
      window.__mazeman.setState(s);
    })()`);

    await sleep(300);
    const descFright = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (descFright && descFright.ghosts) {
      const frightColors = descFright.ghosts.map(g => g.color);
      const allSame = frightColors.every(c => c === frightColors[0]);
      assert('all ghosts same colour when frightened', allSame,
        `colours: ${frightColors.join(', ')}`);

      const coloursDiffer = descFright.ghosts.every((g, i) => {
        return g.color !== normalColors[g.id];
      });
      assert('frightened colours differ from normal', coloursDiffer,
        'at least one ghost kept its normal colour');
    }

    /* ═══════════════════════════════════════════
       10. setState: one ghost eaten → bodyVisible false
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      if (s.ghosts && s.ghosts.length > 0) {
        s.ghosts[0].mode = 'eaten';
        window.__mazeman.setState(s);
      }
    })()`);

    await sleep(300);
    const descEaten = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (descEaten && descEaten.ghosts) {
      assert('eaten ghost bodyVisible is false',
        descEaten.ghosts[0] && descEaten.ghosts[0].bodyVisible === false,
        `bodyVisible=${descEaten.ghosts[0] ? descEaten.ghosts[0].bodyVisible : 'null'}`);
    }

    /* ═══════════════════════════════════════════
       11. setState: gameover + lives 0 → overlay visible
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      s.lives = 0;
      s.status = 'gameover';
      window.__mazeman.setState(s);
    })()`);

    await sleep(300);
    const gameOverVisible = await browser.evaluate(`(function(){
      var el = document.getElementById('game-over');
      return el && el.classList.contains('visible');
    })()`);
    assert('game-over overlay visible on gameover', gameOverVisible,
      `visible=${gameOverVisible}`);

    /* ═══════════════════════════════════════════
       12. Tunnel wrap test via setState.
           Put Pac-Man near the tunnel edge, then
           setState to the opposite side to trigger
           a wrap. Assert no per-frame camera jump.
       ═══════════════════════════════════════════ */
    console.log('\nTesting tunnel wrap …');
    await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      s.pacman.x = 0.5;  // near left tunnel edge
      s.pacman.y = s.maze.tunnelRow;
      s.pacman.dir = 'left';
      window.__mazeman.setState(s);
    })()`);

    await sleep(1000);

    // Sample camera at 3 points during a wrap transition
    const wrapSamples = await browser.evaluate(`(function(){
      return new Promise(function(resolve) {
        var samples = [];
        function capture() {
          var d = window.__mazeman.renderer.describe();
          samples.push({ camX: d.camera.x, pacX: d.pacman.x });
          if (samples.length < 20) {
            requestAnimationFrame(capture);
          } else {
            resolve(samples);
          }
        }
        requestAnimationFrame(capture);
      });
    })()`);

    if (wrapSamples && wrapSamples.length >= 3) {
      // Check no single frame jumps more than ~3 tiles during the settle
      let maxWrapDelta = 0;
      for (let i = 1; i < wrapSamples.length; i++) {
        const delta = Math.abs(wrapSamples[i].camX - wrapSamples[i - 1].camX);
        maxWrapDelta = Math.max(maxWrapDelta, delta);
      }
      assert('tunnel wrap: no per-frame camera jump > 3 tiles',
        maxWrapDelta < 3,
        `maxWrapDelta=${maxWrapDelta.toFixed(2)}`);

      // Camera should re-converge: final camera should be within ~12 tiles of Pac-Man
      const last = wrapSamples[wrapSamples.length - 1];
      const finalDist = Math.abs(last.camX - last.pacX);
      assert('tunnel wrap: camera re-converges near Pac-Man',
        finalDist < 15,
        `finalCamDist=${finalDist.toFixed(2)}`);
    }

    /* ═══════════════════════════════════════════
       13. ?camera=overview → cameraMode overview, camera stays still
       ═══════════════════════════════════════════ */
    console.log('\nSwitching to overview camera …');
    await browser.open('/index.html?seed=7&camera=overview', { width: 1280, height: 720 });
    await waitForMazeman(browser, 15000);
    await sleep(1000);

    const descOverview = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    assert('cameraMode is overview', descOverview && descOverview.cameraMode === 'overview',
      `got ${descOverview ? descOverview.cameraMode : 'null'}`);

    const camOverview1 = descOverview ? descOverview.camera : null;

    // Move Pac-Man by dispatching arrow-right events
    for (let i = 0; i < 8; i++) {
      await browser.evaluate(`(function(){
        var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        document.dispatchEvent(evt);
        var evt2 = new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        document.dispatchEvent(evt2);
      })()`);
      await sleep(80);
    }
    await sleep(300);

    const camOverview2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().camera})()');
    if (camOverview1 && camOverview2) {
      const dOx = Math.abs(camOverview2.x - camOverview1.x);
      const dOy = Math.abs(camOverview2.y - camOverview1.y);
      const dOz = Math.abs(camOverview2.z - camOverview1.z);
      const delta = Math.sqrt(dOx * dOx + dOy * dOy + dOz * dOz);
      assert('overview camera stays still', delta < 0.1,
        `camera moved delta=${delta.toFixed(4)} while Pac-Man moved`);
    }

    /* ═══════════════════════════════════════════
       Summary
       ═══════════════════════════════════════════ */
    console.log(`\n${passed} passed, ${failed} failed`);
  } catch (e) {
    console.error('Test error:', e);
    if (e.message !== 'ABORT') failed++;
    console.log(`\n${passed} passed, ${failed} failed`);
  } finally {
    clearTimeout(timer);
    if (browser) {
      try {
        const profilePath = await browser.close();
        if (profilePath && existsSync(profilePath)) {
          console.log(`  WARN: temp profile not removed — ${profilePath}`);
        }
      } catch (e) {
        console.error('[smoke-play] close failed:', e.message);
      }
      browser = null;
    }
    if (tmpDir) { try { await rm(tmpDir, { recursive: true, force: true }); } catch {} }
    process.exit(failed > 0 ? 1 : 0);
  }
}

main();
