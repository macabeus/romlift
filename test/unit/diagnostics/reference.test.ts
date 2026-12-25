// docs/diagnostics.md, the user's reference of the diagnostic codes, lists exactly the codes the codes.ts files
// define (the core union, the shell's and the command line's), each once and with its severity. A code that lands
// without a row, or a row whose code is gone, fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CliCodes } from '../../../src/cli/codes.ts';
import { ALL_CODES } from '../../../src/core/diagnostic-codes.ts';
import type { CodeSpec } from '../../../src/foundation/diagnostics/diagnostic.ts';
import { ShellCodes } from '../../../src/shell/codes.ts';

const DOC = fileURLToPath(new URL('../../../docs/diagnostics.md', import.meta.url));
const DEFINED: Readonly<Record<string, CodeSpec>> = { ...ALL_CODES, ...ShellCodes, ...CliCodes };

/** The rows of the reference: `| \`CODE\` | severity | meaning | what to do |`. */
function rows(): readonly { readonly code: string; readonly severity: string; readonly cells: readonly string[] }[] {
  return readFileSync(DOC, 'utf8')
    .split('\n')
    .flatMap((line) => {
      const match = /^\| `([EWI]_[A-Z0-9_]+)` \| ([a-z]+) \| (.+) \|$/.exec(line);
      if (match === null) return [];
      return [{ code: match[1] ?? '', severity: match[2] ?? '', cells: (match[3] ?? '').split(' | ') }];
    });
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

test('docs/diagnostics.md lists exactly the defined codes, each once', () => {
  const listed = rows().map((row) => row.code);
  assert.equal(listed.length, new Set(listed).size, 'no code is listed twice');
  assert.deepEqual([...listed].sort(byCodeUnit), Object.keys(DEFINED).sort(byCodeUnit));
});

test('each row gives the severity its code table fixes, a meaning and what to do', () => {
  const wrong: string[] = [];
  for (const row of rows()) {
    const spec = DEFINED[row.code];
    if (spec === undefined) continue;
    if (row.severity !== spec.severity)
      wrong.push(`${row.code}: ${row.severity}, the code table says ${spec.severity}`);
    if (row.cells.length !== 2 || row.cells.some((cell) => cell.trim() === '')) {
      wrong.push(`${row.code}: a row is the meaning and what to do`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('every line that begins with a code is a row the test reads', () => {
  const lines = readFileSync(DOC, 'utf8')
    .split('\n')
    .filter((line) => /^\| `[EWI]_/.test(line));
  assert.equal(lines.length, rows().length);
});
