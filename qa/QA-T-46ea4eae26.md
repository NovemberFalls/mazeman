# QA — T-46ea4eae26

> **About this report.** The review chain ran, checked and photographed this work to get you through QA faster, and it is usually right. It is still AI judgement, and it is not a replacement for yours: results depend on how the task was prompted and on your project, and what works reliably for us may not for you. **Treat every AI verdict below as a lead to confirm, not a sign-off.** Your verdicts are recorded, and they are what makes the next report more accurate.

Generated 2026-10-01T17:43:08-04:00 by the review chain.

**Task:** Project Mazeman: a 3D browser Pac-Man whose mazes are procedurally generated from a seed. This repo is nearly empty. Your task: define the shared maze data format and the 8 invariant rule checkers that every later task (generator, engine, renderer) relies on. Plain ES modules (.mjs), Node built-ins only (node:test, node:assert), NO npm dependencies, no build step.  Create: 1. package.json: name 'mazeman', private, 'type': 'module', scripts.test = 'node --test'. No dependencies. 2. src/rules.mjs (must also be loadable in a browser: no Node-only imports). 3. test/fixtures/valid-maze.mjs: a hand-

**Branch:** `plexar/T-46ea4eae26` · **commit:** `33771b52be2b` · **chain result:** `LADDER_EXHAUSTED`

Record your verdict per case in `/app` (open the task, then *QA cases*), or edit *Your status* here.

## 1 · Seen by the AI: confirm what it claims to see (VISUAL)

None.

## 2 · Needs your eyes: the AI could not capture it (MANUAL)

None.

## 3 · Proven by a command (AUTO: backend smoke)

Re-runnable; these belong in the larger QA as regression checks. Spot-check any you doubt.

| ID | Section | Test | Class | AI verdict | Your status | What the AI observed | Commit | What & how to test |
|---|---|---|---|---|---|---|---|---|
| QA-1 | package.json | package.json exists with name=mazeman, private=true, type=module,<br>  scripts.test='node --test', and no dependencies | AUTO | fail | UNCONFIRMED | package.json does not exist; file listing shows only .gitignore, .plexar/,<br>  LICENSE, README | 33771b52be | cat package.json — expect: file present with exactly those fields |
| QA-2 | src/rules.mjs | exports WIDTH, HEIGHT, isWalkable, walkableNeighbours (4-directional + tunnel-row<br>  wrap), RULES (8 entries), checkMaze; importable without Node built-ins; never throws on malformed<br>  input | AUTO | fail | UNCONFIRMED | src/ directory does not exist; the module is absent | 33771b52be | node --test test/rules.test.mjs (imports the module) plus visual inspection of<br>  src/rules.mjs — expect: module present, imports cleanly, contract matches the spec |
| QA-3 | test/fixtures/valid-maze.mjs | hand-written 28x31 maze object satisfying all 8 rules (4 corner-quadrant power<br>  pellets, 220-260 '.' pellets, one solid G rectangle, 2-wide '-' door at columns 13/14, wall-only<br>  border except the tunnel row) | AUTO | fail | UNCONFIRMED | test/ directory and fixture do not exist | 33771b52be | node --test test/rules.test.mjs — expect: fixture loads and checkMaze returns all true |
| QA-4 | test/rules.test.mjs | asserts the 8 rule ids in the exact order, fixture passes all 8, and at least one<br>  deliberately broken variant forces each rule to false | AUTO | fail | UNCONFIRMED | exit 1: Could not find 'test/rules.test.mjs' — no test file was written | 33771b52be | cd /c/Code/Personal/mazeman && node --test test/rules.test.mjs — expect: All tests pass, exit 0 |
| QA-5 | walkableNeighbours | tunnel-row wrap: (0, tunnelRow) and (27, tunnelRow) are reported as mutual<br>  walkable neighbours | AUTO | fail | UNCONFIRMED | no suite exists to run; node --test exits 1 with Could not find<br>  'test/rules.test.mjs' | 33771b52be | node --test test/rules.test.mjs (wrap assertion lives in the suite) — expect: wrap assertion passes |

## The chain, hop by hop

| hop | attempt | stage | model | verdict | judgement | feedback |
|---|---|---|---|---|---|---|
| 1 | 1 | verifier | prism-ml/Ternary-Bonsai-2-27B | **fail** | The worker created none of the four required deliverables — no<br>  package.json, src/rules.mjs, fixture, or test file exists in the repo — so the gate command fails<br>  with 'Could not find test/rules.test.mjs' and no rules are implemented at all. | The worker produced no code at all (repo still at 'Ignore node_modules' commit with<br>  empty working tree). Redo the whole task: (1) create package.json —<br>  {"name":"mazeman","private":true,"type":"module","scripts":{"test":"node<br>  --test"}, no dependencies}; (2) implement src/rules.mjs with the exact contract: WIDTH=28,<br>  HEIGHT=31, isWalkable(ch) true only for '.'/'o'/' ', walkableNei |
| 2 | 2 | verifier | prism-ml/Ternary-Bonsai-2-27B | **fail** | The worker produced no code: the repo is still at 39dc221 (Ignore node_modules)<br>  with only .gitignore, .plexar/, LICENSE, README, and no package.json, src/ or test/, so the task<br>  is unimplemented; node --test test/rules.test.mjs exits 1 because the test file does not exist. | The worker produced no code at all (repo still at 'Ignore node_modules' commit<br>  with empty working tree). Redo the whole task: (1) create package.json —<br>  {"name":"mazeman","private":true,"type":"module","scripts":{"test":"node<br>  --test"}, no dependencies}; (2) implement src/rules.mjs with the exact contract: WIDTH=28,<br>  HEIGHT=31, isWalkable true only for '.'/'o'/' ', walkableNeighbo |
| 3 | 3 | verifier | prism-ml/Ternary-Bonsai-2-27B | **error** | no parseable verdict in the reply |  |

## Evidence the reviewers recorded

**hop 1 (verifier)** `git log --oneline -5 && git status --short`

```
Only 2 commits (39dc221
  Ignore node_modules, c0d83b7 Initial commit); working tree empty — worker produced no changes
```

**hop 1 (verifier)** `find . -type f -not -path './.git/*'`

```

```

**hop 1 (verifier)** `node --test
  test/rules.test.mjs; echo EXIT: $?`

```
Could not find 'test/rules.test.mjs'  EXIT:
  1
```

**hop 1 (verifier)** `node --test; echo EXIT: $?`

```
tests 0, suites 0, pass 0, fail 0,
  duration ~10ms  EXIT: 0 (nothing to test)
```

**hop 2 (verifier)** `git log --oneline -5 && git status --short && git rev-parse HEAD
  (C:/Code/Personal/mazeman)`

```
39dc221 Ignore node_modules; c0d83b7 Initial commit: goal and licence; tree
  clean; HEAD=39dc2210bc5b46d72f9c870615766295ce05d01f — no commit containing any code
```

**hop 2 (verifier)** `ls -la && find . -path ./.git -prune -o -type f -print (C:/Code/Personal/mazeman)`

```
Only .gitignore, .plexar/.gitignore, .plexar/tasks/T-46ea4eae26.json, LICENSE,
  README.md — no package.json, no src/, no test/
```

**hop 2 (verifier)** `node --test (C:/Code/Personal/mazeman)`

```
tests 0, suites 0, pass 0, fail 0, duration_ms 11.3752, EXITCODE=0 — no test
  files exist
```

**hop 2 (verifier)** `node --test test/rules.test.mjs (C:/Code/Personal/mazeman)`

```
EXITCODE=1; stderr: Could not find 'test/rules.test.mjs'
```

