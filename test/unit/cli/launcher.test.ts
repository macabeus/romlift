// The built `romlift` bin (correctness-r0-2, D68 b, D69, D72). package.json's `bin` is dist/cli/bin.js, the build of
// src/cli/bin.ts: a plain `env node` first line, a refusal of a Node older than `engines.node`, and the command line
// run by main.js in a child Node under the 1,024 MiB heap cap (src/shell/launcher.ts). The build of `npm run build`
// (`tsc -p tsconfig.build.json`) is run into a temporary outDir, never the repository's dist/. The built bin and
// launcher must keep to syntax an old Node parses, or the refusal never reaches it; a built main.js executed
// directly still carries the cap in its first line.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_HEAP_CAP_MIB,
  HEAP_CAP_ENV,
  NODE_FLOOR,
  childArguments,
  heapCapOf,
  heapHint,
  mainPathOf,
  unsupportedNodeMessage,
} from '../../../src/shell/launcher.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MAIN_FIRST_LINE = `#!/usr/bin/env -S node --max-old-space-size=${DEFAULT_HEAP_CAP_MIB}`;

/** The code lines of a built file: without its comment lines, where the old-syntax rule does not apply. */
function codeOf(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
    .join('\n');
}

test('the Node floor is package.json engines.node, and a Node below it is refused by name', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    readonly engines?: Readonly<Record<string, string>>;
  };
  assert.equal(pkg.engines?.['node'], `>=${NODE_FLOOR[0]}.${NODE_FLOOR[1]}`);
  assert.equal(unsupportedNodeMessage('24.7.0'), undefined);
  assert.equal(unsupportedNodeMessage('24.15.0'), undefined);
  assert.equal(unsupportedNodeMessage('26.0.0'), undefined);
  assert.equal(unsupportedNodeMessage(process.versions.node), undefined, 'the tests run on a supported Node');
  for (const old of ['24.6.9', '24.1.0', '22.18.0', '20.12.1', '8.0.0', 'not a version']) {
    const message = unsupportedNodeMessage(old);
    assert.match(message ?? '', /^romlift: Node\.js 24\.7 or later is required, and this is Node\.js /);
    assert.ok(message?.includes(old) && message.endsWith('\n'), message);
  }
});

test('the heap cap is 1,024 MiB unless ROMLIFT_MAX_OLD_SPACE_MIB names a whole number of MiB', () => {
  assert.equal(HEAP_CAP_ENV, 'ROMLIFT_MAX_OLD_SPACE_MIB');
  assert.deepEqual(heapCapOf(undefined), { ok: true, mib: 1024 });
  assert.deepEqual(heapCapOf(''), { ok: true, mib: 1024 });
  assert.deepEqual(heapCapOf('4096'), { ok: true, mib: 4096 });
  for (const bad of ['0', '32', '-1', '1.5', '2g', '0x400', ' 2048']) {
    const cap = heapCapOf(bad);
    assert.equal(cap.ok, false, bad);
    if (!cap.ok) assert.match(cap.message, /^romlift: ROMLIFT_MAX_OLD_SPACE_MIB is the heap limit in MiB/);
  }
});

test('an aborted command gets the way to raise the heap limit', () => {
  assert.equal(
    heapHint(1024),
    'romlift: the command was aborted. If Node.js reported "heap out of memory" above, raise the heap limit (now 1024 MiB): ROMLIFT_MAX_OLD_SPACE_MIB=2048 romlift ...\n',
  );
});

test('the child runs main beside the launcher, under the cap, with the options Node was started with', () => {
  assert.equal(mainPathOf('/pkg/dist/cli/bin.js'), '/pkg/dist/cli/main.js');
  assert.equal(mainPathOf('/repo/src/cli/bin.ts'), '/repo/src/cli/main.ts');
  assert.equal(mainPathOf('/a/bin.js/cli/bin.js'), '/a/bin.js/cli/main.js');
  assert.deepEqual(childArguments(1024, ['--conditions=source'], '/repo/src/cli/main.ts', ['init', 'a b.gba']), [
    '--max-old-space-size=1024',
    '--conditions=source',
    '/repo/src/cli/main.ts',
    'init',
    'a b.gba',
  ]);
});

test('from source, the bin runs the command line and exits as it did; a bad heap cap is a usage error', () => {
  const run = (args: readonly string[], env: Readonly<Record<string, string>> = {}) =>
    spawnSync(process.execPath, ['--conditions=source', join(ROOT, 'src/cli/bin.ts'), ...args], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, ...env },
    });
  const version = run(['--version']);
  assert.equal(version.status, 0, version.stderr);
  assert.match(version.stdout, /^romlift \d+\.\d+\.\d+/);
  const unknown = run(['no-such-command']);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^romlift: unknown command 'no-such-command'/);
  const cap = run(['--version'], { ROMLIFT_MAX_OLD_SPACE_MIB: 'lots' });
  assert.equal(cap.status, 2);
  assert.equal(cap.stdout, '');
  assert.match(cap.stderr, /ROMLIFT_MAX_OLD_SPACE_MIB is the heap limit in MiB/);
});

test(
  'the built bin: an `env node` first line, old-Node syntax only, and main.js still carrying the heap cap',
  { timeout: 300_000 },
  () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      readonly bin?: Readonly<Record<string, string>>;
    };
    assert.equal(pkg.bin?.['romlift'], './dist/cli/bin.js', 'the bin is the build of src/cli/bin.ts');
    const outDir = mkdtempSync(join(tmpdir(), 'romlift-launcher-'));
    try {
      const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
      const build = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.build.json', '--outDir', outDir], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 280_000,
      });
      assert.equal(build.status, 0, `${build.stdout}${build.stderr}`);
      const bin = readFileSync(join(outDir, 'cli', 'bin.js'), 'utf8');
      const launcher = readFileSync(join(outDir, 'shell', 'launcher.js'), 'utf8');
      assert.equal(bin.split('\n')[0], '#!/usr/bin/env node');
      // What a Node from before ES2020 cannot parse, and what would run before the version check could.
      const tooNew = /\?\?|\?\.[A-Za-z_[(]|\bawait\b|\bimport\s*\(|\bstatic\s*\{|[A-Za-z_)\]]\s*#[A-Za-z_]|\d_\d/;
      for (const [name, text] of [
        ['cli/bin.js', bin],
        ['shell/launcher.js', launcher],
      ] as const) {
        assert.equal(tooNew.exec(codeOf(text)), null, `${name} uses syntax an old Node cannot parse`);
        const imports = [...text.matchAll(/^import .* from ['"]([^'"]+)['"];$/gm)].map((m) => m[1] ?? '');
        const allowed =
          name === 'cli/bin.js' ? ['../shell/launcher.js'] : ['node:child_process', 'node:fs', 'node:url'];
        assert.deepEqual(imports, allowed, `${name} loads only the launcher and Node's own modules`);
      }
      assert.equal(readFileSync(join(outDir, 'cli', 'main.js'), 'utf8').split('\n')[0], MAIN_FIRST_LINE);
      assert.equal(
        readFileSync(join(ROOT, 'src', 'cli', 'main.ts'), 'utf8').split('\n')[0],
        MAIN_FIRST_LINE,
        'the source carries the same line',
      );
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  },
);
