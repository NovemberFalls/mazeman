/**
 * Mazeman entry point. Creates the game, runs the render loop,
 * updates the DOM HUD, and exposes window.__mazeman for tests.
 */

import { createGame, step } from './engine.mjs';
import { createRenderer } from './render.mjs';

/* ── read seed from URL ── */
const urlParams = new URLSearchParams(window.location.search);
const seed = Math.max(1, parseInt(urlParams.get('seed'), 10) || 1);

/* ── DOM refs ── */
const container = document.getElementById('game-container');
const hudScore = document.getElementById('hud-score');
const hudLives = document.getElementById('hud-lives');
const hudLevel = document.getElementById('hud-level');
const hudSeed  = document.getElementById('hud-seed');

/* ── renderer ── */
const renderer = createRenderer(container);

/* ── game state ── */
let state = createGame(seed);

/* ── HUD update ── */
function updateHUD() {
  hudScore.textContent = state.score;
  hudLives.textContent = state.lives;
  hudLevel.textContent = state.level;
  hudSeed.textContent  = state.seed;
}

/* ── errors tracking ── */
const errors = [];
window.addEventListener('error', e => { e.preventDefault(); errors.push(e.message); });
window.addEventListener('unhandledrejection', e => { e.preventDefault(); errors.push(String(e.reason)); });

/* ── test hook ── */
window.__mazeman = {
  getState() { return state; },
  setState(s) { state = s; },
  renderer,
  errors,
};

/* ── loop ── */
let lastTime = 0;

function loop(timestamp) {
  const t = timestamp / 1000;
  const dt = lastTime ? Math.min(t - lastTime, 0.1) : 0;
  lastTime = t;

  /* step the game (input.dir = null for now) */
  state = step(state, { dir: null }, dt);

  /* sync renderer (errors caught by window error handler) */
  try { renderer.sync(state, t); } catch (e) {
    errors.push('renderer: ' + (e?.message || String(e)));
  }

  /* update HUD */
  updateHUD();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);
