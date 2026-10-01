/**
 * Shared maze constants and rule checkers for Mazeman.
 * Browser-safe: no Node-only imports.
 */

export const WIDTH = 28;
export const HEIGHT = 31;

/** Legal tile characters */
const LEGAL_CHARS = new Set(['#', '.', 'o', ' ', 'G', '-']);

/** Is a tile character walkable by Pac-Man? */
export function isWalkable(ch) {
  return ch === '.' || ch === 'o' || ch === ' ';
}

/**
 * Return walkable 4-directional neighbours of (x, y), including tunnel wrap.
 * Only considers the maze grid boundaries and walkable tiles.
 */
export function walkableNeighbours(maze, x, y) {
  if (!maze || !maze.grid) return [];
  const dir = [
    [0, -1], // up
    [0, 1],  // down
    [-1, 0], // left
    [1, 0],  // right
  ];
  const results = [];
  for (const [dx, dy] of dir) {
    let nx = x + dx;
    let ny = y + dy;

    // Tunnel wrap on the tunnel row
    if (ny === maze.tunnelRow && (nx < 0 || nx >= WIDTH)) {
      nx = nx < 0 ? WIDTH - 1 : 0;
    }

    // Out of bounds
    if (nx < 0 || nx >= WIDTH || ny < 0 || ny >= HEIGHT) continue;

    const ch = maze.grid[ny][nx];
    if (isWalkable(ch)) {
      results.push({ x: nx, y: ny });
    }
  }
  return results;
}

/* ------------------------------------------------------------------ */
/*  Rule checkers (order matters — tested against this order)          */
/* ------------------------------------------------------------------ */

/** Check: size – correct dimensions, 31 rows of 28 legal chars */
function chkSize(maze) {
  try {
    if (!maze || typeof maze.width !== 'number' || typeof maze.height !== 'number')
      return false;
    if (maze.width !== WIDTH || maze.height !== HEIGHT) return false;
    const grid = maze.grid;
    if (!Array.isArray(grid) || grid.length !== HEIGHT) return false;
    for (let y = 0; y < HEIGHT; y++) {
      const row = grid[y];
      if (typeof row !== 'string' || row.length !== WIDTH) return false;
      for (let x = 0; x < WIDTH; x++) {
        if (!LEGAL_CHARS.has(row[x])) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Check: symmetric – grid[y][x] === grid[y][27-x] for every tile */
function chkSymmetric(maze) {
  try {
    const grid = maze.grid;
    if (!grid) return false;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (grid[y][x] !== grid[y][WIDTH - 1 - x]) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Check: connected – flood-fill walkable tiles from spawn */
function chkConnected(maze) {
  try {
    if (!maze || !maze.spawn) return false;
    const sx = maze.spawn.x;
    const sy = maze.spawn.y;
    if (!isWalkable((maze.grid || [''])[sy]?.[sx])) return false;

    // BFS
    const visited = new Set();
    const queue = [{ x: sx, y: sy }];
    visited.add(`${sx},${sy}`);

    while (queue.length > 0) {
      const cur = queue.shift();
      const nbrs = walkableNeighbours(maze, cur.x, cur.y);
      for (const n of nbrs) {
        const key = `${n.x},${n.y}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push(n);
        }
      }
    }

    // Count all walkable tiles
    let totalWalkable = 0;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (isWalkable(maze.grid[y][x])) totalWalkable++;
      }
    }
    return visited.size === totalWalkable;
  } catch {
    return false;
  }
}

/** Check: noDeadEnds – every walkable tile has ≥ 2 walkable neighbours */
function chkNoDeadEnds(maze) {
  try {
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (isWalkable(maze.grid[y][x])) {
          if (walkableNeighbours(maze, x, y).length < 2) return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** Check: oneTunnel – exactly one tunnel row on the outer border */
function chkOneTunnel(maze) {
  try {
    if (typeof maze.tunnelRow !== 'number') return false;
    const tRow = maze.tunnelRow;
    if (tRow < 1 || tRow > 29) return false;

    // Exactly one row with walkable left/right edges
    let tunnelCount = 0;
    for (let y = 1; y <= 29; y++) {
      if (isWalkable(maze.grid[y]?.[0]) && isWalkable(maze.grid[y]?.[27])) {
        tunnelCount++;
      }
    }
    if (tunnelCount !== 1) return false;

    // It must equal tunnelRow
    if (!isWalkable(maze.grid[tRow][0]) || !isWalkable(maze.grid[tRow][27]))
      return false;

    // Every other tile on the outer border must be '#'
    for (let x = 1; x < 27; x++) {
      if (maze.grid[0][x] !== '#') return false;           // top border
      if (maze.grid[HEIGHT - 1][x] !== '#') return false;  // bottom border
    }
    for (let y = 0; y < HEIGHT; y++) {
      if (y === tRow) continue;
      if (maze.grid[y][0] !== '#') return false;            // left border
      if (maze.grid[y][27] !== '#') return false;           // right border
    }

    return true;
  } catch {
    return false;
  }
}

/** Check: ghostHouse – G rectangle, '-' doors, surrounding walls */
function chkGhostHouse(maze) {
  try {
    const grid = maze.grid;
    if (!grid) return false;

    // Find all G tiles
    const gTiles = [];
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (grid[y][x] === 'G') gTiles.push({ x, y });
      }
    }

    // Must have at least one G tile
    if (gTiles.length === 0) return false;

    // Find bounding box of G tiles
    let minGX = Infinity, maxGX = -Infinity, minGY = Infinity, maxGY = -Infinity;
    for (const t of gTiles) {
      minGX = Math.min(minGX, t.x);
      maxGX = Math.max(maxGX, t.x);
      minGY = Math.min(minGY, t.y);
      maxGY = Math.max(maxGY, t.y);
    }

    const rectW = maxGX - minGX + 1;
    const rectH = maxGY - minGY + 1;

    // At least 4 wide, 2 tall
    if (rectW < 4 || rectH < 2) return false;

    // Must be a solid rectangle (every tile in bounding box is G)
    for (let y = minGY; y <= maxGY; y++) {
      for (let x = minGX; x <= maxGX; x++) {
        if (grid[y][x] !== 'G') return false;
      }
    }

    // Exactly two '-' tiles at columns 13 and 14
    const dashTiles = [];
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (grid[y][x] === '-') dashTiles.push({ x, y });
      }
    }
    if (dashTiles.length !== 2) return false;

    const d0 = dashTiles[0];
    const d1 = dashTiles[1];

    // Both must be at columns 13 and 14 (in any order)
    const dashCols = new Set([d0.x, d1.x]);
    if (dashCols.size !== 2 || !dashCols.has(13) || !dashCols.has(14)) return false;
    // Must be on the same row
    if (d0.y !== d1.y) return false;
    const dashRow = d0.y;

    // This row must be directly above the G rectangle
    if (dashRow !== minGY - 1) return false;

    // Every other tile bordering the rectangle (including diagonal corners) is '#'
    // Top border row: dashRow (minGY-1), columns minGX-1 to maxGX+1
    for (let x = minGX - 1; x <= maxGX + 1; x++) {
      if (x === 13 || x === 14) continue; // the doors
      if (x < 0 || x >= WIDTH) continue;
      if (grid[dashRow][x] !== '#') return false;
    }

    // Bottom border row: maxGY+1, columns minGX-1 to maxGX+1
    const botRow = maxGY + 1;
    for (let x = minGX - 1; x <= maxGX + 1; x++) {
      if (x < 0 || x >= WIDTH || botRow < 0 || botRow >= HEIGHT) continue;
      if (grid[botRow][x] !== '#') return false;
    }

    // Left border: column minGX-1, rows minGY to maxGY
    const leftCol = minGX - 1;
    for (let y = minGY; y <= maxGY; y++) {
      if (leftCol < 0 || leftCol >= WIDTH) continue;
      if (grid[y][leftCol] !== '#') return false;
    }

    // Right border: column maxGX+1, rows minGY to maxGY
    const rightCol = maxGX + 1;
    for (let y = minGY; y <= maxGY; y++) {
      if (rightCol < 0 || rightCol >= WIDTH) continue;
      if (grid[y][rightCol] !== '#') return false;
    }

    // Tiles directly above both door tiles must be walkable
    const aboveRow = dashRow - 1;
    if (aboveRow < 0 || aboveRow >= HEIGHT) return false;
    if (!isWalkable(grid[aboveRow][13]) || !isWalkable(grid[aboveRow][14]))
      return false;

    return true;
  } catch {
    return false;
  }
}

/** Check: powerPellets – exactly four, one per corner quadrant */
function chkPowerPellets(maze) {
  try {
    const grid = maze.grid;
    if (!grid) return false;

    const powerPellets = [];
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (grid[y][x] === 'o') powerPellets.push({ x, y });
      }
    }

    if (powerPellets.length !== 4) return false;

    // Each must be in a corner region: min(x, 27-x) <= 4 && min(y, 30-y) <= 8
    for (const p of powerPellets) {
      if (Math.min(p.x, 27 - p.x) > 4) return false;
      if (Math.min(p.y, 30 - p.y) > 8) return false;
    }

    // Four different quadrants (left/right of x=13.5, above/below y=15)
    const quadrants = new Set();
    for (const p of powerPellets) {
      const left = p.x <= 13 ? 'L' : 'R';
      const above = p.y <= 15 ? 'T' : 'B';
      quadrants.add(left + above);
    }
    return quadrants.size === 4;
  } catch {
    return false;
  }
}

/** Check: pelletCount – number of '.' tiles between 220 and 260 inclusive */
function chkPelletCount(maze) {
  try {
    const grid = maze.grid;
    if (!grid) return false;
    let count = 0;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        if (grid[y][x] === '.') count++;
      }
    }
    return count >= 220 && count <= 260;
  } catch {
    return false;
  }
}

/** Check: noOpenBlocks – no 2x2 block of walkable tiles anywhere */
function chkNoOpenBlocks(maze) {
  try {
    const grid = maze.grid;
    if (!grid) return false;
    for (let y = 0; y < HEIGHT - 1; y++) {
      for (let x = 0; x < WIDTH - 1; x++) {
        if (
          isWalkable(grid[y][x]) &&
          isWalkable(grid[y][x + 1]) &&
          isWalkable(grid[y + 1][x]) &&
          isWalkable(grid[y + 1][x + 1])
        ) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/** RULES array in the required order */
export const RULES = [
  { id: 'size',       description: 'Grid is 31x28 using only legal tile characters',       check: chkSize },
  { id: 'symmetric',  description: 'Every tile is horizontally symmetric',                  check: chkSymmetric },
  { id: 'connected',  description: 'All walkable tiles reachable from spawn via flood fill', check: chkConnected },
  { id: 'noDeadEnds', description: 'Every walkable tile has ≥ 2 walkable neighbours',       check: chkNoDeadEnds },
  { id: 'oneTunnel',  description: 'Exactly one tunnel row on the outer border',            check: chkOneTunnel },
  { id: 'ghostHouse', description: 'Valid ghost house rectangle with door',                 check: chkGhostHouse },
  { id: 'powerPellets',description: 'Exactly four power pellets in corner quadrants',        check: chkPowerPellets },
  { id: 'pelletCount', description: 'Dot pellet count between 220 and 260 inclusive',        check: chkPelletCount },
  { id: 'noOpenBlocks',description: 'No 2×2 block of walkable tiles (corridors one tile wide)', check: chkNoOpenBlocks },
];

/** Run all rule checkers; return { [ruleId]: boolean } */
export function checkMaze(maze) {
  const results = {};
  for (const rule of RULES) {
    try {
      results[rule.id] = !!rule.check(maze);
    } catch {
      results[rule.id] = false;
    }
  }
  return results;
}
