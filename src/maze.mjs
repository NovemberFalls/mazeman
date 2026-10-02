/**
 * Procedural Pac-Man maze generator. Browser-safe ES module, no dependencies.
 *
 * Correct by construction:
 *   - The left half (cols 0..13) lives on a coarse lattice: node columns
 *     1,4,7,10,13 and node rows 1,4,...,28. Walkable tiles are lattice nodes and
 *     the straight 1-wide corridors between adjacent nodes, so parallel corridors
 *     are always separated by walls >= 2 thick (no 2x2 walkable block).
 *   - Column 13 carries no vertical corridors (13 and its mirror 14 are adjacent),
 *     only horizontal crossings of the centre line.
 *   - Start from the full lattice (minus the ghost house) and remove random
 *     corridors, pruning any dead-end chain the removal leaves, while the left
 *     half stays connected. Every remaining node then has degree >= 2.
 *   - Mirror to cols 14..27, place house / door / spawn / tunnel / pellets,
 *     validate with checkMaze and retry deterministically with a sub-seed.
 */
import { WIDTH, HEIGHT, checkMaze } from './rules.mjs';

export function mulberry32(seed) {
  let s = seed | 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function subSeed(seed, attempt) {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(attempt + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2d);
  return (h ^ (h >>> 15)) | 0;
}

const XS = [1, 4, 7, 10, 13];
const YS = [1, 4, 7, 10, 13, 16, 19, 22, 25, 28];
const CX = 4; // index of column 13
// Ghost house: G rows 12..13, cols 10..17; walls rows 11/14, cols 9/18; door (13,11),(14,11).
const G_TOP = 12, G_BOT = 13, G_X0 = 10, G_X1 = 17, DOOR_Y = 11;
const SPAWN = { x: 13, y: 16 };
const TUNNEL_ROWS = [10, 13, 16, 19];
const MIN_WALK = 236;

const nid = (i, j) => j * XS.length + i;
const inHouse = (i, j) => (i === 3 || i === 4) && YS[j] === 13; // nodes (10,13),(13,13)

function buildEdges() {
  const edges = []; // {a, b, horiz, i, j}
  for (let j = 0; j < YS.length; j++) {
    for (let i = 0; i < XS.length; i++) {
      if (inHouse(i, j)) continue;
      if (i + 1 < XS.length && !inHouse(i + 1, j)) edges.push({ a: nid(i, j), b: nid(i + 1, j), i, j, horiz: true });
      if (i !== CX && j + 1 < YS.length && !inHouse(i, j + 1)) edges.push({ a: nid(i, j), b: nid(i, j + 1), i, j, horiz: false });
    }
  }
  return edges;
}
const EDGES = buildEdges();

function attempt(rng) {
  const nNodes = XS.length * YS.length;
  const tunnelY = TUNNEL_ROWS[Math.floor(rng() * TUNNEL_ROWS.length)];
  const tunnelNode = nid(0, YS.indexOf(tunnelY));
  // Implicit extra degree: centre nodes (mirror link) and the tunnel node.
  const extra = new Array(nNodes).fill(0);
  extra[tunnelNode] = 1;
  const forced = new Set();
  const alive = new Array(EDGES.length).fill(true);
  EDGES.forEach((e, k) => {
    if (e.horiz && e.i === 3 && (YS[e.j] === 10 || YS[e.j] === 16)) forced.add(k);
    if (e.horiz && e.i === 3) extra[e.b] = 1; // node on col 13 linked to its mirror
  });
  const adj = Array.from({ length: nNodes }, () => []);
  EDGES.forEach((e, k) => { adj[e.a].push(k); adj[e.b].push(k); });
  const deg = (n) => {
    let d = 0;
    for (const k of adj[n]) if (alive[k]) d++;
    return d === 0 ? 0 : d + extra[n];
  };

  const walkCount = () => {
    // Left-half tiles (cols 0..13); mirrored total is 2x.
    const seen = new Set();
    EDGES.forEach((e, k) => {
      if (!alive[k]) return;
      const ea = XS[e.i], ya = YS[e.j];
      if (e.horiz) for (let x = ea; x <= XS[e.i + 1]; x++) seen.add(ya * 32 + x);
      else for (let y = ya; y <= YS[e.j + 1]; y++) seen.add(y * 32 + ea);
    });
    return 2 * (seen.size + 1); // +1 for the tunnel mouth (0, tunnelY)
  };

  const connected = () => {
    const start = nid(CX, YS.indexOf(16));
    const vis = new Set([start]);
    const q = [start];
    while (q.length) {
      const n = q.pop();
      for (const k of adj[n]) {
        if (!alive[k]) continue;
        const m = EDGES[k].a === n ? EDGES[k].b : EDGES[k].a;
        if (!vis.has(m)) { vis.add(m); q.push(m); }
      }
    }
    for (let n = 0; n < nNodes; n++) if (deg(n) > 0 && !vis.has(n)) return false;
    return true;
  };

  const target = 244 + Math.floor(rng() * 36); // total walkable to aim for
  const order = EDGES.map((_, k) => k);
  for (let k = order.length - 1; k > 0; k--) {
    const r = Math.floor(rng() * (k + 1));
    [order[k], order[r]] = [order[r], order[k]];
  }
  let walk = walkCount();
  for (let pass = 0; pass < 2 && walk > target; pass++) {
    for (const k of order) {
      if (walk <= target) break;
      if (!alive[k] || forced.has(k)) continue;
      const removed = [k];
      alive[k] = false;
      let ok = true;
      // Prune dead-end chains.
      const stack = [EDGES[k].a, EDGES[k].b];
      while (stack.length && ok) {
        const n = stack.pop();
        if (deg(n) !== 1) continue;
        const kk = adj[n].find((x) => alive[x]);
        if (kk === undefined || forced.has(kk)) { ok = false; break; }
        alive[kk] = false;
        removed.push(kk);
        stack.push(EDGES[kk].a, EDGES[kk].b);
      }
      if (ok && deg(tunnelNode) === 0) ok = false;
      if (ok) ok = connected();
      let w = ok ? walkCount() : 0;
      if (ok && w < MIN_WALK) ok = false;
      if (!ok) { for (const r of removed) alive[r] = true; continue; }
      walk = w;
    }
  }

  // Render left half.
  const g = Array.from({ length: HEIGHT }, () => new Array(WIDTH).fill('#'));
  EDGES.forEach((e, k) => {
    if (!alive[k]) return;
    const xa = XS[e.i], ya = YS[e.j];
    if (e.horiz) for (let x = xa; x <= XS[e.i + 1]; x++) g[ya][x] = '.';
    else for (let y = ya; y <= YS[e.j + 1]; y++) g[y][xa] = '.';
  });
  g[tunnelY][0] = ' ';
  for (let y = G_TOP; y <= G_BOT; y++) for (let x = G_X0; x <= 13; x++) g[y][x] = 'G';
  g[DOOR_Y][13] = '-';
  g[SPAWN.y][13] = ' ';
  g[DOOR_Y - 1][13] = ' ';

  // Power pellets: one per left corner (mirrored to the right).
  const pick = (y0, y1) => {
    const c = [];
    for (let y = y0; y <= y1; y++) for (let x = 1; x <= 4; x++) if (g[y][x] === '.') c.push([x, y]);
    return c.length ? c[Math.floor(rng() * c.length)] : null;
  };
  const top = pick(1, 8), bot = pick(22, 29);
  if (!top || !bot) return null;
  g[top[1]][top[0]] = 'o';
  g[bot[1]][bot[0]] = 'o';

  // Blank pellets nearest the house / tunnel mouth until the count lands in range.
  let dots = 0;
  const cand = [];
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x <= 13; x++) {
    if (g[y][x] !== '.') continue;
    dots += 2;
    const dHouse = Math.abs(x - 13) + Math.abs(y - 13);
    const dTun = y === tunnelY ? x : 99;
    cand.push([Math.min(dHouse, dTun), y, x]);
  }
  cand.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const goal = 230 + 2 * Math.floor(rng() * 15); // even, 230..258
  for (const [, y, x] of cand) {
    if (dots <= goal) break;
    g[y][x] = ' ';
    dots -= 2;
  }
  if (dots < 220 || dots > 260) return null;

  const grid = g.map((row) => {
    for (let x = 0; x <= 13; x++) row[WIDTH - 1 - x] = row[x];
    return row.join('');
  });
  return { width: WIDTH, height: HEIGHT, grid, spawn: { ...SPAWN }, tunnelRow: tunnelY };
}

export function generateMaze(seed) {
  const s = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  for (let a = 0; a < 10000; a++) {
    const m = attempt(mulberry32(subSeed(s, a)));
    if (!m) continue;
    const maze = { seed: s, ...m };
    const res = checkMaze(maze);
    if (Object.values(res).every(Boolean)) return maze;
  }
  throw new Error(`generateMaze: no valid maze for seed ${seed}`);
}
