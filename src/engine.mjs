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
const LATE_TURN_UNITS = Math.round(UNITS * 0.45); // how far past a centre a turn key still counts

/* Speed table — strictly increasing, capped at 10 tiles/sec */
export function speedForLevel(level) {
  return Math.min(8 + (level - 1) * 0.5, 10);
}

/* Ghost speed as fraction of Pac-Man speed */
const GHOST_NORMAL_MULT = 0.85;
const GHOST_FRIGHTENED_MULT = 0.65;
const GHOST_EATEN_MULT = 1.3;

export function ghostSpeed(state, mode) {
  const base = speedForLevel(state.level);
  if (mode === 'frightened') return base * GHOST_FRIGHTENED_MULT;
  if (mode === 'eaten') return base * GHOST_EATEN_MULT;
  return base * GHOST_NORMAL_MULT;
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

/* Ghost house bounds */
const G_HOUSE_ROW_MIN = 12, G_HOUSE_ROW_MAX = 13;
const G_HOUSE_COL_MIN = 10, G_HOUSE_COL_MAX = 17;
const DOOR_Y = 11;
const DOOR_XS = [13, 14];

function inGhostHouse(tx, ty) {
  return ty >= G_HOUSE_ROW_MIN && ty <= G_HOUSE_ROW_MAX &&
         tx >= G_HOUSE_COL_MIN && tx <= G_HOUSE_COL_MAX;
}

function isDoor(x, y) {
  return y === DOOR_Y && (x === DOOR_XS[0] || x === DOOR_XS[1]);
}

/** Is a tile walkable for ghost movement? Ghosts can use 'G', '.', 'o', ' '. */
function ghostTileOpen(grid, x, y) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  const ch = grid[y][x];
  return ch === 'G' || ch === '.' || ch === 'o' || ch === ' ';
}

/** Neighbour tile in dir with exact tunnel wrap; null if off-grid. */
function neighbour(maze, tx, ty, dir) {
  let nx = tx + DIR_DX[dir];
  const ny = ty + DIR_DY[dir];
  if (ny === maze.tunnelRow && (nx < 0 || nx >= WIDTH)) nx = (nx + WIDTH) % WIDTH;
  if (nx < 0 || nx >= WIDTH || ny < 0 || ny >= HEIGHT) return null;
  return { x: nx, y: ny };
}

/** Check: can Pac-Man move in direction? (only '.', 'o', ' ' walkable) */
function canGo(grid, maze, tx, ty, dir) {
  if (!dir || !(dir in DIR_DX)) return false;
  const n = neighbour(maze, tx, ty, dir);
  return n !== null && tileOpen(grid, n.x, n.y);
}

function tileOpen(grid, x, y) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return false;
  return rulesIsWalkable(grid[y][x]);
}

/** Can a ghost move in direction? (allows 'G'; door restricted by mode) */
function canGoGhost(grid, maze, tx, ty, dir, mode) {
  if (!dir || !(dir in DIR_DX)) return false;
  const n = neighbour(maze, tx, ty, dir);
  if (n === null) return false;
  // '-' door: only passable for ghosts in house mode (leaving) or eaten mode (returning)
  if (grid[n.y][n.x] === '-') return mode === 'house' || mode === 'eaten';
  // 'G' tiles (ghost house interior): only allowed for house/eaten mode
  if (grid[n.y][n.x] === 'G') {
    if (mode === 'house' || mode === 'eaten') return true;
    return false;
  }
  return ghostTileOpen(grid, n.x, n.y);
}

function wrapTile(e, maze) {
  if (e.ty === maze.tunnelRow) e.tx = ((e.tx % WIDTH) + WIDTH) % WIDTH;
}

/** Exact -> render floats. */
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
  if (ch === 'o') {
    counters.powerPelletsEaten++;
    counters.addedScore += 50;
  } else {
    counters.addedScore += 10;
  }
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

/* ------------------------------------------------------------------ */
/*  Ghost personality / scatter corners                                */
/* ------------------------------------------------------------------ */

const GHOST_DEFS = [
  { id: 'blinky', personality: 'chase',  releaseDelay: 0  },
  { id: 'pinky',  personality: 'ambush', releaseDelay: 3  },
  { id: 'inky',   personality: 'flank',  releaseDelay: 8  },
  { id: 'clyde',  personality: 'shy',    releaseDelay: 15 },
];

// Scatter phase corners (each ghost has its own distinct corner)
const SCATTER_CORNERS = {
  blinky: { x: 25, y: 27 },
  pinky:  { x: 2,  y: 27 },
  inky:   { x: 27, y: 1  },
  clyde:  { x: 0,  y: 1  },
};

// Scatter → chase phase durations in seconds (original Pac-Man)
const PHASE_DURATIONS = [7, 20, 7, 20, 5, 20, 5, Infinity];

// Release positions (just above ghost house door)
const RELEASE_POS = {
  blinky: { x: 13, y: 10, dir: null },
  pinky:  { x: 12, y: 10, dir: null },
  inky:   { x: 14, y: 10, dir: null },
  clyde:  { x: 15, y: 10, dir: null },
};

/* ------------------------------------------------------------------ */
/*  ghostTarget(state, ghostId) -> {x, y}                              */
/*  Pure: returns the target position for the named ghost based on its */
/*  personality, current mode, and maze. Exported for the renderer.    */
/* ------------------------------------------------------------------ */

export function ghostTarget(state, ghostId) {
  const ghost = state.ghosts.find(g => g.id === ghostId);
  if (!ghost) return { x: 13, y: 11 }; // door fallback

  const { mode, personality, tx, ty } = ghost;
  const pacman = state.pacman;
  const pTx = Math.round(pacman.x);
  const pTy = Math.round(pacman.y);

  if (mode === 'house') {
    return { x: 13, y: 10 };
  }
  if (mode === 'eaten') {
    return { x: 13, y: 12 }; // house center — ghost passes through door to enter
  }
  if (mode === 'frightened') {
    return { x: pTx, y: pTy };
  }

  if (mode === 'chase') {
    switch (personality) {
      case 'chase': // blinky — target Pac-Man's tile
        return { x: pTx, y: pTy };
      case 'ambush': // pinky — 4 tiles ahead of Pac-Man
        return {
          x: pTx + DIR_DX[pacman.dir || 'right'] * 4,
          y: pTy + DIR_DY[pacman.dir || 'right'] * 4,
        };
      case 'flank': { // inky — reflected through blinky's position
        const ahead = {
          x: pTx + DIR_DX[pacman.dir || 'right'] * 2,
          y: pTy + DIR_DY[pacman.dir || 'right'] * 2,
        };
        const blinky = state.ghosts.find(g => g.id === 'blinky');
        if (blinky) {
          return {
            x: 2 * ahead.x - blinky.tx,
            y: 2 * ahead.y - blinky.ty,
          };
        }
        return { x: pTx, y: pTy };
      }
      case 'shy': { // clyde — Pac-Man if >8 tiles, else scatter corner
        const dx = pTx - ghost.tx, dy = pTy - ghost.ty;
        if (dx * dx + dy * dy > 64) {
          return { x: pTx, y: pTy };
        }
        return { ...SCATTER_CORNERS[ghostId] };
      }
      default:
        return { x: pTx, y: pTy };
    }
  }

  // Scatter mode — each ghost targets its own corner
  return { ...SCATTER_CORNERS[ghostId] };
}

/** Calculate frightened timer duration for current level (6 s at L1, min 1 s). */
function frightTimerDuration(level) {
  return Math.max(6 - (level - 1) * 0.5, 1);
}

/* ------------------------------------------------------------------ */
/*  Ghost movement helpers (tile-to-tile, pure)                         */
/* ------------------------------------------------------------------ */

/**
 * Pick open neighbours of (tx, ty) excluding reverse direction.
 * Ghosts never reverse voluntarily — reverse is only allowed when
 * no other direction is open (forced at dead end).
 */
function getOpenDirs(grid, maze, tx, ty, dir, mode) {
  const reverse = dir ? REVERSE[dir] : null;
  const options = [];
  for (const d of ['left', 'right', 'up', 'down']) {
    if (d === reverse) continue; // never reverse voluntarily
    if (canGoGhost(grid, maze, tx, ty, d, mode)) options.push(d);
  }
  // If no option without reversing, allow reverse (forced at dead end)
  if (options.length === 0 && dir) {
    if (canGoGhost(grid, maze, tx, ty, reverse, mode)) {
      options.push(reverse);
    }
  }
  return options;
}

/**
 * Move ghost by a fraction of a tile per step.
 * Moves tile-to-tile, picking direction at each centre.
 * @param {Object} g — ghost with tx,ty,ox,oy,dir (tile+offset coords)
 * @param {number} remaining — distance to move in UNITS
 * @param {Object} target — {x, y} target position
 * @param {number} rng — current RNG state
 * @param {boolean} isFrightened — if true, allow reverse & random choice
 * @returns {Object|null} — new ghost coords or null if stuck
 */
function moveGhost(grid, maze, g, remaining, target, rng, isFrightened) {
  const ghostMode = g.mode;

  while (remaining > 0) {
    // At tile centre? Pick new direction.
    if (g.ox === 0 && g.oy === 0) {
      // getOpenDirs always excludes reverse voluntarily; forced reverse only at dead end
      const openDirs = getOpenDirs(grid, maze, g.tx, g.ty, g.dir, ghostMode);

      if (openDirs.length === 0) {
        return null; // stuck
      }

      let chosen;
      if (isFrightened) {
        // Frightened: pick random direction, still excluding reverse unless forced
        const reverseDir = g.dir ? REVERSE[g.dir] : null;
        const nonReverseOptions = reverseDir
          ? openDirs.filter(d => d !== reverseDir)
          : openDirs;
        const pool = nonReverseOptions.length > 0 ? nonReverseOptions : openDirs;
        chosen = pool[rng % pool.length];
      } else if (openDirs.length === 1) {
        chosen = openDirs[0];
      } else {
        // Pick direction closest to target (smallest Euclidean dist to tile)
        let bestD = null, bestDist = Infinity;
        for (const d of openDirs) {
          const n = neighbour(maze, g.tx, g.ty, d);
          if (n) {
            const dx = n.x - target.x;
            const dy = n.y - target.y;
            const dist = dx * dx + dy * dy;
            if (dist < bestDist) { bestDist = dist; bestD = d; }
          }
        }
        chosen = bestD || openDirs[0];
      }

      // Verify we can actually move there
      if (!canGoGhost(grid, maze, g.tx, g.ty, chosen, ghostMode)) {
        return null;
      }
      g.dir = chosen;
    }

    // Move toward next tile in chosen direction
    const horiz = DIR_DX[g.dir] !== 0;
    const d = horiz ? DIR_DX[g.dir] : DIR_DY[g.dir];
    const o = horiz ? g.ox : g.oy;

    const toCentre = (o === 0 || Math.sign(o) === d) ? UNITS - Math.abs(o) : Math.abs(o);
    const s = Math.min(remaining, toCentre);

    if (horiz) g.ox += d * s; else g.oy += d * s;
    remaining -= s;

    // Reached next tile?
    if (Math.abs(g.ox) === UNITS) {
      g.tx += Math.sign(g.ox);
      g.ox = 0;
      wrapTile(g, maze);
    } else if (Math.abs(g.oy) === UNITS) {
      g.ty += Math.sign(g.oy);
      g.oy = 0;
    }
  }
  return { tx: g.tx, ty: g.ty, ox: g.ox, oy: g.oy, dir: g.dir };
}

/* ------------------------------------------------------------------ */
/*  createGame                                                         */
/* ------------------------------------------------------------------ */

export function createGame(seed = 1, options = {}) {
  const level = options.level != null ? options.level : 1;
  const maze = generateMaze(seed);
  const spawn = maze.spawn;

  // Determine if ghosts should be created
  const enableGhosts = options.ghosts !== false; // default: true

  const state = {
    seed,
    level,
    maze,
    grid: maze.grid.slice(),
    pelletsLeft: countPellets(maze.grid),
    score: 0,
    lives: 3,
    status: 'playing',
    pacman: {
      x: spawn.x, y: spawn.y, dir: null, nextDir: null,
      tx: spawn.x, ty: spawn.y, ox: 0, oy: 0,
    },
    ghosts: enableGhosts ? [] : [],
    time: 0,
    ghostResetTime: 0, // timer that resets with ghosts on life loss / level clear
    rng: nextRng(seed >>> 0),
    // Ghost state
    ghostMode: 'scatter',
    modeTimer: 0,
    frightTimer: 0,
    ghostCombo: 0,
  };

  if (enableGhosts) {
    state.ghosts = GHOST_DEFS.map(def => {
      const rp = RELEASE_POS[def.id];
      return {
        id: def.id,
        personality: def.personality,
        x: rp.x, y: rp.y,
        tx: rp.x, ty: rp.y,
        ox: 0, oy: 0,
        dir: null,
        mode: 'house',
      };
    });

    state.ghostMode = 'scatter';
    state.modeTimer = 0;
    state.frightTimer = 0;
    state.ghostCombo = 0;
    state.phaseIdx = 0; // phase index for the schedule
  }

  return state;
}

/* ------------------------------------------------------------------ */
/*  step                                                               */
/* ------------------------------------------------------------------ */

/** Pure: never mutates its arguments, returns a NEW state. */
export function step(state, input, dt) {
  if (state.status === 'gameover') return state;

  // Pre-declare variables for TDZ safety (referenced in frightened trigger block)
  let combo = state.ghostCombo;
  let newFrightTimer = state.frightTimer;
  let triggerFrightTimer = null;
  let ghostResetTime = state.ghostResetTime;

  const grid = state.grid.slice();
  const e = decode(state.pacman);
  const mv = { e, dir: state.pacman.dir || null, nextDir: state.pacman.nextDir || null };
  const want = input && input.dir in DIR_DX ? input.dir : null;

  // Reversal applies immediately (it keeps the axis); anything else is buffered.
  if (want) {
    if (mv.dir && want === REVERSE[mv.dir]) { mv.dir = want; mv.nextDir = null; }
    else if (want === mv.dir) mv.nextDir = null;
    else {
      mv.nextDir = want;
      // Late-turn forgiveness: the key came just after Pac-Man passed a tile centre where
      // that turn was open. Step back to that centre and take it, instead of running on to
      // the next junction. Still exact: only dir changes; the turn happens at the centre.
      if (mv.dir) {
        const o = DIR_DX[mv.dir] !== 0 ? e.ox : e.oy;
        const d = DIR_DX[mv.dir] !== 0 ? DIR_DX[mv.dir] : DIR_DY[mv.dir];
        if (o !== 0 && Math.sign(o) === d && Math.abs(o) <= LATE_TURN_UNITS &&
            canGo(grid, state.maze, e.tx, e.ty, want)) {
          mv.dir = REVERSE[mv.dir];
        }
      }
    }
  }

  const speed = speedForLevel(state.level);
  const subSteps = Math.max(1, Math.ceil(dt / 0.05));
  const total = Math.max(0, Math.round(speed * dt * UNITS));
  const counters = { addedScore: 0, eaten: 0, powerPelletsEaten: 0 };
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
  const powerPelletsEaten = counters.powerPelletsEaten;

  /* === Ghost processing === */
  const elapsed = state.time - (state.ghostResetTime || 0); // per-reset timer for ghost release delays

  // Advance mode timer through the phase schedule
  let modeTimer = state.modeTimer;
  let ghostMode = state.ghostMode;
  let phaseIdx = state.phaseIdx || 0;
  let phaseSwitched = false;

  // Only advance timer if not in frightened mode
  if (state.frightTimer <= 0) {
    const dur = PHASE_DURATIONS[phaseIdx];
    modeTimer += dt;
    // Check for phase boundary AFTER incrementing timer
    if (modeTimer >= dur) {
      modeTimer -= dur;
      phaseIdx++;
      ghostMode = phaseIdx % 2 === 0 ? 'scatter' : 'chase';
      phaseSwitched = true;
    }
  }

  // Build ghost state array (clone each ghost)
  const gh = state.ghosts.map(g => ({
    id: g.id,
    personality: g.personality,
    x: g.x, y: g.y,
    tx: g.tx, ty: g.ty,
    ox: g.ox, oy: g.oy,
    dir: g.dir,
    mode: g.mode,
    _origMode: g._origMode || null,
  }));

  // Trigger frightened mode when power pellet is eaten
  triggerFrightTimer = null;
  if (powerPelletsEaten > 0 && gh.length > 0) {
    triggerFrightTimer = Math.max(6 - (state.level - 1) * 0.5, 1);
    // Reset combo when power pellet is eaten
    combo = 0;
    for (const g of gh) {
      if (g.mode !== 'eaten' && g.mode !== 'house') {
        g._origMode = ghostMode;
        if (g.dir) g.dir = REVERSE[g.dir];
        g.mode = 'frightened';
      }
    }
  }

  // Release ghosts from house (using lookup table, not per-ghost state)
  const RELEASE_DELAY = { blinky: 0, pinky: 3, inky: 8, clyde: 15 };
  for (const g of gh) {
    if (g.mode === 'house' && elapsed >= RELEASE_DELAY[g.id]) {
      const rp = RELEASE_POS[g.id];
      g.tx = rp.x; g.ty = rp.y;
      g.ox = 0; g.oy = 0;
      g.x = rp.x; g.y = rp.y;
      g.mode = ghostMode;
      g.dir = null;
    }
  }

  // Pre-move: transition any eaten ghosts already in the house to house mode
  for (const g of gh) {
    if (g.mode === 'eaten' && inGhostHouse(g.tx, g.ty) && !isDoor(g.tx, g.ty)) {
      g.mode = 'house';
      g.dir = null;
    }
  }

  // Move each active ghost
  let ghostEatScore = 0;
  for (const g of gh) {
    if (g.mode === 'house') continue;

    const gSpeed = ghostSpeed(state, g.mode);
    const ghostDist = Math.round(gSpeed * dt * UNITS);
    const target = ghostTarget(state, g.id);
    const isFright = g.mode === 'frightened';

    const moved = moveGhost(grid, state.maze, g, ghostDist, target, rng, isFright);
    rng = nextRng(rng);

    if (moved) {
      g.tx = moved.tx; g.ty = moved.ty;
      g.ox = moved.ox; g.oy = moved.oy;
      g.dir = moved.dir;
    }
  }

  // --- Collision detection ---
  let lives = state.lives;
  // combo is already 0 if a power pellet was eaten (line 538); only take from state when no pellet
  if (powerPelletsEaten === 0) combo = state.ghostCombo;
  let pacmanReset = false;

  // Check collisions (only with non-eaten ghosts)
  for (const g of gh) {
    if (g.mode === 'eaten') continue;

    // Use float positions for distance-based collision (within half tile)
    const px = e.tx + e.ox / UNITS;
    const py = e.ty + e.oy / UNITS;
    const gx = g.tx + g.ox / UNITS;
    const gy = g.ty + g.oy / UNITS;
    const dx = px - gx;
    const dy = py - gy;
    const distSq = dx * dx + dy * dy;

    if (distSq < 0.25) { // within half tile
      if (g.mode === 'frightened') {
        // Eat this ghost
        const points = 200 * Math.pow(2, combo);
        ghostEatScore += points;
        combo++;
        g.mode = 'eaten';
      } else {
        // Lose a life
        lives--;
        pacmanReset = true;
        break;
      }
    }
  }

  if (pacmanReset) {
    // Reset all positions to start
    const spawn = state.maze.spawn;
    e.tx = spawn.x; e.ty = spawn.y;
    e.ox = 0; e.oy = 0;
    mv.dir = null;
    mv.nextDir = null;

    // Reset ghosts
    for (const g of gh) {
      const rp = RELEASE_POS[g.id];
      g.tx = rp.x; g.ty = rp.y;
      g.ox = 0; g.oy = 0;
      g.x = rp.x; g.y = rp.y;
      g.dir = null;
      g.mode = 'house';
      delete g._origMode;
    }

    // Reset phase schedule to start on life loss (classic Pac-Man)
    ghostMode = 'scatter';
    phaseIdx = 0;
    modeTimer = 0;
    newFrightTimer = 0;
    combo = 0;
    ghostResetTime = state.time; // stagger ghost release after reset

    if (lives <= 0) {
      const f = toFloat(e);
      const ghostOut = gh.map(g => {
        const fr = toFloat(g);
        return { id: g.id, personality: g.personality, x: fr.x, y: fr.y, tx: g.tx, ty: g.ty, ox: g.ox, oy: g.oy, dir: g.dir, mode: g.mode };
      });
      return {
        seed: state.seed, level: state.level, maze: state.maze, grid,
        pelletsLeft: finalPellets,
        score: finalScore + ghostEatScore,
        lives: 0,
        status: 'gameover',
        pacman: { x: f.x, y: f.y, dir: mv.dir, nextDir: mv.nextDir },
        ghosts: ghostOut,
        time: state.time + dt,
        rng,
        ghostMode, modeTimer, frightTimer: newFrightTimer, ghostCombo: combo, phaseIdx, ghostResetTime,
      };
    }
    // Return after life loss (positions will be reset on next step by renderer)
    const f = toFloat(e);
    const ghostOut = gh.map(g => {
      const fr = toFloat(g);
      return { id: g.id, personality: g.personality, x: fr.x, y: fr.y, tx: g.tx, ty: g.ty, ox: g.ox, oy: g.oy, dir: g.dir, mode: g.mode };
    });
    return {
      seed: state.seed, level: state.level, maze: state.maze, grid,
      pelletsLeft: finalPellets,
      score: finalScore + ghostEatScore,
      lives,
      status: 'playing',
      pacman: { x: f.x, y: f.y, dir: mv.dir, nextDir: mv.nextDir },
      ghosts: ghostOut,
      time: state.time + dt,
      rng,
      ghostMode, modeTimer, frightTimer: 0, ghostCombo: combo, phaseIdx, ghostResetTime,
    };
  }

  /* === Frightened timer and phase handling === */
  newFrightTimer = triggerFrightTimer !== null ? triggerFrightTimer : newFrightTimer;

  // If we switched phase, update each ghost's mode and reverse direction
  if (phaseSwitched) {
    for (const g of gh) {
      if (g.mode !== 'frightened' && g.mode !== 'house' && g.mode !== 'eaten') {
        g.mode = ghostMode;
        if (g.dir) g.dir = REVERSE[g.dir];
      }
    }
  }

  // Handle frightened timer
  if (newFrightTimer > 0) {
    newFrightTimer -= dt;
    if (newFrightTimer <= 0) {
      newFrightTimer = 0;
      // Reverse frightened ghosts back to current mode
      for (const g of gh) {
        if (g.mode === 'frightened') {
          g.mode = ghostMode;
          if (g.dir) g.dir = REVERSE[g.dir];
        }
      }
    }
  }

  // Eaten ghost returning to house: transition to house mode when inside (post-move)
  for (const g of gh) {
    if (g.mode === 'eaten' && inGhostHouse(g.tx, g.ty) && !isDoor(g.tx, g.ty)) {
      g.mode = 'house';
      g.dir = null;
    }
  }

  // Rebuild output ghost array — include internal state for next step
  const ghostOut = gh.map(g => {
    let x = g.x, y = g.y;
    if (g.tx !== undefined) {
      const fr = toFloat(g);
      x = fr.x;
      y = fr.y;
    }
    return {
      id: g.id,
      personality: g.personality,
      x, y,
      tx: g.tx, ty: g.ty,
      ox: g.ox, oy: g.oy,
      dir: g.dir,
      mode: g.mode,
    };
  });

  // Final Pac-Man float
  const f = toFloat(e);

  // Check level clear
  if (finalPellets <= 0) {
    const nextEnable = state.ghosts.length > 0;
    const next = createGame(state.seed + 1, { level: state.level + 1, ghosts: nextEnable });
    return {
      ...next,
      score: finalScore + ghostEatScore,
      lives,
      time: state.time + dt,
      rng,
    };
  }

  return {
    seed: state.seed,
    level: state.level,
    maze: state.maze,
    grid,
    pelletsLeft: finalPellets,
    score: finalScore + ghostEatScore,
    lives,
    status: state.status,
    pacman: { x: f.x, y: f.y, dir: mv.dir, nextDir: mv.nextDir },
    ghosts: ghostOut,
    time: state.time + dt,
    rng,
    ghostMode,
    modeTimer,
    frightTimer: newFrightTimer,
    ghostCombo: combo,
    phaseIdx,
    ghostResetTime,
  };
}
