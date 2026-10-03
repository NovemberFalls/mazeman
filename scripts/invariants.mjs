/**
 * Deterministic invariant checker for Mazeman.
 *
 * Generates mazes for seeds 1..1000, runs every rule in RULES, and prints
 * a concise pass/fail report to stdout.
 *
 * Usage:  node scripts/invariants.mjs
 * Exit code: 0 if every rule passes for all 1000 seeds, 1 otherwise.
 */
import { RULES, checkMaze } from '../src/rules.mjs';
import { generateMaze } from '../src/maze.mjs';

const TOTAL = 1000;

/* ------------------------------------------------------------------ */
/*  1. Generate mazes & accumulate pass counts                        */
/* ------------------------------------------------------------------ */

// rulePasses[id] → number of seeds passing that rule
const rulePasses = {};
for (const rule of RULES) {
  rulePasses[rule.id] = 0;
}

// seedPasses[seed] → true if seed passes ALL rules
const seedPasses = {};

for (let seed = 1; seed <= TOTAL; seed++) {
  try {
    const maze = generateMaze(seed);
    const result = checkMaze(maze);

    let allPass = true;
    for (const rule of RULES) {
      if (result[rule.id]) {
        rulePasses[rule.id]++;
      } else {
        allPass = false;
      }
    }
    seedPasses[seed] = allPass;
  } catch (err) {
    // A seed that throws is a failure for every rule.
    console.error(`Seed ${seed} threw: ${err.message}`);
    seedPasses[seed] = false;
  }
}

/* ------------------------------------------------------------------ */
/*  2. Print report                                                   */
/* ------------------------------------------------------------------ */

console.log('Invariant report — 1000 seeds');

let anyBelow = false;

for (const rule of RULES) {
  const pass = rulePasses[rule.id];
  console.log(`${rule.id}: ${pass}/${TOTAL}  ${rule.description}`);

  if (pass < TOTAL) {
    anyBelow = true;
    // Collect up to 10 failing seeds
    const fails = [];
    for (let seed = 1; seed <= TOTAL && fails.length < 10; seed++) {
      try {
        const maze = generateMaze(seed);
        const result = checkMaze(maze);
        if (!result[rule.id]) {
          fails.push(seed);
        }
      } catch {
        fails.push(seed);
      }
    }
    console.log(`  failing seeds: ${fails.join(', ')}`);
  }
}

/* ------------------------------------------------------------------ */
/*  3. Overall: how many seeds passed every rule?                     */
/* ------------------------------------------------------------------ */

let allPassCount = 0;
for (let seed = 1; seed <= TOTAL; seed++) {
  if (seedPasses[seed]) allPassCount++;
}

console.log(`ALL: ${allPassCount}/${TOTAL}`);

/* ------------------------------------------------------------------ */
/*  4. Exit code                                                      */
/* ------------------------------------------------------------------ */

process.exitCode = anyBelow ? 1 : 0;
