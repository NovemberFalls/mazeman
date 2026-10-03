# QA — T-fae5b54d8a

> **About this report.** The review chain ran, checked and photographed this work to get you through QA faster, and it is usually right. It is still AI judgement, and it is not a replacement for yours: results depend on how the task was prompted and on your project, and what works reliably for us may not for you. **Treat every AI verdict below as a lead to confirm, not a sign-off.** Your verdicts are recorded, and they are what makes the next report more accurate.

Generated 2026-10-03T03:18:42-04:00 by the review chain.

**Task:** Project Mazeman: a finished 3D browser Pac-Man (Three.js, no build step, no npm dependencies) with seeded procedural mazes. Present in the repo: index.html (supports ?seed=N and ?camera=overview for a fixed tilted whole-maze camera), src/ (maze generator, engine, renderer), scripts/browser.mjs (zero-dependency headless Chrome/Edge harness with open, evaluate, screenshot, close), scripts/smoke.mjs and scripts/smoke-play.mjs (examples of using the harness), scripts/invariants.mjs (prints the 1000-seed pass count per generator rule, lines like `symmetric: 1000/1000 ...` and a final `ALL: 1000/100

**Branch:** `plexar/T-fae5b54d8a` · **commit:** `aff7b4ab9a15` · **chain result:** `approved`

Record your verdict per case in `/app` (open the task, then *QA cases*), or edit *Your status* here.

## 1 · Seen by the AI: confirm what it claims to see (VISUAL)

None.

## 2 · Needs your eyes: the AI could not capture it (MANUAL)

None.

## 3 · Proven by a command (AUTO: backend smoke)

Re-runnable; these belong in the larger QA as regression checks. Spot-check any you doubt.

None.

**The verifier wrote no cases: NOT RUN. This cannot count as verified.**

## The chain, hop by hop

| hop | attempt | stage | model | verdict | judgement | feedback |
|---|---|---|---|---|---|---|
| 1 | 1 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 2 | 1 | approver | opus | **reject** | Tests pass and the invariant report is exact, but five of the six seed screenshots and the chase shot are horizontally stretched (~1.8x) and cropped at the left/right edges, which the task explicitly says must be fixed and regenerated. Only seed-1.png shows the whole level correctly. | Five of six seed screenshots (7, 42, 256, 777, 1000) and chase-7.png are stretched about 1.8x horizontally and cropped at the left/right edges; only seed-1.png is correct. Cause: src/render.mjs creates the PerspectiveCamera with aspect 1 and only sets the real aspect in onResize(); the harness applies the 1280x720 viewport after navigation, so only the first page load gets a resize event. Fix the  |
| 3 | 2 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 4 | 2 | approver | opus | **reject** | Tests pass (125/125), the showcase script re-runs cleanly, and all seven screenshots are correct, but the root README lacks the explicitly required link to showcase/README.md (only a backticked mention). | Root README.md is missing the required link to showcase/README.md. Line 75 only mentions it in backticks. In the Showcase section add a real markdown link, e.g. `See the full gallery and invariant report in [showcase/README.md](showcase/README.md).` Nothing else needs to change; do not regenerate the screenshots. |
| 5 | 3 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 6 | 3 | approver | opus | **approve** | All four deliverables are present and work: the showcase script runs cleanly from the repo root and regenerates everything, the seven screenshots are lit, distinct and correctly labelled, the full suite passes 125/125, and the root README covers every required topic. The only deviation is that RULES exports 9 ids rather than the 8 the task states, which the test handles correctly by importing RULE |  |

## Evidence the reviewers recorded

**hop 2 (approver)** `node --test 2>&1 | tail -15`

```
tests 125, pass 125, fail 0; all showcase tests pass, including 'invariants.txt has all 9 rule ids at 1000/1000 and ALL: 1000/1000'
```

**hop 2 (approver)** `node scripts/invariants.mjs | diff - showcase/invariants.txt && echo INVARIANTS_IDENTICAL`

```
INVARIANTS_IDENTICAL
```

**hop 2 (approver)** `git status --short; ls -la showcase; cat package.json`

```
worktree clean; showcase/ has README.md, invariants.txt, chase-7.png (110537 bytes), seed-1/7/42/256/777/1000.png (78450-99042 bytes); package.json has "showcase": "node scripts/showcase.mjs"
```

**hop 2 (approver)** `grep -n "id:" src/rules.mjs`

```
9 rule ids (size, symmetric, connected, noDeadEnds, oneTunnel, ghostHouse, powerPellets, pelletCount, noOpenBlocks), not the 8 the task states; the test hardcodes these 9 instead of importing RULES
```

**hop 2 (approver)** `Read showcase/seed-1.png`

```
Whole maze visible inside the frame, round pellets, HUD 'SEED 1', ghost house about 145 px wide (x 567-712). Correct.
```

**hop 2 (approver)** `Read showcase/seed-7.png, seed-42.png, seed-256.png, seed-777.png, seed-1000.png`

```
HUD seeds correct and layouts differ, but in all five the maze runs off the left and right edges of the image, pellets are wide ovals, and the ghost house is about 264 px wide (x 508-772) at the same height as seed 1: stretched about 1.8x horizontally and cropped.
```

**hop 2 (approver)** `Read showcase/chase-7.png`

```
HUD 'SEED 7', lit walls and pellets, Pac-Man top centre; three ghosts (orange, cyan, purple) cut off at the bottom edge, red ghost not visible; same horizontal stretch.
```

**hop 2 (approver)** `sed -n 100,128p src/render.mjs; sed -n 674,684p src/render.mjs; sed -n 320,360p scripts/browser.mjs`

```
render.mjs: new THREE.PerspectiveCamera(60, 1, 0.1, 250) with aspect 1; camera.aspect = w / h is set only inside onResize(), registered on window 'resize'. browser.mjs open(): Page.navigate first, then Page.setDeviceMetricsOverride, so only the first page load sees a size change and a resize event.
```

**hop 4 (approver)** `node --test 2>&1 | tail -15`

```
tests 125, pass 125, fail 0; includes '✔ six seed images have six distinct SHA-256 hashes', '✔ invariants.txt has all 9 rule ids at 1000/1000 and ALL: 1000/1000', '✔ README.md references all six seed images and contains 1000/1000', and the per-image checks for seed-256, seed-777, seed-1000, chase-7
```

**hop 4 (approver)** `Read showcase/seed-1.png, seed-7.png, seed-42.png, seed-256.png, seed-777.png, seed-1000.png, chase-7.png`

```
Six overview shots: tilted whole-maze 3D view, visibly different layouts, cyan glowing wall edges, yellow pellets, pink power pellets, Pac-Man below the ghost house, ghosts at the house, HUD 'SCORE 0 LIVES 3 LEVEL 1 SEED <N>' with the correct N each time. chase-7: close chase view, yellow Pac-Man centre, red/orange/cyan/lavender ghosts in foreground, HUD SEED 7. None black, blank or mid-load.
```

**hop 4 (approver)** `node scripts/showcase.mjs (timed), then git status --short and sha256sum diff against the committed PNGs`

```
Saved seed-1, 7, 42, 256, 777, 1000 and chase-7 PNGs, invariants.txt and README.md; 'Done.'; real 0m11.334s. git status showed the 7 PNGs modified (all hashes differ from the committed ones); invariants.txt and showcase/README.md unchanged.
```

**hop 4 (approver)** `git checkout -- showcase && git status --short && echo CLEAN`

```
CLEAN
```

**hop 4 (approver)** `grep -nE "\]\(showcase/README\.md\)|\]\(\./showcase/README\.md\)|\]\(showcase/?\)" README.md || echo NO_LINK_TO_SHOWCASE_README`

```
NO_LINK_TO_SHOWCASE_README
```

**hop 4 (approver)** `grep -n "showcase" README.md`

```
Line 75: Produces `showcase/seed-*.png`, `showcase/chase-7.png`, `showcase/invariants.txt`, and `showcase/README.md`. Line 77: ![Seed 7](showcase/seed-7.png). No markdown link to showcase/README.md.
```

**hop 4 (approver)** `grep -n "id:" src/rules.mjs`

```
9 rule ids: size, symmetric, connected, noDeadEnds, oneTunnel, ghostHouse, powerPellets, pelletCount, noOpenBlocks
```

**hop 4 (approver)** `grep -rnE "Space|Enter|KeyW|'w'" src/*.mjs index.html; grep -rnE "mulberry|220|260" src/*.mjs`

```
src/main.mjs:63 restarts on Enter or Space during game over; src/maze.mjs:19 exports mulberry32; src/maze.mjs:186 and src/rules.mjs:329 enforce 220–260 dots
```

**hop 4 (approver)** `cat package.json`

```
scripts include "showcase": "node scripts/showcase.mjs"
```

**hop 6 (approver)** `node --test 2>&1 | tail -15`

```
tests 125, pass 125, fail 0; includes '✔ chase-7.png exists, valid PNG, 1280×720, > 30 KB', '✔ six seed images have six distinct SHA-256 hashes', '✔ invariants.txt has all 9 rule ids at 1000/1000 and ALL: 1000/1000', '✔ README.md references all six seed images and contains 1000/1000'
```

**hop 6 (approver)** `node -e "import('./src/rules.mjs').then(m=>console.log(m.RULES.length, m.RULES.map(r=>r.id).join(',')))"`

```
9 size,symmetric,connected,noDeadEnds,oneTunnel,ghostHouse,powerPellets,pelletCount,noOpenBlocks
```

**hop 6 (approver)** `ls -la showcase; cat package.json`

```
README.md 1672, chase-7.png 138255, invariants.txt 672, seed-1.png 78087, seed-1000.png 73998, seed-256.png 75831, seed-42.png 74378, seed-7.png 77311, seed-777.png 71291; package.json has "showcase": "node scripts/showcase.mjs"
```

**hop 6 (approver)** `Read (viewed) showcase/seed-1.png, seed-7.png, seed-42.png, seed-256.png, seed-777.png, seed-1000.png, chase-7.png`

```
Six overview shots: each a different tilted whole-maze layout with cyan glowing wall edges, yellow pellets, pink power pellets, Pac-Man below the ghost house, small coloured ghosts at the ghost house, HUD reading SCORE 0 / LIVES 3 / LEVEL 1 / SEED 1, 7, 42, 256, 777, 1000 respectively. chase-7.png: close chase view, SEED 7, Pac-Man plus red, orange, cyan and lavender ghosts. None black, blank, cropped or mid-load.
```

**hop 6 (approver)** `node scripts/showcase.mjs 2>&1 | tail -25; echo exit=$?`

```
saved seed-1, seed-7, seed-42, seed-256, seed-777, seed-1000, chase-7 PNGs, invariants.txt and README.md; 'Done.'; exit=0 (only noise: Chrome stderr DEPRECATED_ENDPOINT lines)
```

**hop 6 (approver)** `git status --short; node --test 2>&1 | grep -E '^ℹ (tests|pass|fail)' (after regeneration)`

```
Only the 7 PNGs modified (README.md and invariants.txt byte-identical to committed); tests 125, pass 125, fail 0
```

**hop 6 (approver)** `grep -rnE "Space|'Enter'|mulberry|Mulberry" src index.html`

```
src/main.mjs:63: if (state.status === 'gameover' && (e.code === 'Enter' || e.code === 'Space')); src/maze.mjs:19: export function mulberry32(seed)
```

**hop 6 (approver)** `git checkout -- showcase && git status --short && echo CLEAN`

```
CLEAN
```

