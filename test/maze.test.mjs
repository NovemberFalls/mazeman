import { test } from 'node:test';
import { strictEqual, deepStrictEqual, ok } from 'node:assert/strict';
import { generateMaze } from '../src/maze.mjs';
import { RULES, checkMaze, isWalkable } from '../src/rules.mjs';

const SEEDS = Array.from({ length: 1000 }, (_, i) => i + 1);
const MAZES = SEEDS.map((s) => generateMaze(s));

for (const rule of RULES) {
  test(`rule ${rule.id} holds for seeds 1..1000`, () => {
    const failing = SEEDS.filter((s, i) => !checkMaze(MAZES[i])[rule.id]);
    deepStrictEqual(failing, [], `rule ${rule.id} fails for seeds: ${failing.slice(0, 50).join(', ')}`);
  });
}

test('generateMaze is deterministic', () => {
  for (const s of SEEDS) deepStrictEqual(generateMaze(s), MAZES[s - 1], `seed ${s} differs between calls`);
});

test('at least 950 of 1000 grids are distinct', () => {
  const distinct = new Set(MAZES.map((m) => m.grid.join('\n'))).size;
  ok(distinct >= 950, `only ${distinct} distinct grids`);
});

test('no maze contains a 2x2 block of walkable tiles', () => {
  const bad = [];
  MAZES.forEach((m, i) => {
    for (let y = 0; y < 30; y++) for (let x = 0; x < 27; x++) {
      if ([m.grid[y][x], m.grid[y][x + 1], m.grid[y + 1][x], m.grid[y + 1][x + 1]].every(isWalkable)) {
        bad.push(SEEDS[i]); return;
      }
    }
  });
  deepStrictEqual(bad, [], `open 2x2 blocks in seeds: ${bad.slice(0, 50).join(', ')}`);
});

test('spawn is a blank tile on the centre line below the ghost house', () => {
  for (const m of MAZES) {
    ok(m.spawn.x === 13 || m.spawn.x === 14);
    strictEqual(m.grid[m.spawn.y][m.spawn.x], ' ');
    const houseBottom = m.grid.findLastIndex((r) => r.includes('G'));
    ok(m.spawn.y > houseBottom);
  }
});

test('returned object is plain JSON-serialisable data', () => {
  for (const m of MAZES.slice(0, 50)) deepStrictEqual(JSON.parse(JSON.stringify(m)), m);
  strictEqual(MAZES[0].width, 28);
  strictEqual(MAZES[0].height, 31);
  strictEqual(MAZES[0].seed, 1);
});
