/**
 * Independent contract verification (verifier, not the worker's test).
 * Run: node qa/evidence/T-46ea4eae26/verify_contract.mjs
 * Proves: RULES shape/order, exports, isWalkable domain, checkMaze/walkableNeighbours
 * never throw on malformed input, tunnel-row wrap semantics, and the fixture passes
 * all 8 rules. Exits 0 only on full success.
 */
import { deepStrictEqual, strictEqual } from 'node:assert/strict';
import { WIDTH, HEIGHT, isWalkable, walkableNeighbours, RULES, checkMaze } from '../../../src/rules.mjs';
import { MAZE } from '../../../test/fixtures/valid-maze.mjs';

// --- Constants & RULES shape ---------------------------------------------
strictEqual(WIDTH, 28);
strictEqual(HEIGHT, 31);
strictEqual(RULES.length, 8);
deepStrictEqual(RULES.map((r) => r.id), [
  'size', 'symmetric', 'connected', 'noDeadEnds',
  'oneTunnel', 'ghostHouse', 'powerPellets', 'pelletCount',
]);
RULES.forEach((r) => {
  strictEqual(typeof r.description, 'string');
  strictEqual(typeof r.check, 'function');
  strictEqual(typeof r.check({}), 'boolean'); // never-throw probe inside RULES
});
console.log('[ok] WIDTH/HEIGHT, 8 RULES in exact order, all checks are functions');

// --- isWalkable: '.' 'o' ' ' only ------------------------------------------
for (const ch of ['.', 'o', ' ']) strictEqual(isWalkable(ch), true);
for (const ch of ['#', 'G', '-', 'x', '', null, undefined, 0, {}])
  strictEqual(isWalkable(ch), false);
console.log('[ok] isWalkable true only for ".", "o", " "');

// --- Valid fixture passes all 8 rules ---------------------------------------
const res = checkMaze(MAZE);
for (const rule of RULES) strictEqual(res[rule.id], true);
strictEqual(Object.keys(res).length, 8);
console.log('[ok] valid fixture passes all 8 rules; checkMaze returns 8 booleans');

// --- checkMaze must NEVER throw on malformed input --------------------------
const wallRow = '#'.repeat(28);
const wallGrid = Array(31).fill(wallRow);
const malformed = [
  null, undefined, 42, 'a string', [], {},
  { grid: 'notanarray' },
  { grid: [1, 2, 3] },
  { grid: null },
  { grid: undefined },
  { grid: {} },
  { grid: wallGrid.slice(0, 27) },            // 27 rows
  { grid: wallGrid.map((r) => r.repeat(2)) }, // 56-char rows
  { grid: wallGrid.map((r) => r.slice(0, 27)) }, // 27-char rows
  { width: '28', height: 31, grid: wallGrid, tunnelRow: 22 },
  { width: NaN, height: 31, grid: wallGrid, tunnelRow: 22 },
  { grid: wallGrid.map((r, y) => (y === 0 ? 'z'.repeat(28) : r)), spawn: { x: 5, y: 5 }, tunnelRow: 22 }, // illegal char
  { grid: wallGrid, spawn: 'nope' },
  { grid: wallGrid, spawn: { x: 'x', y: 'y' } },
  { grid: wallGrid, spawn: { x: 5, y: 5 }, tunnelRow: '22' },
  { grid: wallGrid, spawn: { x: 5, y: 5 }, tunnelRow: 99 },
  { grid: wallGrid, spawn: { x: 5, y: 5 }, tunnelRow: 0 },
  { grid: wallGrid, spawn: { x: 5, y: 5 }, tunnelRow: -5 },
  { grid: wallGrid, spawn: { x: 5, y: 5 }, tunnelRow: 22, spawn: 12 }, // spawn overwritten scalar
  { grid: [Array(28).fill('#').join('')].concat(Array(30).fill(''.join(''))) },
  { grid: Array(31).fill(wallRow).map((r, y) => y % 5 === 0 ? r + '!!' : r) },
  { grid: Array(31).fill(wallRow).map((r) => r.replace('#', 'x')) },
  { grid: Array(31).fill(wallRow), spawn: {}, tunnelRow: 22 },
];
for (const m of malformed) {
  const out = checkMaze(m); // <-- would throw if any checker threw uncaught
  if (!out || typeof out !== 'object') throw new Error(`checkMaze bad shape for: ${String(m)}`);
  for (const rule of RULES)
    if (typeof out[rule.id] !== 'boolean')
      throw new Error(`non-boolean for ${rule.id} on: ${String(m)}`);
}
console.log(`[ok] checkMaze never threw on ${malformed.length} malformed inputs; always 8 booleans`);

// --- walkableNeighbours must never throw -------------------------------------
for (const m of [null, undefined, 42, {}, { grid: null }, { grid: 'x' }])
  walkableNeighbours(m, 0, 0); // must not throw
walkableNeighbours(MAZE, -1, -1);
walkableNeighbours(MAZE, 28, 31);
walkableNeighbours({ grid: Array(31).fill(wallRow), tunnelRow: 'x' }, 0, 22);
console.log('[ok] walkableNeighbours never threw on malformed inputs');

// --- tunnel-row wrap semantics -------------------------------------------------
const t = MAZE.tunnelRow;
const has = (arr, x, y) => arr.some((n) => n.x === x && n.y === y);
strictEqual(has(walkableNeighbours(MAZE, 0, t), 27, t), true);  // left edge -> right edge
strictEqual(has(walkableNeighbours(MAZE, 27, t), 0, t), true);  // right edge -> left edge
strictEqual(has(walkableNeighbours(MAZE, 0, t), 1, t), true);   // normal right neighbour
strictEqual(has(walkableNeighbours(MAZE, 27, t), 26, t), true); // normal left neighbour
strictEqual(has(walkableNeighbours(MAZE, 0, t + 1), 27, t + 1), false);  // no wrap below tunnel
strictEqual(has(walkableNeighbours(MAZE, 27, t - 1), 0, t - 1), false);  // no wrap above tunnel
strictEqual(has(walkableNeighbours(MAZE, 1, t), 27, t), false);          // non-edge no wrap
// returned neighbours are well-formed walkable in-grid tiles
for (const pos of [[0, t], [1, t], [26, t], [27, t], [5, 5], [0, 0]]) {
  for (const n of walkableNeighbours(MAZE, ...pos)) {
    strictEqual(Number.isInteger(n.x) && Number.isInteger(n.y), true);
    strictEqual(n.x >= 0 && n.x < 28 && n.y >= 0 && n.y < 31, true);
    strictEqual(isWalkable(MAZE.grid[n.y][n.x]), true);
  }
}
console.log(`[ok] tunnel wrap only on row ${t}, both directions; no off-tunnel wrap; all neighbours walkable`);

// --- fixture counts independently ----------------------------------------------
let dots = 0, o = 0;
for (const row of MAZE.grid) for (const c of row) {
  if (c === '.') dots++;
  if (c === 'o') o++;
}
strictEqual(MAZE.grid.length, 31);
for (const r of MAZE.grid) strictEqual(r.length, 28);
strictEqual(dots, 248);        // 220 <= 248 <= 260
strictEqual(o, 4);
const px = (x, y) => MAZE.grid[y][x];
strictEqual(px(3, 3), 'o'); strictEqual(px(24, 3), 'o');
strictEqual(px(3, 27), 'o'); strictEqual(px(24, 27), 'o');
console.log(`[ok] fixture: 31x28, ${dots} dots, ${o} power pellets in the four corners`);

console.log('\nALL CONTRACT CHECKS PASSED (verifier)');
