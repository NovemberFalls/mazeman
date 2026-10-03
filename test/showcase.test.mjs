/**
 * Showcase integration tests (no browser — asserts file existence,
 * PNG signatures, IHDR dimensions, file sizes, hash distinctness,
 * and invariant/README content).
 *
 * Usage:  node --test test/showcase.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'showcase');
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/* ──────────────────────────────────────────────
 * Helpers
 * ────────────────────────────────────────────── */

async function readBuf(name) {
  const path = join(OUT, name);
  assert.ok(existsSync(path), `${name} must exist in showcase/`);
  return readFile(path);
}

/** Parse width/height from IHDR chunk of a PNG Buffer. */
function ihdrDims(buf) {
  // IHDR chunk starts at byte 12; width at 16, height at 20
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  return { w, h };
}

async function sha256(name) {
  const buf = await readBuf(`${name}.png`);
  return createHash('sha256').update(buf).digest('hex');
}

/* ──────────────────────────────────────────────
 * Expected rule ids from src/rules.mjs RULES
 * ────────────────────────────────────────────── */
const RULE_IDS = [
  'size',
  'symmetric',
  'connected',
  'noDeadEnds',
  'oneTunnel',
  'ghostHouse',
  'powerPellets',
  'pelletCount',
  'noOpenBlocks',
];

/* ──────────────────────────────────────────────
 * Tests
 * ────────────────────────────────────────────── */

const SEED_NAMES = ['seed-1', 'seed-7', 'seed-42', 'seed-256', 'seed-777', 'seed-1000'];

for (const name of [...SEED_NAMES, 'chase-7']) {
  test(`${name}.png exists, valid PNG, 1280×720, > 30 KB`, async () => {
    const buf = await readBuf(`${name}.png`);

    /* PNG signature */
    assert.ok(buf.subarray(0, 8).equals(PNG_SIG),
      `${name}.png must start with PNG signature`);

    /* IHDR dimensions */
    const { w, h } = ihdrDims(buf);
    assert.strictEqual(w, 1280, `${name}.png IHDR width must be 1280`);
    assert.strictEqual(h, 720, `${name}.png IHDR height must be 720`);

    /* Size > 30 KB */
    assert.ok(buf.length > 30720,
      `${name}.png must be larger than 30 KB (got ${buf.length})`);
  });
}

test('six seed images have six distinct SHA-256 hashes', async () => {
  const hashes = await Promise.all(SEED_NAMES.map(sha256));
  const unique = new Set(hashes);
  assert.strictEqual(unique.size, 6,
    `Expected 6 distinct hashes, got ${unique.size}: ${[...unique].join(', ')}`);
});

test('invariants.txt has all 9 rule ids at 1000/1000 and ALL: 1000/1000', async () => {
  const text = await readFile(join(OUT, 'invariants.txt'), 'utf-8');
  for (const id of RULE_IDS) {
    assert.ok(
      text.includes(`${id}: 1000/1000`),
      `invariants.txt must contain "${id}: 1000/1000"`
    );
  }
  assert.ok(
    text.includes('ALL: 1000/1000'),
    'invariants.txt must contain "ALL: 1000/1000"'
  );
});

test('README.md references all six seed images and contains 1000/1000', async () => {
  const text = await readFile(join(OUT, 'README.md'), 'utf-8');
  for (const name of SEED_NAMES) {
    assert.ok(
      text.includes(`${name}.png`),
      `README.md must reference ${name}.png`
    );
  }
  assert.ok(text.includes('1000/1000'),
    'README.md must contain the text "1000/1000"');
});
