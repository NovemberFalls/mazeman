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

## Showcase

Generate a gallery of six seed screenshots (plus a chase-camera shot):

```
npm run showcase
```

Produces `showcase/seed-*.png`, `showcase/chase-7.png`, `showcase/invariants.txt`, and `showcase/README.md`.

See the full gallery and invariant report in [showcase/README.md](showcase/README.md).

![Seed 7](showcase/seed-7.png)
