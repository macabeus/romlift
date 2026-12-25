// renderScaffold (architecture §6.3, D74 d, roadmap 4.B): every manifest file rendered over ScaffoldVars, sorted,
// with scaffold ownership; the placeholder errors (bugs of the package, RomliftInvariantError); the five files
// romlift renders itself; and the committed templates' agreements with the definitions they must not drift from
// (the dialect's assembler arguments, the build compilers, the generated roots, the C-data ASSERT's message).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { BUILD_COMPILERS } from '../../../src/core/config/compilers.ts';
import type { FileEntry } from '../../../src/core/emit/tree.ts';
import { CONFIG_SHA1_VARIABLE, modulesMkText } from '../../../src/core/emit/writers/modules-mk.ts';
import {
  gitmodulesText,
  npmPackageName,
  packageJsonText,
  renderScaffold,
  sha1FileText,
} from '../../../src/core/scaffold/render.ts';
import type { ScaffoldFileEntry } from '../../../src/core/scaffold/render.ts';
import { ROMLIFT_RENDERED_TARGETS, decodeScaffoldManifest, scaffoldVars } from '../../../src/core/scaffold/vars.ts';
import type { ScaffoldManifest, ScaffoldTemplates, ScaffoldVars } from '../../../src/core/scaffold/vars.ts';
import { GENERATED_ROOTS, ROMLIFT_DIR } from '../../../src/core/write-plan/types.ts';
import { DIALECT, INCLUDE_ASM_HEADER } from '../../../src/foundation/asm/dialect.ts';
import { RomliftInvariantError } from '../../../src/foundation/diagnostics/diagnostic.ts';
import { INCLUDE_ASM_HEADER_PATH } from '../../../src/foundation/util/project-files.ts';

const TEMPLATES_URL = new URL('../../../templates/', import.meta.url);
const PIN = { url: 'https://github.com/pret/agbcc', commit: 'da598c1d918402c42c0c0d7128ba14567f3175e9' } as const;
const VARS: ScaffoldVars = scaffoldVars({
  name: 'klonoa-eod',
  sha1: 'a0a298d9dba1ba15d04a42fc2eb35893d1a9569b',
  romliftVersion: '0.4.0',
  agbcc: PIN,
  title: 'KLONOA',
});

function decoded(json: string): ScaffoldManifest {
  const manifest = decodeScaffoldManifest(json);
  if (!manifest.ok) throw new Error(manifest.message);
  return manifest.value;
}

/** The committed manifest and templates, read synchronously (the shell's reader has its own test). */
function committed(): ScaffoldTemplates {
  const manifest = decoded(readFileSync(new URL('MANIFEST.json', TEMPLATES_URL), 'utf8'));
  const texts = new Map<string, string>();
  for (const file of manifest.files)
    if (file.source !== null) texts.set(file.source, readFileSync(new URL(file.source, TEMPLATES_URL), 'utf8'));
  return { manifest, texts };
}

const RENDERED = ROMLIFT_RENDERED_TARGETS.map((target) => ({ target, source: null, executable: false }));

/** A manifest of the five rendered targets plus `extra`, with the template texts given. */
function templates(
  extra: readonly { readonly target: string; readonly source: string; readonly executable?: boolean }[],
  texts: Readonly<Record<string, string>>,
): ScaffoldTemplates {
  const files = [
    ...RENDERED,
    ...extra.map((e) => ({ target: e.target, source: e.source, executable: e.executable ?? false })),
  ];
  return { manifest: { schema: 1, files }, texts: new Map(Object.entries(texts)) };
}

function textOf(entries: readonly ScaffoldFileEntry[], path: string): string {
  const entry = entries.find((e) => e.path === path);
  if (entry === undefined) throw new Error(`no ${path} in the scaffold`);
  return entry.text;
}

const SCAFFOLD = renderScaffold(VARS, committed());

test('every manifest file is rendered once, sorted by path, as a scaffold entry a FileEntry list accepts', () => {
  const asTree: readonly FileEntry[] = SCAFFOLD;
  assert.equal(asTree.length, committed().manifest.files.length);
  const paths = SCAFFOLD.map((e) => e.path);
  assert.deepEqual(
    paths,
    [...paths].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  assert.equal(new Set(paths).size, paths.length);
  for (const e of SCAFFOLD) {
    assert.equal(e.ownership, 'scaffold');
    assert.equal(e.writer, 'scaffold');
    assert.doesNotMatch(e.text, /@@/, `${e.path} keeps a placeholder`);
    assert.ok(e.text.endsWith('\n'), `${e.path} ends with a line break`);
  }
  assert.ok(paths.includes('klonoa-eod.sha1'), 'the @@sha1File@@ target is filled');
  assert.deepEqual(
    SCAFFOLD.filter((e) => e.executable).map((e) => e.path),
    ['setup.sh'],
  );
});

test('the files romlift renders itself: <name>.sha1, package.json, .gitmodules and the two headers', () => {
  assert.equal(textOf(SCAFFOLD, 'klonoa-eod.sha1'), 'a0a298d9dba1ba15d04a42fc2eb35893d1a9569b  klonoa-eod.gba\n');
  assert.match(sha1FileText(VARS), /^[0-9a-f]{40} {2}klonoa-eod\.gba\n$/, 'sha1sum format, the ROM make builds');
  const pkg = JSON.parse(textOf(SCAFFOLD, 'package.json')) as {
    name: string;
    private: boolean;
    devDependencies: Record<string, string>;
  };
  assert.equal(pkg.name, 'klonoa-eod');
  assert.equal(pkg.private, true);
  assert.deepEqual(pkg.devDependencies, { romlift: '0.4.0' }, 'the exact version, no range');
  assert.equal(textOf(SCAFFOLD, 'package.json'), packageJsonText(VARS));
  const gitmodules = textOf(SCAFFOLD, '.gitmodules');
  assert.equal(gitmodules, gitmodulesText(VARS));
  assert.match(
    gitmodules,
    /^\[submodule "tools\/agbcc"\]\n\tpath = tools\/agbcc\n\turl = https:\/\/github\.com\/pret\/agbcc\n/m,
  );
  assert.equal(textOf(SCAFFOLD, DIALECT.macrosPath), DIALECT.macrosInc);
  assert.equal(textOf(SCAFFOLD, INCLUDE_ASM_HEADER_PATH), INCLUDE_ASM_HEADER);
});

test('npmPackageName turns any build name into a name npm accepts', () => {
  assert.equal(npmPackageName('klonoa-eod'), 'klonoa-eod');
  assert.equal(npmPackageName('BPEE'), 'bpee');
  assert.equal(npmPackageName('My Game: Deluxe!'), 'my-game-deluxe');
  assert.equal(npmPackageName('._rom'), 'rom');
  assert.equal(npmPackageName('!!!'), 'romlift-project');
  assert.equal(npmPackageName('a'.repeat(300)).length, 214);
});

test('a placeholder is replaced in one pass: a value that spells a placeholder stays as it is', () => {
  const vars = scaffoldVars({ ...VARS, title: '@@name@@', agbcc: PIN });
  const out = renderScaffold(
    vars,
    templates([{ target: 'T.md', source: 't.md' }], { 't.md': '@@title@@ / @@name@@\n' }),
  );
  assert.equal(textOf(out, 'T.md'), '@@name@@ / klonoa-eod\n');
});

test('an unknown placeholder, a lone @@ or a missing template text is a bug: RomliftInvariantError', () => {
  const render = (text: string): unknown =>
    renderScaffold(VARS, templates([{ target: 'T.md', source: 't.md' }], { 't.md': text }));
  assert.throws(
    () => render('@@nmae@@\n'),
    (e: unknown) =>
      e instanceof RomliftInvariantError && /templates\/t\.md: unknown placeholder @@nmae@@/.test(e.message),
  );
  assert.throws(() => render('@@@@\n'), RomliftInvariantError, 'an empty placeholder');
  assert.throws(
    () => render('mail@@example\n'),
    (e: unknown) => e instanceof RomliftInvariantError && /lone @@/.test(e.message),
  );
  assert.throws(
    () => renderScaffold(VARS, templates([{ target: 'T.md', source: 't.md' }], {})),
    (e: unknown) => e instanceof RomliftInvariantError && /no text for the template t\.md/.test(e.message),
  );
  const badTarget: ScaffoldTemplates = {
    manifest: { schema: 1, files: [...RENDERED, { target: '@@base@@.txt', source: 't.md', executable: false }] },
    texts: new Map([['t.md', 'x\n']]),
  };
  assert.throws(
    () => renderScaffold(VARS, badTarget),
    (e: unknown) => e instanceof RomliftInvariantError && /target @@base@@\.txt: unknown placeholder/.test(e.message),
  );
  const noRenderer: ScaffoldTemplates = {
    manifest: { schema: 1, files: [{ target: 'other.txt', source: null, executable: false }] },
    texts: new Map(),
  };
  assert.throws(
    () => renderScaffold(VARS, noRenderer),
    (e: unknown) => e instanceof RomliftInvariantError && /no renderer for other\.txt/.test(e.message),
  );
});

test("the Makefile assembles with the dialect's arguments, includes modules.mk and every mk/<id>.mk, and checks <name>.sha1", () => {
  const makefile = textOf(SCAFFOLD, 'Makefile');
  assert.match(makefile, new RegExp(`^ASFLAGS  := ${DIALECT.asArgs.join(' ')} -I \\.$`, 'm'));
  assert.match(makefile, /^include modules\.mk$/m);
  assert.match(makefile, /^include \$\(sort \$\(wildcard mk\/\*\.mk\)\)$/m);
  assert.match(makefile, /^NAME {5}:= klonoa-eod$/m);
  assert.match(makefile, /^ROM {6}:= klonoa-eod\.gba$/m);
  assert.match(makefile, /^SHA1FILE := klonoa-eod\.sha1$/m);
  assert.match(makefile, /^\t\$\(SHA1SUM\) -c \$\(SHA1FILE\)$/m);
  assert.match(makefile, /^\t\$\(LD\) -T ldscript\.txt -Map \$\(MAP\) -o \$@ \$\(OBJS\)$/m);
  assert.match(
    makefile,
    /^CPPFLAGS := -E -x c -nostdinc -undef -I include -I tools\/agbcc\/include$/m,
    "the host preprocessor of D74 f, the project's headers before agbcc's (D125)",
  );
  assert.match(makefile, /^build\/src\/%\.o: src\/%\.c$/m);
  for (const recipe of makefile.split('\n').filter((line) => line.startsWith('\t')))
    assert.doesNotMatch(recipe, /^\t {2}/, 'recipes start with a tab');
});

test('each build compiler has its fragment at mk/<id>.mk, defining the recipe its CC1 file name selects', () => {
  for (const compiler of Object.values(BUILD_COMPILERS)) {
    assert.equal(compiler.cc1, `tools/agbcc/bin/${compiler.id}`, 'the Makefile dispatches on $(notdir $(CC1))');
    const fragment = textOf(SCAFFOLD, `mk/${compiler.id}.mk`);
    assert.match(fragment, new RegExp(`^define C_RECIPE_${compiler.id}$`, 'm'));
    assert.match(fragment, /^\$\(HOSTCC\) \$\(CPPFLAGS\) .* -o \$\(@:\.o=\.i\) \$<$/m);
    assert.match(fragment, /^\$\(CC1\) \$\(CFLAGS\) -o \$\(@:\.o=\.s\) \$\(@:\.o=\.i\)$/m);
    assert.match(fragment, /^\$\(AS\) \$\(ASFLAGS\) --MD \$\(@:\.o=\.d\) -o \$@ \$\(@:\.o=\.s\)$/m);
  }
});

test(".gitignore ignores the ROMs, the build, romlift's state and every generated root (R4, the owner's answer to Q9)", () => {
  const lines = textOf(SCAFFOLD, '.gitignore')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'));
  for (const ignored of ['baserom.gba', 'klonoa-eod.gba', 'build/', `${ROMLIFT_DIR}/`, 'node_modules/', '*.o'])
    assert.ok(lines.includes(ignored), ignored);
  for (const root of GENERATED_ROOTS)
    assert.ok(lines.includes(`/${root}`), `${root} must be ignored, anchored at the project root`);
  assert.ok(
    !lines.some((line) => line.startsWith('/src') || line.startsWith('src') || line === 'romlift.toml'),
    "the user's files are never ignored",
  );
});

test("AGENTS.md cites the C-data ASSERT's message, and setup.sh runs its five duties in order", () => {
  assert.match(
    textOf(SCAFFOLD, 'AGENTS.md'),
    /src\/<module>\.c defines data; see AGENTS\.md \(only read-only data is placed, in a data range: data_start\)/,
  );
  const setup = textOf(SCAFFOLD, 'setup.sh');
  assert.ok(setup.startsWith('#!/bin/sh\n'));
  assert.match(setup, /^set -eu$/m);
  assert.match(
    setup,
    /^main\(\) \{\n {2}check_toolchain\n {2}copy_baserom\n {2}setup_agbcc\n {2}install_romlift\n {2}generate_tree\n/m,
  );
  assert.match(setup, /^AGBCC_COMMIT='da598c1d918402c42c0c0d7128ba14567f3175e9'$/m);
  assert.doesNotMatch(setup, /romlift\.toml[^\n]*>/, 'it never writes romlift.toml');
  assert.match(
    textOf(SCAFFOLD, '.github/workflows/build.yml'),
    /\$\{\{ secrets\.BASEROM_URL \}\}/,
    'GitHub expressions survive the @@ spelling',
  );
  // D125: a cache hit skips setup.sh's agbcc build, so the cache holds the headers the Makefile preprocesses with too,
  // under a key no cache of tools/agbcc/bin alone was saved with.
  assert.match(
    textOf(SCAFFOLD, '.github/workflows/build.yml'),
    /^ {10}path: \|\n {12}tools\/agbcc\/bin\n {12}tools\/agbcc\/include\n {10}key: agbcc-include-\$\{\{ runner\.os \}\}-da598c1d918402c42c0c0d7128ba14567f3175e9$/m,
    'the CI caches both directories agbcc installs',
  );
});

/** The function `name` of a shell script, from `name() {` to its `}` line. */
function shellFunction(script: string, name: string): string {
  const lines = script.split('\n');
  const start = lines.indexOf(`${name}() {`);
  const end = lines.indexOf('}', start);
  assert.ok(start >= 0 && end > start, name);
  return lines.slice(start, end + 1).join('\n');
}

const HAS_MAKE = spawnSync('make', ['--version'], { encoding: 'utf8' }).status === 0;

test(
  "make stops while romlift.toml is not the one modules.mk records; setup.sh's duty 5 then runs generate (fix round 6, correctness-b1-1)",
  { skip: HAS_MAKE ? false : 'no make on PATH' },
  () => {
    const makefile = textOf(SCAFFOLD, 'Makefile');
    // The variable's spelling is the writer's (architecture-b2-3): the templates must read the name modulesMkText writes.
    assert.match(
      makefile,
      new RegExp(`^ifneq \\(\\$\\(${CONFIG_SHA1_VARIABLE}\\),\\$\\(shell \\$\\(SHA1SUM\\) romlift\\.toml`, 'm'),
    );
    assert.ok(makefile.includes(`grep -v '^${CONFIG_SHA1_VARIABLE}' modules.mk`), 'OBJ_SUM leaves the stamp out');
    assert.ok(
      textOf(SCAFFOLD, 'setup.sh').includes(`sed -n 's/^${CONFIG_SHA1_VARIABLE} := //p' modules.mk`),
      "duty 5 reads the writer's `NAME := value` line",
    );
    const dir = mkdtempSync(join(tmpdir(), 'romlift-makefile-'));
    try {
      const toml = 'schema = 1\n';
      const sha1 = createHash('sha1').update(toml).digest('hex');
      for (const [file, text] of [
        ['Makefile', makefile],
        ['romlift.toml', toml],
        ['ldscript.txt', ''],
        ['symbols.ld', ''],
      ] as const)
        writeFileSync(join(dir, file), text);
      // The tree .incbins the ROM, so make stops with a message while it is missing (final-review end-to-end-user-6).
      writeFileSync(join(dir, 'modules.mk'), modulesMkText({ modules: [], chunks: [] }, sha1));
      const noRom = spawnSync('make', ['-n', 'rom'], { cwd: dir, encoding: 'utf8' });
      assert.notEqual(noRom.status, 0);
      assert.match(noRom.stderr, /baserom\.gba is missing: put your own copy of the ROM there/);
      writeFileSync(join(dir, 'baserom.gba'), '');
      // modules.mk as the writer spells it, with no unit, with and without the stamp.
      const modulesMk = (recorded: string | undefined): void =>
        writeFileSync(join(dir, 'modules.mk'), modulesMkText({ modules: [], chunks: [] }, recorded));
      const make = (goal: string): { readonly status: number | null; readonly stderr: string } =>
        spawnSync('make', ['-n', goal], { cwd: dir, encoding: 'utf8' });
      for (const recorded of ['0'.repeat(40), undefined]) {
        modulesMk(recorded);
        const stale = make('rom');
        assert.notEqual(stale.status, 0, String(recorded));
        assert.match(
          stale.stderr,
          /romlift\.toml changed since romlift generate last ran \(a pull, a checkout or an edit\): run npx romlift generate \(or \.\/setup\.sh\), then make/,
        );
        assert.equal(make('clean').status, 0, 'make clean needs no current tree');
      }
      modulesMk(sha1);
      assert.equal(make('rom').status, 0, make('rom').stderr);
      // setup.sh's duty 5: nothing while modules.mk records the TOML's SHA-1; generate when it does not, or when asm/ is absent.
      const setup = textOf(SCAFFOLD, 'setup.sh');
      const script = [
        'set -eu',
        shellFunction(setup, 'have'),
        shellFunction(setup, 'say'),
        shellFunction(setup, 'sha1_of'),
        shellFunction(setup, 'generate_tree'),
        'generate_tree',
      ].join('\n');
      writeFileSync(join(dir, 'fake-romlift'), '#!/bin/sh\necho "$@" >> generated.log\n', { mode: 0o755 });
      const duty5 = (): string => {
        rmSync(join(dir, 'generated.log'), { force: true });
        const ran = spawnSync('sh', ['-c', script], {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, ROMLIFT_CLI: join(dir, 'fake-romlift') },
        });
        assert.equal(ran.status, 0, ran.stderr);
        try {
          return readFileSync(join(dir, 'generated.log'), 'utf8');
        } catch {
          return '';
        }
      };
      assert.equal(duty5(), 'generate\n', 'asm/ absent');
      spawnSync('mkdir', ['asm'], { cwd: dir });
      assert.equal(duty5(), '', 'asm/ present and modules.mk current');
      modulesMk('0'.repeat(40));
      assert.equal(duty5(), 'generate\n', 'romlift.toml changed since');
      modulesMk(undefined);
      assert.equal(duty5(), 'generate\n', 'a modules.mk that records no SHA-1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

// ---------------------------------------------------------------------------------------------------
// What a project keeps for good: init writes these files once, so their text must stay true after the release.

const TEMPLATE_INTERNAL: readonly (readonly [RegExp, string])[] = [
  [/\bD\d{1,3}\b/, 'an internal decision number'],
  [
    /\bphase-\d|\broadmap\b|\bfinal-review\b|architecture §|\bfix round\b|\bplan\.md\b/,
    'a document romlift does not ship',
  ],
  [
    /not on the npm registry|on the npm registry yet|until (it|romlift) is published|\bunpublished\b|pre-release/,
    'wording from before the release',
  ],
  [/dist\/cli\/main\.js/, 'the path that is no longer the bin'],
  [/ROMLIFT_BENCH_ROOT|ROMLIFT_POC\b/, "a maintainer's environment variable"],
];

test('no scaffold file cites a decision number, an unshipped document or the time before the release', () => {
  const found: string[] = [];
  for (const entry of SCAFFOLD) {
    // The register header's names (REG_OFFSET_DMA0SAD, …) are not prose.
    if (entry.path.startsWith('include/')) continue;
    entry.text.split('\n').forEach((line, index) => {
      for (const [pattern, what] of TEMPLATE_INTERNAL)
        if (pattern.test(line)) found.push(`${entry.path}:${index + 1}: ${what}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(found, []);
});

test("the Node.js version the scaffold asks for is package.json's engines floor", () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
    engines: { node: string };
  };
  const floor = /^>=(\d+\.\d+)$/.exec(pkg.engines.node)?.[1];
  assert.ok(floor !== undefined, pkg.engines.node);
  assert.match(textOf(SCAFFOLD, 'setup.sh'), new RegExp(`^NODE_MIN='${floor.replace('.', '\\.')}'$`, 'm'));
  for (const file of ['README.md', 'AGENTS.md'])
    assert.ok(textOf(SCAFFOLD, file).includes(`Node.js ${floor} or later`), file);
});

test('the CI workflow pins every action to a commit, limits its token and skips the build without the ROM', () => {
  const workflow = textOf(SCAFFOLD, '.github/workflows/build.yml');
  const uses = workflow.split('\n').filter((line) => /^\s*(- )?uses:/.test(line));
  assert.equal(uses.length, 3);
  for (const line of uses)
    assert.match(line, /uses: actions\/[a-z-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, 'a full commit SHA and its version');
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m, 'a read-only token for every job');
  assert.doesNotMatch(workflow, /^ +permissions:/m, 'no job widens it');
  assert.match(workflow, /^ {10}persist-credentials: false$/m);
  // The build job runs only with the secret: without it the job is skipped (not passed) and the run says why.
  assert.match(workflow, /^ {4}needs: rom\n {4}if: needs\.rom\.outputs\.available == 'true'$/m);
  assert.match(workflow, /HAS_BASEROM_URL: \$\{\{ secrets\.BASEROM_URL != '' \}\}/);
  assert.match(workflow, /Not built/);
  assert.doesNotMatch(workflow, /upload-artifact/, 'nothing built from the ROM leaves the runner');
  assert.doesNotMatch(workflow, /^\s+if: steps\./m, 'no step-level skip that would leave a green build job');
});

const HAS_GIT = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;

/** A directory of programs that do nothing, named as setup.sh's toolchain check looks for them under PREFIX=fake-. */
function fakeTools(dir: string): string {
  const bin = join(dir, 'fake-bin');
  mkdirSync(bin);
  for (const tool of ['fake-as', 'fake-ld', 'fake-objcopy', 'fakecc', 'gcc', 'fake-romlift'])
    writeFileSync(join(bin, tool), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return bin;
}

function runSetup(cwd: string, bin: string): { readonly status: number | null; readonly out: string } {
  const ran = spawnSync('sh', ['./setup.sh'], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env['PATH'] ?? ''}`,
      PREFIX: 'fake-',
      HOSTCC: 'fakecc',
      ROMLIFT_CLI: 'fake-romlift',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
    },
  });
  return { status: ran.status, out: `${ran.stdout}${ran.stderr}` };
}

function git(cwd: string, args: readonly string[]): string {
  const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  assert.equal(ran.status, 0, `git ${args.join(' ')}: ${ran.stderr}`);
  return ran.stdout;
}

/** A project directory holding the rendered setup.sh, its SHA-1 file and, when `rom` is given, the ROM. */
function setupProject(dir: string, rom: string | undefined): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'setup.sh'), textOf(SCAFFOLD, 'setup.sh'), { mode: 0o755 });
  const sha1 = createHash('sha1')
    .update(rom ?? 'the rom')
    .digest('hex');
  writeFileSync(join(dir, 'klonoa-eod.sha1'), `${sha1}  klonoa-eod.gba\n`);
  writeFileSync(join(dir, 'romlift.toml'), 'schema = 1\n');
  if (rom !== undefined) writeFileSync(join(dir, 'baserom.gba'), rom);
}

/** A built agbcc checkout at `dir`/tools/agbcc: a Git repository with one commit and the two compilers in bin/. */
function builtAgbcc(dir: string): void {
  const agbcc = join(dir, 'tools', 'agbcc');
  mkdirSync(join(agbcc, 'bin'), { recursive: true });
  writeFileSync(join(agbcc, 'build.sh'), '#!/bin/sh\n');
  git(agbcc, ['init', '-q']);
  git(agbcc, ['add', 'build.sh']);
  git(agbcc, ['commit', '-q', '-m', 'agbcc']);
  for (const cc of ['agbcc', 'old_agbcc']) writeFileSync(join(agbcc, 'bin', cc), '#!/bin/sh\n', { mode: 0o755 });
}

test(
  'setup.sh names a missing or wrong ROM before it fetches or builds agbcc, and every missing tool at once',
  { skip: HAS_MAKE && HAS_GIT ? false : 'no make or git on PATH' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'romlift-setup-rom-'));
    try {
      const bin = fakeTools(dir);
      const project = join(dir, 'project');
      setupProject(project, undefined);
      const absent = runSetup(project, bin);
      assert.equal(absent.status, 1);
      assert.match(absent.out, /setup\.sh: error: baserom\.gba is missing: put your own copy of the ROM there/);
      assert.ok(!existsSync(join(project, 'tools')), 'agbcc is not fetched for a project that has no ROM yet');
      writeFileSync(join(project, 'baserom.gba'), 'another rom');
      const wrong = runSetup(project, bin);
      assert.equal(wrong.status, 1);
      assert.match(wrong.out, /baserom\.gba has SHA-1 [0-9a-f]{40}, but klonoa-eod\.sha1 expects [0-9a-f]{40}/);
      assert.ok(!existsSync(join(project, 'tools')));
      // The toolchain check comes first and names everything missing: the prefixed binutils (PREFIX, as the Makefile
      // reads it), the host compiler, and gcc, which agbcc's own build runs, while agbcc is not built.
      rmSync(join(bin, 'fake-ld'));
      rmSync(join(bin, 'fakecc'));
      const missing = runSetup(project, bin);
      assert.equal(missing.status, 1);
      assert.match(missing.out, /setup\.sh: error: missing: fake-ld fakecc\. Install GNU binutils for ARM/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  'setup.sh registers tools/agbcc as a submodule at the top of a repository, and leaves an enclosing repository alone',
  { skip: HAS_MAKE && HAS_GIT ? false : 'no make or git on PATH' },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'romlift-setup-git-'));
    try {
      const bin = fakeTools(dir);
      // A project of its own repository: the checkout setup.sh finds is registered.
      const own = join(dir, 'own');
      setupProject(own, 'the rom');
      git(own, ['init', '-q']);
      builtAgbcc(own);
      const top = runSetup(own, bin);
      assert.equal(top.status, 0, top.out);
      assert.match(top.out, /registering tools\/agbcc as a submodule/);
      assert.match(git(own, ['ls-files', '--stage', '--', 'tools/agbcc']), /^160000 /);
      // A project inside another repository (a monorepo, a home directory under Git): nothing of that repository changes.
      const outer = join(dir, 'outer');
      const inner = join(outer, 'games', 'g1');
      setupProject(inner, 'the rom');
      git(outer, ['init', '-q']);
      builtAgbcc(inner);
      const before = git(outer, ['status', '--porcelain']);
      const nested = runSetup(inner, bin);
      assert.equal(nested.status, 0, nested.out);
      assert.match(nested.out, /is inside the Git repository .*: not registering tools\/agbcc as a submodule there/);
      assert.equal(git(outer, ['status', '--porcelain']), before, "the enclosing repository's index is untouched");
      assert.ok(!existsSync(join(outer, '.gitmodules')));
      assert.equal(git(outer, ['ls-files', '--stage']), '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
