/**
 * Three.js renderer for Mazeman. Driven purely by engine state.
 *
 * Exports: createRenderer(container) → { sync(state, timeSeconds), describe(), three: { scene, camera, renderer } }
 *
 * - sync reads state and updates/draws the scene; never mutates state, contains no game rules.
 * - Rebuilds level meshes when state.maze.seed changes.
 * - Walls, ghost house, and doors come from state.maze.grid (static layout).
 * - Pellets and power pellets come from state.grid (live grid — eaten pellets become ' ').
 * - Pac-Man: yellow sphere body with animated chomp, facing direction of travel.
 * - Ghosts: four coloured rounded bodies with skirt and eyes; mode-driven colours (frightened=blue, eaten=eyes only).
 * - Camera: tilted chase camera following Pac-Man; also ?camera=overview for fixed frame.
 * - Handles window resize.
 */

import * as THREE from 'three';

/* ── constants ────────────────────────────────────────────────── */
const WALL_H       = 1.0;
const FLOOR_THICK  = 0.1;
const PELLET_R     = 0.12;
const POWER_R      = 0.28;
const PELLET_Y     = PELLET_R + 0.06;
const POWER_Y      = POWER_R + 0.06;

const WALL_COLOR    = 0x1818aa;
const WALL_EM       = 0x00eeff;
const GHOUSE_COLOR  = 0x0e0e5e;
const FLOOR_COLOR   = 0x08081a;
const PELLET_COLOR  = 0xffee44;
const POWER_EM      = 0xff22ff;
const DOOR_COLOR    = 0xff55aa;

/* Ghost colours */
const GHOST_COLORS = {
  blinky: '#ff0000',
  pinky:  '#ffb8ff',
  inky:   '#00ffff',
  clyde:  '#ffb852',
};
const FRIGHT_COLOR = '#2121de';
const FRIGHT_WHITE = '#ffffff';
const FRIGHT_FLASH_THRESHOLD = 2.0; // seconds remaining before flashing

/* Pac-Man */
const PACMAN_RADIUS   = 0.45;
const PACMAN_COLOR    = 0xffff00;
const PACMAN_SPEED_MULT = 10; // tiles/sec for rendering (engine drives logic)

/* Camera */
const OVERVIEW_POS   = { x: 14, y: 22, z: 40 };
const OVERVIEW_TARGET = { x: 14, y: 0, z: 15.5 };
const CHASE_BEHIND   = 8;
const CHASE_ABOVE    = 10;
const CHASE_LERP     = 0.02;

/* ── shared geometry / material caches ────────────────────────── */
const wallGeo        = new THREE.BoxGeometry(1, WALL_H, 1);
const pelletGeo      = new THREE.SphereGeometry(PELLET_R, 8, 6);
const powerGeo       = new THREE.SphereGeometry(POWER_R, 8, 6);
const doorGeo        = new THREE.CylinderGeometry(0.16, 0.16, WALL_H + 0.15, 8);
const ghGeo          = new THREE.BoxGeometry(1, WALL_H - 0.05, 1);
const floorGeo       = new THREE.BoxGeometry(29, FLOOR_THICK, 32);

const wallMat   = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.7, metalness: 0.2 });
const ghMat     = new THREE.MeshStandardMaterial({ color: GHOUSE_COLOR, emissive: WALL_EM, emissiveIntensity: 0.08, roughness: 0.9 });
const pelletMat = new THREE.MeshStandardMaterial({ color: PELLET_COLOR, emissive: PELLET_COLOR, emissiveIntensity: 0.6 });
const powerMat  = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: POWER_EM, emissiveIntensity: 2.5, roughness: 0.15 });
const doorMat   = new THREE.MeshStandardMaterial({ color: DOOR_COLOR, emissive: DOOR_COLOR, emissiveIntensity: 0.5 });
const floorMat  = new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1.0 });

/* ── helpers ──────────────────────────────────────────────────── */
const _m  = new THREE.Matrix4();
const _p  = new THREE.Vector3();
const _s  = new THREE.Vector3();
const _q  = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

/* Direction quaternion helpers — we map tile directions to Three.js rotations
   In our coordinate system: x=col (0..27), z=row (0..30), y=height.
   "right" = +x, "left" = -x, "down" = +z, "up" = -z. */
function dirToQuat(dir) {
  switch (dir) {
    case 'right': return _q.identity() && new THREE.Quaternion(); // identity = facing +z, we need 0 rotation for right...
    case 'left': return _q.setFromAxisAngle(_up, Math.PI);
    case 'up': return _q.setFromAxisAngle(_up, -Math.PI / 2);
    case 'down': return _q.setFromAxisAngle(_up, Math.PI / 2);
    default: return new THREE.Quaternion(); // identity = facing +z (= down)
  }
}

/* Actually let me recalculate: Three.js default camera looks down -Z.
   Our maze: x = column (right positive), z = row (down positive).
   We want Pac-Man to "face" its travel direction. If dir is 'right', 
   it should face +x. If 'down', it should face +z. If 'up', -z. If 'left', -x.
   
   The default quaternion (identity) has the object's +Z axis pointing along +Z.
   So identity = facing "down" in our maze.
   - right: rotate -90° around Y → looks along +X
   - left: rotate +90° around Y (or 180° from down) → looks along -X
   - up: rotate +90° around Y → looks along -Z
   - down: identity → looks along +Z
   
   Wait, let me be more careful. The right-hand rule: positive rotation around Y
   turns X toward Z. So rotate +90°: +X goes to +Z, +Z goes to -X.
   
   Identity: +Z axis points along +Z (facing down in maze). ✓
   Rotate -90° around Y (+X → +Z, +Z → -X): +Z axis now points along +X (facing right). ✓
   Rotate 180° around Y: +Z axis now points along -Z (facing up). ✓  
   Rotate +90° around Y: +Z axis now points along -X (facing left). ✓
*/

function dirToRotY(dir) {
  switch (dir) {
    case 'right': return -Math.PI / 2;
    case 'left':  return  Math.PI / 2;
    case 'up':    return  Math.PI;
    case 'down':  return  0;
    default:      return  0; // default: facing "down"
  }
}

/* ── public factory ───────────────────────────────────────────── */
export function createRenderer(container, cameraMode = 'chase') {

  /* ── scene ── */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050510);

  /* ── camera (tilted perspective) ── */
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 250);
  if (cameraMode === 'overview') {
    camera.position.set(OVERVIEW_POS.x, OVERVIEW_POS.y, OVERVIEW_POS.z);
    camera.lookAt(OVERVIEW_TARGET.x, OVERVIEW_TARGET.y, OVERVIEW_TARGET.z);
  } else {
    // Start near spawn so chase camera has no large initial jump
    camera.position.set(14, CHASE_ABOVE, 20);
    camera.lookAt(14, 0, 16);
  }

  /* ── renderer ── */
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  /* ── lights ── */
  scene.add(new THREE.AmbientLight(0x404070, 2.0));
  scene.add(new THREE.AmbientLight(0x303060, 1.0));
  const dir = new THREE.DirectionalLight(0xffffff, 1.2);
  dir.position.set(14, 50, 30);
  scene.add(dir);

  /* ── floor ── */
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(14, -FLOOR_THICK / 2, 15.5);
  scene.add(floor);

  /* ── grouped level container ── */
  const levelGroup = new THREE.Group();
  levelGroup.name = 'levelGroup';
  scene.add(levelGroup);

  /* ── meshes (built lazily) ── */
  let wallMesh       = null;
  let edgeLines      = null;
  let pelletMesh     = null;
  let powerMesh      = null;
  let ghMesh         = null;
  let doorMeshes     = [];
  let prevSeed       = null;

  /* cached pellet positions */
  let pelletPositions  = [];
  let powerPositions   = [];

  /* pellet count from live grid */
  let prevPelletCount  = null;
  let prevPowerCount   = null;

  /* power pellet pulse state */
  let _powerPelletScale = 0;

  /* ── Pac-Man group ── */
  const pacmanGroup = new THREE.Group();
  scene.add(pacmanGroup);

  // Body: yellow sphere
  const pacBodyGeo = new THREE.SphereGeometry(PACMAN_RADIUS, 24, 16);
  const pacBodyMat = new THREE.MeshStandardMaterial({
    color: PACMAN_COLOR, roughness: 0.4, metalness: 0.1,
  });
  const pacBody = new THREE.Mesh(pacBodyGeo, pacBodyMat);
  pacmanGroup.add(pacBody);

  // Eyes: two small white spheres with black pupils
  const eyeGeo = new THREE.SphereGeometry(0.08, 8, 6);
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const pupilGeo = new THREE.SphereGeometry(0.04, 6, 4);
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.5 });

  const leftEye = new THREE.Group();
  const lw = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  const lp = new THREE.Mesh(pupilGeo, pupilMat);
  lp.position.z = 0.06;
  leftEye.add(lw, lp);
  leftEye.position.set(-0.12, 0.22, 0.28);

  const rightEye = new THREE.Group();
  const rw = new THREE.Mesh(eyeGeo, eyeWhiteMat);
  const rp = new THREE.Mesh(pupilGeo, pupilMat);
  rp.position.z = 0.06;
  rightEye.add(rw, rp);
  rightEye.position.set(0.12, 0.22, 0.28);

  pacmanGroup.add(leftEye, rightEye);

  /* ── Ghost groups ── */
  const ghostGroups = {};
  for (const gid of ['blinky', 'pinky', 'inky', 'clyde']) {
    const gGroup = new THREE.Group();
    scene.add(gGroup);
    ghostGroups[gid] = gGroup;
  }

  /* Build ghost meshes once */
  for (const [gid, hexStr] of Object.entries(GHOST_COLORS)) {
    const col = new THREE.Color(hexStr);
    const gGroup = ghostGroups[gid];

    // Body: hemisphere-ish using SphereGeometry (top half) + cylinder skirt
    // Actually: a SphereGeometry scaled on Y, then a cylinder for the bottom
    const bodyGeo = new THREE.SphereGeometry(0.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: col, roughness: 0.5, metalness: 0.1,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.15;
    gGroup.add(body);

    // Skirt: small cylinder with scalloped look — just a short cylinder
    const skirtGeo = new THREE.CylinderGeometry(0.38, 0.35, 0.15, 12);
    const skirt = new THREE.Mesh(skirtGeo, bodyMat.clone());
    skirt.position.y = -0.05;
    gGroup.add(skirt);

    // Eyes
    const eyeW = new THREE.Mesh(eyeGeo, eyeWhiteMat.clone());
    eyeW.position.set(-0.12, 0.25, 0.28);
    const eyeR = new THREE.Mesh(eyeGeo, eyeWhiteMat.clone());
    eyeR.position.set(0.12, 0.25, 0.28);

    // Pupils (tiny black spheres)
    const pupilW = new THREE.Mesh(pupilGeo, pupilMat.clone());
    pupilW.position.set(-0.12, 0.25, 0.33);
    const pupilR = new THREE.Mesh(pupilGeo, pupilMat.clone());
    pupilR.position.set(0.12, 0.25, 0.33);

    gGroup.add(eyeW, eyeR, pupilW, pupilR);

    // Store references for visibility control
    gGroup.userData.body = body;
    gGroup.userData.skirt = skirt;
    gGroup.userData.eyes = [eyeW, eyeR, pupilW, pupilR];
    gGroup.userData.bodyMat = bodyMat;
    gGroup.userData.normalColor = col;
  }

  /* ── helpers ──────────────────────────────────────────────── */
  function clearLevel() {
    const clear = meshes => {
      if (!meshes) return;
      if (meshes.isInstancedMesh) { levelGroup.remove(meshes); meshes.dispose(); }
      else if (Array.isArray(meshes)) { meshes.forEach(m => { levelGroup.remove(m); m.geometry?.dispose(); m.material?.dispose(); }); }
      else if (meshes.isLineSegments) { levelGroup.remove(meshes); meshes.geometry.dispose(); }
      else { levelGroup.remove(meshes); meshes.dispose(); }
    };
    clear(wallMesh);  clear(edgeLines); clear(pelletMesh);
    clear(powerMesh); clear(ghMesh);   clear(doorMeshes);
    wallMesh = edgeLines = pelletMesh = powerMesh = ghMesh = null;
    doorMeshes = [];
    pelletPositions = [];
    powerPositions = [];
    prevPelletCount = prevPowerCount = null;
    prevSeed = null;
  }

  /* Position helper: x=col (0..27), z=row (0..30), y=height */
  function pos(x, y, z) { _p.set(x + 0.5, y, z + 0.5); }

  /* ── build thin edge lines ── */
  function buildEdgeLines(wallPositions, grid, W, H) {
    const inset = 0.03;
    const pts = [];
    for (const [col, row] of wallPositions) {
      const cx = col + 0.5;
      const cz = row + 0.5;
      const y  = WALL_H;
      const lo = inset;
      const hi = 1 - inset;
      const isN = (row === 0) || (grid[row - 1]?.[col] !== '#');
      const isS = (row === H - 1) || (grid[row + 1]?.[col] !== '#');
      const isE = (col === W - 1) || (grid[row]?.[col + 1] !== '#');
      const isW = (col === 0) || (grid[row]?.[col - 1] !== '#');
      if (isN) { pts.push(cx + hi, y, cz + lo,  cx - hi, y, cz + lo); }
      if (isS) { pts.push(cx + hi, y, cz + hi,  cx - hi, y, cz + hi); }
      if (isE) { pts.push(cx + hi, y, cz + hi,  cx + hi, y, cz - lo); }
      if (isW) { pts.push(cx - hi, y, cz + hi,  cx - hi, y, cz - lo); }
    }
    const buf = new Float32Array(pts);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(buf, 3));

    const mat = new THREE.LineBasicMaterial({
      color: WALL_EM, transparent: true, opacity: 0.9,
    });
    return new THREE.LineSegments(geo, mat);
  }

  /* ── rebuild static layout from state.maze.grid ── */
  function rebuild(state) {
    const grid = state.maze.grid;
    const W = state.maze.width;
    const H = state.maze.height;

    clearLevel();

    /* ── count wall tiles ── */
    let wc = 0, gc = 0;
    const wallPositions = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '#') { wc++; wallPositions.push([x, y]); }
        if (grid[y][x] === 'G') gc++;
      }

    /* ── wall blocks ── */
    if (wc > 0) {
      wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, wc);
      levelGroup.add(wallMesh);
      let wi = 0;
      for (const [x, y] of wallPositions) {
        pos(x, WALL_H / 2, y);
        wallMesh.setMatrixAt(wi, _m.makeTranslation(_p.x, _p.y, _p.z));
        wi++;
      }
      wallMesh.instanceMatrix.needsUpdate = true;
    }

    /* ── thin glowing edge lines ── */
    if (wc > 0) {
      edgeLines = buildEdgeLines(wallPositions, grid, W, H);
      levelGroup.add(edgeLines);
    }

    /* ── ghost house ── */
    if (gc > 0) {
      ghMesh = new THREE.InstancedMesh(ghGeo, ghMat, gc);
      levelGroup.add(ghMesh);
      let gi = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (grid[y][x] === 'G') {
            pos(x, (WALL_H - 0.05) / 2, y);
            ghMesh.setMatrixAt(gi++, _m.makeTranslation(_p.x, _p.y, _p.z));
          }
        }
      }
      ghMesh.instanceMatrix.needsUpdate = true;
    }

    /* ── door ── */
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '-') {
          const dm = new THREE.Mesh(doorGeo, doorMat);
          pos(x, (WALL_H + 0.15) / 2, y);
          dm.position.copy(_p);
          levelGroup.add(dm);
          doorMeshes.push(dm);
        }
      }
    }

    /* ── pellets from LIVE grid ── */
    const liveGrid = state.grid;
    let pc = 0, poc = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (liveGrid[y][x] === '.') pc++;
        else if (liveGrid[y][x] === 'o') poc++;
      }
    }

    if (pc > 0) {
      pelletMesh = new THREE.InstancedMesh(pelletGeo, pelletMat, pc);
      pelletPositions = [];
      levelGroup.add(pelletMesh);
    }
    if (poc > 0) {
      powerMesh = new THREE.InstancedMesh(powerGeo, powerMat, poc);
      powerPositions = [];
      levelGroup.add(powerMesh);
    }

    let pi = 0, poi = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ch = liveGrid[y][x];
        if (ch === '.') {
          pos(x, PELLET_Y, y);
          if (pelletMesh) {
            pelletMesh.setMatrixAt(pi, _m.makeTranslation(_p.x, _p.y, _p.z));
            pelletPositions.push([_p.x, _p.y, _p.z]);
            pi++;
          }
        } else if (ch === 'o') {
          pos(x, POWER_Y, y);
          if (powerMesh) {
            powerMesh.setMatrixAt(poi, _m.makeTranslation(_p.x, _p.y, _p.z));
            powerPositions.push([_p.x, _p.y, _p.z]);
            poi++;
          }
        }
      }
    }
    pelletMesh?.instanceMatrix && (pelletMesh.instanceMatrix.needsUpdate = true);
    powerMesh?.instanceMatrix && (powerMesh.instanceMatrix.needsUpdate = true);

    prevPelletCount = pc;
    prevPowerCount  = poc;
    prevSeed        = state.maze.seed;
  }

  /* ── update pellet visibility ── */
  function updatePellets(state) {
    const grid = state.grid;
    const W = state.maze.width, H = state.maze.height;

    let pc = 0, poc = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '.') pc++;
        else if (grid[y][x] === 'o') poc++;
      }
    }

    /* Rebuild pellet mesh if count changed */
    if (pc !== prevPelletCount) {
      if (pelletMesh) { levelGroup.remove(pelletMesh); pelletMesh.dispose(); }
      prevPelletCount = pc;
      if (pc > 0) {
        pelletMesh = new THREE.InstancedMesh(pelletGeo, pelletMat, pc);
        pelletPositions = [];
        levelGroup.add(pelletMesh);
      } else {
        pelletMesh = null;
        pelletPositions = [];
      }
      let pi = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (grid[y][x] === '.') {
            pos(x, PELLET_Y, y);
            if (pelletMesh) {
              pelletMesh.setMatrixAt(pi, _m.makeTranslation(_p.x, _p.y, _p.z));
              pelletPositions.push([_p.x, _p.y, _p.z]);
              pi++;
            }
          }
        }
      }
      pelletMesh && (pelletMesh.instanceMatrix.needsUpdate = true);
    }

    /* Rebuild power pellet mesh if count changed */
    if (poc !== prevPowerCount) {
      if (powerMesh) { levelGroup.remove(powerMesh); powerMesh.dispose(); }
      prevPowerCount = poc;
      if (poc > 0) {
        powerMesh = new THREE.InstancedMesh(powerGeo, powerMat, poc);
        powerPositions = [];
        levelGroup.add(powerMesh);
      } else {
        powerMesh = null;
        powerPositions = [];
      }
      let poi = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (grid[y][x] === 'o') {
            pos(x, POWER_Y, y);
            if (powerMesh) {
              powerMesh.setMatrixAt(poi, _m.makeTranslation(_p.x, _p.y, _p.z));
              powerPositions.push([_p.x, _p.y, _p.z]);
              poi++;
            }
          }
        }
      }
      powerMesh && (powerMesh.instanceMatrix.needsUpdate = true);
    }
  }

  /* ── sync Pac-Man ── */
  function syncPacman(state, time) {
    const pm = state.pacman;
    if (!pm) return;

    const wx = pm.x + 0.5;
    const wz = pm.y + 0.5;
    pacmanGroup.position.set(wx, PACMAN_RADIUS, wz);

    // Face direction
    const rotY = dirToRotY(pm.dir);
    pacmanGroup.rotation.y = rotY;

    // Chomp animation: alternate between open and closed mouth
    // Use scaleY to simulate chomp (squash the "mouth" area)
    const chompPhase = (Math.sin(time * 10) + 1) / 2; // 0 to 1
    const chompScale = 1.0 - 0.08 * chompPhase; // subtle squash
    pacmanGroup.scale.set(1, chompScale, 1);

    // Keep eyes always upright (counter-rotate on XZ)
    leftEye.rotation.x = 0;
    leftEye.rotation.z = 0;
    rightEye.rotation.x = 0;
    rightEye.rotation.z = 0;
  }

  /* ── sync ghosts ── */
  function syncGhosts(state, time) {
    const ghosts = state.ghosts || [];
    const frightTimer = state.frightTimer || 0;

    for (const ghost of ghosts) {
      const gGroup = ghostGroups[ghost.id];
      if (!gGroup) continue;

      const wx = ghost.x + 0.5;
      const wz = ghost.y + 0.5;
      gGroup.position.set(wx, 0.35, wz);

      // Face direction
      const rotY = dirToRotY(ghost.dir);
      gGroup.rotation.y = rotY;

      const mode = ghost.mode || 'scatter';
      const body = gGroup.userData.body;
      const skirt = gGroup.userData.skirt;
      const eyes = gGroup.userData.eyes;
      const bodyMat = gGroup.userData.bodyMat;

      if (mode === 'eaten') {
        // Only eyes visible
        body.visible = false;
        skirt.visible = false;
        if (eyes) eyes.forEach(e => { e.visible = true; });
      } else if (mode === 'house') {
        body.visible = true;
        skirt.visible = true;
        if (eyes) eyes.forEach(e => { e.visible = true; });
        // Restore normal color
        bodyMat.color.copy(gGroup.userData.normalColor);
        bodyMat.emissive.setHex(0x000000);
        bodyMat.emissiveIntensity = 0;
      } else if (mode === 'frightened') {
        body.visible = true;
        skirt.visible = true;
        if (eyes) eyes.forEach(e => { e.visible = true; });

        // Flash white during last ~2 seconds
        if (frightTimer > 0 && frightTimer <= FRIGHT_FLASH_THRESHOLD) {
          const flashOn = Math.sin(time * 12) > 0;
          if (flashOn) {
            bodyMat.color.set(FRIGHT_WHITE);
            bodyMat.emissive.setHex(0x000000);
            bodyMat.emissiveIntensity = 0;
          } else {
            bodyMat.color.set(FRIGHT_COLOR);
            bodyMat.emissive.setHex(0x000000);
            bodyMat.emissiveIntensity = 0;
          }
        } else {
          bodyMat.color.set(FRIGHT_COLOR);
          bodyMat.emissive.setHex(0x000000);
          bodyMat.emissiveIntensity = 0;
        }
      } else {
        // Normal mode (scatter / chase)
        body.visible = true;
        skirt.visible = true;
        if (eyes) eyes.forEach(e => { e.visible = true; });
        bodyMat.color.copy(gGroup.userData.normalColor);
        bodyMat.emissive.setHex(0x000000);
        bodyMat.emissiveIntensity = 0;
      }
    }

    // Hide any ghosts not present in state (e.g. after reset)
    for (const gid of Object.keys(ghostGroups)) {
      const found = ghosts.some(g => g.id === gid);
      if (!found) {
        ghostGroups[gid].visible = false;
      }
    }
  }

  /* ── sync camera ── */
  let prevPacX = null, prevPacY = null;

  function syncCamera(state, time) {
    const pm = state.pacman;
    if (!pm) return;

    const wx = pm.x + 0.5;
    const wz = pm.y + 0.5;

    if (cameraMode === 'overview') {
      // Fixed tilted camera framing the whole maze
      camera.position.set(OVERVIEW_POS.x, OVERVIEW_POS.y, OVERVIEW_POS.z);
      camera.lookAt(OVERVIEW_TARGET.x, OVERVIEW_TARGET.y, OVERVIEW_TARGET.z);
    } else {
      // Chase camera: follows behind Pac-Man
      const dir = pm.dir || 'down';
      // Determine "behind" relative to Pac-Man's facing direction
      // Behind is opposite to the facing direction
      let behindX = 0, behindZ = 0;
      switch (dir) {
        case 'right': behindX = -CHASE_BEHIND; break;
        case 'left':  behindX = CHASE_BEHIND;  break;
        case 'up':    behindZ = CHASE_BEHIND;  break;
        case 'down':  behindZ = -CHASE_BEHIND; break;
      }

      // Target position: behind and above Pac-Man
      const targetX = wx + behindX;
      const targetZ = wz + behindZ;
      const targetY = CHASE_ABOVE;

      // Smooth follow (lerp) — but handle tunnel wrap
      // For tunnel wrap: if the jump is large, take the shorter path
      const lerpFactor = CHASE_LERP; // per-frame lerp factor
      camera.position.x += (targetX - camera.position.x) * lerpFactor;
      camera.position.y += (targetY - camera.position.y) * lerpFactor;
      camera.position.z += (targetZ - camera.position.z) * lerpFactor;

      camera.lookAt(wx, 0.3, wz);

      prevPacX = wx;
      prevPacY = wz;
    }
  }

  /* ── public API: sync ── */
  function sync(state, timeSeconds) {
    if (prevSeed === null || prevSeed !== state.maze.seed) {
      rebuild(state);
    } else {
      updatePellets(state);
    }

    /* ── power pellet pulse ── */
    const pulse = 1.0 + 0.35 * Math.sin(timeSeconds * 5.0);
    _powerPelletScale = pulse;

    if (powerMesh && powerMesh.count > 0) {
      for (let i = 0; i < powerMesh.count; i++) {
        const p = powerPositions[i];
        _m.makeScale(pulse, pulse, pulse);
        _m.setPosition(p[0], p[1], p[2]);
        powerMesh.setMatrixAt(i, _m);
      }
      powerMesh.instanceMatrix.needsUpdate = true;
      powerMat.emissiveIntensity = 1.5 + 1.5 * Math.sin(timeSeconds * 5.0);
    }

    /* ── sync living entities ── */
    if (state.status !== 'gameover') {
      syncPacman(state, timeSeconds);
      syncGhosts(state, timeSeconds);
    } else {
      syncPacman(state, timeSeconds);
      syncGhosts(state, timeSeconds);
    }

    /* ── camera ── */
    syncCamera(state, timeSeconds);

    renderer.render(scene, camera);
  }

  /* ── public API: describe ── */
  let stateRef = null;

  function describe() {
    const pm = stateRef ? stateRef.pacman : null;
    const ghosts = stateRef ? stateRef.ghosts || [] : [];
    const frightTimer = stateRef ? stateRef.frightTimer || 0 : 0;

    // Build ghost descriptions with current colours
    const ghostDescs = [];
    for (const g of ghosts) {
      const gid = g.id;
      const gGroup = ghostGroups[gid];
      let color = '#000000';
      let bodyVisible = true;

      if (gGroup) {
        const body = gGroup.userData.body;
        const mat = gGroup.userData.bodyMat;
        if (body && body.visible && mat) {
          const c = mat.color;
          color = '#' + c.getHexString();
        }
        if (g.mode === 'eaten') {
          bodyVisible = false;
        }
      } else {
        // Fallback: use normal colour
        const col = new THREE.Color(GHOST_COLORS[gid] || '#888888');
        color = '#' + col.getHexString();
      }

      ghostDescs.push({
        id: g.id,
        color,
        bodyVisible,
      });
    }

    return {
      seed: stateRef ? stateRef.maze.seed : null,
      wallMeshes: wallMesh ? wallMesh.count : 0,
      pellets: pelletMesh ? pelletMesh.count : 0,
      powerPellets: powerMesh ? powerMesh.count : 0,
      powerPelletScale: _powerPelletScale !== 0 ? _powerPelletScale : 0,
      pacman: pm ? { x: pm.x + 0.5, z: pm.y + 0.5 } : null,
      ghosts: ghostDescs,
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      cameraMode: cameraMode,
    };
  }

  /* ── resize ── */
  function onResize() {
    const w = container.clientWidth, h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }
  window.addEventListener('resize', onResize);

  return {
    sync(state, timeSeconds) { stateRef = state; sync(state, timeSeconds); },
    describe() { return describe(); },
    three: { scene, camera, renderer },
  };
}
