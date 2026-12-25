// What a user reads must stand on its own: no internal decision number (`D40`), no reference to a document that is
// not in the npm package (docs/, the phase records, the roadmap, a review finding), and nothing that says romlift is
// not published. The scan reads every string of src/ outside comments. Exempt: the `meaning` of a code table
// (codes.ts), which no command prints, and the signature builder, a maintainer's tool that only runs in a checkout.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../../src/', import.meta.url));
const EXEMPT = (file: string): boolean =>
  file.endsWith('/codes.ts') || file === 'shell/signatures/build-from-references.ts';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return entry.name.endsWith('.ts') ? [relative(SRC, path).split(sep).join('/')] : [];
    });
}

/** The lines of `text` that are code: outside `/* … *\/` blocks, not `//` lines, a trailing `// …` cut. */
function codeLines(text: string): readonly (readonly [number, string])[] {
  const out: [number, string][] = [];
  let block = false;
  text.split('\n').forEach((line, index) => {
    const trimmed = line.trim();
    if (block) {
      if (trimmed.includes('*/')) block = false;
      return;
    }
    if (trimmed.startsWith('/*')) {
      block = !trimmed.includes('*/');
      return;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
    out.push([index + 1, line.replace(/\s\/\/ .*$/, '')]);
  });
  return out;
}

const INTERNAL: readonly (readonly [RegExp, string])[] = [
  [/\bD\d{1,3}\b(?! bytes)/, 'an internal decision number'],
  [
    /\bdocs\/|\bphase-\d|\broadmap\b|\bfinal-review\b|architecture §|\bfix round\b/,
    'a document the package does not ship',
  ],
  [
    /not on the npm registry|until (it|romlift) is published|\bunpublished\b|pre-release/,
    'wording from before the release',
  ],
  [/ROMLIFT_BENCH_ROOT|ROMLIFT_POC\b/, "a maintainer's environment variable"],
];

test('no string of src/ cites a decision number, an unshipped document or the time before the release', () => {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    if (EXEMPT(file)) continue;
    for (const [line, code] of codeLines(readFileSync(join(SRC, file), 'utf8'))) {
      for (const [pattern, what] of INTERNAL) {
        if (pattern.test(code)) found.push(`src/${file}:${line}: ${what}: ${code.trim().slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test('the scan sees a string and skips a comment', () => {
  const lines = codeLines(
    ["const a = 'kept (D40)'; // dropped (D41)", '// dropped (D42)', '/** dropped', ' * (D43)', ' */', 'b();'].join(
      '\n',
    ),
  );
  assert.deepEqual(lines, [
    [1, "const a = 'kept (D40)';"],
    [6, 'b();'],
  ]);
  assert.ok(INTERNAL.some(([pattern]) => pattern.test(lines[0]?.[1] ?? '')));
});
