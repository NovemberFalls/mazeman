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
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  return rulesIsWalkable(grid[y][x]);
}

/* ------------------------------------------------------------------ */
/*  Ahead check — handles tunnel wrap before checking wall            */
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
/*  CONTINUOUS MOVEMENT — sub-stepping for safe large dt              */
/* ------------------------------------------------------------------ */
function movePacman(grid, p, maze, dir, inputDir, dist, counters) {
  if (dist <= 0) return dir;

  let curDir = dir;
  let remaining = dist;
  const EPS = 1e-9;

  while (remaining > 0) {
    const dx = DIR_DX[curDir] || 0;
    const dy = DIR_DY[curDir] || 0;

    // Current coordinate in the movement axis
    const coord = dx !== 0 ? p.x : p.y;

    // Next integer centre in current direction
    let nextC;
    if (curDir === 'right' || curDir === 'down') {
      nextC = Math.ceil(coord);
    } else {
      nextC = Math.floor(coord);
    }

    // Distance from current position to the next centre
    const distToCentre = Math.abs(nextC - coord);

    // Snap coordinates to integers for grid indexing (BUG FIX 1)
    const snapX = Math.round(p.x);
    const snapY = Math.round(p.y);

    if (distToCentre < EPS) {
      // =============================================================
      // We ARE at a tile centre — eat, check turn, check wall ahead
      // =============================================================

      // Eat pellet at this centre (using snapped integer coords)
      eatAt(grid, snapX, snapY, counters);

      // Handle immediate reversal
      if (inputDir && inputDir === REVERSE[curDir]) {
        curDir = inputDir;
        inputDir = null;
      }

      // Check for buffered turn (only if not a reversal, FIX BUG 1)
      if (inputDir && inputDir !== REVERSE[curDir]) {
        const ndx = DIR_DX[inputDir] || 0;
        const ndy = DIR_DY[inputDir] || 0;
        // Use snapped integer coordinates for grid access
        if (canMoveTo(grid, snapX + ndx, snapY + ndy)) {
          curDir = inputDir;
          inputDir = null;
        }
      }

      // Tunnel wrap check (before wall check — Pac-Man enters tunnel)
      if (p.y === maze.tunnelRow && curDir === 'left' && p.x < 0) {
        p.x = WIDTH - 1;
      } else if (p.y === maze.tunnelRow && curDir === 'right' && p.x >= WIDTH) {
        p.x = 0;
      }

      // Check wall ahead
      if (aheadTile(grid, maze, snapX, snapY, curDir)) {
        // No wall — advance past centre by tiny epsilon
        // Add to CURRENT float position, not snapped integer
        p.x += dx * EPS;
        p.y += dy * EPS;
      } else {
        // Wall directly ahead — STOP at this centre, snap to integer
        p.x = snapX;
        p.y = snapY;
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

      // Check for buffered turn (FIX BUG 1: round before grid indexing)
      if (inputDir && inputDir !== REVERSE[curDir]) {
        const ndx = DIR_DX[inputDir] || 0;
        const ndy = DIR_DY[inputDir] || 0;
        const rcx = Math.round(p.x);
        const rcy = Math.round(p.y);
        if (canMoveTo(grid, rcx + ndx, rcy + ndy)) {
          curDir = inputDir;
          inputDir = null;
        }
      }

      // Tunnel wrap check
      if (p.y === maze.tunnelRow && curDir === 'left' && p.x < 0) {
        p.x = WIDTH - 1;
      } else if (p.y === maze.tunnelRow && curDir === 'right' && p.x >= WIDTH) {
        p.x = 0;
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

  // Final tunnel wrap (after loop exits)
  if (p.y === maze.tunnelRow && (p.x < 0 || p.x >= WIDTH)) {
    p.x = p.x < 0 ? WIDTH - 1 : 0;
  }

  return curDir;
}

/* ------------------------------------------------------------------ */
/*  CREATE GAME                                                        */
/* ------------------------------------------------------------------ */
export function createGame(seed = 1, options = {}) {
  const level = options.level != null ? options.level : 1;
  const maze = generateMaze(seed);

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
/*  STEP — pure, never mutates its arguments, returns a NEW state     */
/* ------------------------------------------------------------------ */
export function step(state, input, dt) {
  if (state.status === 'gameover') return state;

  // Never write to input: copy grid, copy pacman
  const grid = state.grid.map(r => r);
  const p = {
    x: state.pacman.x, y: state.pacman.y,
    dir: state.pacman.dir, nextDir: state.pacman.nextDir,
  };
  const score = state.score;
  const pelletsLeft = state.pelletsLeft;
  let rng = state.rng;
  const initialDir = state.pacman.dir;
  let direction = p.dir;

  // Sub-step: divide dt into 50ms slices (safe up to dt=0.25 s)
  const subDt = 0.05;
  const subSteps = Math.max(1, Math.ceil(dt / subDt));
  const subDtActual = dt / subSteps;
  const acc = { addedScore: 0, eaten: 0 };

  // Process input: determine if reversal and effective input
  // FIX BUG 2: read state.pacman.nextDir when input.dir is null
  const isReversal = (initialDir !== null && input.dir !== null &&
                      input.dir === REVERSE[initialDir]);

  let effInput = null;
  if (!isReversal) {
    if (input.dir !== null) {
      effInput = input.dir;
    } else if (p.nextDir !== null) {
      // No new input but a buffered turn exists — use it
      effInput = p.nextDir;
    }
  }
  // If reversal, effInput stays null (reversal is immediate, no turn check)

  // Apply immediate reversal if needed
  if (isReversal) {
    direction = input.dir;
    effInput = null;
  }

  for (let i = 0; i < subSteps; i++) {
    // If no direction yet, start moving in the effective input direction
    if (direction === null && effInput !== null) {
      direction = effInput;
    }

    const speed = speedForLevel(state.level);
    const dist = speed * subDtActual;

    if (direction !== null) {
      const counters = { addedScore: 0, eaten: 0 };
      direction = movePacman(grid, p, state.maze,
                             direction, effInput, dist, counters);
      acc.addedScore += counters.addedScore;
      acc.eaten += counters.eaten;
    }

    rng = nextRng(rng);
  }

  // Determine nextDir for the returned state
  const finalDir = direction || null;
  let nextDir = null;

  if (isReversal) {
    // Immediate reversal consumed — no nextDir
    nextDir = null;
  } else if (input.dir !== null && input.dir !== REVERSE[initialDir]) {
    // Non-reversal input was provided
    if (finalDir !== initialDir) {
      // Direction changed — turn was applied at centre, input consumed
      nextDir = null;
    } else {
      // Direction unchanged — turn not open, buffer it
      nextDir = input.dir;
    }
  } else if (input.dir === null && p.nextDir !== null && finalDir === initialDir) {
    // No new input, buffered turn still pending — persist it
    nextDir = p.nextDir;
  }

  const newPacman = {
    x: p.x, y: p.y,
    dir: finalDir,
    nextDir,
  };

  // Level clear
  const finalScore = score + acc.addedScore;
  const finalPellets = pelletsLeft - acc.eaten;

  if (finalPellets === 0) {
    const newSeed = state.seed + 1;
    const newMaze = generateMaze(newSeed);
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
    status: state.status,
    pacman: newPacman,
    ghosts: [],
    time: state.time + dt,
    rng,
  };
}
