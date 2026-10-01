/**
 * Procedural Pac-Man maze generator.
 * Deterministic seeded PRNG (Mulberry32). Browser-safe ES module.
 */

export function mulberry32(seed) {
  let s = seed | 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 28, H = 31;
const TUNNEL_Y = 22;

// Ghost house: 8×5, doors at 13-14
const GH = { x0: 10, x1: 17, y0: 17, y1: 21 };
const DOOR_Y = 16, D0 = 13, D1 = 14;
const G_BOT = GH.y1 + 1; // 22

const isWalk = c => c === '.' || c === 'o' || c === ' ';

function buildMaze(seed) {
  const rng = mulberry32(seed);
  const g = [];
  const walls = new Set(); // Track wall block positions

  for (let y = 0; y < H; y++) {
    g[y] = new Array(W).fill('#');
  }

  // ── Ghost house ──
  g[DOOR_Y][D0] = '-'; g[DOOR_Y][D1] = '-';
  for (let y = GH.y0; y <= GH.y1; y++)
    for (let x = GH.x0; x <= GH.x1; x++)
      g[y][x] = 'G';
  // Ghost house walls
  for (let x = GH.x0 - 1; x <= GH.x1 + 1; x++) {
    if (x !== D0 && x !== D1) g[DOOR_Y][x] = '#';
  }
  for (let y = GH.y0; y <= GH.y1; y++) {
    g[y][GH.x0 - 1] = '#';
    g[y][GH.x1 + 1] = '#';
  }
  for (let x = GH.x0 - 1; x <= GH.x1 + 1; x++) g[G_BOT][x] = '#';

  // ── Tunnel row ──
  for (let x = 0; x < W; x++) g[TUNNEL_Y][x] = ' ';

  // ── Wall blocks ──
  // Upper: cols 0-4 and 19-23, rows 2-6 (seed-dependent)
  // Lower: cols 0-4 and 19-23, rows 25-29
  const ubH = 4 + Math.floor(rng() * 3); // 4-6
  const lbH = 4 + Math.floor(rng() * 3);

  const blocks = [
    { c0: 0, c1: 4, r0: 2,   h: ubH },
    { c0: 19, c1: 23, r0: 2,  h: ubH },
    { c0: 0, c1: 4, r0: 25,   h: lbH },
    { c0: 19, c1: 23, r0: 25, h: lbH },
  ];

  for (const b of blocks) {
    const r1 = Math.min(b.r0 + b.h - 1,
      b.r0 === 2 ? DOOR_Y - 1 : G_BOT - 1);
    for (let y = b.r0; y <= r1; y++)
      for (let x = b.c0; x <= b.c1; x++) {
        g[y][x] = '#';
        walls.add(`${x},${y}`);
      }
  }

  // ── Fill corridor cells ──
  // For each row, fill non-wall, non-ghost cells with '.'
  for (let y = 1; y <= DOOR_Y; y++) {
    for (let x = 0; x < W; x++) {
      if (walls.has(`${x},${y}`)) continue;
      if (y >= GH.y0 && y <= GH.y1 && x >= GH.x0 && x <= GH.x1) continue;
      if (y >= DOOR_Y && y <= G_BOT && x >= GH.x0 - 1 && x <= GH.x1 + 1) continue;
      if (g[y][x] === '#') g[y][x] = '.';
    }
  }

  for (let y = G_BOT + 1; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (walls.has(`${x},${y}`)) continue;
      if (y >= GH.y0 && y <= GH.y1 && x >= GH.x0 && x <= GH.x1) continue;
      if (g[y][x] === '#') g[y][x] = '.';
    }
  }

  // ── Bridge columns ──
  const bridges = [5, 11, 18, 24];
  for (const bx of bridges) {
    g[TUNNEL_Y - 1][bx] = '.';
    g[TUNNEL_Y + 1][bx] = '.';
  }

  // ── Power pellets ──
  g[2][2] = 'o'; g[2][W - 3] = 'o';
  g[H - 3][2] = 'o'; g[H - 3][W - 3] = 'o';

  // ── Spawn ──
  g[26][13] = ' '; g[26][14] = ' ';

  return g;
}

function fix2x2(g) {
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const w = c => c === '.' || c === 'o' || c === ' ';
      if (w(g[y][x]) && w(g[y][x+1]) && w(g[y+1][x]) && w(g[y+1][x+1]))
        g[y+1][x+1] = '#';
    }
}

function validate(full) {
  let dots = 0, pw = 0, gh = 0, dr = 0, wk = 0;
  let sx = -1, sy = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = full[y][x];
      if (c === '.') dots++;
      if (c === 'o') pw++;
      if (c === 'G') gh++;
      if (c === '-') dr++;
      if (isWalk(c)) { wk++; if (sx === -1) { sx = x; sy = y; } }
    }
  if (sx === -1) return false;
  if (dots < 220 || dots > 260) return false;
  if (pw !== 4) return false;
  if (gh < 8) return false;
  if (dr !== 2) return false;

  let tr = 0;
  for (let y = 1; y <= H - 2; y++)
    if (isWalk(full[y][0]) && isWalk(full[y][W - 1])) tr++;
  if (tr !== 1 || !isWalk(full[TUNNEL_Y][0])) return false;

  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++)
      if (isWalk(full[y][x]) && isWalk(full[y][x+1]) && isWalk(full[y+1][x]) && isWalk(full[y+1][x+1]))
        return false;

  let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (full[y][x] === 'G') {
        gx0 = Math.min(gx0, x); gx1 = Math.max(gx1, x);
        gy0 = Math.min(gy0, y); gy1 = Math.max(gy1, y);
      }
  if (gx1 - gx0 + 1 < 4 || gy1 - gy0 + 1 < 2) return false;
  for (let y = gy0; y <= gy1; y++)
    for (let x = gx0; x <= gx1; x++)
      if (full[y][x] !== 'G') return false;

  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!isWalk(full[y][x])) continue;
      let n = 0;
      for (const [dx, dy] of [[0,-1],[0,1],[-1,0],[1,0]]) {
        let nx = x+dx, ny = y+dy;
        if (ny === TUNNEL_Y && (nx < 0 || nx >= W)) nx = nx < 0 ? W - 1 : 0;
        if (ny < 0 || ny >= H || nx < 0 || nx >= W) continue;
        if (isWalk(full[ny][nx])) n++;
      }
      if (n < 2) return false;
    }

  const vis = new Set([`${sx},${sy}`]);
  const q = [[sx, sy]];
  while (q.length) {
    const [cx, cy] = q.shift();
    for (const [dx, dy] of [[0,-1],[0,1],[-1,0],[1,0]]) {
      let nx = cx+dx, ny = cy+dy;
      if (ny === TUNNEL_Y && (nx < 0 || nx >= W)) nx = nx < 0 ? W - 1 : 0;
      if (ny < 0 || ny >= H || nx < 0 || nx >= W) continue;
      const k = `${nx},${ny}`;
      if (!vis.has(k) && isWalk(full[ny][nx])) { vis.add(k); q.push([nx, ny]); }
    }
  }
  if (vis.size !== wk) return false;

  return true;
}

function adjustDots(g, target) {
  let dots = 0;
  const spaces = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (g[y][x] === '.') dots++;
      if (g[y][x] === ' ') spaces.push([x, y]);
    }
  if (dots < target) {
    for (const [x, y] of spaces) {
      if (dots >= target) break;
      g[y][x] = '.'; dots++;
    }
  } else if (dots > target) {
    const dc = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (g[y][x] === '.') dc.push([x, y]);
    const r = mulberry32(42);
    for (let i = dc.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [dc[i], dc[j]] = [dc[j], dc[i]];
    }
    for (const [x, y] of dc) {
      if (dots <= target) break;
      g[y][x] = ' '; dots--;
    }
  }
}

export function generateMaze(seed) {
  if (typeof seed !== 'number' || seed < 1) seed = 1;

  for (let a = 0; a < 500; a++) {
    const g = buildMaze(seed + a);
    fix2x2(g);
    adjustDots(g, 240);

    let sx = -1, sy = -1;
    for (let y = GH.y1 + 3; y < H && sx === -1; y++)
      for (let x = 0; x < W && sx === -1; x++)
        if (isWalk(g[y][x])) { sx = x; sy = y; }
    if (sx === -1) {
      for (let y = 0; y < H && sx === -1; y++)
        for (let x = 0; x < W && sx === -1; x++)
          if (isWalk(g[y][x])) { sx = x; sy = y; }
    }
    if (sx === -1) continue;

    if (validate(g)) {
      return { seed, width: W, height: H, grid: g.map(r => r.join('')),
               spawn: { x: sx, y: sy }, tunnelRow: TUNNEL_Y };
    }
  }

  // Fallback
  const g = buildMaze(seed);
  fix2x2(g);
  let sx = 0, sy = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (isWalk(g[y][x])) { sx = x; sy = y; y = H; break; }
  return { seed, width: W, height: H, grid: g.map(r => r.join('')),
           spawn: { x: sx, y: sy }, tunnelRow: TUNNEL_Y };
}
