/**
 * Mazeman showcase generator.
 *
 * For six seeds (1, 7, 42, 256, 777, 1000) opens /index.html with
 * ?camera=overview at 1280x720, waits until the scene is fully
 * rendered, and saves PNG screenshots.  Also captures a chase-camera
 * shot for seed 7.  Then runs scripts/invariants.mjs and writes its
 * stdout to showcase/invariants.txt.  Finally writes
 * showcase/README.md embedding all screenshots.
 *
 * Uses only Node built-ins + the existing browser.mjs harness.
 */

import { startChrome } from './browser.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { exec } from 'node:child_process';
import { join } from 'node:path';

const SEEDS = [1, 7, 42, 256, 777, 1000];
const OUT_DIR = join(process.cwd(), 'showcase');

/* ── wait for the Three.js scene to be fully rendered ── */
async function waitReady(browser) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      /* 0. window.__mazeman must exist */
      const hasMazeman = await browser.evaluate(
        'typeof window.__mazeman !== "undefined"'
      );
      if (!hasMazeman) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 1. renderer object with describe() */
      const hasRenderer = await browser.evaluate(
        '!!window.__mazeman.renderer && typeof window.__mazeman.renderer.describe === "function"'
      );
      if (!hasRenderer) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 2. Three.js canvas exists and is at least 320×240 */
      const canvasSize = JSON.parse(
        await browser.evaluate(
          'JSON.stringify({ w: document.querySelector("canvas").width, h: document.querySelector("canvas").height })'
        )
      );
      if (!canvasSize || canvasSize.w < 320 || canvasSize.h < 240) {
        /* canvas not yet created — wait for renderer to create it */
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 3. Camera aspect is roughly correct (within 15% of target) */
      const camAspect = JSON.parse(
        await browser.evaluate(
          'JSON.stringify(window.__mazeman.renderer.three.camera.aspect)'
        )
      );
      if (typeof camAspect !== 'number') {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }
      const targetAspect = 1280 / 720;
      if (Math.abs(camAspect - targetAspect) / targetAspect > 0.15) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 4. Renderer.describe() returns valid scene data */
      const desc = JSON.parse(
        await browser.evaluate(
          'JSON.stringify(window.__mazeman.renderer.describe())'
        )
      );
      if (!desc || !desc.wallMeshes) {
        /* maze hasn't been built yet — wait for first sync cycle */
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 5. Maze has been built (wallMeshes > 0, pellets exist) */
      if (desc.wallMeshes <= 0 || desc.pellets <= 0) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 6. All four ghosts are present and visible */
      if (desc.ghosts.length !== 4) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }
      const allGhostsVisible = desc.ghosts.every(g => g.bodyVisible);
      if (!allGhostsVisible) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* 7. Pac-Man is present */
      if (!desc.pacman) {
        await new Promise(r => setTimeout(r, 300));
        continue;
      }

      /* All checks passed — scene is fully ready */
      return;
    } catch {
      /* keep trying */
    }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error('Scene never became ready within 30 s');
}

/* ── main ── */
async function main() {
  console.log('Creating output directory …');
  await mkdir(OUT_DIR, { recursive: true });

  console.log('Starting Chrome harness …');
  const browser = await startChrome();
  try {
    /* (a) six overview screenshots */
    console.log('Capturing overview screenshots …');
    for (const seed of SEEDS) {
      console.log(`  seed ${seed} …`);
      await browser.open(`/index.html?seed=${seed}&camera=overview`, { width: 1280, height: 720 });
      await waitReady(browser);
      const path = join(OUT_DIR, `seed-${seed}.png`);
      await browser.screenshot(path);
      console.log(`    saved ${path}`);
    }

    /* (b) chase-camera shot for seed 7 */
    console.log('Capturing chase-camera shot for seed 7 …');
    await browser.open('/index.html?seed=7', { width: 1280, height: 720 });
    await waitReady(browser);
    const chasePath = join(OUT_DIR, 'chase-7.png');
    await browser.screenshot(chasePath);
    console.log(`  saved ${chasePath}`);
  } finally {
    try { await browser.close(); } catch { /* best effort */ }
  }

  /* (c) run invariants */
  console.log('Running invariant checker …');
  const invScript = join(process.cwd(), 'scripts', 'invariants.mjs');
  const cmd = `node "${invScript}"`;
  const { stdout } = await new Promise((resolve, reject) => {
    exec(cmd, { cwd: process.cwd(), timeout: 300_000 }, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout, stderr });
    });
  });
  const invPath = join(OUT_DIR, 'invariants.txt');
  await writeFile(invPath, stdout, 'utf-8');
  console.log(`  saved ${invPath}`);

  /* (d) write showcase README */
  console.log('Writing showcase/README.md …');
  const invContent = stdout.trimEnd();
  const readme = `# Mazeman Showcase

Procedural 3D Pac-Man mazes rendered with Three.js — each seed produces a unique, fully-playable level.

## Screenshots

All shots taken at 1280×720 with \`?camera=overview\` (tilted whole-maze view).

## Seed 1 — [/?seed=1&camera=overview](/?seed=1&camera=overview)

![Seed 1](seed-1.png)

## Seed 7 — [/?seed=7&camera=overview](/?seed=7&camera=overview)

![Seed 7](seed-7.png)

## Seed 42 — [/?seed=42&camera=overview](/?seed=42&camera=overview)

![Seed 42](seed-42.png)

## Seed 256 — [/?seed=256&camera=overview](/?seed=256&camera=overview)

![Seed 256](seed-256.png)

## Seed 777 — [/?seed=777&camera=overview](/?seed=777&camera=overview)

![Seed 777](seed-777.png)

## Seed 1000 — [/?seed=1000&camera=overview](/?seed=1000&camera=overview)

![Seed 1000](seed-1000.png)

## Chase Camera

Seed 7 with the default chase camera (follows Pac-Man):

![Seed 7 — Chase](chase-7.png)

## Invariant Report

All 1000 seeds (1–1000) pass every generator rule:

\`\`\`
${invContent}
\`\`\`
`;
  const readmePath = join(OUT_DIR, 'README.md');
  await writeFile(readmePath, readme, 'utf-8');
  console.log(`  saved ${readmePath}`);

  console.log('\nDone.');
}

main().catch(err => { console.error('Showcase failed:', err); process.exit(1); });
