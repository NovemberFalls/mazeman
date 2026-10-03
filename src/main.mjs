/**
 * Mazeman entry point. Creates the game, runs the render loop,
 * updates the DOM HUD, handles keyboard input, and exposes
 * window.__mazeman for tests.
 */

import { createGame, step } from './engine.mjs';
import { createRenderer } from './render.mjs';

/* ── read URL params ── */
const urlParams = new URLSearchParams(window.location.search);
const seed = Math.max(1, parseInt(urlParams.get('seed'), 10) || 1);
const cameraMode = urlParams.get('camera') === 'overview' ? 'overview' : 'chase';

/* ── DOM refs ── */
const container = document.getElementById('game-container');
const hudScore = document.getElementById('hud-score');
const hudLives = document.getElementById('hud-lives');
const hudLevel = document.getElementById('hud-level');
const hudSeed  = document.getElementById('hud-seed');
const gameOverEl = document.getElementById('game-over');

/* ── renderer ── */
const renderer = createRenderer(container, cameraMode);

/* ── game state ── */
let state = createGame(seed);

/* ── HUD update ── */
function updateHUD() {
  hudScore.textContent = state.score;
  hudLives.textContent = state.lives;
  hudLevel.textContent = state.level;
  hudSeed.textContent  = state.seed;

  // Game-over overlay
  if (state.status === 'gameover') {
    gameOverEl.classList.add('visible');
  } else {
    gameOverEl.classList.remove('visible');
  }
}

/* ── keyboard input ── */
let inputDir = null;

// Map keys to directions
const KEY_DIR = {
  ArrowRight: 'right', ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down',
  d: 'right', D: 'right',
  a: 'left', A: 'left',
  w: 'up', W: 'up',
  s: 'down', S: 'down',
};

document.addEventListener('keydown', (e) => {
  // Prevent page scrolling on arrow keys
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }

  // Restart on Enter/Space during game over
  if (state.status === 'gameover' && (e.code === 'Enter' || e.code === 'Space')) {
    state = createGame(seed);
    inputDir = null;
    return;
  }

  const dir = KEY_DIR[e.key];
  if (dir) {
    e.preventDefault();
    inputDir = dir;
  }
});

/* ── errors tracking ── */
const errors = [];
window.addEventListener('error', e => { e.preventDefault(); errors.push(e.message); });
window.addEventListener('unhandledrejection', e => { e.preventDefault(); errors.push(String(e.reason)); });

/* ── test hook ── */
window.__mazeman = {
  getState() { return state; },
  setState(s) { state = s; inputDir = null; },
  renderer,
  errors,
};

/* ── loop ── */
let lastTime = 0;

function loop(timestamp) {
  const t = timestamp / 1000;
  const dt = lastTime ? Math.min(t - lastTime, 0.1) : 0;
  lastTime = t;

  /* step the game */
  state = step(state, { dir: inputDir }, dt);

  /* reset input after stepping (nextDir is buffered internally) */
  // Note: we keep inputDir as-is since step reads both dir and nextDir

  /* sync renderer (errors caught by window error handler) */
  try { renderer.sync(state, t); } catch (e) {
    errors.push('renderer: ' + (e?.message || String(e)));
  }

  /* update HUD */
  updateHUD();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
