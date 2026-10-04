# mazeman

Browser Pac-Man where every level is a procedurally generated maze that still obeys Pac-Man's rules.

Built end to end by [Plexar Framework](https://github.com/NovemberFalls/plexar-framework). The full record (goal, every task's check, reviewer verdicts, screenshots) lands in `showcase/` as the build runs.

## Quick start

```
npm start
```

Then open <http://localhost:8080/?seed=N> in a browser.  Replace **N** with any positive integer seed.

## Controls

| Key | Action |
|-----|--------|
| **Arrow keys** or **WASD** | Change direction |
| **Enter** / **Space** | Restart on game-over |

How the controls behave:

- **Keys follow the screen.** Up always moves away from you, right always moves right. The camera follows Pac-Man from one fixed side and never rotates, so this holds in both camera views.
- **Turns are remembered.** Press a direction before a junction and Pac-Man takes it when he gets there.
- **Late turns still count.** Press a direction just after passing a junction (up to 0.45 of a tile) and Pac-Man steps back and takes it, instead of running on to the next one.
- **Reversing is instant.**

Camera: the default view follows Pac-Man closely. Add `&camera=overview` to the address to see the whole maze at once, for example <http://localhost:8080/?seed=42&camera=overview>.

## Levels & seeds

Every seed produces a **different** maze via a seeded procedural generator (Mulberry32 PRNG + lattice pruning + symmetric mirroring).  The maze always:

- is 28 × 31 tiles (classic Pac-Man dimensions)
- is horizontally symmetric
- is fully walkable from spawn
- has no dead-ends, exactly one tunnel, and corridors one tile wide
- contains a valid ghost house, four corner power pellets, and 220–260 dot pellets

Try seeds **1, 7, 42, 256, 777, 1000** to see distinct layouts.

## Generator invariants

Run `npm run invariants` to verify that **every one of 1000 seeds** passes all nine generator rules:

```
size: 1000/1000  Grid is 31x28 using only legal tile characters
symmetric: 1000/1000  Every tile is horizontally symmetric
connected: 1000/1000  All walkable tiles reachable from spawn via flood fill
noDeadEnds: 1000/1000  Every walkable tile has ≥ 2 walkable neighbours
oneTunnel: 1000/1000  Exactly one tunnel row on the outer border
ghostHouse: 1000/1000  Valid ghost house rectangle with door
powerPellets: 1000/1000  Exactly four power pellets in corner quadrants
pelletCount: 1000/1000  Dot pellet count between 220 and 260 inclusive
noOpenBlocks: 1000/1000  No 2×2 block of walkable tiles (corridors one tile wide)
ALL: 1000/1000
```

## Tests

```
npm test
```

Runs the full test suite via `node --test`, including the showcase file-integrity test.

## Browser smoke tests

```
npm run smoke
```

Launches a headless Chrome/Edge instance, opens a level, drives the game, and asserts rendering, HUD, and game logic correctness.

## How it works

| File | What it does |
|------|--------------|
| `src/maze.mjs` | Makes a maze from a seed. The same seed always gives the same maze. |
| `src/rules.mjs` | The nine maze rules, each a function that checks a maze. The generator only returns mazes that pass all nine. |
| `src/engine.mjs` | The game: movement, pellets, ghosts, lives, levels. Positions are whole numbers (a tile plus an exact offset), so Pac-Man can never drift into a wall. Turns happen only at tile centres. It has no browser code, so the tests run it directly. |
| `src/render.mjs` | Draws the game in 3D with Three.js and places the camera. |
| `src/main.mjs` | Reads the keyboard, runs the game loop, updates the score display. |
| `scripts/` | The local web server, the 1000-seed check, the browser checks and the screenshot maker. |

The four ghosts behave as in Pac-Man: Blinky chases, Pinky aims ahead of Pac-Man, Inky flanks, Clyde backs off when close. A power pellet makes them edible for a short time.

Finishing a level starts the next one with the next seed and a slightly faster game, up to a top speed.

## How it was built

Mazeman was built in eight steps by [Plexar Framework](https://github.com/NovemberFalls/plexar-framework). A local model (Qwen3.6-35B-A3B) wrote the code. A second local model (Ternary-Bonsai-2-27B) reviewed each step and, when a try failed, told the builder what to fix. Claude approved each step and took over a step only when the local models could not finish it.

| Step | What it built | Result |
|------|---------------|--------|
| 1 | The maze rules | Finished by Claude after the local models' tries |
| 2 | The maze generator | Finished by Claude after the local models' tries |
| 3 | The 1000-seed check | Local model, second try |
| 4 | Movement and pellets | Finished by Claude: movement was rewritten on whole-number positions after Pac-Man kept slipping through walls |
| 5 | Ghosts | Local model, second try with the reviewer's instructions |
| 6 | 3D drawing | Local model, second try; Claude corrected one test |
| 7 | Controls, score display, game flow | Local model, second try with the reviewer's instructions |
| 8 | Screenshots and this README | Local model, first try |

Changes made by hand after the build, from play-testing:

- The follow camera used to swing behind Pac-Man's heading, which made the keys feel inverted. It now stays on one side.
- Turns felt unresponsive. Late turns now count, each key press is sent to the game once, and the camera follows more tightly.
- Pac-Man's mouth now opens up and down and his eyes sit above it — this fix was built by the framework.

The full record, taken from the framework's logs, is in [showcase/BUILD.md](showcase/BUILD.md): the goal as typed, every step's check, every reviewer verdict including the rejections, and the raw log. The review files for every step are in `qa/`.

## Known limits

- The mazes obey all nine rules, but they have more solid wall and fewer junctions than the original Pac-Man maze.
- There is no sound, no fruit, and no touch or gamepad control.
- The browser checks need Chrome or Edge installed.

## Showcase

Generate a gallery of six seed screenshots (plus a chase-camera shot):

```
npm run showcase
```

Produces `showcase/seed-*.png`, `showcase/chase-7.png`, `showcase/invariants.txt`, and `showcase/README.md`.

See the full gallery and invariant report in [showcase/README.md](showcase/README.md).

![Seed 7](showcase/seed-7.png)
