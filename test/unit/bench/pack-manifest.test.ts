// The manifest the tarball carries (bench/tools/pack-manifest.ts): no `source` condition, since src/ is not packed,
// and the repository's own package.json exactly restored afterwards.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { restoreSourceConditions, stripSourceConditions } from '../../../bench/tools/pack-manifest.ts';

const MANIFEST = readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf8');

interface Manifest {
  readonly files: readonly string[];
  readonly scripts: Readonly<Record<string, string>>;
  readonly exports: Readonly<Record<string, string | Readonly<Record<string, string>>>>;
}

test('the committed package.json names a source condition first in every export with a default', () => {
  const { exports } = JSON.parse(MANIFEST) as Manifest;
  const entries = Object.values(exports).filter((entry) => typeof entry !== 'string');
  assert.ok(entries.length >= 3);
  for (const entry of entries) assert.deepEqual(Object.keys(entry), ['source', 'default']);
});

test('strip leaves no export that points outside the packed files; restore gives back the same bytes', () => {
  const stripped = stripSourceConditions(MANIFEST);
  const manifest = JSON.parse(stripped) as Manifest;
  for (const entry of Object.values(manifest.exports)) {
    const targets = typeof entry === 'string' ? [entry] : Object.values(entry);
    if (typeof entry !== 'string') assert.deepEqual(Object.keys(entry), ['default']);
    for (const target of targets)
      assert.ok(target === './package.json' || manifest.files.some((dir) => target.startsWith(`./${dir}`)), target);
  }
  assert.deepEqual({ ...JSON.parse(MANIFEST), exports: manifest.exports }, manifest, 'nothing else changes');
  assert.equal(stripSourceConditions(stripped), stripped);
  assert.equal(restoreSourceConditions(stripped), MANIFEST);
  assert.equal(restoreSourceConditions(MANIFEST), MANIFEST);
});

test('the build cleans dist/ first, and packing builds, strips and restores', () => {
  const { scripts } = JSON.parse(MANIFEST) as Manifest;
  assert.match(scripts['build'] ?? '', /^npm run clean && tsc /);
  assert.match(scripts['clean'] ?? '', /rmSync\('dist'/);
  assert.equal(scripts['prepack'], 'npm run build && node bench/tools/pack-manifest.ts strip');
  assert.equal(scripts['postpack'], 'node bench/tools/pack-manifest.ts restore');
});
