# QA — T-0c96ca7acc

> **About this report.** The review chain ran, checked and photographed this work to get you through QA faster, and it is usually right. It is still AI judgement, and it is not a replacement for yours: results depend on how the task was prompted and on your project, and what works reliably for us may not for you. **Treat every AI verdict below as a lead to confirm, not a sign-off.** Your verdicts are recorded, and they are what makes the next report more accurate.

Generated 2026-10-02T23:36:51-04:00 by the review chain.

**Task:** Project Mazeman: a 3D browser Pac-Man with seeded procedural mazes. Already present and tested: src/maze.mjs (generateMaze(seed) -> { seed, grid: 31 strings of 28 chars, spawn, tunnelRow }; '#' wall, '.' pellet, 'o' power pellet, ' ' floor, 'G' ghost house, '-' door) and src/engine.mjs (pure functions createGame(seed, options) and step(state, input, dt); state has seed, level, maze, grid (live grid, eaten pellets become ' '), score, lives, status, pacman {x, y, dir}, ghosts [{id, x, y, dir, mode}], frightTimer). Read them first. Your task: the web page, the Three.js renderer for the static lev

**Branch:** `plexar/T-0c96ca7acc` · **commit:** `4cbde8907c3f` · **chain result:** `approved`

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
| 2 | 1 | approver | opus | **reject** | Smoke passes 17/17, but changing the seed in place leaves the old maze in the scene, the camera cuts off the bottom of the maze, and removing the last power pellet throws inside sync. node --test is also 114/115 because a pre-existing test forbids the committed qa/ folder. | 1) src/render.mjs: level meshes are added with scene.add() but clearLevel() removes from levelGroup, so nothing is ever removed. After setState(createGame(8)) the scene has both mazes (19 children, Mesh:598 and Mesh:600). Add every level mesh (walls, edge lines, ghost house, doors, pellets, power pellets) to levelGroup, and in updatePellets remove from the same parent; dispose only per-level geome |
| 3 | 2 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 4 | 2 | approver | opus | **reject** | The page, renderer and smoke test now work (21/21, pulse is real, pellets follow the live grid), but the harness's close() does not remove the temp browser profile, which the task explicitly requires: every run leaves a folder behind, one of them 56 MB. Separately, node --test has one failure (R1.5) caused by the review chain's own committed qa/ folder, not by the worker. | 1) scripts/browser.mjs close() (and the cleanup() helper) must actually remove the temp profile. Right now it calls browserProc.kill() and immediately rm()s the folder while the browser still holds the files; the rm fails and the empty catch hides it. Every run leaves a mazeman-chrome-* folder in the temp directory (I measured two new ones after one harness run and one smoke run, 56 MB and 964 KB) |
| 5 | 3 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 6 | 3 | approver | opus | **approve** | The smoke test passes 21/21 on the zero-dependency harness, the screenshot shows raised, edge-lit walls with pellets and HUD, and the pulse and live-grid defects from earlier rejections are fixed. The single failing unit test (R1.5) asserts the qa folder is absent; that folder was committed before this task and is written by the review chain, so it is not a regression from this change. |  |

## Evidence the reviewers recorded

**hop 2 (approver)** `node scripts/smoke.mjs`

```
17 passed, 0 failed; EXIT=0
```

**hop 2 (approver)** `node --test`

```
tests 115, pass 114, fail 1; EXIT=1. Failing: test/engine.random.test.mjs:147 'R1.5 stale qa/ and TASK-MEMORY.md files are not committed' — ok(!existsSync('../qa')) is false
```

**hop 2 (approver)** `git log --diff-filter=AD --name-status -- qa`

```
fa6d86e adds qa/QA-T-19e89b5216.md, eafc4fc adds qa/QA-T-0c96ca7acc.md; the R1.5 test file was last changed in 7ce9fb4 (previous task T-19e89b5216)
```

**hop 2 (approver)** `git status --short; package.json; Test-Path node_modules; Test-Path package-lock.json`

```
clean tree; no dependencies block; node_modules False; package-lock.json False
```

**hop 2 (approver)** `probe via scripts/browser.mjs: open ?seed=7, wait 3.5 s, describe() and scene children`

```
{seed:7, wallMeshes:598, pellets:242, powerPellets:4, powerPelletScale:0.8465, camera:{14,18,32}}; scene has 12 children, levelGroup has 0 children (level meshes are direct children of scene)
```

**hop 2 (approver)** `probe: read power-pellet instance matrix`

```
diagonal [0.752, 0.752, 0.752], translation [4.5, 0.34, 4.5] — instances are really scaled
```

**hop 2 (approver)** `probe: setState(createGame(8)) on the seed=7 page, wait 500 ms, list scene children`

```
describe seed 8, wallMeshes 600, pellets 240; scene children 19: old Mesh:598, LineSegments, Mesh:16, 2 door meshes, Mesh:242, Mesh:4 still present alongside new Mesh:600, LineSegments, Mesh:16, 2 doors, Mesh:240, Mesh:4; errors []
```

**hop 2 (approver)** `probe: setState with every 'o' in state.grid replaced by ' ', wait 500 ms`

```
describe powerPellets 0; __mazeman.errors = ["renderer: Cannot read properties of null (reading 'instanceMatrix')"]
```

**hop 2 (approver)** `Viewed seed=7 screenshot (1280x720, 137731 bytes)`

```
Dark-blue extruded wall blocks with cyan edge lines on every tile top, yellow pellets, teal ghost house with two pink door posts, magenta power pellets. Bottom rows of the maze and both lower corners are cut off by the viewport; HUD seed value touches/clips the right edge.
```

**hop 2 (approver)** `Viewed screenshot after in-place switch to seed 8 (126853 bytes)`

```
Walls of seed 7 and seed 8 drawn on top of each other; most corridors filled in; HUD shows SEED 8 clipped at the right edge.
```

**hop 2 (approver)** `Read src/render.mjs`

```
rebuild() uses scene.add(...) for wallMesh, edgeLines, ghMesh, door meshes, pelletMesh, powerMesh; clearLevel() calls levelGroup.remove(...). updatePellets(): when pc or poc is 0 it sets the mesh to null and then runs mesh.instanceMatrix.needsUpdate = true. Camera fixed at (14,18,32) looking at (14,0,14), fov 48, no fit to aspect.
```

**hop 4 (approver)** `node scripts/smoke.mjs`

```
21 passed, 0 failed; exit=0
```

**hop 4 (approver)** `node --test`

```
exit=1; one failure: 'R1.5 stale qa/ and TASK-MEMORY.md files are not committed' (test/engine.random.test.mjs:147 asserts ../qa does not exist); all other listed tests pass
```

**hop 4 (approver)** `git ls-files qa; count qa files in commits 84f895f, 129fadf, b96c971; git log -1 -- test/engine.random.test.mjs`

```
qa/QA-T-0c96ca7acc.md and qa/QA-T-19e89b5216.md are committed; 84f895f (previous task) has 1 qa file, 129fadf has 0, b96c971 has 2; the test file was last changed at 7ce9fb4, before this task
```

**hop 4 (approver)** `harness probe: open seed=7, wait 3 s, describe(), read instance matrices, then replace renderer.sync with a no-op and sample powerPelletScale twice 300 ms apart`

```
describe {seed:7, wallMeshes:598, pellets:242, powerPellets:4, powerPelletScale:1.1668, camera:{14,20,38}}; power-pellet instance matrix diagonal 1.216,1.216,1.216; with sync frozen: [1.33993896448345, 1.33993896448345]
```

**hop 4 (approver)** `harness probe: open /index.html?seed=abc at 800x600`

```
seed 1, canvas 800x600, innerWidth/innerHeight 800x600, 0 entries in __mazeman.errors, no console errors or page exceptions
```

**hop 4 (approver)** `Viewed the seed=7 screenshot (1280x720)`

```
HUD SCORE 0 / LIVES 3 / LEVEL 1 / SEED 7; dark-blue extruded walls with visible side faces, cyan lines around every wall tile top (wireframe-grid look), yellow pellets in corridors, 4 larger pink power pellets, two pink door posts at a teal ghost house; top quarter of frame empty, front wall row touches the bottom edge
```

**hop 4 (approver)** `list temp mazeman-chrome-* and mazeman-smoke-* folders, run one harness open/close and one smoke run, wait 4 s, list again and diff`

```
close ms 6; 21 passed, 0 failed; new leftover dirs: /tmp/mazeman-chrome-qfJ0zk and /tmp/mazeman-chrome-seHRKy; 0 browser processes still running with a mazeman profile
```

**hop 4 (approver)** `du -sh on the two leftover folders`

```
56M /tmp/mazeman-chrome-qfJ0zk; 964K /tmp/mazeman-chrome-seHRKy (contains Default, segmentation_platform)
```

**hop 6 (approver)** `node scripts/smoke.mjs`

```
21 passed, 0 failed; EXIT=0. Includes PASS for seed 7, hud-seed contains 7, pellets equals dot count, powerPellets === 4, powerPelletScale changes, pellets drops by 1 after setState, seed=8 maze differs, screenshot PNG larger than 15 KB.
```

**hop 6 (approver)** `node --test`

```
tests 115, pass 114, fail 1; failing: 'R1.5 stale qa/ and TASK-MEMORY.md files are not committed' (test/engine.random.test.mjs:147 asserts ../qa does not exist).
```

**hop 6 (approver)** `git ls-tree -r --name-only <base 0842d1b> | grep qa; git diff --stat base HEAD -- test src/engine.mjs src/maze.mjs src/rules.mjs`

```
Base commit 0842d1b already contains qa/QA-T-19e89b5216.md; no changes to tests, engine, maze or rules in this task.
```

**hop 6 (approver)** `mv qa aside; node --test; mv qa back; git status --short`

```
tests 115, pass 115, fail 0; working tree clean afterwards.
```

**hop 6 (approver)** `own harness script: open /index.html?seed=7 at 1280x720, wait 4 s, describe(), canvas size, errors, screenshot`

```
DESC {seed:7, wallMeshes:598, pellets:242, powerPellets:4, powerPelletScale:1.232, camera:{14,20,38}}; canvas 1280x720; consoleErrors [], pageExceptions [], __mazeman.errors []; PNG 87493 bytes; temp profile mazeman-chrome-tzPYQ8 removed after close.
```

**hop 6 (approver)** `probe: replace renderer.sync with a no-op, sample describe().powerPelletScale twice 300 ms apart, read power-pellet instance matrix diagonal`

```
frozenA 1.13376, frozenB 1.13376 (unchanged while sync is off); instance matrix diagonal [1.13376, 1.13376, 1.13376] (the meshes are really scaled).
```

**hop 6 (approver)** `Viewed the seed=7 screenshot`

```
HUD SCORE 0 / LIVES 3 / LEVEL 1 / SEED 7. Blue wall blocks with darker side faces visible on near edges, thin cyan edge lines along wall boundaries, black corridors with yellow pellets, four larger grey-white power pellets near the corners, teal ghost-house slab with two pink door posts. Whole maze in frame, tilted view. Not black or blank.
```

**hop 6 (approver)** `Read src/render.mjs, src/main.mjs, scripts/smoke.mjs (tail); cat package.json`

```
Pellets and power pellets built from state.grid, walls from state.maze.grid, rebuild on state.maze.seed change, no state mutation, resize handler present; main.mjs clamps dt to 0.1, reads ?seed, exposes __mazeman with errors; package.json has start and smoke scripts and no dependencies block.
```

**hop 6 (approver)** `ls $TEMP | grep -c mazeman-chrome`

```
163 leftover profile folders, newest dated 23:22, all older than my 23:35 runs.
```

