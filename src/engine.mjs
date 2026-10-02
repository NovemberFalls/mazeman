/**
 * Core Pac-Man gameplay engine. Pure functions, no external dependencies.
 * Browser-safe ES module.
 *
 * Movement is EXACT: Pac-Man's position is an integer tile (tx, ty) plus an
 * integer offset (ox, oy) in 1/UNITS of a tile. At most one offset is non-zero
 * and |offset| <= UNITS/2, so (tx, ty) is always the nearest tile. Turns
 * (including buffered nextDir), eating and wall stops happen only at exact
 * tile centres; walls are checked on tile adjacency; the tunnel wrap is an
 * exact tile transition. pacman.x / pacman.y are derived floats for rendering.
 */
import { WIDTH, HEIGHT, isWalkable as rulesIsWalkable } from './rules.mjs';
import { generateMaze } from './maze.mjs';

export const UNITS = 1 << 20; // power of two: ox / UNITS is an exact float
const HALF = UNITS / 2;

/* Speed table — strictly increasing, capped at 10 tiles/sec */
export function speedForLevel(level) {
  return Math.min(8 + (level - 1) * 0.5, 10);
}

/* Seeded PRNG step (integer state) */
function nextRng(rng) {
  let s = (rng + 0x6d2b79f5) | 0;
  s = ((s ^ (s >>> 16)) * 0x45d9f3b) | 0;
  s = ((s ^ (s >>> 16)) * 0x45d9f3b) | 0;
  s = (s ^ (s >>> 16)) | 0;
  return (s >>> 0) & 0x7fffffff;
}

const DIR_DX = { left: -1, right: 1, up: 0, down: 0 };
const DIR_DY = { left: 0, right: 0, up: -1, down: 1 };
const REVERSE = { left: 'right', right: 'left', up: 'down', down: 'up' };

function tileOpen(grid, x, y) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  return rulesIsWalkable(grid[y][x]);
}

/** Neighbour tile in dir with exact tunnel wrap; null if off-grid. */
function neighbour(maze, tx, ty, dir) {
  let nx = tx + DIR_DX[dir];
  const ny = ty + DIR_DY[dir];
  if (ny === maze.tunnelRow && (nx < 0 || nx >= WIDTH)) nx = (nx + WIDTH) % WIDTH;
  if (nx < 0 || nx >= WIDTH || ny < 0 || ny >= HEIGHT) return null;
  return { x: nx, y: ny };
}

function canGo(grid, maze, tx, ty, dir) {
  if (!dir || !(dir in DIR_DX)) return false;
  const n = neighbour(maze, tx, ty, dir);
  return n !== null && tileOpen(grid, n.x, n.y);
}

function wrapTile(e, maze) {
  if (e.ty === maze.tunnelRow) e.tx = ((e.tx % WIDTH) + WIDTH) % WIDTH;
}

/** Exact -> render floats. x stays in [-0.5, WIDTH-0.5). */
function toFloat(e) {
  return { x: e.tx + e.ox / UNITS, y: e.ty + e.oy / UNITS };
}

/** Exact position of a pacman record: stored integers if consistent, else quantised x/y. */
function decode(p) {
  if (Number.isInteger(p.tx) && Number.isInteger(p.ty) &&
      Number.isInteger(p.ox) && Number.isInteger(p.oy)) {
    const f = toFloat(p);
    if (f.x === p.x && f.y === p.y) return { tx: p.tx, ty: p.ty, ox: p.ox, oy: p.oy };
  }
  const tx = Math.round(p.x), ty = Math.round(p.y);
  let ox = Math.round((p.x - tx) * UNITS), oy = Math.round((p.y - ty) * UNITS);
  if (ox !== 0 && oy !== 0) { if (Math.abs(ox) >= Math.abs(oy)) oy = 0; else ox = 0; }
  const e = { tx, ty, ox, oy };
  normalise(e, null);
  return e;
}

/** Keep offsets in [-HALF, HALF) by moving to the nearer tile. */
function normalise(e, maze) {
  if (e.ox >= HALF) { e.tx += 1; e.ox -= UNITS; } else if (e.ox < -HALF) { e.tx -= 1; e.ox += UNITS; }
  if (e.oy >= HALF) { e.ty += 1; e.oy -= UNITS; } else if (e.oy < -HALF) { e.ty -= 1; e.oy += UNITS; }
  if (maze) wrapTile(e, maze);
}

/** Eat pellet at an exact tile; mutates only the local grid copy. */
function eatAt(grid, x, y, counters) {
  const ch = grid[y][x];
  if (ch !== '.' && ch !== 'o') return;
  grid[y] = grid[y].substring(0, x) + ' ' + grid[y].substring(x + 1);
  counters.eaten++;
  counters.addedScore += ch === 'o' ? 50 : 10;
}

/** Advance exactly `units`. mv = { e, dir, nextDir } is a local working copy. */
function movePacman(grid, maze, mv, units, counters) {
  const e = mv.e;
  let remaining = units;
  for (let guard = 0; guard < 4 * WIDTH * HEIGHT; guard++) {
    if (e.ox === 0 && e.oy === 0) {
      eatAt(grid, e.tx, e.ty, counters);
      if (mv.nextDir && canGo(grid, maze, e.tx, e.ty, mv.nextDir)) {
        mv.dir = mv.nextDir;
        mv.nextDir = null;
      }
      if (mv.nextDir === mv.dir) mv.nextDir = null;
      if (remaining <= 0 || !canGo(grid, maze, e.tx, e.ty, mv.dir)) return;
    }
    if (remaining <= 0) return;
    const horiz = DIR_DX[mv.dir] !== 0;
    const d = horiz ? DIR_DX[mv.dir] : DIR_DY[mv.dir];
    const o = horiz ? e.ox : e.oy;
    // Exact distance to the next tile centre in direction d
    const toCentre = (o === 0 || Math.sign(o) === d) ? UNITS - Math.abs(o) : Math.abs(o);
    const s = Math.min(remaining, toCentre);
    if (horiz) e.ox += d * s; else e.oy += d * s;
    remaining -= s;
    if (Math.abs(e.ox) === UNITS) { e.tx += Math.sign(e.ox); e.ox = 0; wrapTile(e, maze); }
    else if (Math.abs(e.oy) === UNITS) { e.ty += Math.sign(e.oy); e.oy = 0; }
    else normalise(e, maze);
  }
  throw new Error('movePacman: no progress');
}

function countPellets(grid) {
  let n = 0;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const c = grid[y][x];
      if (c === '.' || c === 'o') n++;
    }
  }
  return n;
}

export function createGame(seed = 1, options = {}) {
  const level = options.level != null ? options.level : 1;
  const maze = generateMaze(seed);
  return {
    seed,
    level,
    maze,
    grid: maze.grid.slice(),
    pelletsLeft: countPellets(maze.grid),
    score: 0,
    lives: 3,
    status: 'playing',
    pacman: {
      x: maze.spawn.x, y: maze.spawn.y, dir: null, nextDir: null,
      tx: maze.spawn.x, ty: maze.spawn.y, ox: 0, oy: 0,
    },
    ghosts: [],
    time: 0,
    rng: nextRng(seed >>> 0),
  };
}

/** Pure: never mutates its arguments, returns a NEW state. */
export function step(state, input, dt) {
  if (state.status === 'gameover') return state;

  const grid = state.grid.slice();
  const e = decode(state.pacman);
  const mv = { e, dir: state.pacman.dir || null, nextDir: state.pacman.nextDir || null };
  const want = input && input.dir in DIR_DX ? input.dir : null;

  // Reversal applies immediately (it keeps the axis); anything else is buffered.
  if (want) {
    if (mv.dir && want === REVERSE[mv.dir]) { mv.dir = want; mv.nextDir = null; }
    else if (want === mv.dir) mv.nextDir = null;
    else mv.nextDir = want;
  }

  const speed = speedForLevel(state.level);
  const subSteps = Math.max(1, Math.ceil(dt / 0.05));
  const total = Math.max(0, Math.round(speed * dt * UNITS));
  const counters = { addedScore: 0, eaten: 0 };
  let rng = state.rng;
  let travelled = 0;
  for (let i = 0; i < subSteps; i++) {
    const target = Math.round(total * (i + 1) / subSteps);
    movePacman(grid, state.maze, mv, target - travelled, counters);
    travelled = target;
    rng = nextRng(rng);
  }

  const finalScore = state.score + counters.addedScore;
  const finalPellets = state.pelletsLeft - counters.eaten;

  if (finalPellets <= 0) {
    const next = createGame(state.seed + 1, { level: state.level + 1 });
    return { ...next, score: finalScore, lives: state.lives, time: state.time + dt, rng };
  }

  const f = toFloat(e);
  return {
    seed: state.seed,
    level: state.level,
    maze: state.maze,
    grid,
    pelletsLeft: finalPellets,
    score: finalScore,
    lives: state.lives,
    status: state.status,
    pacman: { x: f.x, y: f.y, dir: mv.dir, nextDir: mv.nextDir, tx: e.tx, ty: e.ty, ox: e.ox, oy: e.oy },
    ghosts: [],
    time: state.time + dt,
    rng,
  };
}
