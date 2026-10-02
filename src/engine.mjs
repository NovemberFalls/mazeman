/**
 * Core Pac-Man gameplay engine. Pure functions, no external dependencies.
 * Browser-safe ES module.
 */
import { WIDTH, HEIGHT, isWalkable as rulesIsWalkable } from './rules.mjs';
import { generateMaze } from './maze.mjs';

/* ------------------------------------------------------------------ */
/*  Speed table — strictly increasing, capped                          */
/* ------------------------------------------------------------------ */
export function speedForLevel(level) {
  return Math.min(8 + (level - 1) * 0.5, 10);
}

/* ------------------------------------------------------------------ */
/*  Lightweight PRNG counter stored in state                           */
/* ------------------------------------------------------------------ */
function nextRng(rng) {
  return (rng + 1) & 0x7fffffff;
}

/* ------------------------------------------------------------------ */
/*  Direction delta lookup                                           */
/* ------------------------------------------------------------------ */
const DIR_DX = { left: -1, right: 1, up: 0, down: 0 };
const DIR_DY = { left: 0, right: 0, up: -1, down: 1 };

/* ------------------------------------------------------------------ */
/*  Walkable check — uses LIVE grid (pellets eaten → ' ' still walkable) */
/* ------------------------------------------------------------------ */
function canMoveTo(grid, x, y) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  return rulesIsWalkable(grid[y][x]);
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
/*  INTERNAL — eat pellet at (px, py)                                  */
/* ------------------------------------------------------------------ */
function eatAt(grid, state, px, py) {
  const x = Math.round(px);
  const y = Math.round(py);
  const ch = grid[y][x];
  if (ch === '.') {
    grid[y] = grid[y].substring(0, x) + ' ' + grid[y].substring(x + 1);
    state.pelletsLeft--;
    state.score += 10;
    return true;
  }
  if (ch === 'o') {
    grid[y] = grid[y].substring(0, x) + ' ' + grid[y].substring(x + 1);
    state.pelletsLeft--;
    state.score += 50;
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/*  STEP — pure, no mutation of arguments                              */
/* ------------------------------------------------------------------ */
export function step(state, input, dt) {
  const { status } = state;

  if (status === 'ready') {
    return { ...state, time: state.time + dt };
  }

  if (status === 'gameover') {
    return state;
  }

  const grid = state.grid.map((r) => r);
  const p = { ...state.pacman };

  const subDt = 0.05;
  const steps = Math.ceil(dt / subDt);
  const subDtActual = dt / steps;

  for (let s = 0; s < steps; s++) {
    const speed = speedForLevel(state.level);
    const subStartX = Math.round(p.x);
    const subStartY = Math.round(p.y);
    let remaining = speed * subDtActual;

    while (remaining > 0) {
      const x = Math.round(p.x);
      const y = Math.round(p.y);

      // Eat pellet at current position
      eatAt(grid, state, p.x, p.y);

      // Determine current direction
      let curDir = p.dir;
      if (curDir === null && input.dir) {
        curDir = input.dir;
        p.dir = input.dir;
      }

      // Immediate reversal check
      let reversed = false;
      if (input.dir && input.dir !== p.dir) {
        const revMap = { left: 'right', right: 'left', up: 'down', down: 'up' };
        if (revMap[input.dir] === p.dir) {
          p.dir = input.dir;
          curDir = input.dir;
          p.nextDir = null;
          reversed = true;
        }
      }

      // Try moving forward in curDir
      const ddx = DIR_DX[curDir] ?? 0;
      const ddy = DIR_DY[curDir] ?? 0;
      const nx = x + ddx;
      const ny = y + ddy;
      let wx = nx, wy = ny;
      if (p.y === state.maze.tunnelRow) {
        if (wx < 0) wx = WIDTH - 1;
        else if (wx >= WIDTH) wx = 0;
      }

      let moved = false;
      if (canMoveTo(grid, wx, wy)) {
        p.x = wx;
        p.y = wy;
        remaining -= 1;
        moved = true;
      }

      // Forward blocked — try buffered nextDir
      if (!moved && !reversed && p.nextDir) {
        p.dir = p.nextDir;
        p.nextDir = null;
        curDir = p.dir;

        const tDx = DIR_DX[curDir] ?? 0;
        const tDy = DIR_DY[curDir] ?? 0;
        const tn = x + tDx;
        const tm = y + tDy;
        let twx = tn, twy = tm;
        if (p.y === state.maze.tunnelRow) {
          if (twx < 0) twx = WIDTH - 1;
          else if (twx >= WIDTH) twx = 0;
        }

        if (canMoveTo(grid, twx, twy)) {
          p.x = twx;
          p.y = twy;
          remaining -= 1;
          moved = true;
        }
      }

      // Stuck — break
      if (!moved) {
        break;
      }
    }

    // Pac-Man moved to a new tile but loop exited because remaining <= 0
    // — eat at the final position
    const fx = Math.round(p.x);
    const fy = Math.round(p.y);
    if (fx !== subStartX || fy !== subStartY) {
      eatAt(grid, state, p.x, p.y);
    }
  }

  state.grid = grid;

  // Level clear
  if (state.pelletsLeft === 0) {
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
      score: state.score,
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
      rng: state.rng,
    };
  }

  return {
    seed: state.seed,
    level: state.level,
    maze: state.maze,
    grid,
    pelletsLeft: state.pelletsLeft,
    score: state.score,
    lives: state.lives,
    status,
    pacman: p,
    ghosts: [],
    time: state.time + dt,
    rng: nextRng(state.rng),
  };
}
