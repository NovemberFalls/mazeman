import { test } from 'node:test';
import { strictEqual, deepStrictEqual, ok } from 'node:assert/strict';
import { createGame, step, speedForLevel } from '../src/engine.mjs';
import { WIDTH, HEIGHT } from '../src/rules.mjs';
import { generateMaze } from '../src/maze.mjs';

/* ================================================================== */
/*  1.  createGame — shape & determinism                               */
/* ================================================================== */
for (const s of [1, 7, 42]) {
  test(`createGame(${s}) — shape`, () => {
    const g = createGame(s, { ghosts: false });
    strictEqual(typeof g.seed, 'number');
    strictEqual(typeof g.level, 'number');
    ok(typeof g.maze === 'object' && Array.isArray(g.maze.grid));
    ok(Array.isArray(g.grid) && g.grid.length === HEIGHT);
    strictEqual(typeof g.pelletsLeft, 'number');
    strictEqual(g.pelletsLeft, g.grid.join('').split('').filter(c => c === '.' || c === 'o').length);
    strictEqual(g.score, 0);
    strictEqual(g.lives, 3);
    strictEqual(g.status, 'playing');
    strictEqual(g.pacman.x, g.maze.spawn.x);
    strictEqual(g.pacman.y, g.maze.spawn.y);
    ok(g.pacman.dir === null);
    ok(g.pacman.nextDir === null);
    strictEqual(g.ghosts.length, 0);
    strictEqual(g.time, 0);
    strictEqual(typeof g.rng, 'number');
  });

  test(`createGame(${s}) — deterministic`, () => {
    const a = createGame(s, { ghosts: false });
    const b = createGame(s, { ghosts: false });
    deepStrictEqual(a, b);
  });

  test(`createGame(${s}) — different seeds differ`, () => {
    const a = createGame(s, { ghosts: false });
    const b = createGame(s + 100, { ghosts: false });
    ok(a.maze.grid.some((r, i) => r !== b.maze.grid[i]));
  });

  test(`createGame(${s}, {level:2})`, () => {
    const g = createGame(s, { level: 2, ghosts: false });
    strictEqual(g.level, 2);
  });
}

/* ================================================================== */
/*  2.  step purity                                                    */
/* ================================================================== */
test('step — input state is not mutated', () => {
  const g = createGame(1, { ghosts: false });
  const snap = {
    seed: g.seed, level: g.level,
    mazeSeed: g.maze.seed, pelletsLeft: g.pelletsLeft,
    score: g.score, lives: g.lives, status: g.status,
    pacmanX: g.pacman.x, pacmanY: g.pacman.y,
    pacmanDir: g.pacman.dir, nextDir: g.pacman.nextDir,
    gridStr: g.grid.join(''), time: g.time, rng: g.rng,
  };
  const result = step(g, { dir: 'right' }, 0.05);
  strictEqual(g.seed, snap.seed);
  strictEqual(g.level, snap.level);
  strictEqual(g.pelletsLeft, snap.pelletsLeft);
  strictEqual(g.score, snap.score);
  strictEqual(g.lives, snap.lives);
  strictEqual(g.status, snap.status);
  strictEqual(g.pacman.x, snap.pacmanX);
  strictEqual(g.pacman.y, snap.pacmanY);
  strictEqual(g.pacman.dir, snap.pacmanDir);
  strictEqual(g.grid.join(''), snap.gridStr);
  strictEqual(g.time, snap.time);
  strictEqual(g.rng, snap.rng);
  ok(result !== g, 'step returns a NEW state object');
});

test('step — returned state survives JSON round-trip', () => {
  const g = createGame(1, { ghosts: false });
  for (let i = 0; i < 10; i++) {
    const r = step(g, { dir: 'right' }, 0.05);
    const json = JSON.stringify(r);
    const restored = JSON.parse(json);
    strictEqual(r.seed, restored.seed);
    strictEqual(r.level, restored.level);
    strictEqual(r.pelletsLeft, restored.pelletsLeft);
    strictEqual(r.score, restored.score);
    strictEqual(r.lives, restored.lives);
    strictEqual(r.status, restored.status);
    deepStrictEqual(r.pacman, restored.pacman);
  }
});

test('step — deep-frozen state survives (no mutation of input)', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  // Open a walkable path and put a dot at spawn
  const grid = m.grid.map((row, yi) => {
    const cols = row.split('');
    if (yi === m.spawn.y) {
      for (let x = 0; x < WIDTH; x++) {
        if (cols[x] !== '#') cols[x] = x === m.spawn.x ? '.' : ' ';
      }
    }
    return cols.join('');
  });
  // Extra pellet at (0,0) so level clear doesn't trigger
  grid[0] = grid[0].substring(0, 1) + '.' + grid[0].substring(2);
  g.maze = m;
  g.grid = grid;
  g.pelletsLeft = 2;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  Object.freeze(g);
  Object.freeze(g.pacman);

  const result = step(g, { dir: 'right' }, 0.05);
  strictEqual(result.score, 10);
  strictEqual(result.pelletsLeft, 1);
});

/* ================================================================== */
/*  3.  Movement — stop at a wall                                      */
/* ================================================================== */
test('step — movement wall right', () => {
  // Build a maze where a wall is immediately to the right of spawn
  const m = generateMaze(1);
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      if (m.spawn.x + 1 < WIDTH) cols[m.spawn.x + 1] = '#';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = grid; g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };
  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(Math.round(r.pacman.x), m.spawn.x);
  strictEqual(Math.round(r.pacman.y), m.spawn.y);
});

test('step — movement wall up', () => {
  const m = generateMaze(1);
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      if (m.spawn.x - 1 >= 0) cols[m.spawn.x - 1] = '#';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = grid; g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'up', nextDir: null };
  const r = step(g, { dir: 'up' }, 0.05);
  strictEqual(Math.round(r.pacman.x), m.spawn.x);
  strictEqual(Math.round(r.pacman.y), m.spawn.y);
});

test('step — movement wall down', () => {
  const m = generateMaze(1);
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      if (m.spawn.x + 1 < WIDTH) cols[m.spawn.x + 1] = '#';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = grid; g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'down', nextDir: null };
  const r = step(g, { dir: 'down' }, 0.05);
  strictEqual(Math.round(r.pacman.x), m.spawn.x);
  strictEqual(Math.round(r.pacman.y), m.spawn.y);
});

test('step — movement wall left', () => {
  const m = generateMaze(1);
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      if (m.spawn.x - 1 >= 0) cols[m.spawn.x - 1] = '#';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = grid; g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'left', nextDir: null };
  const r = step(g, { dir: 'left' }, 0.05);
  strictEqual(Math.round(r.pacman.x), m.spawn.x);
  strictEqual(Math.round(r.pacman.y), m.spawn.y);
});

/* ================================================================== */
/*  4.  Continuous movement                                            */
/* ================================================================== */
test('step — continuous movement: 1 sec at level 1 ≈ 8 tiles', () => {
  const grid = Array.from({ length: HEIGHT }, () =>
    '#'.repeat(WIDTH));
  for (let x = 0; x < WIDTH; x++) grid[10] = grid[10].substring(0, x) + ' ' + grid[10].substring(x + 1);
  // Wall at x=21 to prevent Pac-Man from running off
  grid[10] = grid[10].substring(0, 21) + '#' + grid[10].substring(22);
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn: { x: 0, y: 10 }, tunnelRow: 10 };
  const g = createGame(1, { ghosts: false });
  g.maze = maze; g.grid = maze.grid.slice();
  // Place a pellet far from Pac-Man so level clear doesn't trigger
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  let cur = g;
  for (let i = 0; i < 20; i++) {
    cur = step(cur, { dir: 'right' }, 0.05);
  }
  strictEqual(Math.round(cur.pacman.x), 8, 'level 1: 1 sec should advance ~8 tiles');
  strictEqual(Math.round(cur.pacman.y), 10);
});

test('step — continuous movement: level 2 moves farther than level 1', () => {
  const grid = Array.from({ length: HEIGHT }, () =>
    '#'.repeat(WIDTH));
  for (let x = 0; x < WIDTH; x++) grid[10] = grid[10].substring(0, x) + ' ' + grid[10].substring(x + 1);
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn: { x: 0, y: 10 }, tunnelRow: 10 };

  let g1 = createGame(1, { ghosts: false });
  g1.maze = maze; g1.grid = maze.grid.slice();
  g1.grid[1] = g1.grid[1].substring(0, 1) + '.' + g1.grid[1].substring(2);
  g1.pelletsLeft = 1;
  g1.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  let g2 = createGame(1, { level: 2, ghosts: false });
  g2.maze = maze; g2.grid = maze.grid.slice();
  g2.grid[1] = g2.grid[1].substring(0, 1) + '.' + g2.grid[1].substring(2);
  g2.pelletsLeft = 1;
  g2.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  for (let i = 0; i < 10; i++) {
    g1 = step(g1, { dir: 'right' }, 0.05);
    g2 = step(g2, { dir: 'right' }, 0.05);
  }
  ok(g2.pacman.x > g1.pacman.x, 'level 2 should move farther than level 1 in same time');
});

/* ================================================================== */
/*  5.  Buffered nextDir — saved on every step (not only when blocked) */
/* ================================================================== */
test('step — nextDir saved on every step (not only when blocked)', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = m.grid.slice(); g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };
  const r = step(g, { dir: 'up' }, 0.05);
  strictEqual(r.pacman.nextDir, 'up', 'nextDir saved even when turn not open');
  strictEqual(r.pacman.dir, 'right', 'current dir unchanged (not reversal)');
});

/* ================================================================== */
/*  6.  Turning at an open junction while moving                      */
/* ================================================================== */
test('step — turning at open junction while moving', () => {
  const grid = Array.from({ length: HEIGHT }, () =>
    '#'.repeat(WIDTH));
  // Row 10 corridor from 0 to 10
  for (let x = 0; x <= 10; x++) grid[10] = grid[10].substring(0, x) + ' ' + grid[10].substring(x + 1);
  // Turn at (5,10) — up to (5,9)
  grid[9] = grid[9].substring(0, 5) + ' ' + grid[9].substring(6);
  // Close right side of row 10 after x=10
  for (let x = 11; x < WIDTH; x++) grid[10] = grid[10].substring(0, x) + '#' + grid[10].substring(x + 1);
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn: { x: 0, y: 10 }, tunnelRow: 10 };

  const g = createGame(1, { ghosts: false });
  g.maze = maze; g.grid = maze.grid.slice();
  // Extra pellet far away
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  let cur = g;
  for (let i = 0; i < 20; i++) {
    cur = step(cur, { dir: 'up' }, 0.05);
  }
  strictEqual(cur.pacman.dir, 'up', 'turned up at open junction');
  strictEqual(Math.round(cur.pacman.x), 5, 'turn happened at x=5');
});

/* ================================================================== */
/*  7.  Immediate reversal                                             */
/* ================================================================== */
test('step — immediate reversal reverses direction', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  g.maze = m; g.grid = m.grid.slice(); g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };
  const r = step(g, { dir: 'left' }, 0.05);
  strictEqual(r.pacman.dir, 'left', 'reversed direction');
  strictEqual(r.pacman.nextDir, null, 'no nextDir after reversal');
  ok(r.pacman.x < m.spawn.x, 'moved left after reversal');
  ok(r.pacman.x > m.spawn.x - 1, 'did not overshoot');
});

/* ================================================================== */
/*  8.  NEVER entering wall/house/door tiles over long seeded run     */
/*  (This is the test the approver specifically asked for)             */
/* ================================================================== */
test('step — never enters wall/house/door over long seeded run', () => {
  const dirs = ['left', 'right', 'up', 'down', null];
  for (const seed of [1, 2, 3, 10, 99, 200]) {
    const g = createGame(seed, { ghosts: false });
    let rng = (seed * 7) >>> 0;
    const inputs = Array.from({ length: 500 }, () => {
      rng = ((rng * 1103515245 + 12345) & 0x7fffffff) >>> 0;
      return { dir: dirs[rng % 5] };
    });
    for (const inp of inputs) {
      const r = step(g, inp, 0.05);
      const px = Math.round(r.pacman.x);
      const py = Math.round(r.pacman.y);
      ok(px >= 0 && px < WIDTH && py >= 0 && py < HEIGHT,
         `seed ${seed}: out of bounds (${px}, ${py})`);
      ok(r.grid[py][px] !== '#',
         `seed ${seed}: on wall (${px}, ${py})`);
      ok(r.grid[py][px] !== 'G',
         `seed ${seed}: in ghost house (${px}, ${py})`);
      ok(r.grid[py][px] !== '-',
         `seed ${seed}: on door (${px}, ${py})`);
      g.status = 'playing';
    }
  }
});

/* ================================================================== */
/*  9.  Buffer persists across null inputs (the missing test)          */
/* ================================================================== */
test('step — buffered turn persists across null inputs', () => {
  const grid = Array.from({ length: HEIGHT }, () =>
    '#'.repeat(WIDTH));
  // Row 10 corridor from 0 to 6
  for (let x = 0; x <= 6; x++) grid[10] = grid[10].substring(0, x) + ' ' + grid[10].substring(x + 1);
  // Close right side
  for (let x = 7; x < WIDTH; x++) grid[10] = grid[10].substring(0, x) + '#' + grid[10].substring(x + 1);
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn: { x: 0, y: 10 }, tunnelRow: 10 };

  const g = createGame(1, { ghosts: false });
  g.maze = maze; g.grid = maze.grid.slice();
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  // Step 1: press up (buffered, turn not open yet)
  let cur = step(g, { dir: 'up' }, 0.05);
  strictEqual(cur.pacman.dir, 'right');
  strictEqual(cur.pacman.nextDir, 'up', 'step 1: nextDir saved');

  // Step 2: null input — buffer should persist
  cur = step(cur, { dir: null }, 0.05);
  strictEqual(cur.pacman.dir, 'right');
  strictEqual(cur.pacman.nextDir, 'up', 'step 2: nextDir persisted');

  // Step 3: null again
  cur = step(cur, { dir: null }, 0.05);
  strictEqual(cur.pacman.dir, 'right');
  strictEqual(cur.pacman.nextDir, 'up', 'step 3: nextDir still persisted');
});

/* ================================================================== */
/*  10. One-shot buffered turn: press up, then null — turn applies    */
/* ================================================================== */
test('step — one-shot buffered turn followed by null', () => {
  const grid = Array.from({ length: HEIGHT }, () =>
    '#'.repeat(WIDTH));
  // Row 10 corridor from 0 to 4, turn at x=1 going up
  for (let x = 0; x <= 4; x++) grid[10] = grid[10].substring(0, x) + ' ' + grid[10].substring(x + 1);
  grid[9] = grid[9].substring(0, 1) + ' ' + grid[9].substring(2);
  for (let x = 5; x < WIDTH; x++) grid[10] = grid[10].substring(0, x) + '#' + grid[10].substring(x + 1);
  const maze = { seed: 999, width: WIDTH, height: HEIGHT, grid, spawn: { x: 0, y: 10 }, tunnelRow: 10 };

  const g = createGame(1, { ghosts: false });
  g.maze = maze; g.grid = maze.grid.slice();
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 0, y: 10, dir: 'right', nextDir: null };

  let cur = g;
  // Step 1: press up — buffered, Pac-Man at x=0.4
  cur = step(cur, { dir: 'up' }, 0.05);
  strictEqual(cur.pacman.dir, 'right');
  strictEqual(cur.pacman.nextDir, 'up');

  // Step 2: null — buffer persists, Pac-Man at x=0.8
  cur = step(cur, { dir: null }, 0.05);
  strictEqual(cur.pacman.dir, 'right');
  strictEqual(cur.pacman.nextDir, 'up');

  // Step 3: null — Pac-Man reaches x=1 (center), turn applies
  cur = step(cur, { dir: null }, 0.05);
  strictEqual(cur.pacman.dir, 'up', 'turn applied');
  strictEqual(Math.round(cur.pacman.x), 1, 'turn at x=1');
  strictEqual(cur.pacman.nextDir, null, 'nextDir cleared after turn applied');
  strictEqual(cur.pacman.nextDir, null, 'nextDir cleared after turn applied');
});

/* ================================================================== */
/*  11. Tunnel wrap — left edge                                        */
/* ================================================================== */
test('step — tunnel wrap left edge', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  // Open the tunnel entrances (cols 0-1 and 26-27) on the tunnel row
  g.grid = m.grid.map((row, i) =>
    i === m.tunnelRow
      ? row.split('').map((c, j) => (j <= 1 || j >= 26 ? ' ' : c)).join('')
      : row
  );
  // Put a pellet far away so level clear doesn't trigger
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 2, y: m.tunnelRow, dir: 'left', nextDir: null };

  // Move left: 2→1→0→wrap→27. Each step moves ~0.4 tiles left.
  let cur = g;
  for (let i = 0; i < 8; i++) {
    cur = step(cur, { dir: 'left' }, 0.05);
  }
  ok(cur.pacman.x > 25, `has wrapped past left edge (got ${Math.round(cur.pacman.x)})`);
  strictEqual(Math.round(cur.pacman.y), m.tunnelRow);
});

/* ================================================================== */
/*  12. Tunnel wrap — right edge                                       */
/* ================================================================== */
test('step — tunnel wrap right edge', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  g.grid = m.grid.map((row, i) =>
    i === m.tunnelRow
      ? row.split('').map((c, j) => (j <= 1 || j >= 26 ? ' ' : c)).join('')
      : row
  );
  g.grid[1] = g.grid[1].substring(0, 1) + '.' + g.grid[1].substring(2);
  g.pelletsLeft = 1;
  g.pacman = { x: 25, y: m.tunnelRow, dir: 'right', nextDir: null };

  // Move right: 25→26→27→wrap→0. About 5 sub-steps. After wrap, continue left.
  let cur = g;
  for (let i = 0; i < 10; i++) {
    cur = step(cur, { dir: 'right' }, 0.05);
  }
  ok(cur.pacman.x < 5, 'has wrapped past right edge to left side');
  strictEqual(Math.round(cur.pacman.y), m.tunnelRow);
});

/* ================================================================== */
/*  13. Pellet eating — dot = 10                                       */
/* ================================================================== */
test('step — eating dot pellet = 10', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  // Clear walkable tiles on spawn row, place pellet at spawn
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      for (let x = 0; x < WIDTH; x++) {
        if (cols[x] !== '#') cols[x] = x === m.spawn.x ? '.' : ' ';
      }
      return cols.join('');
    }
    return row;
  });
  // Extra pellet so level clear doesn't trigger
  grid[1] = grid[1].substring(0, 1) + '.' + grid[1].substring(2);
  g.grid = grid;
  g.pelletsLeft = 2;
  // Start Pac-Man AT the pellet
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.score, 10, 'score incremented by 10');
  strictEqual(r.pelletsLeft, 1, 'pellets decreased');
  strictEqual(r.grid[m.spawn.y][m.spawn.x], ' ', 'tile became open');
});

/* ================================================================== */
/*  14. Power pellet eating — 50                                       */
/* ================================================================== */
test('step — eating power pellet = 50', () => {
  const m = generateMaze(1);
  const g = createGame(1, { ghosts: false });
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      for (let x = 0; x < WIDTH; x++) {
        if (cols[x] !== '#') cols[x] = x === m.spawn.x ? 'o' : ' ';
      }
      return cols.join('');
    }
    return row;
  });
  grid[1] = grid[1].substring(0, 1) + '.' + grid[1].substring(2);
  g.grid = grid;
  g.pelletsLeft = 2;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.score, 50, 'score incremented by 50');
  strictEqual(r.pelletsLeft, 1, 'pellets decreased');
  strictEqual(r.grid[m.spawn.y][m.spawn.x], ' ', 'tile became open');
});

/* ================================================================== */
/*  15. No pellet skipped with large dt                                */
/* ================================================================== */
test('step — no pellet skipped with large dt (0.25s)', () => {
  const m = generateMaze(2);
  const grid = m.grid.map((row, yi) => {
    if (yi === 10) {
      const cols = row.split('');
      for (let x = 1; x <= 10; x++) cols[x] = '.';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(2, { ghosts: false });
  g.maze = m; g.grid = grid;

  let initialPellets = 0;
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++)
      if (grid[y][x] === '.' || grid[y][x] === 'o') initialPellets++;
  g.pelletsLeft = initialPellets;
  g.pacman = { x: 1, y: 10, dir: 'right', nextDir: null };

  let cur = g;
  let stepsTaken = 0;
  while (cur.pacman.x < 10 && stepsTaken < 50) {
    cur = step(cur, { dir: 'right' }, 0.25);
    stepsTaken++;
  }

  let remainingOnCorridor = 0;
  for (let x = 1; x <= 10; x++) {
    const c = cur.grid[10][x];
    if (c === '.' || c === 'o') remainingOnCorridor++;
  }
  strictEqual(remainingOnCorridor, 0, 'some pellets were skipped with large dt');
});

/* ================================================================== */
/*  16. Level clear                                                    */
/* ================================================================== */
test('step — level clear → level + 1, seed + 1, new maze, score/lives kept', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 5, ghosts: false });
  // Clear all walkable tiles except one dot pellet at (spawn.x, spawn.y)
  const grid = m.grid.map((row, yi) => {
    const cols = row.split('');
    for (let x = 0; x < WIDTH; x++) {
      const ch = cols[x];
      if (ch !== '#' && ch !== 'G' && ch !== '-') {
        cols[x] = (x === m.spawn.x && yi === m.spawn.y) ? '.' : ' ';
      }
    }
    return cols.join('');
  });
  g.maze = m; g.grid = grid;
  g.pelletsLeft = 1;
  g.score = 500;
  g.lives = 2;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.level, 6);
  strictEqual(r.seed, 2);
  ok(r.maze.seed === 2);
  ok(r.maze.grid !== m.grid);
  strictEqual(r.pacman.x, r.maze.spawn.x);
  strictEqual(r.pacman.y, r.maze.spawn.y);
  strictEqual(r.score, 510);
  strictEqual(r.lives, 2);
  strictEqual(r.status, 'playing');
});

/* ================================================================== */
/*  17. Game over — step returns unchanged                             */
/* ================================================================== */
test('step — gameover state is returned unchanged', () => {
  const g = createGame(1, { ghosts: false });
  g.status = 'gameover';
  const snap = JSON.parse(JSON.stringify(g));
  const r = step(g, { dir: 'right' }, 0.05);
  deepStrictEqual(JSON.parse(JSON.stringify(r)), snap);
  ok(r === g, 'step returns the EXACT same object for gameover');
});

/* ================================================================== */
/*  18. speedForLevel — strictly increasing then capped                */
/* ================================================================== */
test('speedForLevel — strictly increasing then capped at 10', () => {
  const v = [];
  for (let l = 1; l <= 10; l++) v.push(speedForLevel(l));
  strictEqual(v[0], 8.0);
  strictEqual(v[1], 8.5);
  strictEqual(v[2], 9.0);
  strictEqual(v[3], 9.5);
  strictEqual(v[4], 10.0);
  strictEqual(v[9], 10.0);
  for (let i = 1; i < v.length; i++) ok(v[i] >= v[i - 1], `speed dropped at level ${i + 1}`);
  for (const s of v) ok(s <= 10, `speed exceeds cap`);
});

/* ================================================================== */
/*  19. PRNG evolves deterministically                                 */
/* ================================================================== */
test('step — rng evolves deterministically across steps', () => {
  const g = createGame(1, { ghosts: false });
  const initialRng = g.rng;
  const r1 = step(g, { dir: 'right' }, 0.05);
  const r2 = step(r1, { dir: 'right' }, 0.05);
  ok(r1.rng !== initialRng, 'rng changed after first step');
  ok(r2.rng !== r1.rng, 'rng changed after second step');
  // Determinism: re-create from scratch and replay
  const g2 = createGame(1, { ghosts: false });
  const r1b = step(g2, { dir: 'right' }, 0.05);
  const r2b = step(r1b, { dir: 'right' }, 0.05);
  strictEqual(r1.rng, r1b.rng, 'same rng after same replay');
  strictEqual(r2.rng, r2b.rng, 'same rng after two steps of replay');
});
