/**
 * Three.js renderer for Mazeman. Driven purely by engine state.
 *
 * Exports: createRenderer(container) → { sync(state, timeSeconds), describe(), three: { scene, camera, renderer } }
 *
 * - sync reads state and updates/draws the scene; never mutates state.
 * - Pac-Man: sphere body with animated up/down chomp via two hemispherical jaws
 *   hinged on local X. Upper jaw (with eyes) rotates up, lower jaw rotates down.
 *   Dark disc caps close the flat faces so the mouth interior is not see-through.
 * - Ghosts: four coloured rounded bodies with skirt and eyes;
 *   mode-driven colours (frightened=blue, eaten=eyes only, flash near end).
 *   Body and skirt share one material so colour changes propagate to both.
 * - Camera: tilted chase camera following Pac-Man smoothly (dt-based lerp
 *   with tunnel-wrap handling); also ?camera=overview for fixed frame.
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
const FRIGHT_FLASH_THRESHOLD = 2.0;

/* Pac-Man */
const PACMAN_RADIUS   = 0.45;
const PACMAN_COLOR    = 0xffff00;
const PACMAN_DARK     = 0x888800;  // dark yellow for inside of mouth
const MAX_MOUTH_ANGLE = 1.4;       // radians — how wide the mouth opens (visibly chomping)

/* Camera */
const OVERVIEW_POS   = { x: 14, y: 22, z: 40 };
const OVERVIEW_TARGET = { x: 14, y: 0, z: 15.5 };
const CHASE_BEHIND   = 8;
const CHASE_ABOVE    = 10;
const CHASE_LERP_RATE = 10.0;   // per-second smoothing rate (dt-based lerp)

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

/* Map a tile direction to the group's rotation.y so that local +Z
   points in the travel direction (needed for the mouth wedge).
   FIX (attempt 3): right=+PI/2, left=-PI/2 so local +Z → world +X for right. */
function dirToRotY(dir) {
  switch (dir) {
    case 'right': return  Math.PI / 2;
    case 'left':  return -Math.PI / 2;
    case 'up':    return  Math.PI;
    case 'down':  return  0;
    default:      return  0;
  }
}

/* ── public factory ───────────────────────────────────────────── */
export function createRenderer(container, cameraMode) {
  if (cameraMode === undefined) cameraMode = 'chase';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050510);

  /* ── camera ── */
  const camera = new THREE.PerspectiveCamera(
    60,
    container.clientWidth / container.clientHeight,
    0.1,
    250,
  );
  camera.updateProjectionMatrix();
  if (cameraMode === 'overview') {
    camera.position.set(OVERVIEW_POS.x, OVERVIEW_POS.y, OVERVIEW_POS.z);
    camera.lookAt(OVERVIEW_TARGET.x, OVERVIEW_TARGET.y, OVERVIEW_TARGET.z);
  } else {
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
  const dl = new THREE.DirectionalLight(0xffffff, 1.2);
  dl.position.set(14, 50, 30);
  scene.add(dl);

  /* ── floor ── */
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(14, -FLOOR_THICK / 2, 15.5);
  scene.add(floor);

  /* ── level container ── */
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
  let pelletPositions = [];
  let powerPositions  = [];
  let prevPelletCount = null;
  let prevPowerCount  = null;
  let _powerPelletScale = 0;

  /* ── Pac-Man group ── */
  const pacmanGroup = new THREE.Group();
  scene.add(pacmanGroup);

  /* Body: complete sphere (mouth closed when jaws are together) */
  const pacBodyGeo = new THREE.SphereGeometry(PACMAN_RADIUS, 24, 16);
  const pacBodyMat = new THREE.MeshStandardMaterial({
    color: PACMAN_COLOR, roughness: 0.4, metalness: 0.1,
  });
  const pacBody = new THREE.Mesh(pacBodyGeo, pacBodyMat);
  pacmanGroup.add(pacBody);

  /* ── jaw construction ── */
  /* buildJaws returns { upper, lower, upperCap, lowerCap } with old geometries disposed.
     Each jaw is a hemisphere whose flat face is on the XZ plane (normal = ±Z).
     The jaws rotate about local X: upper by +mouthAngle/2, lower by -mouthAngle/2. */
  function buildJaws(mouthAngle) {
    const upper = new THREE.Group();
    const lower = new THREE.Group();

    /* Upper jaw: hemisphere from equator (y=0) up to +y pole */
    const upperMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PACMAN_RADIUS, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      pacBodyMat,
    );
    upperMesh.rotation.x = Math.PI / 2;       // flat face in XZ plane, curved part +y
    upper.add(upperMesh);

    /* Upper disc cap (dark — closes the mouth interior) */
    const upperCap = new THREE.Mesh(
      new THREE.CircleGeometry(PACMAN_RADIUS, 24),
      new THREE.MeshStandardMaterial({ color: PACMAN_DARK, roughness: 0.8, side: THREE.DoubleSide }),
    );
    upperCap.rotation.x = Math.PI / 2;         // disc in XZ plane
    upper.add(upperCap);

    /* Lower jaw: hemisphere from equator down to -y pole */
    const lowerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(PACMAN_RADIUS, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
      pacBodyMat,
    );
    lowerMesh.rotation.x = Math.PI / 2;        // flat face in XZ plane, curved part -y
    lower.add(lowerMesh);

    /* Lower disc cap (dark) */
    const lowerCap = new THREE.Mesh(
      new THREE.CircleGeometry(PACMAN_RADIUS, 24),
      new THREE.MeshStandardMaterial({ color: PACMAN_DARK, roughness: 0.8, side: THREE.DoubleSide }),
    );
    lowerCap.rotation.x = Math.PI / 2;         // disc in XZ plane
    lower.add(lowerCap);

    /* Dispose old jaw components */
    const jawState = pacmanGroup.userData.jawState;
    if (jawState) {
      if (jawState.upperMesh) { jawState.upperMesh.geometry.dispose(); }
      if (jawState.upperCap)  { jawState.upperCap.geometry?.dispose(); }
      if (jawState.lowerMesh) { jawState.lowerMesh.geometry.dispose(); }
      if (jawState.lowerCap)  { jawState.lowerCap.geometry?.dispose(); }
      if (jawState.upperMesh) pacmanGroup.remove(jawState.upperMesh);
      if (jawState.upperCap)  pacmanGroup.remove(jawState.upperCap);
      if (jawState.lowerMesh) pacmanGroup.remove(jawState.lowerMesh);
      if (jawState.lowerCap)  pacmanGroup.remove(jawState.lowerCap);
    }

    /* Cache references for future disposal */
    pacmanGroup.userData.jawState = { upperMesh, upperCap, lowerMesh, lowerCap };

    return { upper, upperMesh, upperCap, lower, lowerMesh, lowerCap };
  }

  /* ── eyes ── */
  const pmEyeGeo  = new THREE.SphereGeometry(0.10, 8, 6);
  const pmPupilGeo = new THREE.SphereGeometry(0.05, 6, 4);
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.5 });

  /* Create eye groups — positions are set after buildJaws (we attach to upper jaw) */
  function createEyeGroup(x) {
    const eye = new THREE.Group();
    const white = new THREE.Mesh(pmEyeGeo, eyeWhiteMat);
    const pupil = new THREE.Mesh(pmPupilGeo, pupilMat);
    pupil.position.z = 0.08;    // pupil faces forward (+Z)
    eye.add(white, pupil);
    eye.position.x = x;
    return eye;
  }

  /* Build jaws first */
  let jaws = buildJaws(0);

  /* Position eyes on the upper jaw (will be rotated with it) */
  const eyeY = 0.28;
  const eyeZ = 0.15;
  const leftEye  = createEyeGroup(-0.15);
  leftEye.position.y = eyeY;
  leftEye.position.z = eyeZ;
  jaws.upper.add(leftEye);

  const rightEye = createEyeGroup(0.15);
  rightEye.position.y = eyeY;
  rightEye.position.z = eyeZ;
  jaws.upper.add(rightEye);

  /* ── Ghost groups ── */
  const ghostGroups = {};
  for (const gid of ['blinky', 'pinky', 'inky', 'clyde']) {
    const gGroup = new THREE.Group();
    scene.add(gGroup);
    ghostGroups[gid] = gGroup;
  }

  for (const [gid, hexStr] of Object.entries(GHOST_COLORS)) {
    const col = new THREE.Color(hexStr);
    const gGroup = ghostGroups[gid];

    /* Body: hemisphere-ish */
    const bodyGeo = new THREE.SphereGeometry(0.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
    /* FIX: single material shared by body AND skirt */
    const bodyMat = new THREE.MeshStandardMaterial({
      color: col, roughness: 0.5, metalness: 0.1,
      emissive: col, emissiveIntensity: 0.25,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = 0.15;
    gGroup.add(body);

    /* Skirt: taller flared cylinder — shares bodyMat (not bodyMat.clone()) */
    const skirtGeo = new THREE.CylinderGeometry(0.39, 0.42, 0.25, 16);
    const skirt = new THREE.Mesh(skirtGeo, bodyMat);
    skirt.position.y = -0.05;
    gGroup.add(skirt);

    /* Eyes — placed on/outside body surface (z≈0.40 vs body surface z≈0.37 at that x,y).
       Whites r=0.11, pupils r=0.05 so they're clearly visible from the chase view. */
    const ghostEyeGeo   = new THREE.SphereGeometry(0.11, 8, 6);
    const ghostPupilGeo = new THREE.SphereGeometry(0.05, 6, 4);
    const eyeW = new THREE.Mesh(ghostEyeGeo, eyeWhiteMat.clone());
    eyeW.position.set(-0.12, 0.22, 0.40);
    const eyeR = new THREE.Mesh(ghostEyeGeo, eyeWhiteMat.clone());
    eyeR.position.set(0.12, 0.22, 0.40);
    const pupilW = new THREE.Mesh(ghostPupilGeo, pupilMat.clone());
    pupilW.position.set(-0.12, 0.22, 0.45);
    const pupilR = new THREE.Mesh(ghostPupilGeo, pupilMat.clone());
    pupilR.position.set(0.12, 0.22, 0.45);
    gGroup.add(eyeW, eyeR, pupilW, pupilR);

    gGroup.userData.body        = body;
    gGroup.userData.skirt       = skirt;
    gGroup.userData.eyes        = [eyeW, eyeR, pupilW, pupilR];
    gGroup.userData.bodyMat     = bodyMat;
    gGroup.userData.normalColor = col;
  }

  /* ── helper: clear level meshes ── */
  function clearLevel() {
    const clear = meshes => {
      if (!meshes) return;
      if (meshes.isInstancedMesh) { levelGroup.remove(meshes); meshes.dispose(); }
      else if (Array.isArray(meshes)) {
        meshes.forEach(m => { levelGroup.remove(m); m.geometry?.dispose(); m.material?.dispose(); });
      }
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

  /* ── helper: position ── */
  function pos(x, y, z) { _p.set(x + 0.5, y, z + 0.5); }

  /* ── helper: thin edge lines ── */
  function buildEdgeLines(wallPositions, grid, W, H) {
    const inset = 0.03;
    const pts = [];
    for (const [col, row] of wallPositions) {
      const cx = col + 0.5, cz = row + 0.5, y = WALL_H;
      const lo = inset, hi = 1 - inset;
      if (row === 0 || grid[row - 1]?.[col] !== '#')
        pts.push(cx+hi,y,cz+lo, cx-hi,y,cz+lo);
      if (row === H-1 || grid[row+1]?.[col] !== '#')
        pts.push(cx+hi,y,cz+hi, cx-hi,y,cz+hi);
      if (col === W-1 || grid[row]?.[col+1] !== '#')
        pts.push(cx+hi,y,cz+hi, cx+hi,y,cz-lo);
      if (col === 0 || grid[row]?.[col-1] !== '#')
        pts.push(cx-hi,y,cz+hi, cx-hi,y,cz-lo);
    }
    const buf = new Float32Array(pts);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(buf, 3));
    return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: WALL_EM, transparent: true, opacity: 0.9,
    }));
  }

  /* ── rebuild static layout ── */
  function rebuild(state) {
    const grid = state.maze.grid, W = state.maze.width, H = state.maze.height;
    clearLevel();

    let wc = 0, gc = 0;
    const wallPositions = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '#') { wc++; wallPositions.push([x, y]); }
        if (grid[y][x] === 'G') gc++;
      }

    if (wc > 0) {
      wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, wc);
      levelGroup.add(wallMesh);
      let wi = 0;
      for (const [x, y] of wallPositions) {
        pos(x, WALL_H / 2, y);
        wallMesh.setMatrixAt(wi++, _m.makeTranslation(_p.x, _p.y, _p.z));
      }
      wallMesh.instanceMatrix.needsUpdate = true;
    }

    if (wc > 0) {
      edgeLines = buildEdgeLines(wallPositions, grid, W, H);
      levelGroup.add(edgeLines);
    }

    if (gc > 0) {
      ghMesh = new THREE.InstancedMesh(ghGeo, ghMat, gc);
      levelGroup.add(ghMesh);
      let gi = 0;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (grid[y][x] === 'G') {
            pos(x, (WALL_H - 0.05) / 2, y);
            ghMesh.setMatrixAt(gi++, _m.makeTranslation(_p.x, _p.y, _p.z));
          }
      ghMesh.instanceMatrix.needsUpdate = true;
    }

    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (grid[y][x] === '-') {
          const dm = new THREE.Mesh(doorGeo, doorMat);
          pos(x, (WALL_H + 0.15) / 2, y);
          dm.position.copy(_p);
          levelGroup.add(dm);
          doorMeshes.push(dm);
        }

    /* pellets from LIVE grid */
    const liveGrid = state.grid;
    let pc = 0, poc = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (liveGrid[y][x] === '.') pc++;
        else if (liveGrid[y][x] === 'o') poc++;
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
    for (let y = 0; y < H; y++)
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
    pelletMesh && (pelletMesh.instanceMatrix.needsUpdate = true);
    powerMesh && (powerMesh.instanceMatrix.needsUpdate = true);

    prevPelletCount = pc;
    prevPowerCount  = poc;
    prevSeed        = state.maze.seed;
  }

  /* ── update pellet visibility (during gameplay) ── */
  function updatePellets(state) {
    const grid = state.grid;
    const W = state.maze.width, H = state.maze.height;

    let pc = 0, poc = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '.') pc++;
        else if (grid[y][x] === 'o') poc++;
      }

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
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (grid[y][x] === '.') {
            pos(x, PELLET_Y, y);
            if (pelletMesh) {
              pelletMesh.setMatrixAt(pi, _m.makeTranslation(_p.x, _p.y, _p.z));
              pelletPositions.push([_p.x, _p.y, _p.z]);
              pi++;
            }
          }
      pelletMesh && (pelletMesh.instanceMatrix.needsUpdate = true);
    }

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
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (grid[y][x] === 'o') {
            pos(x, POWER_Y, y);
            if (powerMesh) {
              powerMesh.setMatrixAt(poi, _m.makeTranslation(_p.x, _p.y, _p.z));
              powerPositions.push([_p.x, _p.y, _p.z]);
              poi++;
            }
          }
      powerMesh && (powerMesh.instanceMatrix.needsUpdate = true);
    }
  }

  /* ── sync Pac-Man ── */
  function syncPacman(state, time) {
    const pm = state.pacman;
    if (!pm) return;

    const wx = pm.x + 0.5, wz = pm.y + 0.5;
    pacmanGroup.position.set(wx, PACMAN_RADIUS, wz);
    pacmanGroup.rotation.y = dirToRotY(pm.dir);

    /* Real chomp: rotate jaws about local X */
    const chompPhase = (Math.sin(time * 10) + 1) / 2;       // 0 → 1
    const mouthAngle = chompPhase * MAX_MOUTH_ANGLE;
    const halfAngle  = mouthAngle / 2;

    /* Build jaws fresh each frame (mouth angle changes every frame) */
    jaws = buildJaws(mouthAngle);

    /* Position and rotate the jaws */
    jaws.upper.rotation.x =  halfAngle;   // upper jaw opens up
    jaws.lower.rotation.x = -halfAngle;   // lower jaw drops down

    /* ── eye positions in local space (read from eye groups) ── */
    const eyesLocal = [
      { x: leftEye.position.x, y: leftEye.position.y, z: leftEye.position.z },
      { x: rightEye.position.x, y: rightEye.position.y, z: rightEye.position.z },
    ];

    /* Cache for describe() — update each frame since mouthAngle changes */
    pacmanGroup.userData._mouthAngle = mouthAngle;
    pacmanGroup.userData._eyesLocal = eyesLocal;
  }

  /* ── sync ghosts ── */
  function syncGhosts(state, time) {
    const ghosts = state.ghosts || [];
    const frightTimer = state.frightTimer || 0;

    for (const ghost of ghosts) {
      const gGroup = ghostGroups[ghost.id];
      if (!gGroup) continue;

      // FIX: ensure group is visible when ghost reappears
      gGroup.visible = true;

      const wx = ghost.x + 0.5, wz = ghost.y + 0.5;
      gGroup.position.set(wx, 0.35, wz);
      gGroup.rotation.y = dirToRotY(ghost.dir);

      const mode = ghost.mode || 'scatter';
      const body = gGroup.userData.body;
      const skirt = gGroup.userData.skirt;     // shares bodyMat
      const eyes = gGroup.userData.eyes;
      const bodyMat = gGroup.userData.bodyMat;

      if (mode === 'eaten') {
        body.visible = false;
        skirt.visible = false;                  // hidden (same material as body)
        eyes.forEach(e => { e.visible = true; });
      } else {
        body.visible = true;
        skirt.visible = true;
        eyes.forEach(e => { e.visible = true; });

        if (mode === 'frightened') {
          if (frightTimer > 0 && frightTimer <= FRIGHT_FLASH_THRESHOLD) {
            const flashOn = Math.sin(time * 12) > 0;
            bodyMat.color.set(flashOn ? FRIGHT_WHITE : FRIGHT_COLOR);
          } else {
            bodyMat.color.set(FRIGHT_COLOR);
          }
          bodyMat.emissive.setHex(0x000000);
          bodyMat.emissiveIntensity = 0;
        } else {
          // normal (scatter / chase / house)
          bodyMat.color.copy(gGroup.userData.normalColor);
          bodyMat.emissive.setHex(0x000000);
          bodyMat.emissiveIntensity = 0;
        }
      }
    }

    // Hide ghosts no longer in state
    for (const gid of Object.keys(ghostGroups)) {
      if (!ghosts.some(g => g.id === gid)) {
        ghostGroups[gid].visible = false;
      }
    }
  }

  /* ── sync camera ── */
  let _prevPacX = null;

  function syncCamera(state, time, dt) {
    const pm = state.pacman;
    if (!pm) return;

    const wx = pm.x + 0.5, wz = pm.y + 0.5;

    if (cameraMode === 'overview') {
      camera.position.set(OVERVIEW_POS.x, OVERVIEW_POS.y, OVERVIEW_POS.z);
      camera.lookAt(OVERVIEW_TARGET.x, OVERVIEW_TARGET.y, OVERVIEW_TARGET.z);
      _prevPacX = wx;
      return;
    }

    // Chase camera: always on the south side (+z) of Pac-Man, never rotating, so the
    // arrow keys always match the screen (up = away from the camera, right = right).
    // A camera that swung behind Pac-Man's heading made the controls feel inverted.
    const behindX = 0, behindZ = CHASE_BEHIND;

    let targetX = wx + behindX;
    let targetZ = wz + behindZ;
    const targetY = CHASE_ABOVE;

    // Tunnel-wrap handling: detect Pac-Man's own x jump (|pacman.x - prevPacX| > width/2).
    // Shift camera.position.x by the SAME SIGNED DELTA as Pac-Man so the chase
    // offset is preserved through the wrap and the lerp continues seamlessly.
    // targetX must NOT be shifted — it is computed fresh from Pac-Man's new
    // position each frame; shifting it would corrupt the chase offset.
    if (_prevPacX !== null) {
      const pacDx = wx - _prevPacX;
      if (Math.abs(pacDx) > state.maze.width / 2) {
        camera.position.x += pacDx;
      }
    }
    _prevPacX = wx;

    // dt-based lerp
    const k = 1 - Math.exp(-CHASE_LERP_RATE * dt);
    camera.position.x += (targetX - camera.position.x) * k;
    camera.position.y += (targetY - camera.position.y) * k;
    camera.position.z += (targetZ - camera.position.z) * k;

    camera.lookAt(wx, 0.3, wz);
  }

  /* ── public sync ── */
  let stateRef = null;
  let _prevTime = 0;

  function doSync(state, timeSeconds) {
    const dt = _prevTime ? (timeSeconds - _prevTime) : 0;
    _prevTime = timeSeconds;

    if (prevSeed === null || prevSeed !== state.maze.seed) {
      rebuild(state);
    } else {
      updatePellets(state);
    }

    // Power-pellet pulse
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

    syncPacman(state, timeSeconds);
    syncGhosts(state, timeSeconds);
    syncCamera(state, timeSeconds, dt);

    renderer.render(scene, camera);
  }

  function sync(state, timeSeconds) {
    stateRef = state;
    doSync(state, timeSeconds);
  }

  /* ── public describe ── */
  function describe() {
    const pm = stateRef ? stateRef.pacman : null;
    const ghosts = stateRef ? stateRef.ghosts || [] : [];

    const ghostDescs = [];
    for (const g of ghosts) {
      const gGroup = ghostGroups[g.id];
      let color = '#000000';
      let bodyVisible = true;

      if (gGroup) {
        const body = gGroup.userData.body;
        const skirt = gGroup.userData.skirt;
        const mat = gGroup.userData.bodyMat;
        if (mat) {
          color = '#' + mat.color.getHexString();
        }
        // bodyVisible = BOTH body AND skirt must be visible
        bodyVisible = body && body.visible && skirt && skirt.visible;
      } else {
        const col = new THREE.Color(GHOST_COLORS[g.id] || '#888888');
        color = '#' + col.getHexString();
      }

      ghostDescs.push({ id: g.id, color, bodyVisible });
    }

    // Read Pac-Man position and facing from the actual group, not recomputed from state
    const pacPos = pacmanGroup ? pacmanGroup.position : null;
    // Expose the group's rotation.y so the world forward axis can be verified
    const pacRotY = pacmanGroup ? pacmanGroup.rotation.y : (pm ? dirToRotY(pm.dir) : 0);

    // Mouth info from jaw state
    const mouthAngle = pacmanGroup ? pacmanGroup.userData._mouthAngle || 0 : 0;
    const eyesLocal  = pacmanGroup ? pacmanGroup.userData._eyesLocal || null : null;

    return {
      seed:         stateRef ? stateRef.maze.seed : null,
      wallMeshes:   wallMesh ? wallMesh.count : 0,
      pellets:      pelletMesh ? pelletMesh.count : 0,
      powerPellets: powerMesh ? powerMesh.count : 0,
      powerPelletScale: _powerPelletScale,
      pacman:       pacPos ? { x: pacPos.x, z: pacPos.z, facingRotY: pacRotY } : (pm ? { x: pm.x + 0.5, z: pm.y + 0.5, facingRotY: dirToRotY(pm.dir) } : null),
      ghosts:       ghostDescs,
      camera:       { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      cameraMode:   cameraMode,
      _lastPacX:    _prevPacX,
      mouthAngle,
      mouthAxis: 'x',
      eyes: eyesLocal,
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

  return { sync, describe, three: { scene, camera, renderer } };
}
