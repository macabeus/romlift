// package.json as the tarball carries it (`npm pack` and `npm publish`, through the prepack and postpack scripts).
// The repository's own exports name a `source` condition first (`./src/<entry>.ts`), which is how the tests and the
// bench import romlift without building. The tarball holds no src/, so a consumer who enables a `source` condition
// of their own could not import the package: `strip` removes those lines before the pack and `restore` puts them back
// after it. Both edit the text line by line, change nothing else and are idempotent, so a pack that stops half-way
// is repaired by `node bench/tools/pack-manifest.ts restore` (or `git checkout package.json`).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE_LINE = /^(\s*)"source": "\.\/src\/([^"]+)\.ts",\n/gm;
const DEFAULT_LINE = /^(\s*)"default": "\.\/dist\/([^"]+)\.js"\n/gm;

/** The manifest text without the `source` conditions of its exports. */
export function stripSourceConditions(manifest: string): string {
  return manifest.replace(SOURCE_LINE, '');
}

/** The manifest text with a `source` condition before every `default` one of its exports. */
export function restoreSourceConditions(manifest: string): string {
  return stripSourceConditions(manifest).replace(
    DEFAULT_LINE,
    (line: string, indent: string, entry: string) => `${indent}"source": "./src/${entry}.ts",\n${line}`,
  );
}

if (import.meta.main) {
  const file = fileURLToPath(new URL('../../package.json', import.meta.url));
  const mode = process.argv[2];
  if (mode !== 'strip' && mode !== 'restore') {
    process.stderr.write('usage: node bench/tools/pack-manifest.ts strip|restore\n');
    process.exitCode = 2;
  } else {
    const before = readFileSync(file, 'utf8');
    const after = mode === 'strip' ? stripSourceConditions(before) : restoreSourceConditions(before);
    if (after !== before) writeFileSync(file, after);
  }
}
