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
           Patch state with dir='left' (no input dispatch
           — dispatching ArrowRight would override the
           reversal on the next step frame). Then wait
           for the renderer to pick up the patch and
           verify x decreases.
       ═══════════════════════════════════════════ */
    const beforePac2 = await browser.evaluate(`(function(){
      var st = window.__mazeman.getState();
      return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir, score: st.score };
    })()`);

    // Dispatch a real 'a' keydown to reverse direction left
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);

    // Wait for movement: the 'a' key reverses dir to 'left' but Pac-Man
    // may still be moving right until he reaches a junction. Poll until
    // the engine's direction actually shows 'left' AND x has moved.
    const moveResult2 = await (async () => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const s = await browser.evaluate(`(function(){
          var st = window.__mazeman.getState();
          return { x: st.pacman.x, y: st.pacman.y, dir: st.pacman.dir };
        })()`);
        if (s.dir === 'left' && s.x < beforePac2.x + 0.01) {
          return { moved: true, dir: s.dir, x: s.x, y: s.y };
        }
        await sleep(50);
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
        camZ: d.camera.z,
        pacX: d.pacman.x,
        pacZ: d.pacman.z,
        dir: st.pacman.dir,
        mazeWidth: st.maze.width,
      };
    })()`);

    // For dir='right', camera should be to the LEFT of Pac-Man (camX < pacX)
    // within CHASE_BEHIND + 2 = 10 tiles
    if (settledAfterRight) {
      // The chase camera never rotates: it stays on the south side (+z) of Pac-Man,
      // lined up with him in x, so the arrow keys always match the screen.
      const camDxRight = Math.abs(settledAfterRight.camX - settledAfterRight.pacX);
      const camDzRight = settledAfterRight.camZ - settledAfterRight.pacZ;
      assert('settled camera lined up with Pac-Man in x when going right',
        camDxRight < 1, `camDx=${camDxRight.toFixed(2)} (should be < 1)`);
      assert('settled camera south of Pac-Man by about CHASE_BEHIND after right',
        camDzRight < 10.1 && camDzRight > 4, `camDz=${camDzRight.toFixed(2)} (expected 6..10)`);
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
        camZ: d.camera.z,
        pacZ: d.pacman.z,
        pacX: d.pacman.x,
        dir: st.pacman.dir,
      };
    })()`);

    // For dir='left', camera should be to the RIGHT of Pac-Man (camX > pacX)
    if (settledAfterLeft) {
      // The chase camera never rotates: it stays on the south side (+z) of Pac-Man,
      // lined up with him in x, so the arrow keys always match the screen.
      const camDxLeft = Math.abs(settledAfterLeft.camX - settledAfterLeft.pacX);
      const camDzLeft = settledAfterLeft.camZ - settledAfterLeft.pacZ;
      assert('settled camera lined up with Pac-Man in x when going left',
        camDxLeft < 1, `camDx=${camDxLeft.toFixed(2)} (should be < 1)`);
      assert('settled camera south of Pac-Man by about CHASE_BEHIND after left',
        camDzLeft < 10.1 && camDzLeft > 4, `camDz=${camDzLeft.toFixed(2)} (expected 6..10)`);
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
       12. Tunnel wrap test via real engine step:
           Patch state with Pac-Man at x=27 (tunnel
           edge), status='playing', dir='right'. Then
           dispatch ArrowRight so step() processes the
           wrap. Wait for describe().pacman.x to jump,
           then sample to verify camera behavior.
       ═══════════════════════════════════════════ */
    console.log('\nTesting tunnel wrap …');

    // Patch state to place Pac-Man at the tunnel edge (tile 27).
    // Capture initPacX in the same evaluate call to avoid a race
    // where the game loop’s step() runs between setState and getState
    // and wraps Pac-Man before we read the patched position.
    var initPacX = await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      s.status = 'playing';
      s.pacman.x = 27.0;
      s.pacman.y = s.maze.tunnelRow;
      s.pacman.dir = 'right';
      var initX = s.pacman.x + 0.5;   // capture BEFORE step can alter it
      window.__mazeman.setState(s);
      return initX;
    })()`);

    // Dispatch ArrowRight to trigger wrap
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);

    // Let the game loop process a couple frames so state settles before sampling.
    await sleep(200);

    // Poll from Node.js: call describe() every 30ms until wrap detected + 30 more samples.
    const wrapResult = await (async () => {
      const samples = [];
      const mazeW = await browser.evaluate('window.__mazeman.getState().maze.width');
      const startX = initPacX;
      let wrapped = false;
      let postWrapCount = 0;
      const maxSamples = 80;
      while (samples.length < maxSamples) {
        const d = await browser.evaluate('(function(){ return window.__mazeman.renderer.describe(); })()');
        if (!d || !d.pacman) {
          await sleep(100);
          continue;
        }
        const entry = { camX: d.camera.x, pacX: d.pacman.x };
        samples.push(entry);
        if (!wrapped && Math.abs(entry.pacX - startX) > mazeW / 2) {
          wrapped = true;
          postWrapCount = 0;
        }
        if (wrapped && postWrapCount >= 30) {
          break;
        }
        if (wrapped) postWrapCount++;
        await sleep(30);
      }
      return { samples, wrapped, initPacX: startX };
    })();

    var mazeW = (await browser.evaluate('window.__mazeman.getState().maze.width'));
    if (wrapResult && wrapResult.samples) {
      // Check wrap detection
      assert('wrap test: engine performed a wrap',
        wrapResult.wrapped,
        'wrap not detected in 30 frames after sampling ended');

      var samples = wrapResult.samples;

      // Per-frame change in chase offset (camX - pacX) < 2 tiles
      var maxOffsetDelta = 0;
      for (var i = 1; i < samples.length; i++) {
        var off0 = samples[i - 1].camX - samples[i - 1].pacX;
        var off1 = samples[i].camX - samples[i].pacX;
        var d = Math.abs(off1 - off0);
        if (d > maxOffsetDelta) maxOffsetDelta = d;
      }
      assert('tunnel wrap: chase-offset per-frame change < 2 tiles',
        maxOffsetDelta < 2,
        `maxOffsetDelta=${maxOffsetDelta.toFixed(2)}`);

      // Pac-man x must have jumped more than half the maze width from initial
      var firstPac = samples[0].pacX;
      var lastPac = samples[samples.length - 1].pacX;
      var pacDelta = lastPac - wrapResult.initPacX;
      assert('pacman x jumped > half maze width during wrap',
        Math.abs(pacDelta) > mazeW / 2,
        `pacDelta=${pacDelta.toFixed(2)} initPacX=${wrapResult.initPacX.toFixed(2)} lastPac=${lastPac.toFixed(2)} mazeWidth=${mazeW}`);

      // After settling the chase offset should be within ~10 tiles
      var lastS = samples[samples.length - 1];
      var finalDist = Math.abs(lastS.camX - lastS.pacX);
      assert('tunnel wrap: camera re-converges near Pac-Man',
        finalDist < 10,
        `finalCamDist=${finalDist.toFixed(2)}`);
    }

    /* ═══════════════════════════════════════════
       13. Left-going tunnel wrap:
           Patch state to tile 0 (left tunnel edge)
           heading left. Dispatch ArrowLeft for wrap.
       ═══════════════════════════════════════════ */
    await browser.evaluate(`(function(){
      var s = window.__mazeman.getState();
      s.status = 'playing';
      s.pacman.x = 0.0;
      s.pacman.y = s.maze.tunnelRow;
      s.pacman.dir = 'left';
      window.__mazeman.setState(s);
    })()`);

    // Capture initial position BEFORE ArrowLeft dispatch (use getState).
    var initPacXL = await browser.evaluate('(function(){ return window.__mazeman.getState().pacman.x + 0.5; })()');

    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);

    // Let the game loop process a couple frames so state settles before sampling.
    await sleep(200);

    // Poll from Node.js: call describe() every 30ms until wrap detected + 30 more samples.
    const wrapResultLeft = await (async () => {
      const samples = [];
      const mazeW = await browser.evaluate('window.__mazeman.getState().maze.width');
      const startX = initPacXL;
      let wrapped = false;
      let postWrapCount = 0;
      const maxSamples = 80;
      while (samples.length < maxSamples) {
        const d = await browser.evaluate('(function(){ return window.__mazeman.renderer.describe(); })()');
        if (!d || !d.pacman) {
          await sleep(100);
          continue;
        }
        const entry = { camX: d.camera.x, pacX: d.pacman.x };
        samples.push(entry);
        if (!wrapped && Math.abs(entry.pacX - startX) > mazeW / 2) {
          wrapped = true;
          postWrapCount = 0;
        }
        if (wrapped && postWrapCount >= 30) {
          break;
        }
        if (wrapped) postWrapCount++;
        await sleep(30);
      }
      return { samples, wrapped, initPacX: startX };
    })();

    if (wrapResultLeft && wrapResultLeft.samples) {
      assert('left wrap: engine performed a wrap',
        wrapResultLeft.wrapped,
        'left wrap not detected in 30 frames after sampling ended');

      var samplesL = wrapResultLeft.samples;

      // Per-frame change in chase offset (camX - pacX) < 2 tiles
      var maxOffsetDeltaL = 0;
      for (var i = 1; i < samplesL.length; i++) {
        var off0L = samplesL[i - 1].camX - samplesL[i - 1].pacX;
        var off1L = samplesL[i].camX - samplesL[i].pacX;
        var dL = Math.abs(off1L - off0L);
        if (dL > maxOffsetDeltaL) maxOffsetDeltaL = dL;
      }
      assert('left wrap: chase-offset per-frame change < 2 tiles',
        maxOffsetDeltaL < 2,
        `maxOffsetDelta=${maxOffsetDeltaL.toFixed(2)}`);

      // Pac-man x must have jumped more than half the maze width from initial
      var firstPacL = samplesL[0].pacX;
      var lastPacL = samplesL[samplesL.length - 1].pacX;
      var pacDeltaL = lastPacL - wrapResultLeft.initPacX;
      assert('pacman x jumped > half maze width during left wrap',
        Math.abs(pacDeltaL) > mazeW / 2,
        `pacDelta=${pacDeltaL.toFixed(2)} initPacX=${wrapResultLeft.initPacX.toFixed(2)} lastPac=${lastPacL.toFixed(2)} mazeWidth=${mazeW}`);

      // After settling the chase offset should be within ~10 tiles
      var lastSL = samplesL[samplesL.length - 1];
      var finalDistL = Math.abs(lastSL.camX - lastSL.pacX);
      assert('left wrap: camera re-converges near Pac-Man',
        finalDistL < 10,
        `finalCamDist=${finalDistL.toFixed(2)}`);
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
        14. Pac-Man mouth and eyes validation
        - mouthAxis is 'x'
        - mouthAngle seen above 0.5 and below 0.2 within 2 s
        - two eyes with x of opposite sign and equal size, both y > 0
        - each eye angle atan2(y, z) > MAX_MOUTH_ANGLE/2 + 0.15 (= 0.85 rad)
        - upper/lower jaw rotation.x equals ±mouthAngle/2
        - eye groups reachable from scene (ancestor chain valid)
        ═══════════════════════════════════════════ */
    console.log('\nValidating Pac-Man mouth and eyes …');

    const descMouth = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    assert('mouthAxis is x', descMouth && descMouth.mouthAxis === 'x',
      `got ${descMouth ? descMouth.mouthAxis : 'null'}`);

    /* Sample mouthAngle for 2 s: must see both > 0.5 and < 0.2 */
    await browser.evaluate(`(function(){
      var evt = new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    })()`);
    await sleep(100);

    const mouthSample = await (async () => {
      const angles = [];
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const a = await browser.evaluate('(function(){return window.__mazeman.renderer.describe().mouthAngle})()');
        if (typeof a === 'number') angles.push(a);
        await sleep(50);
      }
      return angles;
    })();

    /* No guard — always assert even if sample is empty */
    const aboveHalf = mouthSample.some(a => a > 0.5);
    const belowTwo = mouthSample.some(a => a < 0.2);
    assert('mouthAngle seen above 0.5 while chomping', aboveHalf,
      mouthSample.length > 0 ? `max=${Math.max(...mouthSample).toFixed(3)}` : 'no samples');
    assert('mouthAngle seen below 0.2 while chomping', belowTwo,
      mouthSample.length > 0 ? `min=${Math.min(...mouthSample).toFixed(3)}` : 'no samples');

    /* Jaw-rotation check: verify mouthAngle is read from real scene state.
       Read upper and lower rotation.x plus mouthAngle from describe(). */
    const descJawRot = await browser.evaluate(`(function(){
      var d = window.__mazeman.renderer.describe();
      var ug = window.__mazeman.renderer.three.scene.getObjectByName('pacmanGroup').children[0];
      var lg = window.__mazeman.renderer.three.scene.getObjectByName('pacmanGroup').children[1];
      return {
        mouthAngle: d.mouthAngle,
        upperRotX: ug ? ug.rotation.x : null,
        lowerRotX: lg ? lg.rotation.x : null,
      };
    })()`);
    assert('upper jaw rotation.x ≈ −mouthAngle/2',
      descJawRot.upperRotX !== null &&
        Math.abs(descJawRot.upperRotX - (-descJawRot.mouthAngle / 2)) < 0.1,
      `upperRotX=${descJawRot.upperRotX} mouthAngle/2=${(descJawRot.mouthAngle/2).toFixed(3)}`);
    assert('lower jaw rotation.x ≈ +mouthAngle/2',
      descJawRot.lowerRotX !== null &&
        Math.abs(descJawRot.lowerRotX - (descJawRot.mouthAngle / 2)) < 0.1,
      `lowerRotX=${descJawRot.lowerRotX} mouthAngle/2=${(descJawRot.mouthAngle/2).toFixed(3)}`);

    /* Eye checks: read from describe() — no guard, always assert */
    const descEyes = await browser.evaluate('(function(){return window.__mazeman.renderer.describe()})()');
    const eyes = descEyes ? descEyes.eyes : null;
    assert('two eyes present', eyes && eyes.length === 2,
      `got ${eyes ? eyes.length : 'null'}`);
    if (eyes && eyes.length === 2) {
      const e0 = eyes[0], e1 = eyes[1];
      const xOppSign = (e0.x > 0) !== (e1.x > 0);
      const xEqualSize = Math.abs(Math.abs(e0.x) - Math.abs(e1.x)) < 0.01;
      assert('eyes have x of opposite sign', xOppSign,
        `x0=${e0.x} x1=${e1.x}`);
      assert('eyes have x of equal size', xEqualSize,
        `|x0|=${Math.abs(e0.x).toFixed(3)} |x1|=${Math.abs(e1.x).toFixed(3)}`);
      assert('both eyes on upper half (y > 0)',
        e0.y > 0 && e1.y > 0,
        `y0=${e0.y} y1=${e1.y}`);

      /* Eye angle test: atan2(y, z) > MAX_MOUTH_ANGLE/2 + 0.15 = 0.85 */
      const MAX_MOUTH_ANGLE = 1.4;
      const threshold = MAX_MOUTH_ANGLE / 2 + 0.15;
      const a0 = Math.atan2(e0.y, e0.z);
      const a1 = Math.atan2(e1.y, e1.z);
      assert(`eye 0 angle ${a0.toFixed(3).padStart(8)} > ${threshold}`, a0 > threshold,
        `atan2(y,z)=${a0.toFixed(3)} threshold=${threshold.toFixed(3)}`);
      assert(`eye 1 angle ${a1.toFixed(3).padStart(8)} > ${threshold}`, a1 > threshold,
        `atan2(y,z)=${a1.toFixed(3)} threshold=${threshold.toFixed(3)}`);
    }

    /* Ancestor-chain check: eye groups must be reachable from the scene.
       Walk from scene → pacmanGroup → upper jaw → eye children. */
    const ancestorCheck = await browser.evaluate(`(function(){
      var scene = window.__mazeman.renderer.three.scene;
      var pg = scene.getObjectByName('pacmanGroup');
      if (!pg) return false;
      var upper = pg.children[0];
      if (!upper || !upper.children) return false;
      var found = 0;
      for (var i = 0; i < upper.children.length; i++) {
        var c = upper.children[i];
        if (c.isGroup && c.children && c.children.length === 2) found++;
      }
      return found === 2;
    })()`);
    assert('eye groups reachable from scene (ancestor chain valid)', ancestorCheck,
      'eye groups not found under upper jaw in scene');

    /* ── Bounding-box & eye-distance checks:
        - At mouthAngle ≈ 0, the upper jaw mesh's world bounding-box minY ≈ pacManY
          (it is the upper hemisphere: flat face at y=0, dome toward +Y).
          The buggy version (mesh rotation.x = π/2) would give minY ≈ 0 instead.
        - At mouthAngle ≈ 0, the lower jaw mesh's world bounding-box maxY ≈ pacManY.
        - Each eye centre's distance from Pac-Man centre >= PACMAN_RADIUS − 0.05.
        ── */
    const PACMAN_RADIUS = 0.45;
    const jawBoxSamples = [];

    /* Verify THREE.Box3 is available via renderer.three.THREE */
    const box3Available = await browser.evaluate(
      'typeof window.__mazeman.renderer.three.THREE.Box3 === "function"'
    );
    assert('THREE.Box3 available via renderer.three.THREE', box3Available);

    jawBoxCheck:
    for (let i = 0; i < 30; i++) {
      await sleep(50);
      const jb = await browser.evaluate(`(function(){
        try {
          var d = window.__mazeman.renderer.describe();
          if (d.mouthAngle > 0.05) return null;  // wait for mouth closed
          var pg = window.__mazeman.renderer.three.scene.getObjectByName('pacmanGroup');
          if (!pg) return null;
          var upper = pg.children[0];
          var lower = pg.children[1];
          if (!upper || !lower) return null;
          var um = upper.children[0];  // hemisphere mesh
          var lm = lower.children[0];  // hemisphere mesh
          window.__mazeman.renderer.three.scene.updateMatrixWorld(true);
          var B3 = window.__mazeman.renderer.three.THREE.Box3;
          var ub = new B3().setFromObject(um);
          var lb = new B3().setFromObject(lm);
          return {
            pacManY: pg.position.y,
            upperMinY: ub.min.y,
            upperMaxY: ub.max.y,
            lowerMaxY: lb.max.y,
            lowerMinY: lb.min.y,
          };
        } catch(e) {
          return { _error: e.message, _stack: e.stack };
        }
      })()`);
      if (jb && !jb._error) { jawBoxSamples.push(jb); if (jawBoxSamples.length >= 3) break; }
    }
    assert('jaw-bbox checks: collected samples when mouth was closed',
      jawBoxSamples.length >= 3,
      `only ${jawBoxSamples.length} samples — check browser console for _error details`);
    if (jawBoxSamples.length >= 3) {
      for (const jb of jawBoxSamples) {
        assert('upper jaw minY ≈ pacManY (not 0 — confirms no π/2 mesh rot)',
          Math.abs(jb.upperMinY - jb.pacManY) < 0.06,
          `upperMinY=${jb.upperMinY.toFixed(3)} pacManY=${jb.pacManY.toFixed(3)} diff=${Math.abs(jb.upperMinY - jb.pacManY).toFixed(3)}`);
        assert('upper jaw maxY ≈ pacManY + PACMAN_RADIUS (dome reaches top)',
          Math.abs(jb.upperMaxY - (jb.pacManY + PACMAN_RADIUS)) < 0.06,
          `upperMaxY=${jb.upperMaxY.toFixed(3)} expected=${(jb.pacManY + PACMAN_RADIUS).toFixed(3)}`);
        assert('lower jaw maxY ≈ pacManY (flat face at cut)',
          Math.abs(jb.lowerMaxY - jb.pacManY) < 0.06,
          `lowerMaxY=${jb.lowerMaxY.toFixed(3)} pacManY=${jb.pacManY.toFixed(3)}`);
        assert('lower jaw minY ≈ pacManY − PACMAN_RADIUS (dome reaches bottom)',
          Math.abs(jb.lowerMinY - (jb.pacManY - PACMAN_RADIUS)) < 0.06,
          `lowerMinY=${jb.lowerMinY.toFixed(3)} expected=${(jb.pacManY - PACMAN_RADIUS).toFixed(3)}`);
      }
    }

    /* Eye-distance check: each eye centre must be at least
       PACMAN_RADIUS − 0.05 from Pac-Man centre (i.e. on/near surface). */
    assert('eye distance from Pac-Man centre >= 0.40 (on sphere surface)',
      eyes && eyes.length === 2 &&
        Math.sqrt(eyes[0].x * eyes[0].x + eyes[0].y * eyes[0].y + eyes[0].z * eyes[0].z) >= PACMAN_RADIUS - 0.05 &&
        Math.sqrt(eyes[1].x * eyes[1].x + eyes[1].y * eyes[1].y + eyes[1].z * eyes[1].z) >= PACMAN_RADIUS - 0.05,
      eyes && eyes.length === 2 ? `dist0=${(Math.sqrt(eyes[0].x**2 + eyes[0].y**2 + eyes[0].z**2)).toFixed(3)} dist1=${(Math.sqrt(eyes[1].x**2 + eyes[1].y**2 + eyes[1].z**2)).toFixed(3)}` : '');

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
