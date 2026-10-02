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

const W = 28, H = 31;
const isW = (c) => c === '.' || c === 'o' || c === ' ';
const cells = () => MAZE.grid.map((r) => [...r]);
const withGrid = (g) => ({ ...MAZE, grid: g.map((r) => r.join('')) });

test('symmetric rule: flip one tile fails', () => {
  const g = cells();
  g[1][1] = g[1][1] === '#' ? 'G' : '#';
  strictEqual(checkMaze(withGrid(g)).symmetric, false);
});

test('connected rule: walling in the spawn disconnects maze', () => {
  const g = cells();
  const { x, y } = MAZE.spawn;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isW(g[y + dy][x + dx])) g[y + dy][x + dx] = '#';
  }
  strictEqual(checkMaze(withGrid(g)).connected, false);
});

test('noDeadEnds rule: walling a corridor tile creates a dead end', () => {
  // Find a horizontal corridor tile whose left neighbour is a plain corridor tile (2 neighbours).
  let done = false;
  const g = cells();
  for (let y = 1; y < H - 1 && !done; y++) {
    for (let x = 2; x < W - 2 && !done; x++) {
      if (g[y][x] === '.' && g[y][x - 1] === '.' && g[y][x - 2] === '.' &&
          !isW(g[y - 1][x - 1]) && !isW(g[y + 1][x - 1])) {
        g[y][x] = '#';
        done = true;
      }
    }
  }
  strictEqual(done, true);
  strictEqual(checkMaze(withGrid(g)).noDeadEnds, false);
});

test('oneTunnel rule: add tunnel on extra row fails', () => {
  const g = cells();
  const r = MAZE.tunnelRow === 1 ? 2 : 1;
  g[r][0] = '.';
  g[r][27] = '.';
  strictEqual(checkMaze(withGrid(g)).oneTunnel, false);
});

test('ghostHouse rule: shrink G rect fails', () => {
  const g = cells();
  const y = g.findIndex((r) => r.includes('G'));
  g[y][g[y].indexOf('G')] = '#';
  strictEqual(checkMaze(withGrid(g)).ghostHouse, false);
});

test('powerPellets rule: add extra power pellet fails', () => {
  const g = cells();
  const y = g.findIndex((r) => r.includes('.'));
  g[y][g[y].indexOf('.')] = 'o';
  strictEqual(checkMaze(withGrid(g)).powerPellets, false);
});

test('pelletCount rule: too many pellets fails', () => {
  const g = cells();
  let added = 0;
  for (let y = 1; y < H - 1 && added < 40; y++) {
    for (let x = 1; x < W - 1 && added < 40; x++) {
      if (g[y][x] === '#') { g[y][x] = '.'; added++; }
    }
  }
  strictEqual(checkMaze(withGrid(g)).pelletCount, false);
});

test('pelletCount rule: too few pellets fails', () => {
  const g = cells().map((r) => r.map((c) => (c === '.' ? ' ' : c)));
  strictEqual(checkMaze(withGrid(g)).pelletCount, false);
});

test('noOpenBlocks rule: opens a 2x2 walkable block and must fail', () => {
  const g = cells();
  strictEqual(checkMaze(withGrid(g)).noOpenBlocks, true);
  // Find a corner where three of a 2x2 window are walkable and open the fourth.
  let done = false;
  for (let y = 1; y < H - 2 && !done; y++) {
    for (let x = 1; x < W - 2 && !done; x++) {
      const win = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]];
      const walls = win.filter(([a, b]) => g[b][a] === '#');
      if (walls.length === 1 && win.every(([a, b]) => g[b][a] === '#' || isW(g[b][a]))) {
        const [a, b] = walls[0];
        g[b][a] = '.';
        done = true;
      }
    }
  }
  strictEqual(done, true);
  strictEqual(checkMaze(withGrid(g)).noOpenBlocks, false);
});

test('noOpenBlocks rule: malformed input returns false, never throws', () => {
  strictEqual(checkMaze(null).noOpenBlocks, false);
  strictEqual(checkMaze({ grid: 5 }).noOpenBlocks, false);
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
