# Engine Module — Summary

## Files
- `src/engine.mjs` — Core engine exports: `createGame(seed, options)`, `step(state, input, dt)`, `speedForLevel(level)`
- `test/engine.test.mjs` — 29 tests

## Key Design Decisions

### Movement Model
- Float tile units, integer centers. Sub-stepping with 0.05s chunks.
- `speed = Math.min(8 + (level-1)*0.5, 10)` tiles/s
- `steps = ceil(dt / 0.05)`, `subDtActual = dt / steps`, `remaining = speed * subDtActual`
- Each move costs 1 unit of `remaining`. Sub-step exits when `remaining ≤ 0`.

### Turn Logic
- **Immediate reversal**: input dir opposite to p.dir → reverse instantly
- **Buffered nextDir**: when forward blocked, apply `nextDir` and try that direction too
- **Stuck break**: when no move, no reversal, no nextDir → break sub-step

### Walkability Checks
- `canMoveTo(grid, x, y)` checks the LIVE grid (pellets eaten → ' ' still walkable)
- Uses `rulesIsWalkable()` which accepts '.', 'o', ' '
- Tunnel wrap: on `tunnelRow`, column −1 → WIDTH-1, column WIDTH → 0

### Pellet Eating
- Eat at current position at start of each while iteration
- After-loop eat: when Pac-Man moves but loop exits due to remaining ≤ 0
- Double eat is safe (idempotent: ' ' → ' ' has no effect)

### Level Clear
- When `pelletsLeft === 0`: new seed+1, level+1, fresh maze
- Score and lives carried over from previous state

## Bug Fixes Applied During Development
1. **NaN positions**: `p.dir === null` caused `DIR_DX[null] = undefined` → NaN. Fix: null-dir fallback to input.dir.
2. **Grid sync**: `state.grid` not updated after sub-step. Fix: `state.grid = grid` after loop.
3. **Pellet skip**: after-loop pellet eating for cases where remaining runs out during a move.
4. **Infinite loop**: while loop ran forever when Pac-Man stuck. Fix: break when no move, no reversal, no nextDir.
5. **canMoveTo uses maze.grid**: tests modify grid but movement checked original maze. Fix: use live grid for walkability.
6. **nextDir bug**: `curDir = p.nextDir` after `p.nextDir = null`. Fix: `curDir = p.dir`.

## Test Coverage
- createGame shape/determinism (12 tests)
- step purity — input not mutated, JSON round-trip (2 tests)
- Movement walls all 4 directions (4 tests)
- Buffered nextDir, immediate reversal (2 tests)
- Long seeded run never enters wall/house/door (1 test)
- Tunnel wrap left/right (2 tests)
- Dot pellet = 10, power pellet = 50 (2 tests)
- No pellet skipped with large dt (1 test)
- Level clear (1 test)
- Game over unchanged (1 test)
- speedForLevel increasing + capped (1 test)
