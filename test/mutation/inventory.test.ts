// The mutation tests each phase's checkers must have (architecture §10). `npm test` runs every file under
// test/mutation, so a checker that stops failing on its injected fault fails it; this test adds what the four
// gN.checks-fail gates checked besides (D127, which folded them into `npm test`): that none of the named files has
// gone, since a deleted mutation test would otherwise pass by not running.
//
//   phase 1: an illegal import (architecture), a flipped corpus byte (corpus comparator), a bad dataset row
//            (dataset check) and a stale digest (provenance);
//   phase 2: the held-out classifier (a suppressed split must be `glued`), the seal (a held-out row in results.json,
//            `bench adopt` on a sealed dataset), the stale-exception check and the regression reporter;
//   phase 3: a tiling overlap (E_SELF_CHECK_TILING), a mnemonic that does not re-encode (E_SELF_CHECK_REENCODE), a
//            module whose items miss its span (E_MODULE_SIZE), a flipped byte in a FileEntry (E_SELF_CHECK_TEXT) and
//            the write plan's refusals (E_PATH_NOT_OWNED, E_STALE_EDIT);
//   phase 4: the project lock (E_PROJECT_LOCKED, W_STALE_LOCK), the journal (a failure after the k-th op, for every k)
//            and the patch planner (E_TOML_PATCH_REFUSED).
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  phase1: ['architecture', 'corpus', 'dataset', 'provenance'],
  phase2: ['classify', 'seal', 'stale-exception', 'regression'],
  phase3: ['tiling', 'reencode', 'module-size', 'text-layout', 'plan-writes'],
  phase4: ['lock', 'journal', 'patch-planner'],
};

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

for (const [phase, names] of Object.entries(REQUIRED)) {
  test(`the mutation tests of ${phase}'s checkers exist`, () => {
    const absent = names.map((name) => `${phase}/${name}.test.ts`).filter((file) => !isFile(path.join(DIR, file)));
    assert.deepEqual(absent, [], 'missing mutation tests');
  });
}
