// Build-flag inference (D126) on synthetic ROMs: the frame-pointer rule (-O0), the level idioms (at least two votes,
// all for one level; mixed votes reported, never proposed), a library version's own build beating the idioms, the
// family's -O1 for a version no local build shows, the explicit config kept (a disagreement reported), a library's code
// beside other code reported, an ID string no module can be tied to reported; and the helpers (the level cc1 reads,
// the ID-string scan, the config and proposals made of the inferred flags).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ModuleConfig } from '../../../src/core/config/schema.ts';
import { AGBCC } from '../../../src/core/profile/agbcc.ts';
import type { LibraryRegion } from '../../../src/core/proposals/types.ts';
import { LIBRARY_ID_FAMILIES, libraryIdStrings } from '../../../src/core/signatures/library-ids.ts';
import type { LibraryBuild, SignatureFile } from '../../../src/core/signatures/schema.ts';
import {
  buildFlagsText,
  buildProposals,
  dataRangeNotes,
  inferBuildFlags,
  inferredNotes,
  optimisationLevel,
  withBuildFlags,
} from '../../../src/core/workflow/build-flags.ts';
import type { BuildFlagsInputs, ModuleBuildFlags } from '../../../src/core/workflow/build-flags.ts';
import type { Rom } from '../../../src/foundation/rom/rom.ts';
import { romWith } from '../../helpers/analysis.ts';

function halves(...values: readonly number[]): Uint8Array {
  const out = new Uint8Array(2 * values.length);
  values.forEach((v, i) => new DataView(out.buffer).setUint16(2 * i, v, true));
  return out;
}

function ascii(text: string): Uint8Array {
  return Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
}

const PUSH_R7_LR = 0xb580;
const MOV_R7_SP = 0x466f;
const POP_R7_PC = 0xbd80;
const NOP = 0x46c0;
const BX_LR = 0x4770;
/** -O1's `x & ~8` (movs r1, #8; bics r0, r1). */
const O1_IDIOM = [0x2108, 0x4388];
/** -O2's `x & ~8` (movs r1, #8; negs r1, r1; ands r0, r1). */
const O2_IDIOM = [0x2108, 0x4249, 0x4008];

/** A Thumb function of `values` at `at`, and its fact. */
interface Fn {
  readonly at: number;
  readonly values: readonly number[];
}

function framedFn(at: number): Fn {
  return { at, values: [PUSH_R7_LR, MOV_R7_SP, NOP, POP_R7_PC] };
}

function plainFn(at: number, ...body: readonly number[]): Fn {
  return { at, values: [...body, BX_LR] };
}

function facts(fns: readonly Fn[]): BuildFlagsInputs['functions'] {
  return [...fns]
    .sort((a, b) => a.at - b.at)
    .map((f) => ({
      entry: f.at,
      mode: 'thumb' as const,
      code: [{ start: f.at, end: f.at + 2 * f.values.length }],
    }));
}

function c(name: string, start: number, extra: Partial<ModuleConfig> = {}): ModuleConfig {
  return { name, start, kind: 'c', generated: true, ...extra };
}

function romOf(fns: readonly Fn[], strings: readonly { readonly at: number; readonly text: string }[] = []): Rom {
  return romWith([
    ...fns.map((f) => ({ at: f.at, bytes: halves(...f.values) })),
    ...strings.map((s) => ({ at: s.at, bytes: ascii(s.text) })),
  ]);
}

function run(
  fns: readonly Fn[],
  modules: readonly ModuleConfig[],
  extra: Partial<Pick<BuildFlagsInputs, 'regions' | 'files'>> & {
    readonly strings?: readonly { readonly at: number; readonly text: string }[];
  } = {},
): ReturnType<typeof inferBuildFlags> {
  return inferBuildFlags({
    rom: romOf(fns, extra.strings),
    functions: facts(fns),
    config: { modules, build: { name: 'test', compiler: 'agbcc' } },
    profile: AGBCC,
    ...(extra.regions === undefined ? {} : { regions: extra.regions }),
    ...(extra.files === undefined ? {} : { files: extra.files }),
  });
}

function codes(result: ReturnType<typeof inferBuildFlags>): readonly string[] {
  return result.diagnostics.map((d) => d.code);
}

function eepromFile(version: string, idString: string, build: LibraryBuild): SignatureFile {
  return {
    schema: 3,
    library: 'agb_eeprom',
    builtWith: '0.0.0',
    versions: [
      { id: version, idNote: 'test', idString, build, references: [], linkOrder: [], functions: [], tables: [] },
    ],
  };
}

const M = 0x0800_0400;
const END = 0x0800_0800;
const DATA = 0x0800_0900;

test('the level cc1 reads: the last -O wins, -O is -O1, none is -O0', () => {
  assert.equal(optimisationLevel(['-mthumb-interwork', '-O2', '-fhex-asm', '-O1']), '-O1');
  assert.equal(optimisationLevel(['-O1', '-O2']), '-O2');
  assert.equal(optimisationLevel(['-O2', '-O']), '-O1');
  assert.equal(optimisationLevel(['-g']), '-O0');
  assert.equal(optimisationLevel(['-O2', '-Os']), '-Os');
});

test("-O0: a frame pointer in at least half of a module's Thumb functions", () => {
  const fns = [framedFn(M), framedFn(M + 0x10), plainFn(M + 0x20, NOP)];
  const result = run(fns, [c('zero', M), { ...c('data', END), kind: 'data' }]);
  assert.deepEqual(result.inferred, [
    {
      module: 'zero',
      start: M,
      cflags: ['-O0'],
      rule: 'frame-pointer',
      evidence: '2 of 3 Thumb functions set up a frame pointer',
    },
  ]);
  assert.deepEqual(codes(result), []);
  const fewer = run([framedFn(M), plainFn(M + 0x10, NOP), plainFn(M + 0x20, NOP)], [c('zero', M)]);
  assert.deepEqual(fewer.inferred, []);
});

test('-O1 and -O2: at least two votes, all for one level; one vote decides nothing; -O2 is the default', () => {
  const one = run([plainFn(M, ...O1_IDIOM), plainFn(M + 0x10, ...O1_IDIOM)], [c('one', M)]);
  assert.deepEqual(one.inferred, [
    { module: 'one', start: M, cflags: ['-O1'], rule: 'level-idioms', evidence: '2 idiom votes for -O1, 0 against' },
  ]);
  assert.deepEqual(run([plainFn(M, ...O1_IDIOM)], [c('one', M)]).inferred, []);
  const two = run([plainFn(M, ...O2_IDIOM), plainFn(M + 0x10, ...O2_IDIOM)], [c('two', M)]);
  assert.deepEqual(two.inferred, [], '-O2 is what the module builds with already');
  assert.deepEqual(codes(two), []);
});

test('mixed votes are reported, never proposed', () => {
  const fns = [plainFn(M, ...O1_IDIOM), plainFn(M + 0x10, ...O1_IDIOM), plainFn(M + 0x20, ...O2_IDIOM)];
  const result = run(fns, [c('mix', M)]);
  assert.deepEqual(result.inferred, []);
  assert.deepEqual(codes(result), ['I_BUILD_FLAGS_MIXED']);
  assert.match(result.diagnostics[0]?.message ?? '', /vote 2 for -O1, 1 for -O2/);
});

test('a module the user configured keeps its flags; evidence that disagrees is reported', () => {
  const fns = [plainFn(M, ...O1_IDIOM), plainFn(M + 0x10, ...O1_IDIOM)];
  const disagree = run(fns, [c('mine', M, { cflags: ['-O2'] })]);
  assert.deepEqual(disagree.inferred, []);
  assert.deepEqual(codes(disagree), ['W_BUILD_FLAGS_DISAGREE']);
  const agree = run(fns, [c('mine', M, { cflags: ['-O1'] })]);
  assert.deepEqual(agree.inferred, []);
  assert.deepEqual(codes(agree), []);
  const mixed = run([...fns, plainFn(M + 0x20, ...O2_IDIOM)], [c('mine', M, { compiler: 'old_agbcc' })]);
  assert.deepEqual(codes(mixed), [], 'a configured module is not reported as mixed');
});

test("a library version's own build beats the idioms, and names its compiler", () => {
  // The library's code spells -O2's idioms (as a stray would): the library's own build still decides.
  const fns = [plainFn(M, ...O2_IDIOM), plainFn(M + 0x10, ...O2_IDIOM)];
  const regions: LibraryRegion[] = [{ span: { start: M, end: M + 0x20 }, library: 'agb_eeprom', version: 'V121' }];
  const files = [eepromFile('V121', 'EEPROM_V121', { compiler: 'old_agbcc', cflags: ['-O1'], note: 'test' })];
  const strings = [{ at: DATA, text: 'EEPROM_V121\0' }];
  const result = run(fns, [c('eeprom', M)], { regions, files, strings });
  assert.deepEqual(result.inferred, [
    {
      module: 'eeprom',
      start: M,
      compiler: 'old_agbcc',
      cflags: ['-O1'],
      rule: 'library',
      evidence: "EEPROM_V121: Nintendo's EEPROM library",
    },
  ]);
  assert.equal(
    buildFlagsText(result.inferred[0] ?? assert.fail()),
    "eeprom: old_agbcc -O1 (EEPROM_V121: Nintendo's EEPROM library)",
  );
  assert.deepEqual(codes(result), []);
  // The default compiler's own level needs no key: agbcc -O1 gives only cflags.
  const agbcc = run(fns, [c('eeprom', M)], {
    regions,
    files: [eepromFile('V121', 'EEPROM_V121', { compiler: 'agbcc', cflags: ['-O1'], note: 'test' })],
    strings,
  });
  assert.deepEqual(
    agbcc.inferred.map((b) => [b.compiler, b.cflags]),
    [[undefined, ['-O1']]],
  );
});

test("a version no local build shows gets its family's -O1, with no compiler", () => {
  // The signatures placed V121's code, but the ROM's ID string is another version's.
  const fns = [plainFn(M, NOP), plainFn(M + 0x10, NOP)];
  const regions: LibraryRegion[] = [{ span: { start: M, end: M + 0x20 }, library: 'agb_eeprom', version: 'V121' }];
  const files = [eepromFile('V121', 'EEPROM_V121', { compiler: 'old_agbcc', cflags: ['-O1'], note: 'test' })];
  const result = run(fns, [c('eeprom', M)], { regions, files, strings: [{ at: DATA, text: 'EEPROM_V122\0' }] });
  assert.equal(result.inferred.length, 1);
  assert.equal(result.inferred[0]?.compiler, undefined);
  assert.deepEqual(result.inferred[0]?.cflags, ['-O1']);
  assert.match(
    result.inferred[0]?.evidence ?? '',
    /^EEPROM_V122: Nintendo's EEPROM library, whose code matches EEPROM_V121's; no local build shows/,
  );
});

test("a module's library key ties it to its library with no placement", () => {
  const fns = [plainFn(M, NOP)];
  const result = run(fns, [c('save', M, { library: 'agb_sram', version: 'SRAM_F_V102' })], {
    strings: [{ at: DATA, text: 'SRAM_F_V102\0' }],
  });
  assert.deepEqual(
    result.inferred.map((b) => [b.module, b.cflags, b.rule]),
    [['save', ['-O1'], 'library']],
  );
  assert.deepEqual(codes(result), []);
});

test("a library's code beside other code is reported, never given the library's flags", () => {
  const fns = [plainFn(M, NOP), plainFn(M + 0x10, NOP), plainFn(M + 0x20, NOP)];
  const regions: LibraryRegion[] = [{ span: { start: M, end: M + 0x20 }, library: 'agb_eeprom', version: 'V124' }];
  const files = [eepromFile('V124', 'EEPROM_V124', { compiler: 'agbcc', cflags: ['-O1'], note: 'test' })];
  const result = run(fns, [c('main', M)], { regions, files, strings: [{ at: DATA, text: 'EEPROM_V124\0' }] });
  assert.deepEqual(result.inferred, []);
  assert.deepEqual(codes(result), ['I_BUILD_FLAGS_MIXED']);
  assert.match(result.diagnostics[0]?.message ?? '', /agb_eeprom@V124 and 1 other function/);
});

test('an ID string no module can be tied to is reported with the keys to set', () => {
  const result = run([plainFn(M, NOP)], [c('main', M)], { strings: [{ at: DATA, text: 'FLASH1M_V103\0' }] });
  assert.deepEqual(result.inferred, []);
  assert.deepEqual(codes(result), ['I_LIBRARY_BUILD_UNLOCATED']);
  assert.match(result.diagnostics[0]?.message ?? '', /FLASH1M_V103 at 0x08000900.*cflags = \["-O1"\]/);
});

test('the ID strings: a prefix, three digits and a NUL, not the tail of a longer word', () => {
  const rom = romWith([
    { at: 0x0800_0300, bytes: ascii('EEPROM_V124\0') },
    { at: 0x0800_0320, bytes: ascii('XSRAM_V113\0') },
    { at: 0x0800_0340, bytes: ascii('FLASH512_V13\0') },
    { at: 0x0800_0360, bytes: ascii('SRAM_F_V102\0') },
    { at: 0x0800_0380, bytes: ascii('FLASH_V1234\0') },
  ]);
  assert.deepEqual(
    libraryIdStrings(rom, LIBRARY_ID_FAMILIES).map((i) => [i.id, i.addr, i.family.library]),
    [
      ['EEPROM_V124', 0x0800_0300, 'agb_eeprom'],
      ['SRAM_F_V102', 0x0800_0360, 'agb_sram'],
    ],
  );
});

test('init writes the inferred keys; update proposes them', () => {
  const inferred = [
    {
      module: 'eeprom',
      start: M,
      compiler: 'old_agbcc' as const,
      cflags: ['-O1'],
      rule: 'library' as const,
      evidence: 'e',
    },
  ];
  const config = withBuildFlags({ modules: [c('main', 0x0800_0200), c('eeprom', M)] }, inferred);
  assert.deepEqual(config.modules[1], { ...c('eeprom', M), compiler: 'old_agbcc', cflags: ['-O1'] });
  assert.deepEqual(config.modules[0], c('main', 0x0800_0200));
  assert.deepEqual(
    inferredNotes(inferred).map((d) => [d.code, d.message]),
    [['I_BUILD_FLAGS_INFERRED', 'eeprom: old_agbcc -O1 (e)']],
  );
  assert.deepEqual(buildProposals(inferred), [
    {
      kind: 'build',
      module: 'eeprom',
      start: M,
      compiler: 'old_agbcc',
      cflags: ['-O1'],
      evidence: 'e',
      source: { kind: 'build', rule: 'library' },
    },
  ]);
});

test('data-range notes (D129): one info for the low levels, a warning per module whose C defines functions, nothing with data_start or without a level', () => {
  const flags = (module: string, start: number, cflags?: readonly string[]): ModuleBuildFlags => ({
    module,
    start,
    ...(cflags === undefined ? { compiler: 'old_agbcc' as const } : { cflags }),
    rule: 'library',
    evidence: 'e',
  });
  const config = {
    modules: [
      c('a', 0x08000100),
      c('b', 0x08000200),
      c('d', 0x08000300, { dataStart: 0x08001000 }),
      c('e', 0x08000400),
      c('f', 0x08000500),
    ],
  };
  const inferred = [
    flags('a', 0x08000100, ['-O1']),
    flags('b', 0x08000200, ['-O0']),
    flags('d', 0x08000300, ['-O1']),
    flags('e', 0x08000400),
    flags('f', 0x08000500, ['-O2', '-fprologue-bugfix']),
  ];
  const quiet = dataRangeNotes(inferred, config);
  assert.deepEqual(
    quiet.map((d) => [d.code, d.severity, d.addr]),
    [['I_BUILD_FLAGS_DATA_RANGE', 'info', 0x08000100]],
  );
  assert.match(quiet[0]?.message ?? '', /^a, b: at -O0 and -O1 .*data_start/);
  const names = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'];
  const loud = dataRangeNotes(
    inferred,
    config,
    new Map([
      ['a', names],
      ['b', []],
      ['d', ['g']],
      ['e', ['h']],
    ]),
  );
  assert.deepEqual(
    loud.map((d) => [d.code, d.severity, d.addr]),
    [
      ['W_BUILD_FLAGS_DECOMPILED', 'warning', 0x08000100],
      ['I_BUILD_FLAGS_DATA_RANGE', 'info', 0x08000200],
    ],
  );
  assert.match(
    loud[0]?.message ?? '',
    /^src\/a\.c already defines f1, f2, f3, f4, f5 and 2 more in C, matched with other flags than -O1: .*data_start/,
  );
  assert.deepEqual(dataRangeNotes([], config), []);
});
