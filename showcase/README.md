# Mazeman Showcase

Procedural 3D Pac-Man mazes rendered with Three.js — each seed produces a unique, fully-playable level.

## Screenshots

All shots taken at 1280×720 with `?camera=overview` (tilted whole-maze view).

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

```
Invariant report — 1000 seeds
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
