# How Mazeman was built

Mazeman was built by agents under [Plexar Framework](https://github.com/NovemberFalls/plexar-framework). This folder is the record of how, taken from the framework's own logs. It includes the tries that failed.

A 3D browser Pac-Man where every level is a maze generated from a seed, and every maze must obey Pac-Man's rules.

1. **A goal went in** ([goal.md](goal.md)).
2. **A planner split it** into 8 steps, each with a lane (how hard or risky it is), what it waits for, and a check: a command that must fail before the step and pass after it.
3. **A named person approved the plan once** (Leonard D Boord III).
4. **A local model built each step** on its own branch: Qwen3.6-35B-A3B (the 35B). After each one, the repository's tests (the gate) and the step's check ran.
5. **A review chain judged every step:** a second local model (Ternary-Bonsai-2-27B, the 27B) reviewed first, then Claude Opus approved it or sent it back. A review that gave no verdict in time is recorded as `error` and went straight to Opus.
6. **When a try failed**, the 27B acted as adviser and told the builder what to fix; the 35B tried once more. When that failed too, the step went to the last tier: Claude, the session that planned the work.
7. **A final review** checked the whole plan against the goal: **approve**. On the merged plan branch I re-ran everything: node --test passes 125/125, the invariant script reports 1000/1000 for every rule, and both headless-browser smoke scripts pass (21/21 and 37/37). The showcase has six distinct seeded 3D screenshots plus a chase shot and the invariant report, and the two images I viewed show lit edged walls, pellets, ghosts and the HUD with the correct seed. Remaining issues are cosmetic: a broken unused qa/evidence driver.py is committed and the mazes have large solid wall blocks.

**Result by step:** 1 of 8 passed on the first try, 3 on a later try, and 4 finished by Claude (the last tier). A try can include several rounds with the reviewers.

| Step | What | Lane | Waits for | Check before → after | Built by | Reviews |
|---|---|---|---|---|---|---|
| t1 | Maze format and rule checkers | critical | — | fail → pass | finished by Claude (last tier) | verifier fail, verifier fail, verifier error, verifier error, verifier error, verifier error |
| t2 | Seeded maze generator passes 1000 seeds | critical | t1 | fail → pass | finished by Claude (last tier) | verifier error, verifier error, verifier error, verifier error, verifier error, verifier error, verifier fail, verifier error, verifier error |
| t3 | Invariant report script | workhorse | t2 | fail → pass | 35B, try 2 | verifier error, verifier error, verifier error, verifier error, approver approve |
| t4 | Headless engine: movement, pellets, levels | critical | t2 | fail → pass | finished by Claude (last tier) | verifier fail, verifier fail, verifier fail, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject |
| t5 | Four ghosts, frightened mode, lives | critical | t4 | fail → pass | 35B, try 2, 3 rounds with the reviewers | verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver approve |
| t6 | Maze renders in 3D in the browser | critical | t5 | fail → pass | finished by Claude (last tier) | verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver approve |
| t7 | Playable: Pac-Man, ghosts, camera, controls | critical | t6 | fail → pass | 35B, try 2 with the adviser's instructions, 2 rounds with the reviewers | verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver reject, verifier error, approver approve |
| t8 | Showcase: 6 seed screenshots and report | workhorse | t7, t3 | fail → pass | 35B, first try, 3 rounds with the reviewers | verifier error, approver reject, verifier error, approver reject, verifier error, approver approve |

[tasks.md](tasks.md) has each step's check and every reviewer verdict. [log.jsonl](log.jsonl) is the raw record. The review files for every step are in [`../qa/`](../qa/).

## After the build

The owner play-tested the finished game and asked for three fixes:

- **Camera and controls felt inverted.** The follow camera swung behind Pac-Man's heading. Fixed by hand (Claude): the camera now stays on one side.
- **Controls felt unresponsive.** Fixed by hand (Claude): late turns count, each key press is sent once, the camera follows more tightly.
- **Pac-Man's mouth and eyes were misplaced.** Sent back to the framework as one more step. The 35B built it in three rounds; Claude Opus rejected the first two after taking its own close-up screenshots (jaws never added to the scene; then the mouth opening at the bottom and the eyes buried in the body), and approved the third.
