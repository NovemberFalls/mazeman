// Exact-movement invariants under pseudo-random play, plus a regression test
// for every defect named in the six senior-review rounds.
import { test } from 'node:test';
import { ok, strictEqual, notStrictEqual, doesNotThrow } from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createGame, step, speedForLevel } from '../src/engine.mjs';
import { WIDTH, HEIGHT, isWalkable } from '../src/rules.mjs';

const DIRS = ['left', 'right', 'up', 'down', null];
const DTS = [0.016, 0.05, 0.1, 0.25];
const D = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

const wrapX = (x) => ((x % WIDTH) + WIDTH) % WIDTH;

function walkableAt(maze, x, y) {
  if (y < 0 || y >= HEIGHT) return false;
  if (y === maze.tunnelRow) x = wrapX(x);
  if (x < 0 || x >= WIDTH) return false;
  return isWalkable(maze.grid[y][x]);
}

/** Every-frame invariant for one actor at float (x, y). Returns error string or null. */
function checkActor(maze, a) {
  const { x, y } = a;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return `non-finite ${x},${y}`;
  if (x < -0.5 || x >= WIDTH - 0.5 || y < 0 || y > HEIGHT - 1) return `outside grid ${x},${y}`;
  const xi = Number.isInteger(x), yi = Number.isInteger(y);
  if (!xi && !yi) return `off both axes ${x},${y}`;
  if (xi && yi) return walkableAt(maze, x, y) ? null : `centre in wall ${x},${y}`;
  // Exactly between two adjacent walkable tiles
  const lo = xi ? [x, Math.floor(y)] : [Math.floor(x), y];
  const hi = xi ? [x, Math.floor(y) + 1] : [Math.floor(x) + 1, y];
  if (!walkableAt(maze, lo[0], lo[1]) || !walkableAt(maze, hi[0], hi[1])) return `between non-walkable ${x},${y}`;
  return null;
}

/** Run one seed; returns stats. Throws an assertion on the first bad frame. */
function runSeed(seed, steps, inputFor) {
  let s = createGame(seed, { ghosts: false });
  let r = seed * 7919;
  const stats = { wraps: 0, turns: 0, buffered: 0 };
  for (let i = 0; i < steps; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    const dir = inputFor(i, r);
    const dt = DTS[(r >> 8) % 4];
    const prev = s;
    let next;
    doesNotThrow(() => { next = step(prev, { dir }, dt); }, `seed ${seed} step ${i}`);
    s = next;
    const where = `seed ${seed} step ${i}`;
    const p = s.pacman;
    const err = checkActor(s.maze, p);
    strictEqual(err, null, `${where}: pacman ${err}`);
    for (const g of s.ghosts) {
      const ge = checkActor(s.maze, g);
      strictEqual(ge, null, `${where}: ghost ${ge}`);
    }
    if (s.level !== prev.level) continue;
    // Continuity + exact tunnel wrap
    const jump = Math.abs(p.x - prev.pacman.x);
    const maxMove = speedForLevel(s.level) * dt + 1e-5; // + quantisation to 1/2^20 tile
    if (jump > WIDTH / 2) {
      stats.wraps++;
      ok(p.y === s.maze.tunnelRow || prev.pacman.y === s.maze.tunnelRow, `${where}: wrap off tunnel row`);
      const wrapped = WIDTH - jump + Math.abs(p.y - prev.pacman.y);
      ok(wrapped <= maxMove, `${where}: wrap moved ${wrapped}`);
    } else {
      ok(jump + Math.abs(p.y - prev.pacman.y) <= maxMove * 2, `${where}: teleport`);
    }
    if (p.dir !== prev.pacman.dir && p.dir !== null && prev.pacman.dir !== null) stats.turns++;
    // nextDir buffering consumed at the next legal centre
    if (Number.isInteger(p.x) && Number.isInteger(p.y) && p.nextDir) {
      const [dx, dy] = D[p.nextDir];
      ok(!walkableAt(s.maze, p.x + dx, p.y + dy), `${where}: nextDir ${p.nextDir} open at centre but not taken`);
      stats.buffered++;
    }
    notStrictEqual(p.nextDir, p.dir === null ? undefined : p.dir, `${where}: nextDir equals dir`);
  }
  return stats;
}

test('random play: seeds 1..50 x 3000 steps keep every invariant every frame', () => {
  const total = { wraps: 0, turns: 0, buffered: 0 };
  for (let seed = 1; seed <= 50; seed++) {
    const st = runSeed(seed, 3000, (i, r) => (r % 3 === 0 ? DIRS[(r >> 4) % 5] : null));
    total.wraps += st.wraps; total.turns += st.turns; total.buffered += st.buffered;
  }
  ok(total.turns > 1000, 'turns exercised');
  ok(total.wraps > 0, 'tunnel wraps exercised');
  console.log(`random-run summary: 50 seeds x 3000 steps, 0 bad frames, turns=${total.turns}, tunnel wraps=${total.wraps}, held-buffered centres=${total.buffered}`);
});

/* ---------------- Regression tests, one per reviewer finding ---------------- */

function corridor(row = 10) {
  const grid = Array.from({ length: HEIGHT }, () => '#'.repeat(WIDTH));
  grid[row] = ' '.repeat(WIDTH);
  return grid;
}
function custom(grid, spawn, tunnelRow, pac) {
  const g = createGame(1, { ghosts: false });
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn, tunnelRow };
  let pellets = 0;
  for (const row of grid) for (const c of row) if (c === '.' || c === 'o') pellets++;
  return { ...g, maze, grid: grid.slice(), pelletsLeft: pellets + 1, pacman: pac };
}
function deepFreeze(o) {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

test('R1.1 speed honoured: 1 s at level 1 moves 8 tiles, not one tile per slice', () => {
  let s = custom(corridor(), { x: 0, y: 10 }, 99, { x: 0, y: 10, dir: 'right', nextDir: null });
  for (let i = 0; i < 60; i++) s = step(s, { dir: null }, 1 / 60);
  ok(Math.abs(s.pacman.x - 8) < 0.01, `x=${s.pacman.x}`);
});

test('R1.2 deep-frozen state where a pellet is eaten does not throw or change', () => {
  const grid = corridor();
  grid[10] = ' .' + ' '.repeat(WIDTH - 2);
  const s = deepFreeze(custom(grid, { x: 0, y: 10 }, 99, { x: 0, y: 10, dir: 'right', nextDir: null }));
  const before = JSON.stringify(s);
  const r = step(s, { dir: null }, 0.25);
  strictEqual(r.score, s.score + 10);
  strictEqual(JSON.stringify(s), before);
});

test('R1.3 turn at an open junction while moving', () => {
  const grid = corridor();
  grid[9] = '#####' + ' ' + '#'.repeat(WIDTH - 6);
  let s = custom(grid, { x: 0, y: 10 }, 99, { x: 0, y: 10, dir: 'right', nextDir: null });
  s = step(s, { dir: 'up' }, 0.05);
  for (let i = 0; i < 20; i++) s = step(s, { dir: null }, 0.05);
  strictEqual(s.pacman.dir, 'up');
  strictEqual(s.pacman.x, 5);
  ok(s.pacman.y === 9, `y=${s.pacman.y}`);
});

test('R1.4 rng is a real seeded PRNG, not a counter or constant', () => {
  const a = createGame(1, { ghosts: false }), b = createGame(2, { ghosts: false });
  notStrictEqual(a.rng, b.rng);
  const r = step(a, { dir: null }, 0.016);
  notStrictEqual(r.rng, a.rng + 1);
  notStrictEqual(r.rng, a.rng);
});

// qa/QA-<step>.md files are Plexar's review records for each step (the showcase evidence) and
// belong in the repo; only the framework's private task memory must never be committed.
test('R1.5 the framework task memory is not committed (qa/ review records are allowed)', () => {
  ok(!existsSync(new URL('../TASK-MEMORY.md', import.meta.url)));
});

test('R2.1 seed 1 LCG r=7919 repro (step index 3, up input) does not throw', () => {
  let s = createGame(1, { ghosts: false });
  let r = 7919;
  for (let i = 0; i < 3000; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    s = step(s, { dir: DIRS[r % 5] }, DTS[(r >> 8) % 4]);
    strictEqual(checkActor(s.maze, s.pacman), null, `step ${i}`);
  }
});

test('R2.2 one-shot buffered turn followed by null input is taken at the opening', () => {
  const grid = corridor();
  grid[9] = '#####' + ' ' + '#'.repeat(WIDTH - 6);
  let s = custom(grid, { x: 0, y: 10 }, 99, { x: 0, y: 10, dir: 'right', nextDir: null });
  s = step(s, { dir: 'up' }, 0.016);
  strictEqual(s.pacman.nextDir, 'up');
  for (let i = 0; i < 40; i++) s = step(s, { dir: null }, 0.016);
  strictEqual(s.pacman.dir, 'up');
  strictEqual(s.pacman.x, 5);
});

test('R3 turn first, then walls, tunnel wrap and pellets all still work (no cross-axis drift)', () => {
  // Corridor on row 10 (tunnel) plus a vertical shaft at x=3 from row 12.
  const grid = corridor(10);
  grid[11] = '###' + ' ' + '#'.repeat(WIDTH - 4);
  grid[12] = '###' + ' ' + '#'.repeat(WIDTH - 4);
  grid[10] = ' '.repeat(WIDTH - 3) + '.. ';
  let s = custom(grid, { x: 3, y: 12 }, 10, { x: 3, y: 12, dir: 'up', nextDir: null });
  s = step(s, { dir: 'left' }, 0.1);
  for (let i = 0; i < 20; i++) {
    s = step(s, { dir: null }, 0.1);
    ok(Number.isInteger(s.pacman.y) || Number.isInteger(s.pacman.x), 'one axis exact');
    if (s.pacman.dir === 'left') strictEqual(s.pacman.y, 10, 'cross axis exactly 10');
  }
  strictEqual(s.pacman.dir, 'left');
  ok(s.pacman.x >= -0.5 && s.pacman.x < WIDTH - 0.5);
  strictEqual(s.score, 20, 'pellets at x=25,26 eaten after wrapping');
});

test('R3/R4/R5 seeds 1,3,17,42,99,123,500: full-rate random input stays on the grid', () => {
  for (const seed of [1, 3, 17, 42, 99, 123, 500]) runSeed(seed, 3000, (i, r) => DIRS[r % 5]);
});

test('R5 nextDir is cleared when it equals the current direction', () => {
  let s = custom(corridor(), { x: 0, y: 10 }, 99, { x: 0, y: 10, dir: 'right', nextDir: null });
  s = step(s, { dir: 'up' }, 0.016);
  strictEqual(s.pacman.nextDir, 'up');
  s = step(s, { dir: 'right' }, 0.016);
  strictEqual(s.pacman.nextDir, null);
});

test('R4/R5/R6 tunnel wrap happens at the edge in both directions, x stays in [-0.5, 27.5)', () => {
  for (const dir of ['left', 'right']) {
    const x0 = dir === 'left' ? 1 : WIDTH - 2;
    let s = custom(corridor(10), { x: x0, y: 10 }, 10, { x: x0, y: 10, dir, nextDir: null });
    let wrapped = false;
    for (let i = 0; i < 30; i++) {
      const prevX = s.pacman.x;
      s = step(s, { dir: null }, 0.05);
      ok(s.pacman.x >= -0.5 && s.pacman.x < WIDTH - 0.5, `x=${s.pacman.x}`);
      strictEqual(s.pacman.y, 10);
      if (Math.abs(s.pacman.x - prevX) > WIDTH / 2) wrapped = true;
    }
    ok(wrapped, `${dir} wrap`);
  }
});

test('R6 exact seed-3 repro (dir change every 10th step) never leaves the map', () => {
  let s = createGame(3, { ghosts: false });
  let r = 3 * 7919;
  let dir = null;
  for (let i = 0; i < 3000; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    if (i % 10 === 0) dir = DIRS[r % 5];
    s = step(s, { dir }, DTS[(r >> 8) % 4]);
    strictEqual(checkActor(s.maze, s.pacman), null, `step ${i}`);
    if (s.pacman.y === s.maze.tunnelRow) ok(s.pacman.x >= -0.5 && s.pacman.x < WIDTH - 0.5);
  }
});
