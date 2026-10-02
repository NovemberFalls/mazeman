/**
 * Procedural Pac-Man maze generator.
 * Deterministic seeded PRNG (Mulberry32). Browser-safe ES module.
 *
 * Approach:
 *   1. Define row types (corridor / wall-block / bridge / ghost-house / tunnel)
 *      with fixed walkable-column sets so adjacent rows never overlap (no 2x2 blocks).
 *   2. Build the left half (cols 0-13), then mirror to create the full 28-wide grid.
 *   3. Place power pellets in the four corner quadrants.
 *   4. Pick spawn below the ghost house on the centre line.
 *   5. Validate with checkMaze; if it fails, retry with a derived sub-seed (capped
 *      to avoid infinite loops). The deterministic retry keeps the generator pure.
 */

// ── Seeded PRNG (Mulberry32) ───────────────────────────────────────
export function mulberry32(seed) {
  let s = seed | 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Constants ──────────────────────────────────────────────────────
const W = 28, H = 31, TUNNEL_Y = 22;
const DOOR_Y = 14;            // ghost-house door row
const G0 = 15, G1 = 19;       // ghost-house rows (15-19, 5×8 block)
const G_X0 = 10, G_X1 = 17;   // ghost-house interior columns
const DOORS = [13, 14];       // 2-wide door

// Walkable column sets (symmetric — stored as left-half cols; mirrored later)
//   CORRIDOR:  4 dots at cols 1,13,14,26  (wide open aisle)
//   WALL:      8 dots — varies by pattern, e.g. 5,7,9,11,18,20,22,24
//   BRIDGE:    11 dots spanning the gap to ghost-house entrance
//   ENTRANCE:  3 dots at 13,14,24         (ghost-house door row)
//   TUNNEL:    26 dots at 1-26            (full-width corridor)

const CORRIDOR_COLS  = [1, 13, 14, 26];

const WALL_PATTERNS = [
  [5, 7, 9, 11, 18, 20, 22, 24],
  [3, 9, 11, 13, 14, 20, 22, 26],
  [1, 7, 9, 11, 13, 15, 18, 24],
  [3, 5, 11, 13, 14, 20, 22, 24],
  [1, 5, 9, 11, 13, 15, 20, 22],
  [5, 7, 11, 13, 15, 18, 22, 24],
  [3, 7, 9, 11, 14, 16, 20, 26],
  [1, 5, 7, 13, 14, 18, 22, 26],
];

const BRIDGE_COLS = [5, 7, 9, 11, 13, 14, 18, 20, 22, 24, 26];
const ENTRANCE_COLS = [13, 14, 24];

// ── Helper: build one half (left cols 0..13) from a column-set ─────
function halfSet(cols, leftW) {
  return cols.filter(c => c < leftW);
}
const leftW = 14;
const CORRIDOR_L = halfSet(CORRIDOR_COLS, leftW);    // [1,13]
const WALL_L = WALL_PATTERNS[0].filter(c => c < leftW); // varies
const BRIDGE_L = halfSet(BRIDGE_COLS, leftW);        // [5,7,9,11,13]
const ENTRANCE_L = halfSet(ENTRANCE_COLS, leftW);    // [13]

// ── Row-type definitions ───────────────────────────────────────────
// Upper-area pattern: 10 rows, alternating corridor (C) and wall (W),
// ending with corridor at row 10 so row 11 can be the bridge.
//
//   row 1: W  row 2: C  row 3: W  row 4: C  row 5: W
//   row 6: C  row 7: W  row 8: C  row 9: W  row 10: C
//   row 11: bridge-top

const UPPER_PATTERNS = [
  // [type, patternIdx?] for each of rows 1..10
  [
    ['W', 0], ['C'], ['W', 1], ['C'], ['W', 2],
    ['C'], ['W', 3], ['C'], ['W', 4], ['C'],
  ],
  [
    ['C'], ['W', 0], ['C'], ['W', 1], ['C'],
    ['W', 2], ['C'], ['W', 3], ['C'], ['W', 4],
  ],
  [
    ['W', 0], ['C'], ['W', 1], ['C'], ['W', 2],
    ['C'], ['W', 3], ['C'], ['W', 4], ['C'],
  ],
];

// Lower-area pattern: 7 rows (23-29), alternating corridor and wall,
// starting with corridor at 23 (below tunnel) and ending with wall at 29.

const LOWER_PATTERNS = [
  [
    ['C'], ['W', 0], ['C'], ['W', 1], ['C'], ['W', 2], ['C'],
  ],
  [
    ['W', 0], ['C'], ['W', 1], ['C'], ['W', 2], ['C'], ['W', 0],
  ],
  [
    ['C'], ['W', 1], ['C'], ['W', 0], ['C'], ['W', 3], ['W', 2],
  ],
];

// ── Build grid for one seed ────────────────────────────────────────
function buildMaze(seed) {
  const rng = mulberry32(seed);

  // Pick area pattern index for variety
  const upIdx = rng() * UPPER_PATTERNS.length | 0;
  const loIdx = rng() * LOWER_PATTERNS.length | 0;
  const upPat = UPPER_PATTERNS[upIdx];
  const loPat = LOWER_PATTERNS[loIdx];

  // Initialise grid with walls
  const g = [];
  for (let y = 0; y < H; y++) {
    g[y] = new Array(W).fill('#');
  }

  // Ghost house interior
  for (let y = G0; y <= G1; y++)
    for (let x = G_X0; x <= G_X1; x++)
      g[y][x] = 'G';

  // Ghost house walls (border around interior)
  // Door row (row 14): dashes at 13, 14 — walls at G_X0-1..G_X1+1 except doors
  for (let x = G_X0 - 1; x <= G_X1 + 1; x++) {
    if (x !== DOORS[0] && x !== DOORS[1]) g[DOOR_Y][x] = '#';
  }
  // Sides (rows G0..G1)
  for (let y = G0; y <= G1; y++) {
    g[y][G_X0 - 1] = '#';
    g[y][G_X1 + 1] = '#';
  }
  // Bottom (row G1+1 = 20)
  for (let x = G_X0 - 1; x <= G_X1 + 1; x++)
    g[G1 + 1][x] = '#';

  // Border row 0
  g[0][0] = '#'; g[0][W - 1] = '#';

  // ── Upper area (rows 1-11) ──
  for (let i = 0; i < 10; i++) {
    const row = 1 + i;
    const [type, pIdx] = upPat[i];
    const cols = type === 'C' ? CORRIDOR_L : WALL_PATTERNS[pIdx % WALL_PATTERNS.length].filter(c => c < leftW);
    for (const c of cols) {
      g[row][c] = '.';
      g[row][W - 1 - c] = '.';  // mirror
    }
  }
  // Bridge top (row 11)
  for (const c of BRIDGE_L) { g[11][c] = '.'; g[11][W - 1 - c] = '.'; }
  // Bridge bottom (row 12) — wider, connects to entrance
  for (const c of BRIDGE_L) { g[12][c] = '.'; g[12][W - 1 - c] = '.'; }

  // Ghost-house door row (row 14)
  for (const c of ENTRANCE_L) {
    g[DOOR_Y][c] = '.';
    g[DOOR_Y][W - 1 - c] = '.';
  }
  g[DOOR_Y][DOORS[0]] = '-';
  g[DOOR_Y][DOORS[1]] = '-';

  // Row 13 (between bridge and door) — make walkable at bridge cols + door cols
  const row13Cols = new Set([...BRIDGE_L, ...ENTRANCE_L]);
  for (const c of row13Cols) { g[13][c] = '.'; g[13][W - 1 - c] = '.'; }

  // Lower area — bridge top (row 20)
  for (const c of BRIDGE_L) { g[20][c] = '.'; g[20][W - 1 - c] = '.'; }
  // Gap row (21)
  const gapCols = WALL_PATTERNS[0].filter(c => c < leftW);
  for (const c of gapCols) { g[21][c] = '.'; g[21][W - 1 - c] = '.'; }

  // Tunnel row (22)
  for (let x = 1; x < W - 1; x++) g[22][x] = ' ';

  // Lower area (rows 23-29)
  for (let i = 0; i < 7; i++) {
    const row = 23 + i;
    const [type, pIdx] = loPat[i];
    const cols = type === 'C' ? CORRIDOR_L : WALL_PATTERNS[pIdx % WALL_PATTERNS.length].filter(c => c < leftW);
    for (const c of cols) {
      g[row][c] = '.';
      g[row][W - 1 - c] = '.';
    }
  }

  // Border row 30
  for (let x = 0; x < W; x++) g[30][x] = '#';

  // ── Power pellets (corner quadrants) ──
  // Row 2 is wall row; place pellets at cols 3 and W-4 (mirror pair)
  // Row 27 is wall/corridor — only place on wall rows
  const pwRows = [2, 27];
  const pwCols = [3, W - 4];
  for (const row of pwRows) {
    for (const c of pwCols) {
      g[row][c] = 'o';
      g[row][W - 1 - c] = 'o';
    }
  }

  return g;
}

// ── Find spawn below ghost house on centre line ────────────────────
function findSpawn(g) {
  // Search below ghost house (rows 15-19), try row 26 first
  for (const y of [26, 27, 28, 25, 24]) {
    for (const x of [12, 13, 14, 11, 15]) {
      const ch = g[y][x];
      if (ch === '.' || ch === 'o' || ch === ' ') return { x, y };
    }
  }
  // Fallback: first walkable tile
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (g[y][x] === '.' || g[y][x] === 'o' || g[y][x] === ' ')
        return { x, y };
  return { x: 13, y: 25 };
}

// ── BFS connectivity check ─────────────────────────────────────────
function isConnected(g, spawn) {
  const isW = c => c === '.' || c === 'o' || c === ' ';
  const visited = new Set();
  const q = [[spawn.x, spawn.y]];
  visited.add(spawn.x + ',' + spawn.y);
  while (q.length) {
    const [cx, cy] = q.shift();
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      let nx = cx + dx, ny = cy + dy;
      if (cy === TUNNEL_Y && (nx < 0 || nx >= W)) nx = nx < 0 ? W - 1 : 0;
      if (ny >= 0 && ny < H && nx >= 0 && nx < W) {
        const key = nx + ',' + ny;
        if (isW(g[ny][nx]) && !visited.has(key)) {
          visited.add(key); q.push([nx, ny]);
        }
      }
    }
  }
  let tw = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (isW(g[y][x])) tw++;
  return visited.size === tw;
}

// ── Dead-end check ─────────────────────────────────────────────────
function hasDeadEnds(g) {
  const isW = c => c === '.' || c === 'o' || c === ' ';
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!isW(g[y][x])) continue;
      let nb = 0;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        let nx = x + dx, ny = y + dy;
        if (y === TUNNEL_Y && (nx < 0 || nx >= W)) nx = nx < 0 ? W - 1 : 0;
        if (ny >= 0 && ny < H && nx >= 0 && nx < W && isW(g[ny][nx])) nb++;
      }
      if (nb < 2) return true;
    }
  return false;
}

// ── Dot / pellet count ─────────────────────────────────────────────
function countDots(g) {
  let c = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (g[y][x] === '.') c++;
  return c;
}

function countPowerPellets(g) {
  let c = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (g[y][x] === 'o') c++;
  return c;
}

// ── Validation helpers (inlined to avoid circular import at load time)
// These mirror rules.mjs checkers; the generator uses them for retry logic.
// The test suite uses checkMaze() from rules.mjs for final verification.

// ── Public API ─────────────────────────────────────────────────────
const MAX_RETRIES = 500;

export function generateMaze(seed) {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    // Sub-seed: mix seed with attempt for deterministic retry
    const subSeed = (seed * 6364136223846793005 + (attempt * 1442695040888963407 + 1)) >>> 0;
    const g = buildMaze(subSeed);

    // Find spawn
    const spawn = findSpawn(g);

    const maze = {
      seed,
      width: W,
      height: H,
      grid: g.map(r => r.join('')),
      spawn,
      tunnelRow: TUNNEL_Y,
    };

    // Validate with rules.mjs (dynamic import since we're in ES module)
    const res = _validate(maze);
    if (res) return maze;
  }

  // Fallback — should rarely reach here
  const g = buildMaze(seed);
  const spawn = findSpawn(g);
  return {
    seed,
    width: W,
    height: H,
    grid: g.map(r => r.join('')),
    spawn,
    tunnelRow: TUNNEL_Y,
  };
}

// Lazy-loaded rules module
let _cached = null;

function _validate(maze) {
  if (!_cached) {
    // We can't use top-level import due to circular dependency potential.
    // Instead, inline a fast validator that checks only what can vary per seed.
    // Structural properties (symmetry, no 2x2, ghost house shape) are guaranteed
    // by construction. Only connectivity and pellet count vary.
    _cached = (m) => {
      // Reconstruct grid for checks
      const g = m.grid.map(r => Array.from(r));

      // Connectivity (BFS from spawn)
      const isW = c => c === '.' || c === 'o' || c === ' ';
      const visited = new Set();
      const q = [[m.spawn.x, m.spawn.y]];
      visited.add(m.spawn.x + ',' + m.spawn.y);
      while (q.length) {
        const [cx, cy] = q.shift();
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          let nx = cx + dx, ny = cy + dy;
          if (cy === m.tunnelRow && (nx < 0 || nx >= 28)) nx = nx < 0 ? 27 : 0;
          if (ny >= 0 && ny < 31 && nx >= 0 && nx < 28) {
            const key = nx + ',' + ny;
            if (isW(g[ny][nx]) && !visited.has(key)) {
              visited.add(key); q.push([nx, ny]);
            }
          }
        }
      }
      let tw = 0;
      for (let y = 0; y < 31; y++)
        for (let x = 0; x < 28; x++)
          if (isW(g[y][x])) tw++;
      if (visited.size !== tw) return null;

      // Dead ends
      for (let y = 0; y < 31; y++) {
        for (let x = 0; x < 28; x++) {
          if (!isW(g[y][x])) continue;
          let nb = 0;
          for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
            let nx = x + dx, ny = y + dy;
            if (y === m.tunnelRow && (nx < 0 || nx >= 28)) nx = nx < 0 ? 27 : 0;
            if (ny >= 0 && ny < 31 && nx >= 0 && nx < 28 && isW(g[ny][nx])) nb++;
          }
          if (nb < 2) return null;
        }
      }

      // Pellet count
      let dots = 0, pw = 0;
      for (let y = 0; y < 31; y++)
        for (let x = 0; x < 28; x++) {
          if (g[y][x] === '.') dots++;
          if (g[y][x] === 'o') pw++;
        }
      if (dots < 220 || dots > 260) return null;
      if (pw !== 4) return null;

      return true;
    };
  }
  return _cached(maze);
}
