// decomp.yaml (architecture §6.5): renderDecompYaml's text meets the decomp_settings spec and reads back through
// readDecompYaml (tools.romlift names romlift.toml; the first version names the ROM, the SHA-1 and the build name);
// the region comes from the game code; the asmlift compiler line uses the build compiler's flags, and its ELF is
// the one `make debug` builds (D130); and
// readDecompYaml refuses, with E_DECOMP_YAML_INVALID, a file that fails the spec, lacks the block, has an unknown
// key in it or points the config outside the project.
import { parseDecompYaml } from '@match-kit/decomp-yaml';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BUILD_COMPILERS, BUILD_COMPILER_DIR } from '../../../src/core/config/compilers.ts';
import { readDecompYaml, regionOf, renderDecompYaml } from '../../../src/core/config/decomp-yaml.ts';
import { DEBUG_BUILD_DIR, ROMLIFT_CONFIG_FILE } from '../../../src/foundation/util/project-files.ts';

const VARS = {
  name: 'akle',
  title: 'KLONOA',
  gameCode: 'AKLE',
  sha1: '1e10000000000000000000000000000000000000',
} as const;

function invalid(text: string): string[] {
  const read = readDecompYaml(text);
  assert.equal(read.ok, false);
  return read.ok ? [] : read.diagnostics.map((d) => `${d.code} ${d.message}`);
}

test('the rendered decomp.yaml meets the spec and reads back', () => {
  const text = renderDecompYaml(VARS);
  const spec = parseDecompYaml(text);
  assert.equal(spec.name, 'KLONOA');
  assert.equal(spec.platform, 'gba');
  assert.deepEqual(spec.versions[0]?.paths, {
    target: 'baserom.gba',
    build_dir: 'build',
    map: 'akle.map',
    compiled_target: 'akle.gba',
    elf: 'akle.elf',
    asm: 'asm',
    nonmatchings: 'asm/nonmatchings',
  });
  assert.deepEqual(spec.tools?.['romlift'], { config: ROMLIFT_CONFIG_FILE });
  const read = readDecompYaml(text);
  assert.deepEqual(read, {
    ok: true,
    value: { config: 'romlift.toml', version: 'us', target: 'baserom.gba', sha1: VARS.sha1, buildName: 'akle' },
  });
  assert.equal(typeof spec.versions[0]?.sha1, 'string', 'a SHA-1 that looks like a number stays a string');
});

test("the asmlift block compiles with the compiler and flags of the function's objdiff.json unit", () => {
  const text = renderDecompYaml(VARS);
  const compiler = parseDecompYaml(text).tools?.['asmlift'];
  assert.ok(typeof compiler === 'object' && compiler !== null);
  const script = (compiler as Readonly<Record<string, unknown>>)['compiler'];
  assert.equal(
    script,
    `set -e\ncc -E -x c -nostdinc -undef -I include -I tools/agbcc/include {{inputPath}} -o {{outputPath}}.i\n./${BUILD_COMPILER_DIR}/{{cc}} {{outputPath}}.i -o {{outputPath}}.s {{flags}}\narm-none-eabi-as -mcpu=arm7tdmi {{outputPath}}.s -o {{outputPath}}\n`,
  );
  for (const c of Object.values(BUILD_COMPILERS)) assert.equal(c.cc1, `${BUILD_COMPILER_DIR}/${c.id}`);
});

test('asmlift reads its names and types from the ELF `make debug` builds, not from the one `make` links', () => {
  const spec = parseDecompYaml(renderDecompYaml(VARS));
  const asmlift = spec.tools?.['asmlift'] as Readonly<Record<string, unknown>>;
  assert.equal(asmlift['elf'], `${DEBUG_BUILD_DIR}/akle.elf`);
  assert.equal(spec.versions[0]?.paths.elf, 'akle.elf');
});

test('the region and the names follow the header; odd values are quoted', () => {
  assert.deepEqual(regionOf('BPEE'), { name: 'us', fullname: 'USA' });
  assert.deepEqual(regionOf('BPEJ'), { name: 'jp', fullname: 'Japan' });
  assert.deepEqual(regionOf('AXVP'), { name: 'eu', fullname: 'Europe' });
  assert.deepEqual(regionOf('RLFQ'), { name: 'rlfq', fullname: 'RLFQ' });
  assert.deepEqual(regionOf(''), { name: 'rom', fullname: 'ROM' });
  const text = renderDecompYaml({ name: 'my game', title: '', gameCode: '', sha1: 'a'.repeat(40) });
  const spec = parseDecompYaml(text);
  assert.equal(spec.name, 'my game');
  assert.equal(spec.versions[0]?.fullname, 'ROM (no game code)');
  const odd = parseDecompYaml(renderDecompYaml({ ...VARS, title: 'A: "B" #c\u0001' }));
  assert.equal(odd.name, 'A: "B" #c', 'a control character is no part of a display name');
});

test('readDecompYaml refuses what the spec or the block refuses, with E_DECOMP_YAML_INVALID', () => {
  const text = renderDecompYaml(VARS);
  assert.deepEqual(
    invalid(text.replace('    config: "romlift.toml"\n', '    config: "romlift.toml"\n    version: "us"\n')),
    ['E_DECOMP_YAML_INVALID decomp.yaml: tools.romlift: Unrecognized key: "version"'],
  );
  assert.deepEqual(invalid(text.replace('  romlift:\n    config: "romlift.toml"\n', '')), [
    'E_DECOMP_YAML_INVALID decomp.yaml: has no tools.romlift block (add one with `config: romlift.toml`)',
  ]);
  assert.deepEqual(invalid(text.replace('config: "romlift.toml"', 'config: "../other/romlift.toml"')), [
    'E_DECOMP_YAML_INVALID decomp.yaml: tools.romlift.config: "../other/romlift.toml" is not "romlift.toml": a project\'s config is always romlift.toml beside decomp.yaml, the file the Makefile and setup.sh check against modules.mk; move it back and name it romlift.toml',
  ]);
  assert.deepEqual(invalid(text.replace('config: "romlift.toml"', 'config: ""')), [
    'E_DECOMP_YAML_INVALID decomp.yaml: tools.romlift.config: Too small: expected string to have >=1 characters',
  ]);
  assert.deepEqual(invalid('name: x\n'), [
    'E_DECOMP_YAML_INVALID decomp.yaml: platform: Invalid input: expected string, received undefined',
    'E_DECOMP_YAML_INVALID decomp.yaml: versions: Invalid input: expected array, received undefined',
  ]);
  const yaml = invalid('name: [unclosed\n');
  assert.equal(yaml.length, 1);
  assert.match(yaml[0] ?? '', /^E_DECOMP_YAML_INVALID decomp\.yaml: is not valid YAML: /);
  const read = readDecompYaml('name: x\n', 'sub/decomp.yml');
  assert.equal(read.ok ? undefined : read.diagnostics[0]?.path, 'sub/decomp.yml');
});

test('a hand-written decomp.yaml with no sha1 reads; one naming another config path is refused, since the Makefile and setup.sh hash romlift.toml (fix round 7, architecture-b2-1)', () => {
  const text =
    'name: game\nplatform: gba\nversions:\n  - name: us\n    fullname: USA\n    paths:\n      target: roms/base.gba\n      build_dir: out\n      map: out/game.map\n      compiled_target: out/game.gba\ntools:\n  romlift:\n    config: romlift.toml\n';
  assert.deepEqual(readDecompYaml(text), {
    ok: true,
    value: { config: 'romlift.toml', version: 'us', target: 'roms/base.gba', buildName: 'game' },
  });
  for (const other of ['config/project.toml', 'cfg/romlift.toml', './romlift.toml']) {
    const read = readDecompYaml(text.replace('config: romlift.toml', `config: ${other}`));
    assert.deepEqual(
      read.ok ? [] : read.diagnostics.map((d) => [d.code, d.path]),
      [['E_DECOMP_YAML_INVALID', 'decomp.yaml']],
      other,
    );
  }
});
