# VERIFIER record — T-ec53b42967 (engine core)

**Verdict: FAIL** — the work is not present at all.

## What was run (from /c/Code/Personal/mazeman)
1. `ls -la src test; git status --short`
   -> src/ only has maze.mjs, rules.mjs. test/ only has maze.test.mjs, rules.test.mjs, fixtures/. `git status` empty (no worker changes).
2. `node --test test/engine.test.mjs`
   -> `Could not find 'test/engine.test.mjs'`  EXIT=1
3. `node --test`
   -> tests 30, pass 30, fail 0 (existing maze+rules only; no engine tests)
4. `grep -rn 'createGame|speedForLevel|engine' src test`
   -> no matches
5. `test -f src/engine.mjs; test -f test/engine.test.mjs`
   -> both MISSING

## QA cases
- QA-1 AUTO engine module: `src/engine.mjs` absent, no `createGame`/`step`/`speedForLevel` anywhere -> FAIL
- QA-2 AUTO engine tests: `node --test test/engine.test.mjs` -> Could not find, exit 1 -> FAIL
- QA-3 AUTO regression: `node --test` -> 30 pass / 0 fail -> PASS (pre-existing work only, not the new engine)

## Feedback to worker
Both deliverables were never written:
- Create `src/engine.mjs` exporting `createGame(seed=1, options={})`, `step(state, input, dt)`, `speedForLevel(level)` with the full state contract, rules, and purity/determinism guarantees described in the task.
- Create `test/engine.test.mjs` (node:test) covering at least: createGame shape + determinism; step purity (input unchanged, JSON round-trip survives); movement + stopping at a wall; buffered turn; immediate reversal; never entering wall/house/door over a long seeded input run on several seeds; tunnel wrap both directions; pellet=10 / power pellet=50 with grid+pelletsLeft updates; no pellet skipped at large dt (<=0.25s); level clear -> level+1/seed+1/new maze/score+lives kept; speedForLevel increasing then capped.
- Both gates must pass: `node --test test/engine.test.mjs` and `node --test`.
