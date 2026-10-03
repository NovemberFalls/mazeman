import { test } from 'node:test';
import { ok, strictEqual } from 'node:assert';
import { createGame, step } from '../src/engine.mjs';

/* A turn key pressed just after Pac-Man passed a junction still takes that junction:
   he steps back to the tile centre and turns there, instead of running on to the next one. */
test('late turn — a key just after a junction still turns at that junction', () => {
  const DT = 1 / 240;
  let found = 0;
  for (const seed of [1, 7, 42]) {
    for (const first of ['left', 'right']) {
      let s = step(createGame(seed, { ghosts: false }), { dir: first }, DT);
      for (let i = 0; i < 2000 && found < 6; i++) {
        s = step(s, { dir: null }, DT);
        if (s.pacman.dir !== first) break;
        const frac = Math.abs(s.pacman.x - Math.round(s.pacman.x));
        const past = first === 'right' ? s.pacman.x > Math.round(s.pacman.x) : s.pacman.x < Math.round(s.pacman.x);
        if (!(past && frac > 0.05 && frac < 0.4)) continue;
        const cx = Math.round(s.pacman.x);
        for (const want of ['up', 'down']) {
          // Only junctions where that turn is open at the centre just passed.
          const ny = Math.round(s.pacman.y) + (want === 'up' ? -1 : 1);
          const ch = s.maze.grid[ny]?.[cx];
          if (ch !== '.' && ch !== 'o' && ch !== ' ') continue;
          let probe = step(s, { dir: want }, DT);
          for (let k = 0; k < 60; k++) probe = step(probe, { dir: null }, DT);
          strictEqual(probe.pacman.dir, want, `seed ${seed}: turned ${want}`);
          strictEqual(probe.pacman.x, cx, `seed ${seed}: turned ${want} at column ${cx}, the junction just passed`);
          found++;
        }
      }
    }
  }
  ok(found > 0, 'at least one late turn was exercised');
});
