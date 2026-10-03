# QA — T-74f3f1c9c6

> **About this report.** The review chain ran, checked and photographed this work to get you through QA faster, and it is usually right. It is still AI judgement, and it is not a replacement for yours: results depend on how the task was prompted and on your project, and what works reliably for us may not for you. **Treat every AI verdict below as a lead to confirm, not a sign-off.** Your verdicts are recorded, and they are what makes the next report more accurate.

Generated 2026-10-03T02:23:21-04:00 by the review chain.

**Task:** Project Mazeman: a 3D browser Pac-Man with seeded procedural mazes, no build step, NO npm dependencies, Three.js from the cdn.jsdelivr.net import map in index.html, all geometry/materials generated in code (no external assets). Already present: the pure engine src/engine.mjs (createGame, step(state, input, dt); state has pacman {x, y, dir}, ghosts [{id: 'blinky'|'pinky'|'inky'|'clyde', x, y, dir, mode: 'house'|'scatter'|'chase'|'frightened'|'eaten'}], frightTimer, score, lives, level, seed, status 'playing'|'gameover'), the page index.html, src/main.mjs (game loop, ?seed=N, HUD, test hook wind

**Branch:** `plexar/T-74f3f1c9c6` · **commit:** `61a1cb262076` · **chain result:** `approved`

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
| 2 | 1 | approver | opus | **reject** | All three test commands pass and my live probes confirm controls, chase camera, tunnel wrap, fright/eaten states, game-over and restart work, but the ghosts have no visible eyes (the eye meshes sit inside the body) and the smoke script's WASD assertions use setState instead of a key while its wrap-camera assertions are silently skipped. | 1) Ghost eyes are invisible in src/render.mjs: the eye whites (r=0.08 at x=±0.12, y=0.25, z=0.28) lie inside the r=0.4 body centred at y=0.15, so only pupil specks show; they are only seen when the ghost is eaten. Move the eyes onto or outside the body surface (e.g. z about 0.36-0.40 with larger whites, about r=0.11, and pupils in front of them) and confirm in a close-up screenshot. Make the skirt |
| 3 | 2 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |
| 4 | 2 | approver | opus | **approve** | All three test commands pass and my own probe confirmed every previously rejected defect is fixed: correct facing, a real chomping mouth, the camera settling behind Pac-Man after reversals, and a real tunnel wrap with no snap relative to Pac-Man. Remaining issues are cosmetic (pinky looks lilac and clyde brownish under the lighting). |  |

## Evidence the reviewers recorded

**hop 2 (approver)** `node --test 2>&1 | tail -8`

```
tests 115, pass 115, fail 0, cancelled 0, skipped 0
```

**hop 2 (approver)** `node scripts/smoke.mjs 2>&1 | tail -4; echo smoke_exit=${PIPESTATUS[0]}`

```
21 passed, 0 failed; smoke_exit=0
```

**hop 2 (approver)** `node scripts/smoke-play.mjs > /tmp/sp.txt 2>&1; echo exit=$?; cat /tmp/sp.txt`

```
exit=0, 31 passed, 0 failed. Under 'Testing tunnel wrap' only 'wrap test: engine performed a wrap' and 'left wrap: engine performed a wrap' are printed; the 'pacman x jumped', 'no per-frame camera jump > 2 tiles' and 're-converges' assertions never print.
```

**hop 2 (approver)** `Read scripts/smoke-play.mjs (step 4 from the diff; wrap section via sed/grep)`

```
Step 4 comment says 'Patch state with dir=left (no input dispatch ...)' and calls setState with s.pacman.dir='left', then asserts 'WASD key (a) moves Pac-Man left' and 'Pac-Man reversed to left'. The wrap camera assertions are inside 'if (samples.length >= 3)'.
```

**hop 2 (approver)** `temporary probe via scripts/browser.mjs (deleted after): open ?seed=7, dispatch ArrowRight, then 'a', then 'd' keydown events, read state and describe()`

```
START pac [13,16,null] score 0 cam (13.5,10,8.52); RIGHT pac [17,16,'right'] score 30 describe.pacman x 17.5 facingRotY 1.5708 cam.x 9.49; A pac [10,16,'left'] score 60 facingRotY -1.5708 cam.x 18.59; D pac [15.87,16,'right'] cam.x 7.47. ArrowDown keydown defaultPrevented = true. Ghost colours #ff0000, #ffb8ff, #00ffff, #ffb852.
```

**hop 2 (approver)** `same probe: setState Pac-Man x=26 on tunnel row heading right, sample [camX, pacX, cam-pac] per frame; then x=1 heading left`

```
Right wrap: [16.35,27.83,-11.48] -> [-10.95,0.1,-11.05] -> ... -> [-6.51,1.5,-8.01]. Left wrap: [0.87,0.17,0.7] -> [29.51,27.9,1.61] -> ... -> [34.48,26.5,7.98]. The camera's offset from Pac-Man stays continuous; its absolute x shifts about 27 tiles in the wrap frame.
```

**hop 2 (approver)** `same probe: setState all ghosts frightened with frightTimer 5, then 1.5 (40 frames), then ghost[0] eaten`

```
All four #2121de at timer 5; colours seen at 1.5: #ffffff,#2121de; eaten ghost {id:'blinky', color:'#ffffff', bodyVisible:false}
```

**hop 2 (approver)** `same probe: setState lives 0 / status gameover, read overlay, dispatch Space keydown`

```
overlay display 'flex' with GAME OVER text; after Space {st:'playing', lives:3, score:0, seed:7, disp:'none'}, HUD SCORE 0 LIVES 3 LEVEL 1 SEED 7; consoleErrors [], pageExceptions [], __mazeman.errors []
```

**hop 2 (approver)** `Read harness screenshots: chase view after wrap, chase view with frightened ghosts, overview, and qa/capture-screenshot.png`

```
Chase: tilted view from behind-above a yellow Pac-Man with HUD. Overview: whole maze framed, tilted. QA capture: Pac-Man plus red, brown, cyan and lavender ghost balls; no eyes or skirt discernible.
```

**hop 2 (approver)** `temporary probe: overview mode with camera zoom 7, game frozen, ghosts placed beside Pac-Man facing the camera; Read the three close-up screenshots`

```
Pac-Man shows a clear dark mouth wedge facing the camera. Ghosts are smooth balls (red, lavender, cyan, brown) with only two tiny black specks where eyes should be. In the frightened shot three are dark blue balls; the eaten one shows two clearly visible white eyes with pupils and no body.
```

**hop 2 (approver)** `Read src/render.mjs lines 200-236`

```
Body SphereGeometry radius 0.4 at y=0.15; eye whites radius 0.08 at (±0.12, 0.25, 0.28), i.e. about 0.32 from the body centre, so fully inside; pupils radius 0.04 at z=0.33, about 0.365 from centre, barely protruding. Skirt is CylinderGeometry(0.38, 0.35, 0.15) at y=-0.05.
```

**hop 2 (approver)** `rm -f scripts/_probe_tmp.mjs _p_*.png; git status --short`

```
no output — worktree clean
```

**hop 4 (approver)** `node --test 2>&1 | tail -8`

```
tests 115, pass 115, fail 0, cancelled 0, skipped 0
```

**hop 4 (approver)** `node scripts/smoke.mjs 2>&1 | tail -4; echo smoke_exit=${PIPESTATUS[0]}`

```
21 passed, 0 failed; smoke_exit=0
```

**hop 4 (approver)** `node scripts/smoke-play.mjs 2>&1 | tail -45; echo play_exit=${PIPESTATUS[0]}`

```
37 passed, 0 failed; play_exit=0; all visible assertion lines PASS, including both tunnel-wrap groups and 'overview camera stays still'
```

**hop 4 (approver)** `Read src/render.mjs and src/main.mjs`

```
render.mjs only reads state (no rules, no mutation); dirToRotY right=+PI/2, left=-PI/2; mouth is SphereGeometry phiStart/phiLength wedge centred on +Z; body and skirt share one material; on wrap camera.position.x += pacDx; main.mjs maps arrows + WASD, preventDefault on arrows/Space, restart on Enter/Space via createGame(seed), HUD reads state.seed
```

**hop 4 (approver)** `temporary harness probe (scripts/_approver_probe_tmp.mjs, deleted after): open ?seed=7, dispatch ArrowRight/ArrowDown keydown, read defaultPrevented, state, describe(), Pac-Man world forward axis`

```
ArrowRight defaultPrevented true; ArrowDown defaultPrevented true; after right 1.2s pac x=17 dir=right score=30, desc {x:17.5,z:16.5}, cam {x:9.48,y:10,z:16.46}, fwd {x:1,z:0}
```

**hop 4 (approver)** `same probe: mouth geometry phiLength sampled over 40 frames`

```
min 4.883, max 6.281 (wedge opens to about 1.4 rad and closes)
```

**hop 4 (approver)** `same probe: keys a, w, s, d in sequence`

```
after a 2s: pac x=10 dir=left, cam.x=18.51, fwd {x:-1,z:0}; after w: still dir=left with nextDir=up (blocked, so up not exercised); after s 1.5s: pac y=28 dir=down, score 180, fwd {x:0,z:1}, cam (10.52,10,18.91) still converging; after d 1s: pac x=18.27 dir=right, cam.x=9.05, fwd {x:1,z:0}
```

**hop 4 (approver)** `same probe: setState pacman x=25 on tunnel row dir right, status playing, ArrowRight, sample [camX,pacX,camZ] on 150 rAF frames`

```
wrap at frame 9: [16.11,27.9,20.08] -> [-11.15,0.17,19.63] -> [-10.7,0.43,19.24] ...; offset camX-pacX -11.79 -> -11.32 across the wrap; last sample [9.5,17.5,16.5]; max camera dx on non-wrap frames 2.5 and max offset change 9.5, which I attribute to my own setState teleport just before sampling, not the wrap
```

**hop 4 (approver)** `same probe: setState all ghosts frightened frightTimer 5, then frightTimer 1.5 over 50 frames`

```
all four colours #2121de, bodyVisible true; flash colours seen #2121de and #ffffff (then #ff0000 once the timer expired during sampling)
```

**hop 4 (approver)** `same probe: setState modes scatter/eaten/scatter/scatter, read scene graph`

```
describe: blinky #ff0000 true, pinky #ffb8ff bodyVisible false, inky #00ffff true, clyde #ffb852 true; scene: eaten ghost body false, skirt false, eyes all true
```

**hop 4 (approver)** `same probe: clear all pellets but one next to Pac-Man, pelletsLeft=1, move right`

```
before: SCORE 280 LIVES 2 LEVEL 1 SEED 7; after: SCORE 400 LIVES 2 LEVEL 2 SEED 8; describe seed 8, walls 600, pellets 229
```

**hop 4 (approver)** `same probe: setState lives 0 / status gameover, then Enter; again, then Space`

```
gameover: overlay display flex; after Enter: status playing, lives 3, score 0, seed 7, overlay none; after Space: same; __mazeman.errors [], consoleErrors [], pageExceptions []
```

**hop 4 (approver)** `same probe: open ?seed=7&camera=overview, ArrowRight, wait 1s`

```
mode overview, cam {x:14,y:22,z:40}, pac {x:17.5,z:16.5}
```

**hop 4 (approver)** `Read screenshots: qa/capture-screenshot.png and my own chase-right, chase-zoom, closeup, overview, gameover, fright`

```
tilted chase view behind Pac-Man with HUD; Pac-Man yellow with a visible mouth wedge and eyes at the front; close-up shows red ghost with rounded body, skirt and eyes; ghosts visible as red, cyan, lilac (pinky) and brownish-orange (clyde); overview frames the whole maze; GAME OVER overlay with restart hint; frightened/eaten ghosts not captured in frame in close-up (verified via scene graph instead)
```

**hop 4 (approver)** `grep -nE 'ependencies' package.json; grep -n jsdelivr index.html`

```
no dependencies entries in package.json; index.html line 67: three -> https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.js
```

**hop 4 (approver)** `rm scripts/_approver_probe_tmp.mjs; git status --short`

```
?? qa/evidence/ (pre-existing untracked directory; probe removed)
```

