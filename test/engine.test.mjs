import { test } from 'node:test';
import { strictEqual, deepStrictEqual, ok } from 'node:assert/strict';
import { createGame, step, speedForLevel } from '../src/engine.mjs';
import { WIDTH, HEIGHT } from '../src/rules.mjs';
import { generateMaze } from '../src/maze.mjs';

/* ------------------------------------------------------------------ */
/*  1.  createGame — shape & determinism                                */
/* ------------------------------------------------------------------ */
for (const s of [1, 7, 42]) {
  test(`createGame(${s}) — shape`, () => {
    const g = createGame(s);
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
    const a = createGame(s);
    const b = createGame(s);
    deepStrictEqual(a, b);
  });

  test(`createGame(${s}) — different seeds differ`, () => {
    const a = createGame(s);
    const b = createGame(s + 100);
    ok(a.maze.grid.some((r, i) => r !== b.maze.grid[i]));
  });

  test(`createGame(${s}, {level:2})`, () => {
    const g = createGame(s, { level: 2 });
    strictEqual(g.level, 2);
  });
}

/* ------------------------------------------------------------------ */
/*  2.  step purity                                                     */
/* ------------------------------------------------------------------ */
test('step — input state is not mutated', () => {
  const g = createGame(1);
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
  const g = createGame(1);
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

/* ------------------------------------------------------------------ */
/*  3.  Movement — stop at a wall                                       */
/* ------------------------------------------------------------------ */
test('step — movement wall right', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = m.grid.slice();
  g.pelletsLeft = 0;
  g.pacman = { x: 13, y: 16, dir: 'right', nextDir: null };
  // (14, 16) is already '#' in the maze
  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.pacman.x, 13);
  strictEqual(r.pacman.y, 16);
});

test('step — movement wall up', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = m.grid.slice();
  g.pelletsLeft = 0;
  g.pacman = { x: 13, y: 16, dir: 'up', nextDir: null };
  // (13, 15) is already '#' in the maze
  const r = step(g, { dir: 'up' }, 0.05);
  strictEqual(r.pacman.x, 13);
  strictEqual(r.pacman.y, 16);
});

test('step — movement wall down', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = m.grid.slice();
  g.pelletsLeft = 0;
  g.pacman = { x: 13, y: 16, dir: 'down', nextDir: null };
  // (13, 17) is already '#' in the maze
  const r = step(g, { dir: 'down' }, 0.05);
  strictEqual(r.pacman.x, 13);
  strictEqual(r.pacman.y, 16);
});

test('step — movement wall left', () => {
  const m = generateMaze(1);
  // Force (12, 16) to be a wall
  const grid = m.grid.map((row, yi) => {
    if (yi === 16) {
      const cols = row.split('');
      cols[12] = '#';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = grid;
  g.pelletsLeft = 0;
  g.pacman = { x: 13, y: 16, dir: 'left', nextDir: null };
  const r = step(g, { dir: 'left' }, 0.05);
  strictEqual(r.pacman.x, 13);
  strictEqual(r.pacman.y, 16);
});

/* ------------------------------------------------------------------ */
/*  4.  Buffered turn — applies when forward blocked                    */
/* ------------------------------------------------------------------ */
test('step — buffered nextDir applied when forward is blocked', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  // Block right of spawn (14, 16)
  const grid = m.grid.map((row, yi) => {
    const cols = row.split('');
    if (yi === m.spawn.y) {
      cols[m.spawn.x + 1] = '#';
    }
    return cols.join('');
  });
  g.grid = grid;
  // Place a pellet at (0, 0) so level clear won't trigger
  grid[0] = '.' + grid[0].substring(1);
  g.grid = grid;
  g.pelletsLeft = 1;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: 'up' };

  // Forward (right) blocked → apply nextDir='up'
  const r = step(g, {}, 0.05);
  strictEqual(r.pacman.dir, 'up');
  strictEqual(r.pacman.nextDir, null);
});

/* ------------------------------------------------------------------ */
/*  5.  Immediate reversal                                              */
/* ------------------------------------------------------------------ */
test('step — immediate reversal reverses direction and moves', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = m.grid.slice();
  g.pelletsLeft = 0;
  g.pacman = { x: 13, y: 16, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'left' }, 0.05);
  strictEqual(r.pacman.dir, 'left');
  strictEqual(r.pacman.x, 12);
  strictEqual(r.pacman.y, 16);
});

/* ------------------------------------------------------------------ */
/*  6.  Never entering wall/house/door tiles — long random run          */
/* ------------------------------------------------------------------ */
function seededRandom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    const t = Math.imul(s ^ (s >>> 15), 1 | s);
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  };
}

test('step — never enters wall/house/door over long seeded run', () => {
  const dirs = ['left', 'right', 'up', 'down', null];
  for (const seed of [1, 2, 3, 10, 99, 200]) {
    const m = generateMaze(seed);
    const g = createGame(seed, { level: 1 });
    g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: null, nextDir: null };

    const rng = seededRandom(seed * 7);
    const inputs = Array.from({ length: 200 }, () => ({
      dir: dirs[Math.floor(rng() * dirs.length)],
    }));

    for (const inp of inputs) {
      const r = step(g, inp, 0.05);
      const px = Math.round(r.pacman.x);
      const py = Math.round(r.pacman.y);
      ok(px >= 0 && px < WIDTH && py >= 0 && py < HEIGHT,
         `seed ${seed} step: out of bounds (${px}, ${py})`);
      ok(r.maze.grid[py][px] !== '#',
         `seed ${seed} step: on wall (${px}, ${py})`);
      ok(r.maze.grid[py][px] !== 'G',
         `seed ${seed} step: in ghost house (${px}, ${py})`);
      ok(r.maze.grid[py][px] !== '-',
         `seed ${seed} step: on door (${px}, ${py})`);
      g.status = 'playing';
    }
  }
});

/* ------------------------------------------------------------------ */
/*  7.  Tunnel wrap — left edge                                         */
/* ------------------------------------------------------------------ */
test('step — tunnel wrap left edge', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  // Make the tunnel row walkable — open cols 0-1 and 26-27 (tunnel entrances)
  g.grid = m.grid.map((row, i) =>
    i === m.tunnelRow
      ? row.split('').map((c, j) => (j <= 1 || j >= 26 ? ' ' : c)).join('')
      : row
  );
  // Ensure pelletsLeft ≠ 0 so level clear doesn't trigger
  g.grid = g.grid.map((row, yi) => yi === 0 ? '.' + row.substring(1) : row);
  g.pelletsLeft = 1;
  g.pacman = { x: 2, y: m.tunnelRow, dir: 'left', nextDir: null };

  // Step 1: moves from 2 to 1
  const r1 = step(g, { dir: 'left' }, 0.05);
  strictEqual(r1.pacman.x, 1);
  strictEqual(r1.pacman.y, m.tunnelRow);

  // Step 2: moves from 1 to 0 (tunnel entrance)
  const r2 = step(r1, { dir: 'left' }, 0.05);
  strictEqual(r2.pacman.x, 0);
  strictEqual(r2.pacman.y, m.tunnelRow);

  // Step 3: wraps from 0 to 27
  const r3 = step(r2, { dir: 'left' }, 0.05);
  strictEqual(r3.pacman.x, 27);
  strictEqual(r3.pacman.y, m.tunnelRow);
});

/* ------------------------------------------------------------------ */
/*  8.  Tunnel wrap — right edge                                        */
/* ------------------------------------------------------------------ */
test('step — tunnel wrap right edge', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  g.grid = m.grid.map((row, i) =>
    i === m.tunnelRow
      ? row.split('').map((c, j) => (j <= 1 || j >= 26 ? ' ' : c)).join('')
      : row
  );
  g.grid = g.grid.map((row, yi) => yi === 0 ? '.' + row.substring(1) : row);
  g.pelletsLeft = 1;
  g.pacman = { x: 25, y: m.tunnelRow, dir: 'right', nextDir: null };

  const r1 = step(g, { dir: 'right' }, 0.05);
  strictEqual(r1.pacman.x, 26);
  strictEqual(r1.pacman.y, m.tunnelRow);

  const r2 = step(r1, { dir: 'right' }, 0.05);
  strictEqual(r2.pacman.x, 27);
  strictEqual(r2.pacman.y, m.tunnelRow);

  const r3 = step(r2, { dir: 'right' }, 0.05);
  strictEqual(r3.pacman.x, 0);
  strictEqual(r3.pacman.y, m.tunnelRow);
});

/* ------------------------------------------------------------------ */
/*  9.  Pellet eating — dot = 10                                        */
/* ------------------------------------------------------------------ */
test('step — eating dot pellet = 10', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  // Place a dot at (spawn.x+1, spawn.y) — this is (14, 16) in the maze
  // In the original maze, (14, 16) is '#' (wall), so we need to open it
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      cols[m.spawn.x + 1] = '.';  // walkable pellet
      return cols.join('');
    }
    return row;
  });
  g.grid = grid;
  g.grid[0] = ' ' + g.grid[0].substring(1); // extra pellet so level clear doesn't trigger
  g.pelletsLeft = 2;
  g.score = 0;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.score, 10);
  strictEqual(r.pelletsLeft, 1);
  strictEqual(r.grid[m.spawn.y][m.spawn.x + 1], ' ');
});

/* ------------------------------------------------------------------ */
/*  10. Power pellet eating — 50                                        */
/* ------------------------------------------------------------------ */
test('step — eating power pellet = 50', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 1 });
  g.maze = m;
  const grid = m.grid.map((row, yi) => {
    if (yi === m.spawn.y) {
      const cols = row.split('');
      cols[m.spawn.x + 1] = 'o';
      return cols.join('');
    }
    return row;
  });
  g.grid = grid;
  g.grid[0] = ' ' + g.grid[0].substring(1);
  g.pelletsLeft = 2;
  g.score = 0;
  g.pacman = { x: m.spawn.x, y: m.spawn.y, dir: 'right', nextDir: null };

  const r = step(g, { dir: 'right' }, 0.05);
  strictEqual(r.score, 50);
  strictEqual(r.pelletsLeft, 1);
  strictEqual(r.grid[m.spawn.y][m.spawn.x + 1], ' ');
});

/* ------------------------------------------------------------------ */
/*  11. No pellet skipped with large dt                                 */
/* ------------------------------------------------------------------ */
test('step — no pellet skipped with large dt (0.25s)', () => {
  const m = generateMaze(2);
  // Create a corridor on row 10, cols 1-10 — FORCE all to '.'
  const grid = m.grid.map((row, yi) => {
    if (yi === 10) {
      const cols = row.split('');
      for (let x = 1; x <= 10; x++) cols[x] = '.';
      return cols.join('');
    }
    return row;
  });
  const g = createGame(2, { level: 1 });
  g.maze = m;
  g.grid = grid;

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

/* ------------------------------------------------------------------ */
/*  12. Level clear                                                   */
/* ------------------------------------------------------------------ */
test('step — level clear → level + 1, seed + 1, new maze, score/lives kept', () => {
  const m = generateMaze(1);
  const g = createGame(1, { level: 5 });
  g.maze = m;
  // Clear the maze except spawn and one pellet next to it
  const grid = m.grid.map((row, yi) => {
    const cols = row.split('');
    for (let x = 0; x < WIDTH; x++) {
      const ch = cols[x];
      if (ch !== '#' && ch !== 'G' && ch !== '-') {
        cols[x] = ' ';  // clear everything walkable
      }
    }
    // Leave exactly one pellet at (spawn.x + 1, spawn.y)
    cols[m.spawn.x + 1] = '.';
    return cols.join('');
  });
  g.grid = grid;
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

/* ------------------------------------------------------------------ */
/*  13. Game over — step returns unchanged                              */
/* ------------------------------------------------------------------ */
test('step — gameover state is returned unchanged', () => {
  const g = createGame(1);
  g.status = 'gameover';
  const snap = JSON.parse(JSON.stringify(g));
  const r = step(g, { dir: 'right' }, 0.05);
  deepStrictEqual(JSON.parse(JSON.stringify(r)), snap);
});

/* ------------------------------------------------------------------ */
/*  14. speedForLevel — increasing then capped                          */
/* ------------------------------------------------------------------ */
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
