/**
 * Three.js renderer for Mazeman. Driven purely by engine state.
 *
 * Exports: createRenderer(container) → { sync(state, timeSeconds), describe(), three: { scene, camera, renderer } }
 *
 * - sync reads state and updates/draws the scene; never mutates state, contains no game rules.
 * - Rebuilds level meshes when state.maze.seed changes.
 * - Walls, ghost house, and doors come from state.maze.grid (static layout).
 * - Pellets and power pellets come from state.grid (live grid — eaten pellets become ' ').
 * - Fixed tilted perspective camera framing the whole maze.
 * - Handles window resize.
 * - Scene has grouped objects for level (walls, floor, pellets, doors, ghost house)
 *   so the next task can add pacmanGroup and ghostGroup without restructuring.
 */

import * as THREE from 'three';

/* ── constants ────────────────────────────────────────────────── */
const WALL_H       = 1.0;
const FLOOR_THICK  = 0.1;
const PELLET_R     = 0.12;
const POWER_R      = 0.28;                   // larger for visibility
const PELLET_Y     = PELLET_R + 0.06;
const POWER_Y      = POWER_R + 0.06;

const WALL_COLOR    = 0x1818aa;
const WALL_EM       = 0x00eeff;               // bright cyan glow
const GHOUSE_COLOR  = 0x0e0e5e;
const FLOOR_COLOR   = 0x08081a;
const PELLET_COLOR  = 0xffee44;
const POWER_EM      = 0xff22ff;               // hot magenta glow
const DOOR_COLOR    = 0xff55aa;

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

/* ── public factory ───────────────────────────────────────────── */
export function createRenderer(container) {

  /* ── scene ── */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050510);

  /* ── camera (tilted perspective, framing the whole maze) ── */
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 250);
  camera.position.set(14, 20, 38);
  camera.lookAt(14, 0, 15.5);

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

  /* ── grouped level container (leaves room for pacmanGroup / ghostGroup) ── */
  const levelGroup = new THREE.Group();
  levelGroup.name = 'levelGroup';
  scene.add(levelGroup);

  /* ── meshes (built lazily) ── */
  let wallMesh       = null;
  let edgeLines      = null;   // LineSegments — thin glowing edge lines on top of walls
  let pelletMesh     = null;
  let powerMesh      = null;
  let ghMesh         = null;
  let doorMeshes     = [];
  let prevSeed       = null;

  /* cached pellet positions: [[x,y,z], ...] */
  let pelletPositions  = [];
  let powerPositions   = [];

  /* pellet count from live grid (for change detection) */
  let prevPelletCount  = null;
  let prevPowerCount   = null;

  /* power pellet pulse state (stored so describe() returns real value) */
  let _powerPelletScale = 0;

  /* ── helpers ── */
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

  /* ── build thin edge lines for the top face of wall tiles that border non-wall ── */
  function buildEdgeLines(wallPositions, grid, W, H) {
    /* Only draw edges where a wall tile borders a non-wall tile (or the grid boundary).
       Inset by 0.03 from corners to avoid segment overlap at junctions. */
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
      color: WALL_EM,
      transparent: true,
      opacity: 0.9,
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
    const wallPositions = []; // [col, row] for edge lines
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

    /* ── thin glowing edge lines on top of walls (boundary only) ── */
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

    /* ── pellets from LIVE grid (state.grid) ── */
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

  /* ── update pellet visibility for same-seed changes ── */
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

  /* ── public API: sync ── */
  function sync(state, timeSeconds) {
    if (prevSeed === null || prevSeed !== state.maze.seed) {
      rebuild(state);
    } else {
      updatePellets(state);
    }

    /* ── power pellet pulse — real scale on instances ── */
    const pulse = 1.0 + 0.35 * Math.sin(timeSeconds * 5.0);
    _powerPelletScale = pulse;

    if (powerMesh && powerMesh.count > 0) {
      for (let i = 0; i < powerMesh.count; i++) {
        const p = powerPositions[i];
        /* scale then translate: the mesh is scaled by pulse and placed at (p[0],p[1],p[2]) */
        _m.makeScale(pulse, pulse, pulse);
        _m.setPosition(p[0], p[1], p[2]);
        powerMesh.setMatrixAt(i, _m);
      }
      powerMesh.instanceMatrix.needsUpdate = true;
      /* Also pulse emissive for extra visibility */
      powerMat.emissiveIntensity = 1.5 + 1.5 * Math.sin(timeSeconds * 5.0);
    }

    renderer.render(scene, camera);
  }

  /* ── public API: describe ── */
  let stateRef = null;

  function describe() {
    return {
      seed: stateRef ? stateRef.maze.seed : null,
      wallMeshes: wallMesh ? wallMesh.count : 0,
      pellets: pelletMesh ? pelletMesh.count : 0,
      powerPellets: powerMesh ? powerMesh.count : 0,
      powerPelletScale: _powerPelletScale !== 0 ? _powerPelletScale : 0,
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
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
