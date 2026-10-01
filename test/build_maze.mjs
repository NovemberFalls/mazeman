import { checkMaze } from '../src/rules.mjs';
const W = 28, H = 31;
function sym(L) { return L + L.split('').reverse().join(''); }
const sc = n => ' '.repeat(n);

// Patterns (14-char left halves):
// Corridor:  '#.............'  -> Full[1-26] walkable (26 dots)
// Wall:      '#.##########.' -> dots at 1,13,14,26 (4 dots)
// PowerPel:  '#..o..........'  -> 24 dots + 'o' at 3,24
// Bridge:    '#' + sc(8) + '####.' -> SPACES 1-8, dots 13-14
// Door:      '#' + sc(8) + '####-' -> SPACES 1-8, '-' at 13
// G:         '#' + sc(8) + '#GGGG' -> SPACES 1-8, G at 10-13

const L = [];
L.push('############################'.slice(0,14));  //  0: border
L.push('#.............');                            //  1: corridor (26)
L.push('#.###########.');                            //  2: wall (4)
L.push('#..o..........');                            //  3: power pellets (24+2o)
L.push('#.###########.');                            //  4: wall (4)
L.push('#.............');                            //  5: corridor (26)
L.push('#.###########.');                            //  6: wall (4)
L.push('#.###########.');                            //  7: wall (4)
L.push('#.###########.');                            //  8: wall (4)
L.push('#.###########.');                            //  9: wall (4)
L.push('#.###########.');                            // 10: wall (4)
L.push('#.###########.');                            // 11: wall (4)
L.push('#' + sc(8) + '####.');                        // 12: bridge (2)
L.push('#' + sc(8) + '####.');                        // 13: bridge (2)
L.push('#' + sc(8) + '####-');                        // 14: door (0)
L.push('#' + sc(8) + '#GGGG');                        // 15: G (0)
L.push('#' + sc(8) + '#GGGG');                        // 16: G (0)
L.push('#' + sc(8) + '#GGGG');                        // 17: G (0)
L.push('#' + sc(8) + '#GGGG');                        // 18: G (0)
L.push('#' + sc(8) + '#GGGG');                        // 19: G (0)
L.push('#' + sc(8) + '#GGGG');                        // 20: G (0)
L.push('#' + sc(8) + '#####');                         // 21: below G (0)
L.push(sc(14));                                    // 22: tunnel (sym'd to 28 spaces)
L.push('#.............');                            // 23: corridor (26)
L.push('#.###########.');                            // 24: wall (4)
L.push('#.............');                            // 25: corridor (26)
L.push('#.............');                            // 26: corridor (26)
L.push('#..o..........');                            // 27: power pellets (24+2o)
L.push('#.###########.');                            // 28: wall (4)
L.push('#.............');                            // 29: corridor (26)
L.push('############################'.slice(0,14));  // 30: border

const grid = L.map(l => sym(l));
let errs = 0;
for (let i = 0; i < L.length; i++) {
  if (L[i].length !== 14) { errs++; console.error(`L${i}: len=${L[i].length}`); }
}
for (let y = 0; y < 31; y++) {
  if (grid[y].length !== 28) { errs++; console.error(`R${y}: len=${grid[y].length}`); }
}
if (errs === 0) console.log('OK: structure');

// Count tiles
let dotCount = 0, oCount = 0, spaceCount = 0;
for (let y = 0; y < 31; y++)
  for (let x = 0; x < 28; x++) {
    const ch = grid[y][x];
    if (ch === '.') dotCount++;
    if (ch === 'o') oCount++;
    if (ch === ' ') spaceCount++;
  }
console.log(`Dots: ${dotCount}, o: ${oCount}, spaces: ${spaceCount}`);
console.log(`Pellets (dot only): ${dotCount} [need 220-260]`);

const isW = ch => ch === '.' || ch === 'o' || ch === ' ';

// Tunnel check
let tunnelRows = [];
for (let y = 1; y < 30; y++)
  if (isW(grid[y][0]) && isW(grid[y][27])) tunnelRows.push(y);
console.log(`Tunnel rows: ${tunnelRows.length} (${tunnelRows.join(', ')})`);

// Border check
let borderOk = true;
const tRow = tunnelRows[0];
for (let y = 0; y < 31; y++) {
  if (y === tRow) continue;
  if (grid[y][0] !== '#') { console.log(`  R${y} col0`); borderOk = false; }
  if (grid[y][27] !== '#') { console.log(`  R${y} col27`); borderOk = false; }
}
if (borderOk) console.log('Borders OK');

// Ghost house
let gTiles = [], dashes = [];
for (let y = 0; y < 31; y++)
  for (let x = 0; x < 28; x++) {
    if (grid[y][x] === 'G') gTiles.push({x,y});
    if (grid[y][x] === '-') dashes.push({x,y});
  }
if (gTiles.length && dashes.length === 2) {
  const gMinX = Math.min(...gTiles.map(t=>t.x));
  const gMaxX = Math.max(...gTiles.map(t=>t.x));
  const gMinY = Math.min(...gTiles.map(t=>t.y));
  const gMaxY = Math.max(...gTiles.map(t=>t.y));
  console.log(`G rect: ${gMaxX-gMinX+1}w x ${gMaxY-gMinY+1}h at (${gMinX},${gMinY})`);
  const dRow = dashes[0].y;
  let ghOk = true;
  for (let c = gMinX-1; c <= gMaxX+1; c++) {
    if ([13,14].includes(c)) continue;
    if (grid[dRow][c] !== '#') { console.log(`  GH top (${c},${dRow})`); ghOk = false; }
  }
  for (let c = gMinX-1; c <= gMaxX+1; c++)
    if (grid[gMaxY+1][c] !== '#') { console.log(`  GH bot (${c},${gMaxY+1})`); ghOk = false; }
  for (let r = dRow+1; r <= gMaxY; r++) {
    if (grid[r][gMinX-1] !== '#') { console.log(`  GH left (${gMinX-1},${r})`); ghOk = false; }
    if (grid[r][gMaxX+1] !== '#') { console.log(`  GH right (${gMaxX+1},${r})`); ghOk = false; }
  }
  if (ghOk) console.log('  G border OK');
  for (const c of [13,14])
    console.log(`  Above door (${c},${dRow-1}): '${grid[dRow-1][c]}' ${isW(grid[dRow-1][c])?'walk':'blk'}`);
}

// Dead ends
const dirs = [[0,-1],[0,1],[-1,0],[1,0]];
let deadEnds = 0;
console.log('\n=== DEAD ENDS ===');
for (let y = 0; y < 31 && deadEnds < 20; y++)
  for (let x = 0; x < 28 && deadEnds < 20; x++) {
    if (!isW(grid[y][x])) continue;
    let nb = 0;
    for (const [dx,dy] of dirs) {
      let nx = x+dx, ny = y+dy;
      if (ny === 22 && (nx < 0 || nx >= W)) nx = nx < 0 ? W-1 : 0;
      if (ny<0||ny>=31||nx<0||nx>=W) continue;
      if (isW(grid[ny][nx])) nb++;
    }
    if (nb < 2) { console.log(`  (${x},${y}) nb=${nb} ch='${grid[y][x]}'`); deadEnds++; }
  }
if (!deadEnds) console.log('  None');

// BFS
const maze = { seed:42, width:W, height:31, grid, spawn:{x:12,y:25}, tunnelRow:22 };
const vx = new Set(), q = [[maze.spawn.x, maze.spawn.y]];
vx.add(`${maze.spawn.x},${maze.spawn.y}`);
while (q.length) {
  const [cx,cy] = q.shift();
  for (const [dx,dy] of dirs) {
    let nx = cx+dx, ny = cy+dy;
    if (ny===22&&(nx<0||nx>=W)) nx = nx<0?W-1:0;
    if (ny>=0&&ny<31&&nx>=0&&nx<W&&isW(grid[ny][nx])&&!vx.has(`${nx},${ny}`)){
      vx.add(`${nx},${ny}`); q.push([nx,ny]);
    }
  }
}
let tw = 0;
for (let y=0;y<31;y++) for (let x=0;x<28;x++) if (isW(grid[y][x])) tw++;
console.log(`\nCONNECTIVITY: ${vx.size}/${tw}`);
if (vx.size !== tw) {
  let m = [];
  for (let y=0;y<31;y++) for (let x=0;x<28;x++)
    if (isW(grid[y][x])&&!vx.has(`${x},${y}`)) m.push(`(${x},${y})`);
  console.log(`  Missing: ${m.join(', ')}`);
}

// Rules
console.log('\n=== RULES ===');
const res = checkMaze(maze);
for (const [id, pass] of Object.entries(res)) console.log(`  ${id}: ${pass?'PASS':'FAIL'}`);

console.log('\n=== MAZE ===');
for (let y = 0; y < 31; y++) console.log(`${String(y).padStart(2)}: ${grid[y]}`);
