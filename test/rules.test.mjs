import { test } from 'node:test';
import { strictEqual } from 'node:assert/strict';
import { WIDTH, HEIGHT, checkMaze, walkableNeighbours } from '../src/rules.mjs';
import { MAZE } from './fixtures/valid-maze.mjs';

test('rule IDs are ordered correctly', () => {
  strictEqual(WIDTH, 28);
  strictEqual(HEIGHT, 31);
  const res = checkMaze(MAZE);
  const ids = Object.keys(res);
  strictEqual(ids.length, 9);
  strictEqual(ids[0], 'size');
  strictEqual(ids[1], 'symmetric');
  strictEqual(ids[2], 'connected');
  strictEqual(ids[3], 'noDeadEnds');
  strictEqual(ids[4], 'oneTunnel');
  strictEqual(ids[5], 'ghostHouse');
  strictEqual(ids[6], 'powerPellets');
  strictEqual(ids[7], 'pelletCount');
  strictEqual(ids[8], 'noOpenBlocks');
});

test('valid maze passes all 9 rules', () => {
  const res = checkMaze(MAZE);
  strictEqual(res.size, true);
  strictEqual(res.symmetric, true);
  strictEqual(res.connected, true);
  strictEqual(res.noDeadEnds, true);
  strictEqual(res.oneTunnel, true);
  strictEqual(res.ghostHouse, true);
  strictEqual(res.powerPellets, true);
  strictEqual(res.pelletCount, true);
  strictEqual(res.noOpenBlocks, true);
});

test('size rule: wrong WIDTH fails', () => {
  const bad = { ...MAZE, width: 20 };
  strictEqual(checkMaze(bad).size, false);
});

test('size rule: wrong HEIGHT fails', () => {
  const bad = { ...MAZE, height: 20 };
  strictEqual(checkMaze(bad).size, false);
});

test('symmetric rule: flip one row fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid];
  g[1] = '#.....................####';
  bad.grid = g;
  strictEqual(checkMaze(bad).symmetric, false);
});

test('connected rule: block all bridge tiles disconnects maze', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid.map(r => [...r])];
  // Bridge rows 12-13 are the only path from upper to lower section
  // Change all walkable tiles on both bridge rows to '#'
  for (const r of [12, 13]) {
    g[r] = g[r].slice();
    for (let x = 1; x < 27; x++) {
      const ch = g[r][x];
      if (ch === '.' || ch === ' ') g[r][x] = '#';
    }
  }
  bad.grid = g.map(r => r.join(''));
  strictEqual(checkMaze(bad).connected, false);
});

test('noDeadEnds rule: remove a walkable tile creating dead end fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid.map(r => [...r])];
  // Remove the wall dot at (1, 2) — it only connects to corridor above and bridge below
  // Actually, let's make a dead end by filling a neighbor of a walkable tile
  // Remove walkable at (13, 12) — the bridge center dot
  g[12] = g[12].slice();
  g[12][13] = '#';
  bad.grid = g.map(r => r.join(''));
  strictEqual(checkMaze(bad).noDeadEnds, false);
});

test('oneTunnel rule: add tunnel on extra row fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid];
  // Make row 5 a tunnel too (col 0 and 27 are already walkable in corridor)
  // Replace border on row 5
  bad.grid = [...g];
  // Add tunnel row by modifying row 13 (bridge row) to have walkable cols
  // Row 13 is '#        ####..####        #'
  // Change it to have col 0 and 27 walkable — but col 0 is already '#'
  // Let's make row 5 (corridor) have no border: set col 0 and 27 to '.'
  const g5 = [...bad.grid[5]];
  g5[0] = '.';
  g5[27] = '.';
  bad.grid = [...g];
  bad.grid[5] = g5.join('');
  strictEqual(checkMaze(bad).oneTunnel, false);
});

test('ghostHouse rule: shrink G rect fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid];
  // Replace one G with #
  const g15 = [...g[15]];
  g15[10] = '#';
  bad.grid = [...g];
  bad.grid[15] = g15.join('');
  strictEqual(checkMaze(bad).ghostHouse, false);
});

test('powerPellets rule: add extra power pellet fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid.map(r => [...r])];
  // Change a dot at (5, 10) to 'o'
  g[5] = g[5].slice();
  g[5][10] = 'o';
  bad.grid = g.map(r => r.join(''));
  strictEqual(checkMaze(bad).powerPellets, false);
});

test('pelletCount rule: too many pellets fails', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid.map(r => [...r])];
  // The maze has 248 dots (limit 260). Add 16 dots on wall rows to exceed 260.
  // Wall rows have '#' at positions 2-12 and 15-25.
  // Change positions 3, 5, 7, 9 on 4 wall rows
  for (const r of [6, 7, 24, 28]) {
    g[r] = g[r].slice();
    for (const c of [3, 5, 7, 9]) {
      g[r][c] = '.';
    }
  }
  bad.grid = g.map(r => r.join(''));
  strictEqual(checkMaze(bad).pelletCount, false);
});

test('noOpenBlocks rule: opens a 2×2 walkable block and must fail', () => {
  const bad = { ...MAZE };
  const g = [...bad.grid.map(r => [...r])];
  // Open a 2×2 walkable block: change two walls to '.' that create one
  // Row 5 col 5 and row 6 col 5 were '#', row 5 col 4 is '.' and row 6 col 4 is '.'
  g[5] = g[5].slice();
  g[6] = g[6].slice();
  g[5][5] = '.';
  g[6][5] = '.';
  bad.grid = g.map(r => r.join(''));
  strictEqual(checkMaze(bad).noOpenBlocks, false);
});

test('walkableNeighbours: wrap on the tunnel row only', () => {
  const tRow = MAZE.tunnelRow;
  const left = walkableNeighbours(MAZE, 0, tRow);
  const right = walkableNeighbours(MAZE, 27, tRow);
  const has = (arr, x, y) => arr.some(n => n.x === x && n.y === y);
  // the left edge wraps to the right edge on the tunnel row, and vice versa
  strictEqual(has(left, 27, tRow), true);
  strictEqual(has(right, 0, tRow), true);
  // ordinary 4-directional neighbours are still returned
  strictEqual(has(left, 1, tRow), true);
  strictEqual(has(right, 26, tRow), true);
  // no horizontal wrap off the tunnel row
  strictEqual(has(walkableNeighbours(MAZE, 1, tRow + 1), 27, tRow + 1), false);
});
