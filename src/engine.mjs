/**
 * Core Pac-Man gameplay engine. Pure functions, no external dependencies.
 * Browser-safe ES module.
 *
 * Movement is continuous: Pac-Man advances speedForLevel(level)*dt tiles
 * as floats within each sub-step, turning, eating and stopping at walls
 * at tile centres (integer x or y depending on direction).
 */
import { WIDTH, HEIGHT, isWalkable as rulesIsWalkable } from './rules.mjs';
import { generateMaze } from './maze.mjs';

/* ------------------------------------------------------------------ */
/*  Speed table — strictly increasing, capped at 10 tiles/sec         */
/* ------------------------------------------------------------------ */
export function speedForLevel(level) {
  return Math.min(8 + (level - 1) * 0.5, 10);
}

/* ------------------------------------------------------------------ */
/*  Lightweight seeded PRNG                                           */
/* ------------------------------------------------------------------ */
function nextRng(rng) {
  let s = (rng + 0x6d2b79f5) | 0;
  s = ((s ^ (s >>> 16)) * 0x45d9f3b) | 0;
  s = ((s ^ (s >>> 16)) * 0x45d9f3b) | 0;
  s = (s ^ (s >>> 16)) | 0;
  return (s >>> 0) & 0x7fffffff;
}

/* ------------------------------------------------------------------ */
/*  Direction delta lookup                                            */
/* ------------------------------------------------------------------ */
const DIR_DX = { left: -1, right: 1, up: 0, down: 0 };
const DIR_DY = { left: 0, right: 0, up: -1, down: 1 };
const REVERSE = { left: 'right', right: 'left', up: 'down', down: 'up' };

/* ------------------------------------------------------------------ */
/*  Walkable check — uses LIVE grid (eaten pellets become ' ')        */
/* ------------------------------------------------------------------ */
function canMoveTo(grid, x, y) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  return rulesIsWalkable(grid[y][x]);
}

/* ------------------------------------------------------------------ */
/*  CREATE GAME                                                        */
/* ------------------------------------------------------------------ */
export function createGame(seed = 1, options = {}) {
  const level   = options.level != null ? options.level : 1;
  const maze    = generateMaze(seed);

  let pelletsLeft = 0;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const c = maze.grid[y][x];
      if (c === '.' || c === 'o') pelletsLeft++;
    }
  }

  return {
    seed,
    level,
    maze,
    grid: maze.grid.slice(),
    pelletsLeft,
    score: 0,
    lives: 3,
    status: 'playing',
    pacman: {
      x: maze.spawn.x,
      y: maze.spawn.y,
      dir: null,
      nextDir: null,
    },
    ghosts: [],
    time: 0,
    rng: 42,
  };
}

/* ------------------------------------------------------------------ */
/*  INTERNAL — eat pellet at tile centre, mutates only grid           */
/* ------------------------------------------------------------------ */
function eatAt(grid, px, py, counters) {
  const x = Math.round(px);
  const y = Math.round(py);
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const ch = grid[y][x];
  if (ch !== '.' && ch !== 'o') return;
  grid[y] = grid[y].substring(0, x) + ' ' + grid[y].substring(x + 1);
  counters.eaten++;
  counters.addedScore += ch === 'o' ? 50 : 10;
}

/* ------------------------------------------------------------------ */
/*  INTERNAL — get tile ahead of (cx,cy) in dir, handling tunnel wrap */
/* ------------------------------------------------------------------ */
function aheadTile(grid, maze, cx, cy, dir) {
  const dx = DIR_DX[dir] || 0;
  const dy = DIR_DY[dir] || 0;
  let ax = cx + dx, ay = cy + dy;
  // Tunnel wrap on the tunnel row
  if (cy === maze.tunnelRow || ay === maze.tunnelRow) {
    if (ay === maze.tunnelRow && (ax < 0 || ax >= WIDTH)) {
      ax = ax < 0 ? WIDTH - 1 : 0;
    }
  }
  return canMoveTo(grid, ax, ay);
}

/* ------------------------------------------------------------------ */
/*  CONTINUOUS MOVEMENT — sub-stepping for safe large dt              */
/* ------------------------------------------------------------------ */
function movePacman(grid, p, maze, dir, inputDir, dist, counters) {
  if (dist <= 0) return dir;

  let curDir = dir;
  let remaining = dist;
  const EPS = 1e-9;

  while (remaining > 0) {
    // Compute deltas from CURRENT direction (may have changed via turn)
    const dx = DIR_DX[curDir] || 0;
    const dy = DIR_DY[curDir] || 0;

    // Find next integer centre in current direction
    const axis = dx !== 0 ? 'x' : 'y';
    const coord = axis === 'x' ? p.x : p.y;
    let nextC;
    if (curDir === 'right' || curDir === 'down') {
      nextC = Math.ceil(coord);
    } else {
      nextC = Math.floor(coord);
    }

    const distToCentre = Math.abs(nextC - coord);

    if (distToCentre < EPS) {
      // =============================================================
      // We ARE at a tile centre — eat, check turn, check wall ahead
      // =============================================================

      // Eat pellet at this centre
      eatAt(grid, p.x, p.y, counters);

      // Handle immediate reversal
      if (inputDir && inputDir === REVERSE[curDir]) {
        curDir = inputDir;
        inputDir = null;
      }

      // Check for buffered turn (only if not a reversal, only once)
      if (inputDir && inputDir !== REVERSE[curDir]) {
        const ndx = DIR_DX[inputDir] || 0;
        const ndy = DIR_DY[inputDir] || 0;
        // Turn check uses the centre coordinates (integer)
        const tcx = Math.round(p.x);
        const tcy = Math.round(p.y);
        if (canMoveTo(grid, tcx + ndx, tcy + ndy)) {
          curDir = inputDir;
          inputDir = null;
        }
      }

      // Check if we can continue in current direction
      const rcx = Math.round(p.x);
      const rcy = Math.round(p.y);
      if (aheadTile(grid, maze, rcx, rcy, curDir)) {
        // Wall not ahead — advance past centre by tiny epsilon,
        // consuming 0 distance so next iteration finds next centre
        p.x += dx * EPS;
        p.y += dy * EPS;
      } else {
        // Wall directly ahead — STOP at this centre
        remaining = 0;
      }
    } else if (distToCentre <= remaining) {
      // =============================================================
      // Can reach the next centre
      // =============================================================
      p.x = dx !== 0 ? nextC : p.x;
      p.y = dy !== 0 ? nextC : p.y;
      remaining -= distToCentre;

      // Eat pellet at centre
      eatAt(grid, p.x, p.y, counters);

      // Handle immediate reversal
      if (inputDir && inputDir === REVERSE[curDir]) {
        curDir = inputDir;
        inputDir = null;
      }

      // Check for buffered turn (only if not a reversal)
      if (inputDir && inputDir !== REVERSE[curDir]) {
        const ndx = DIR_DX[inputDir] || 0;
        const ndy = DIR_DY[inputDir] || 0;
        if (canMoveTo(grid, p.x + ndx, p.y + ndy)) {
          curDir = inputDir;
          inputDir = null;
        }
      }
    } else {
      // =============================================================
      // Can't reach next centre — move remaining distance as float
      // =============================================================
      p.x += dx * remaining;
      p.y += dy * remaining;
      remaining = 0;
    }
  }

  // Tunnel wrap at final position
  if (p.y === maze.tunnelRow && (p.x < 0 || p.x >= WIDTH)) {
    p.x = p.x < 0 ? WIDTH - 1 : 0;
  }

  return curDir;
}

/* ------------------------------------------------------------------ */
/*  STEP — pure, never mutates its arguments, returns a NEW state     */
/* ------------------------------------------------------------------ */
export function step(state, input, dt) {
  const status = state.status;

  // Game over — return state unchanged
  if (status === 'gameover') return state;

  // Never write to input: copy grid, copy pacman
  const grid       = state.grid.map(r => r);
  const p          = { x: state.pacman.x, y: state.pacman.y,
                       dir: state.pacman.dir, nextDir: state.pacman.nextDir };
  const score      = state.score;
  const pelletsLeft = state.pelletsLeft;
  let   rng        = state.rng;
  let   direction  = p.dir;

  // Sub-step: divide dt into 50ms slices (safe up to dt=0.25 s)
  const subDt      = 0.05;
  const subSteps   = Math.max(1, Math.ceil(dt / subDt));
  const subDtActual = dt / subSteps;

  // Track accumulated score/pellets across sub-steps
  const acc = { addedScore: 0, eaten: 0 };

  for (let i = 0; i < subSteps; i++) {
    const speed   = speedForLevel(state.level);
    const dist    = speed * subDtActual;

    // Initialise direction from input if we have none
    if (direction === null && input.dir) {
      direction = input.dir;
    }

    if (direction !== null) {
      const counters = { addedScore: 0, eaten: 0 };
      direction = movePacman(grid, p, state.maze,
                             direction, input.dir, dist, counters);
      acc.addedScore += counters.addedScore;
      acc.eaten += counters.eaten;
    }

    rng = nextRng(rng);
  }

  // Determine nextDir for the returned state:
  // - If input.dir is an immediate reversal → no nextDir (reversal consumed)
  // - If input.dir was buffered and CONSUMED (turn applied) → no nextDir
  // - If input.dir was buffered and NOT consumed → nextDir = input.dir
  let nextDir = null;
  if (input.dir) {
    const initialDir = state.pacman.dir;
    const isReversal = (initialDir !== null &&
                        input.dir === REVERSE[initialDir]);
    if (isReversal) {
      nextDir = null;
    } else if (direction !== initialDir) {
      // Direction changed → turn was applied, consumed
      nextDir = null;
    } else {
      // Direction unchanged → turn not open, buffer it
      nextDir = input.dir;
    }
  }

  const finalDir = direction || null;
  const newPacman = {
    x: p.x, y: p.y,
    dir: finalDir,
    nextDir,
  };

  // Level clear
  const finalScore      = score + acc.addedScore;
  const finalPellets    = pelletsLeft - acc.eaten;

  if (finalPellets === 0) {
    const newSeed  = state.seed + 1;
    const newMaze  = generateMaze(newSeed);
    let newPellets = 0;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const c = newMaze.grid[y][x];
        if (c === '.' || c === 'o') newPellets++;
      }
    }
    return {
      seed: newSeed,
      level: state.level + 1,
      maze: newMaze,
      grid: newMaze.grid.slice(),
      pelletsLeft: newPellets,
      score: finalScore,
      lives: state.lives,
      status: 'playing',
      pacman: {
        x: newMaze.spawn.x,
        y: newMaze.spawn.y,
        dir: null,
        nextDir: null,
      },
      ghosts: [],
      time: 0,
      rng,
    };
  }

  // Return a fresh state (never mutated input)
  return {
    seed: state.seed,
    level: state.level,
    maze: state.maze,
    grid,
    pelletsLeft: finalPellets,
    score: finalScore,
    lives: state.lives,
    status,
    pacman: newPacman,
    ghosts: [],
    time: state.time + dt,
    rng,
  };
}
