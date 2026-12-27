// g4.multi-compiler (architecture §6.3 `modules-mk`, §6.5, §8.1, §13, D47): the multi-compiler fixture builds
// with two compilers chosen per module from modules.mk. After `init`, the gate writes by hand the per-module
// `compiler` and `cflags` that the fixture's expect.json names into those [[modules]] blocks, copies the
// fixture's decompiled C over the project, and runs `generate`, `./setup.sh` and `make`, which must reach
// the SHA-1; modules.mk must give each named module its compiler and flags and leave at least one other C
// module on agbcc. As a control, the same C built with agbcc alone must not reach the SHA-1, so the fixture
// really needs both compilers. From D124 `make debug` then builds the ELF with debug information from both compilers'
// units, and its bytes must be the ROM's. From D125 both C modules include a project header that includes agbcc's
// <stddef.h>, <stdint.h> and <string.h>, as the standard include/gba/ headers do, so `make` and `make debug` reach the
// SHA-1 only when the Makefile preprocesses with -I tools/agbcc/include; the asmlift compiler line of decomp.yaml must
// preprocess the same module. From D130 the ELF decomp.yaml gives asmlift is the debug one, and it must describe a
// struct of that header.
//
// Interfaces, frozen by D74 (as in g4.e2e-fixtures, plus):
//   bench/dataset/synthetic/multi-compiler/expect.json   {"init"?: {"args": [string]},
//     "compilers": {"<module>": {"compiler": "old_agbcc", "cflags": [string]}}}
//   bench/dataset/synthetic/multi-compiler/overlay/src/<module>.c   decompiled C of both C modules
//   modules.mk names each C object `src/<module>.o` on the line(s) that set its compiler and flags: per C
//   module `build/src/<module>.o: CC1 := tools/agbcc/bin/<compiler>` and `build/src/<module>.o: CFLAGS := <flags>`
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type ExecResult, type GateContext, gate } from './gate.ts';

interface Expect {
  readonly init?: { readonly args?: readonly string[] };
  readonly compilers?: Readonly<Record<string, { readonly compiler: string; readonly cflags?: readonly string[] }>>;
}

const FIXTURE = 'multi-compiler';
const DEFAULT_COMPILER = 'agbcc';
/** A project header of agbcc's system headers alone, which the gate prepends to every C module (D125). */
const SYSTEM_HEADER = 'system.h';
const SYSTEM_HEADER_TEXT = '#include <stddef.h>\n#include <stdint.h>\n#include <string.h>\n';
/** A struct and a global of it in that header: the types asmlift must find in the ELF decomp.yaml names (D130). */
const TYPED_NAMES = ['GateState', 'gateLives', 'gateTimer'];
const TYPED_HEADER_TEXT =
  'struct GateState { unsigned char gateLives; unsigned short gateTimer; };\nextern struct GateState gGateState;\n';

function tail(run: ExecResult, lines = 30): string {
  return `${run.stdout}${run.stderr}`.trimEnd().split('\n').slice(-lines).join('\n');
}

function sha1(bytes: Uint8Array): string {
  return createHash('sha1').update(bytes).digest('hex');
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function sourceCli(cx: GateContext): Promise<string> {
  const dir = await cx.tmpDir('romlift-cli-');
  const shim = path.join(dir, 'romlift');
  const main = path.join(cx.repoRoot, 'src', 'cli', 'main.ts');
  await writeFile(shim, `#!/bin/sh\nexec '${process.execPath}' --conditions=source '${main}' "$@"\n`, { mode: 0o755 });
  return shim;
}

/** Inserts `extra` after the `kind` line of the [[modules]] block named `module`. */
function addToModule(text: string, module: string, extra: readonly string[]): string {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i]?.trim() !== '[[modules]]') continue;
    let end = i + 1;
    while (end < lines.length && !/^\s*\[/.test(lines[end] ?? '')) end++;
    if (!lines.slice(i + 1, end).some((l) => l.trim() === `name = "${module}"`)) continue;
    const kind = lines.slice(i + 1, end).findIndex((l) => /^\s*kind\s*=/.test(l));
    if (kind < 0) throw new Error(`module ${module} has no kind line`);
    return [...lines.slice(0, i + 2 + kind), ...extra, ...lines.slice(i + 2 + kind)].join('\n');
  }
  throw new Error(`romlift.toml has no [[modules]] block named ${module}`);
}

/** The module names of every `kind = "c"` block of a canonical romlift.toml. */
function cModules(text: string): readonly string[] {
  return text
    .split(/^\s*\[\[modules\]\]\s*$/m)
    .slice(1)
    .flatMap((block) => {
      const name = /^\s*name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
      return name !== undefined && /^\s*kind\s*=\s*"c"/m.test(block) ? [name] : [];
    });
}

async function built(dir: string): Promise<{ readonly recorded: string; readonly built: string }> {
  const names = (await readdir(dir)).filter((name) => name.endsWith('.sha1'));
  const match =
    names.length === 1 && names[0] !== undefined
      ? /^([0-9a-f]{40})\s+\*?(\S+)\s*$/m.exec(await readFile(path.join(dir, names[0]), 'utf8'))
      : null;
  if (match?.[1] === undefined || match[2] === undefined)
    throw new Error('the project has no single <name>.sha1 in sha1sum format');
  const file = path.join(dir, match[2]);
  return { recorded: match[1], built: (await exists(file)) ? sha1(await readFile(file)) : 'nothing' };
}

async function step(
  cx: GateContext,
  what: string,
  command: string,
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>>,
): Promise<ExecResult> {
  const run = await cx.exec(command, args, { cwd, env });
  if (run.code !== 0) throw new Error(`${what} exited ${run.code}:\n${tail(run)}`);
  return run;
}

gate({
  id: 'g4.multi-compiler',
  phase: 4,
  tier: 'ci',
  inputs: ['toolchain'],
  needs: ['init', 'generate'],
  async run(cx) {
    const fixture = cx.fixtures.find((f) => f.name === FIXTURE);
    if (fixture === undefined) throw new Error(`no ${FIXTURE} fixture under bench/dataset/synthetic`);
    const expect = JSON.parse(await readFile(fixture.expect, 'utf8')) as Expect;
    const compilers = expect.compilers ?? {};
    const named = Object.keys(compilers).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (!named.some((m) => compilers[m]?.compiler !== DEFAULT_COMPILER))
      throw new Error(`${FIXTURE}/expect.json names no module built with a compiler other than ${DEFAULT_COMPILER}`);

    const cli = await sourceCli(cx);
    const env = { ROMLIFT_CLI: cli };
    const dir = path.join(await cx.tmpDir('romlift-multi-compiler-'), FIXTURE);
    await mkdir(dir, { recursive: true });
    await copyFile(fixture.rom, path.join(dir, 'baserom.gba'));
    await step(cx, 'init', cli, ['init', 'baserom.gba', ...(expect.init?.args ?? []), '--json'], dir, env);
    const tomlPath = path.join(dir, 'romlift.toml');
    const original = await readFile(tomlPath, 'utf8');
    const others = cModules(original).filter((m) => !named.includes(m));
    if (others.length === 0)
      throw new Error(`init made no C module besides ${named.join(', ')}, so nothing stays on ${DEFAULT_COMPILER}`);
    let edited = original;
    for (const module of named) {
      const spec = compilers[module];
      if (spec === undefined) continue;
      const extra = [
        `compiler = "${spec.compiler}"`,
        ...(spec.cflags === undefined ? [] : [`cflags = [${spec.cflags.map((f) => JSON.stringify(f)).join(', ')}]`]),
      ];
      edited = addToModule(edited, module, extra);
    }
    await writeFile(tomlPath, edited);
    await cp(path.join(fixture.dir, 'overlay'), dir, { recursive: true });
    await writeFile(path.join(dir, 'include', SYSTEM_HEADER), `${SYSTEM_HEADER_TEXT}${TYPED_HEADER_TEXT}`);
    for (const module of [...named, ...others]) {
      const source = path.join(dir, 'src', `${module}.c`);
      await writeFile(source, `#include "${SYSTEM_HEADER}"\n${await readFile(source, 'utf8')}`);
    }
    await step(cx, 'generate', cli, ['generate', '--json'], dir, env);
    await step(cx, './setup.sh', './setup.sh', [], dir, env);
    await step(cx, 'make', 'make', [], dir, env);
    const both = await built(dir);
    if (both.built !== both.recorded)
      throw new Error(`with two compilers make built ${both.built}, expected ${both.recorded}`);

    // decomp.yaml's asmlift compiler line preprocesses a module that includes agbcc's headers, as the Makefile does.
    const yaml = await readFile(path.join(dir, 'decomp.yaml'), 'utf8');
    const preprocess = /^\s*(cc -E .*\{\{inputPath\}\}.*)$/m.exec(yaml)?.[1];
    if (preprocess === undefined) throw new Error('decomp.yaml has no `cc -E` line in its asmlift compiler');
    const sample = named[0] ?? others[0] ?? 'main';
    await step(
      cx,
      "decomp.yaml's preprocessor line",
      'sh',
      ['-c', preprocess.replaceAll('{{inputPath}}', `src/${sample}.c`).replaceAll('{{outputPath}}', 'build/yaml')],
      dir,
      env,
    );
    const preprocessed = await readFile(path.join(dir, 'build', 'yaml.i'), 'utf8');
    if (!/\bmemcmp\b/.test(preprocessed) || !/\buint32_t\b/.test(preprocessed))
      throw new Error(
        `decomp.yaml's preprocessor line did not read agbcc's <string.h> and <stdint.h> for src/${sample}.c`,
      );

    // `make debug` (D124): each compiler's units again with -g, linked into an ELF that carries DWARF sections and
    // whose bytes are the ROM's (the recipe compares them and fails otherwise).
    await step(cx, 'make debug', 'make', ['debug'], dir, env);
    const debugDir = path.join(dir, 'build', 'debug');
    const debugFiles = await readdir(debugDir);
    const debugElf = debugFiles.find((name) => name.endsWith('.elf'));
    const debugRom = debugFiles.find((name) => name.endsWith('.gba'));
    if (debugElf === undefined || debugRom === undefined)
      throw new Error(`make debug left no ELF and ROM in build/debug: ${debugFiles.join(', ')}`);
    const debugBytes = sha1(await readFile(path.join(debugDir, debugRom)));
    if (debugBytes !== both.recorded)
      throw new Error(`the debug ELF's bytes are ${debugBytes}, expected the ROM's ${both.recorded}`);
    const elfText = (await readFile(path.join(debugDir, debugElf))).toString('latin1');
    for (const section of ['.debug_info', '.debug_line'])
      if (!elfText.includes(section)) throw new Error(`build/debug/${debugElf} has no ${section} section`);
    for (const module of [...named, ...others])
      if (!elfText.includes(`src/${module}.c`))
        throw new Error(`build/debug/${debugElf} has no debug information naming src/${module}.c`);

    // The ELF decomp.yaml gives asmlift is that one (D130), so asmlift reads the project's struct types and not only
    // its names; the ELF `make` links has none of them, which is what the types are checked against.
    const asmliftElf = /^ {2}asmlift:$[\s\S]*?^ {4}elf: "([^"]+)"$/m.exec(yaml)?.[1];
    if (asmliftElf !== `build/debug/${debugElf}`)
      throw new Error(`decomp.yaml gives asmlift ${asmliftElf ?? 'no ELF'}, expected build/debug/${debugElf}`);
    const plainText = (await readFile(path.join(dir, debugElf))).toString('latin1');
    for (const name of TYPED_NAMES) {
      if (!elfText.includes(`${name}\0`))
        throw new Error(`${asmliftElf} does not describe ${name} of ${SYSTEM_HEADER}`);
      if (plainText.includes(`${name}\0`)) throw new Error(`${debugElf} describes ${name}: the check proves nothing`);
    }

    const mk = (await readFile(path.join(dir, 'modules.mk'), 'utf8')).split('\n');
    const problems: string[] = [];
    for (const module of named) {
      const spec = compilers[module];
      const lines = mk.filter((l) => l.includes(`src/${module}.o`)).join('\n');
      if (spec === undefined) continue;
      if (!lines.includes(spec.compiler)) problems.push(`modules.mk does not give src/${module}.o ${spec.compiler}`);
      for (const flag of spec.cflags ?? [])
        if (!lines.includes(flag)) problems.push(`modules.mk does not give src/${module}.o the flag ${flag}`);
    }
    if (
      !others.some((m) =>
        mk.some(
          (l) =>
            l.includes(`src/${m}.o`) &&
            l.includes(DEFAULT_COMPILER) &&
            !named.some((n) => l.includes(compilers[n]?.compiler ?? '\0')),
        ),
      )
    ) {
      problems.push(`modules.mk puts none of ${others.join(', ')} on ${DEFAULT_COMPILER}`);
    }
    if (problems.length > 0) throw new Error(problems.join('; '));

    await writeFile(tomlPath, original);
    await step(cx, 'generate (control)', cli, ['generate', '--json'], dir, env);
    const control = await cx.exec('make', [], { cwd: dir, env });
    const single = control.code === 0 ? (await built(dir)).built : 'a failed build';
    if (single === both.recorded)
      throw new Error(
        `the C builds to the SHA-1 with ${DEFAULT_COMPILER} alone, so the fixture does not need two compilers`,
      );
    cx.note(
      `${named.map((m) => `${m}: ${compilers[m]?.compiler ?? '?'}`).join(', ')} and ${others.length} modules on ${DEFAULT_COMPILER} build to ${both.recorded}; ${DEFAULT_COMPILER} alone gives ${single}`,
    );
  },
});
