/**
 * Mazeman smoke-play test: validates the playable game features.
 *
 * Tests:
 *  - Page loads, no errors
 *  - describe() has 4 ghosts, 4 distinct colours, cameraMode 'chase'
 *  - Arrow-key input moves Pac-Man, score increases, describe().pacman changes
 *  - WASD input reverses direction
 *  - Chase camera moves smoothly (no large jumps)
 *  - setState frightened ghosts → blue colour, differ from normal
 *  - setState eaten ghost → bodyVisible false
 *  - setState gameover + lives 0 → game-over overlay visible
 *  - ?camera=overview → cameraMode 'overview', camera stays still
 *
 * Exit 0 only if all hold; prints PASS/FAIL per assertion.
 * Hard timeout: 90 seconds.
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

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** Wait for window.__mazeman to appear */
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

/** Wait for Pac-Man to move: sample state every 200 ms for up to `maxMs` */
async function waitForPacmanMove(browser, expectedDir, maxMs = 3000) {
  const deadline = Date.now() + maxMs;
  let prevState = null;
  let moved = false;
  let movedDir = null;

  while (Date.now() < deadline) {
    const s = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir };
    })()`);
    if (prevState) {
      const dx = s.x - prevState.x;
      const dy = s.y - prevState.y;
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        moved = true;
        movedDir = s.dir;
        break;
      }
    }
    prevState = s;
    await sleep(200);
  }
  return { moved, dir: movedDir };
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

    // Check 4 distinct colours
    if (desc1 && desc1.ghosts) {
      const colours = desc1.ghosts.map(g => g.color);
      const distinct = new Set(colours);
      assert('4 distinct ghost colours', distinct.size === 4,
        `colours: ${colours.join(', ')} → ${distinct.size} distinct`);

      // cameraMode should be 'chase'
      assert('cameraMode is chase', desc1.cameraMode === 'chase',
        `got ${desc1.cameraMode}`);
    }

    /* ═══════════════════════════════════════════
       3. Arrow key in an open direction from spawn
          Spawn at (13, 16). Neighbours: up(13,15)=walkable,
          left(12,16)=walkable, right(14,16)=walkable, down is wall.
          Let's try RIGHT first.
       ═══════════════════════════════════════════ */
    // Capture initial state
    const beforePac = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);

    // Dispatch a KeyboardEvent for ArrowRight using CDP
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
      var evt2 = new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt2);
    })()`);

    // Wait for Pac-Man to move
    const moveResult = await waitForPacmanMove(browser, 'right', 3000);
    assert('arrow-right moves Pac-Man', moveResult.moved,
      moveResult.moved ? `moved dir=${moveResult.dir}` : 'no movement detected');
    if (moveResult.moved) {
      assert('Pac-Man moved right (dir=right)', moveResult.dir === 'right',
        `got dir=${moveResult.dir}`);
    }

    // Check score increased
    const afterPac = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);
    assert('score increased after eating pellet', afterPac.score > beforePac.score,
      `before=${beforePac.score} after=${afterPac.score}`);

    // Check describe().pacman changed
    const desc2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (desc1.pacman && desc2.pacman) {
      const dx = Math.abs(desc2.pacman.x - desc1.pacman.x);
      const dz = Math.abs(desc2.pacman.z - desc1.pacman.z);
      assert('describe().pacman changed position', dx + dz > 0.01,
        `dx=${dx} dz=${dz}`);
    }

    /* ═══════════════════════════════════════════
       4. WASD key for opposite direction (left)
          Pac-Man should reverse
       ═══════════════════════════════════════════ */
    const beforePac2 = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);

    // Dispatch 'a' key (opposite of d/right)
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
      var evt2 = new KeyboardEvent('keyup', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt2);
    })()`);

    const moveResult2 = await waitForPacmanMove(browser, 'left', 3000);
    assert('WASD key (a) moves Pac-Man left', moveResult2.moved,
      moveResult2.moved ? `moved dir=${moveResult2.dir}` : 'no movement detected');
    if (moveResult2.moved) {
      assert('Pac-Man reversed to left', moveResult2.dir === 'left',
        `got dir=${moveResult2.dir}`);
    }

    /* ═══════════════════════════════════════════
       5. Chase camera moves smoothly
          Sample camera position on successive frames
       ═══════════════════════════════════════════ */
    // Capture current camera
    const cam1 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().camera})()');

    // Dispatch a few arrow-right key events and wait for frames
    for (let i = 0; i < 5; i++) {
      await browser.evaluate(`(function(){
        var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        document.dispatchEvent(evt);
        var evt2 = new KeyboardEvent('keyup', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
        document.dispatchEvent(evt2);
      })()`);
      await sleep(100);
    }
    await sleep(500);

    const cam2 = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().camera})()');
    if (cam1 && cam2) {
      const camDx = Math.abs(cam2.x - cam1.x);
      const camDy = Math.abs(cam2.y - cam1.y);
      const camDz = Math.abs(cam2.z - cam1.z);
      const camDelta = Math.sqrt(camDx*camDx + camDy*camDy + camDz*camDz);
      assert('chase camera position changed', camDelta > 0.1,
        `camera didn't move: delta=${camDelta}`);
      // No jump larger than ~2 tiles per sample (~0.5s)
      assert('camera moved smoothly (delta < 3 tiles)', camDelta < 3,
        `delta=${camDelta.toFixed(2)} tiles`);
    }

    /* ═══════════════════════════════════════════
       6. setState: all ghosts frightened with frightTimer 5
          Verify every ghost colour becomes blue
       ═══════════════════════════════════════════ */
    const normalColors = {};
    if (desc1 && desc1.ghosts) {
      for (const g of desc1.ghosts) {
        normalColors[g.id] = g.color;
      }
    }

    await browser.evaluate(`(function(){
      var m = window.__mazeman;
      var s = m.getState();
      for (var i = 0; i < s.ghosts.length; i++) {
        s.ghosts[i].mode = 'frightened';
      }
      s.frightTimer = 5;
      m.setState(s);
    })()`);

    await sleep(300);
    const descFright = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (descFright && descFright.ghosts) {
      let allBlue = true;
      let blueDiffers = true;
      for (const g of descFright.ghosts) {
        // Blue should be approximately #2121de
        const isBlue = g.color === '#2121de';
        if (!isBlue) allBlue = false;

        // Should differ from normal colour
        if (normalColors[g.id] && g.color === normalColors[g.id]) {
          blueDiffers = false;
        }
      }
      assert('all ghosts blue when frightened', allBlue,
        `colours: ${descFright.ghosts.map(g => g.color).join(', ')}`);
      assert('frightened colours differ from normal', blueDiffers,
        'at least one ghost kept its normal colour');
    }

    /* ═══════════════════════════════════════════
       7. setState: one ghost eaten → bodyVisible false
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var m = window.__mazeman;
      var s = m.getState();
      if (s.ghosts && s.ghosts.length > 0) {
        s.ghosts[0].mode = 'eaten';
        m.setState(s);
      }
    })()`);

    await sleep(300);
    const descEaten = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    if (descEaten && descEaten.ghosts) {
      const first = descEaten.ghosts[0];
      assert('eaten ghost bodyVisible is false',
        first && first.bodyVisible === false,
        `bodyVisible=${first ? first.bodyVisible : 'null'}`);
    }

    /* ═══════════════════════════════════════════
       8. setState: gameover + lives 0 → game-over overlay visible
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var m = window.__mazeman;
      var s = m.getState();
      s.lives = 0;
      s.status = 'gameover';
      m.setState(s);
    })()`);

    await sleep(300);
    const gameOverVisible = await browser.evaluate(`(function(){
      var el = document.getElementById('game-over');
      return el && el.classList.contains('visible');
    })()`);
    assert('game-over overlay visible on gameover', gameOverVisible,
      `visible=${gameOverVisible}`);

    /* ═══════════════════════════════════════════
       9. ?camera=overview → cameraMode overview, camera stays still
       ═══════════════════════════════════════════ */
    console.log('\nSwitching to overview camera …');
    await browser.open('/index.html?seed=7&camera=overview', { width: 1280, height: 720 });
    await waitForMazeman(browser, 15000);
    await sleep(1000); // wait for full init

    const descOverview = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    assert('cameraMode is overview', descOverview && descOverview.cameraMode === 'overview',
      `got ${descOverview ? descOverview.cameraMode : 'null'}`);

    // Capture initial camera in overview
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
      const delta = Math.sqrt(dOx*dOx + dOy*dOy + dOz*dOz);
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
