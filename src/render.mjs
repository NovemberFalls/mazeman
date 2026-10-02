/**
 * Three.js renderer for Mazeman. Driven purely by engine state.
 *
 * Exports: createRenderer(container) → { sync(state, timeSeconds), describe(), three: { scene, camera, renderer } }
 *
 * - sync reads state and updates/draws the scene; never mutates state, contains no game rules.
 * - Rebuilds level meshes when state.maze.seed changes.
 * - Walls: InstancedMesh of boxes, MeshStandardMaterial under ambient + directional light, with emissive glow.
 * - Floor: dark plane.
 * - Pellets: InstancedMesh of small spheres at '.' positions, hidden when eaten.
 * - Power pellets: InstancedMesh of larger spheres, emissive that pulses over time.
 * - Ghost house: InstancedMesh of dark boxes for 'G' tiles.
 * - Door: small cylinders at '-' positions with pink emissive.
 * - Fixed tilted perspective camera framing the whole maze.
 * - Handles window resize.
 */

import * as THREE from 'three';

/* ── constants ────────────────────────────────────────────────── */
const WALL_H       = 1.0;
const FLOOR_THICK  = 0.1;
const PELLET_R     = 0.12;
const POWER_R      = 0.22;
const PELLET_Y     = PELLET_R + 0.06;
const POWER_Y      = POWER_R + 0.06;
const WALL_E_Y     = WALL_H + 0.04;          // emissive rim sits just above wall
const RIM_H        = 0.08;                    // thickness of the glowing rim strip

const WALL_COLOR    = 0x1818aa;
const WALL_EM       = 0x00ddff;
const GHOUSE_COLOR  = 0x0e0e5e;
const FLOOR_COLOR   = 0x08081a;
const PELLET_COLOR  = 0xffee44;
const POWER_EM      = 0xff44ff;
const DOOR_COLOR    = 0xff55aa;

/* ── geometry / material caches (shared by all renderers) ─────── */
const wallGeo      = new THREE.BoxGeometry(1, WALL_H, 1);
const wallRimGeo   = new THREE.BoxGeometry(1.02, RIM_H, 1.02);
const pelletGeo    = new THREE.SphereGeometry(PELLET_R, 8, 6);
const powerGeo     = new THREE.SphereGeometry(POWER_R, 8, 6);
const doorGeo      = new THREE.CylinderGeometry(0.16, 0.16, WALL_H + 0.15, 8);
const ghGeo        = new THREE.BoxGeometry(1, WALL_H - 0.05, 1);

const wallMat   = new THREE.MeshStandardMaterial({ color: WALL_COLOR, roughness: 0.7, metalness: 0.2 });
const rimMat    = new THREE.MeshStandardMaterial({ color: WALL_EM, emissive: WALL_EM, emissiveIntensity: 0.9, roughness: 0.3 });
const ghMat     = new THREE.MeshStandardMaterial({ color: GHOUSE_COLOR, emissive: WALL_EM, emissiveIntensity: 0.08, roughness: 0.9 });
const pelletMat = new THREE.MeshStandardMaterial({ color: PELLET_COLOR, emissive: PELLET_COLOR, emissiveIntensity: 0.6 });
const powerMat  = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: POWER_EM, emissiveIntensity: 0.9, roughness: 0.15 });
const doorMat   = new THREE.MeshStandardMaterial({ color: DOOR_COLOR, emissive: DOOR_COLOR, emissiveIntensity: 0.5 });

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();

/* ── public factory ───────────────────────────────────────────── */
export function createRenderer(container) {
  /* ── scene, camera, renderer ── */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050510);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 250);
  camera.position.set(14, 40, 26);
  camera.lookAt(14, 0, 15);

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

  /* ── floor plane ── */
  const floorGeo = new THREE.BoxGeometry(29, FLOOR_THICK, 32);
  const floorMat = new THREE.MeshStandardMaterial({ color: FLOOR_COLOR, roughness: 1.0 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.set(14, -FLOOR_THICK / 2, 15.5);
  scene.add(floor);

  /* ── mesh references (built lazily) ── */
  let wallMesh       = null;   // InstancedMesh<BoxGeometry, MeshStandardMaterial>
  let rimMesh        = null;
  let pelletMesh     = null;
  let powerMesh      = null;
  let ghMesh         = null;
  let doorMeshes     = [];     // individual Meshes
  let prevSeed       = null;

  /* pellet → grid mapping */
  let pelletGridKey = new Map();   // "x,y" → index in pelletMesh
  let powerGridKey  = new Map();

  /* ── helpers ── */
  function clearLevel() {
    const clear = meshes => {
      if (!meshes) return;
      if (meshes.isInstancedMesh) { scene.remove(meshes); meshes.dispose(); }
      else if (Array.isArray(meshes)) { meshes.forEach(m => { scene.remove(m); m.geometry?.dispose(); m.material?.dispose(); }); }
      else { scene.remove(meshes); meshes.dispose(); }
    };
    clear(wallMesh);  clear(rimMesh);  clear(pelletMesh);
    clear(powerMesh); clear(ghMesh);   clear(doorMeshes);
    wallMesh = rimMesh = pelletMesh = powerMesh = ghMesh = null;
    doorMeshes = [];
    pelletGridKey.clear();
    powerGridKey.clear();
    prevSeed = null;
  }

  /* Position helper: x=col (0..27), z=row (0..30), y=height */
  function pos(x, y, z) { _p.set(x + 0.5, y, z + 0.5); }

  /* ── rebuild: called when seed changes ── */
  function rebuild(state) {
    const grid = state.maze.grid;
    const W = state.maze.width;  // 28
    const H = state.maze.height; // 31

    clearLevel();

    /* count */
    let wc = 0, gc = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '#') wc++;
        if (grid[y][x] === 'G') gc++;
      }

    if (wc > 0) {
      wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, wc);
      rimMesh  = new THREE.InstancedMesh(wallRimGeo, rimMat, wc);
    }
    if (gc > 0) {
      ghMesh = new THREE.InstancedMesh(ghGeo, ghMat, gc);
    }

    /* pellets & power pellets (count first) */
    let pc = 0, poc = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (grid[y][x] === '.') pc++;
        else if (grid[y][x] === 'o') poc++;
      }

    if (pc > 0) pelletMesh = new THREE.InstancedMesh(pelletGeo, pelletMat, pc);
    if (poc > 0) powerMesh  = new THREE.InstancedMesh(powerGeo,  powerMat, poc);

    /* door count */
    let dc = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (grid[y][x] === '-') dc++;

    /* second pass: place instances */
    let wi = 0, gi = 0, pi = 0, poi = 0, di = 0;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ch = grid[y][x];
        pos(x, 0, y);
        _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)); // identity matrix

        if (ch === '#') {
          pos(x, WALL_H / 2, y);
          wallMesh.setMatrixAt(wi, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
          pos(x, WALL_E_Y + RIM_H / 2, y);
          rimMesh.setMatrixAt(wi++, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
        } else if (ch === 'G') {
          pos(x, (WALL_H - 0.05) / 2, y);
          ghMesh.setMatrixAt(gi++, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
        } else if (ch === '.') {
          pelletGridKey.set(`${x},${y}`, pi);
          pos(x, PELLET_Y, y);
          pelletMesh.setMatrixAt(pi++, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
        } else if (ch === 'o') {
          powerGridKey.set(`${x},${y}`, poi);
          pos(x, POWER_Y, y);
          powerMesh.setMatrixAt(poi++, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
        } else if (ch === '-') {
          const dm = new THREE.Mesh(doorGeo, doorMat);
          pos(x, (WALL_H + 0.15) / 2, y);
          dm.position.copy(_p);
          scene.add(dm);
          doorMeshes.push(dm);
        }
      }
    }

    wallMesh?.instanceMatrix.needsUpdate && (wallMesh.instanceMatrix.needsUpdate = true);
    rimMesh?.instanceMatrix.needsUpdate && (rimMesh.instanceMatrix.needsUpdate = true);
    ghMesh?.instanceMatrix.needsUpdate  && (ghMesh.instanceMatrix.needsUpdate = true);
    pelletMesh?.instanceMatrix.needsUpdate && (pelletMesh.instanceMatrix.needsUpdate = true);
    powerMesh?.instanceMatrix.needsUpdate && (powerMesh.instanceMatrix.needsUpdate = true);

    prevSeed = state.maze.seed;
  }

  /* ── update pellet visibility for same-seed changes (eaten pellets) ── */
  function updatePellets(state) {
    const grid = state.maze.grid;
    const W = state.maze.width, H = state.maze.height;

    /* check pellets */
    if (pelletMesh) {
      /* We need to find which pellets were eaten since last sync.
         Strategy: rebuild pellet mapping from the *current* grid and compare.
         For simplicity in the "same-seed" path we just rebuild pellet instances. */
      rebuildPellets(state, true);
    }
    if (powerMesh) {
      rebuildPellets(state, false);
    }
  }

  function rebuildPellets(state, isDot) {
    const grid = state.maze.grid;
    const W = state.maze.width, H = state.maze.height;
    const mesh  = isDot ? pelletMesh : powerMesh;
    const keyMap = isDot ? pelletGridKey : powerGridKey;
    const r     = isDot ? PELLET_R : POWER_R;
    const yOff  = isDot ? PELLET_Y : POWER_Y;

    if (!mesh) return;

    /* Count current instances needed */
    let cnt = 0;
    const oldKeys = Array.from(keyMap.keys());
    const newKeyIndices = new Map(); // "x,y" → new index

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ch = isDot ? grid[y][x] === '.' : grid[y][x] === 'o';
        if (!ch) continue;
        newKeyIndices.set(`${x},${y}`, cnt);
        cnt++;
      }
    }

    /* If count differs, rebuild the InstancedMesh */
    if (cnt !== mesh.count) {
      const newMesh = new THREE.InstancedMesh(isDot ? pelletGeo : powerGeo, isDot ? pelletMat : powerMat, cnt);
      meshCount: for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const ch = isDot ? grid[y][x] === '.' : grid[y][x] === 'o';
          if (!ch) continue;
          pos(x, yOff, y);
          const mat = new THREE.Matrix4().compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1));
          newMesh.setMatrixAt(newKeyIndices.get(`${x},${y}`), mat);
        }
      }
      newMesh.instanceMatrix.needsUpdate = true;
      scene.remove(mesh); mesh.dispose();
      scene.add(newMesh);
      if (isDot) { pelletMesh = newMesh; pelletGridKey = newKeyIndices; }
      else { powerMesh = newMesh; powerGridKey = newKeyIndices; }
      return;
    }

    /* Same count — just update visibility of changed pellets.
       For eaten pellets, set scale to 0. For eaten, set scale to 1.
       To keep it simple: rebuild all matrices each frame. */
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const key = `${x},${y}`;
        const ch = isDot ? grid[y][x] === '.' : grid[y][x] === 'o';
        if (!keyMap.has(key)) continue;
        const idx = keyMap.get(key);
        if (ch) {
          pos(x, yOff, y);
          mesh.setMatrixAt(idx, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(1, 1, 1)));
        } else {
          /* hide: zero scale via matrix */
          pos(x, yOff, y);
          mesh.setMatrixAt(idx, _m.compose(_p, THREE.Quaternion.IDENTITY, _p.set(0, 0, 0)));
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /* ── public API ── */
  function sync(state, timeSeconds) {
    if (prevSeed === null || prevSeed !== state.maze.seed) {
      rebuild(state);
    } else {
      updatePellets(state);
    }

    /* Power pellet pulse */
    if (powerMesh && powerMesh.count > 0) {
      const pulse = 1.0 + 0.45 * Math.sin(timeSeconds * 4.0);
      for (let i = 0; i < powerMesh.count; i++) {
        /* Read current matrix */
        powerMesh.getMatrixAt(i, _m);
        const pos2 = new THREE.Vector3();
        const qua2 = new THREE.Quaternion();
        const scl  = new THREE.Vector3();
        _m.decompose(pos2, qua2, scl);
        scl.set(pulse, pulse, pulse);
        _m.compose(pos2, qua2, scl);
        powerMesh.setMatrixAt(i, _m);
      }
      powerMesh.instanceMatrix.needsUpdate = true;
      /* Also pulse emissive intensity */
      powerMat.emissiveIntensity = 0.5 + 0.5 * Math.sin(timeSeconds * 4.0);
    }

    renderer.render(scene, camera);
  }

  function describe() {
    return {
      seed: stateRef ? stateRef.maze.seed : null,
      wallMeshes: wallMesh ? wallMesh.count : 0,
      pellets: pelletMesh ? pelletMesh.count : 0,
      powerPellets: powerMesh ? powerMesh.count : 0,
      powerPelletScale: powerMesh && powerMesh.count > 0
        ? 1.0 + 0.45 * Math.sin(performance.now() / 1000 * 4.0)
        : 0,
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

  /* ── state reference (set by main) ── */
  let stateRef = null;

  return {
    sync(state, timeSeconds) { stateRef = state; sync(state, timeSeconds); },
    describe() { return describe(); },
    three: { scene, camera, renderer },
  };
}
