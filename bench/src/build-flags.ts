// `bench build-flags [--only <rom>] [--json]` (D126): the build flags romlift infers on each tuning ROM, for
// g6.build-flags to judge against what the reference decomps' Makefiles build each object with. Sealed datasets are
// never read (D25): the inference is judged per object, by path, which a sealed ROM may not show.
//
// Per tuning ROM, after one seedless discover run (D24) and the locally built signature files' regions (the signature
// layer's composition, romlift's own; a build is no name, so every built library counts):
//
// - objects: each object of the reference map with code in the ROM (its `.text` input sections, archive members
//   included) is made one `c` module, and inferBuildFlags runs over those modules; every module it gives flags is
//   listed with the object's path, the rule and the evidence, and the modules it reports as mixed are counted;
// - init: initConfigOf, with the same signature files, writes its own modules; every one it gives flags is listed with
//   the objects whose `.text` overlaps it.
//
// The command exits 0 whenever the run completes; the gate judges the lists.
import { join } from 'node:path';
import {
  type GnuMapInput,
  type ModuleBuildFlags,
  type ModuleConfig,
  type SignatureFile,
  compareCodeUnits,
  hexAddr,
  inferBuildFlags,
  initConfigOf,
  optimisationLevel,
  parseGnuMap,
} from 'romlift';

import {
  type AnalysisRunner,
  DEFAULT_RUN_TUNING,
  analysisTuning,
  benchProfile,
  discoverOptions,
  readRealInputs,
} from './analysis-run.ts';
import type { BenchContext } from './context.ts';
import { type Dataset, loadDatasets, tuningDatasets } from './dataset.ts';
import { BenchError, readFileBytes } from './files.ts';
import { readBuiltSignatures, romSignatures } from './signatures.ts';

export const BENCH_BUILD_FLAGS_SCHEMA = 'romlift/bench-build-flags@1';

/** One module given flags: the build it shows, as the level cc1 reads (the last `-O`). */
export interface InferredBuild {
  readonly addr: string;
  /** The compiler, when the evidence names one other than agbcc. */
  readonly compiler?: string;
  readonly level: string;
  readonly rule: string;
  readonly evidence: string;
}

/** An object of the reference map, as `objects` judges it: the module made of it alone was given flags. */
export type ObjectBuild = { readonly file: string } & InferredBuild;

/** An init module given flags, with the objects whose code overlaps it. */
export type InitBuild = { readonly module: string; readonly objects: readonly string[] } & InferredBuild;

export interface BuildFlagsRom {
  readonly name: string;
  /** The objects with code in the ROM. */
  readonly objects: number;
  readonly inferred: readonly ObjectBuild[];
  /** The objects reported mixed (I_BUILD_FLAGS_MIXED). */
  readonly mixed: number;
  /** init's modules, and those it gave flags. */
  readonly initModules: number;
  readonly init: readonly InitBuild[];
}

export interface BenchBuildFlagsReport {
  readonly schema: typeof BENCH_BUILD_FLAGS_SCHEMA;
  readonly roms: readonly BuildFlagsRom[];
}

export interface BuildFlagsOptions {
  readonly only?: string;
  readonly runner: AnalysisRunner;
  readonly log?: (line: string) => void;
}

/** An object's code in the ROM: its path (`archive(member)` for a member) and its `.text` span. */
interface ObjectCode {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

function inputName(input: Pick<GnuMapInput, 'file' | 'member'>): string {
  return input.member === undefined ? input.file : `${input.file}(${input.member})`;
}

/** The objects with `.text` in `[base, end)`, by address; an object's first `.text` input starts it. */
export function objectsOfMap(inputs: readonly GnuMapInput[], base: number, end: number): readonly ObjectCode[] {
  const spans = new Map<string, { start: number; end: number }>();
  for (const input of inputs) {
    if (!input.section.startsWith('.text') || input.size === 0) continue;
    if (input.address < base || input.address >= end) continue;
    const name = inputName(input);
    const have = spans.get(name);
    if (have === undefined) spans.set(name, { start: input.address, end: input.address + input.size });
    else
      spans.set(name, {
        start: Math.min(have.start, input.address),
        end: Math.max(have.end, input.address + input.size),
      });
  }
  return [...spans]
    .map(([file, s]) => ({ file, ...s }))
    .sort((a, b) => a.start - b.start || compareCodeUnits(a.file, b.file));
}

function build(
  b: Pick<ModuleBuildFlags, 'start' | 'compiler' | 'cflags' | 'evidence'> & { readonly rule: string },
): InferredBuild {
  return {
    addr: hexAddr(b.start),
    ...(b.compiler === undefined ? {} : { compiler: b.compiler }),
    level: optimisationLevel(['-O2', ...(b.cflags ?? [])]),
    rule: b.rule,
    evidence: b.evidence,
  };
}

function judgeRom(
  d: Dataset,
  inputs: Awaited<ReturnType<typeof readRealInputs>>,
  mapText: string,
  files: readonly SignatureFile[],
  runner: AnalysisRunner,
): BuildFlagsRom {
  const map = parseGnuMap(mapText);
  if (!map.ok) throw new BenchError(`${d.name}: ${d.map ?? ''}: ${map.error}`);
  const rom = inputs.rom;
  const objects = objectsOfMap(
    map.value.sections.flatMap((s) => s.inputs),
    rom.base,
    rom.end,
  );
  const analysis = runner.analyze(rom, benchProfile(), discoverOptions(), analysisTuning(DEFAULT_RUN_TUNING));
  const found = romSignatures(rom, analysis, files);
  // One c module per object; two objects at one address (an empty one first) make one module.
  const modules: ModuleConfig[] = [];
  const fileAt = new Map<number, string>();
  for (const o of objects) {
    if (fileAt.has(o.start)) continue;
    fileAt.set(o.start, o.file);
    modules.push({ name: `object_${modules.length}`, start: o.start, kind: 'c', generated: false });
  }
  const result = inferBuildFlags({
    rom,
    functions: analysis.functions,
    config: { modules, build: { name: d.name, compiler: 'agbcc' } },
    profile: benchProfile(),
    regions: found.regions,
    files,
  });
  const inferred = result.inferred.map((b) => ({ file: fileAt.get(b.start) ?? '?', ...build(b) }));
  const mixed = result.diagnostics.filter((x) => x.code === 'I_BUILD_FLAGS_MIXED').length;

  const init = initConfigOf(rom, { signatureFiles: files });
  if (!init.ok)
    throw new BenchError(`${d.name}: init failed: ${init.diagnostics.map((x) => `${x.code} ${x.message}`).join('; ')}`);
  const initModules = [...init.config.modules].sort((a, b) => a.start - b.start);
  const initBuilds: InitBuild[] = [];
  for (const [i, m] of initModules.entries()) {
    if (m.compiler === undefined && m.cflags === undefined) continue;
    const end = initModules[i + 1]?.start ?? rom.end;
    initBuilds.push({
      module: m.name,
      objects: objects.filter((o) => o.start < end && m.start < o.end).map((o) => o.file),
      ...build({
        start: m.start,
        ...(m.compiler === undefined ? {} : { compiler: m.compiler }),
        ...(m.cflags === undefined ? {} : { cflags: m.cflags }),
        rule: 'init',
        evidence: '',
      }),
    });
  }
  return { name: d.name, objects: objects.length, inferred, mixed, initModules: initModules.length, init: initBuilds };
}

/** One line per tuning ROM, then one per module given flags. */
export function buildFlagsText(rom: BuildFlagsRom): readonly string[] {
  return [
    `${rom.name}: ${rom.objects} objects, ${rom.inferred.length} given flags, ${rom.mixed} mixed; init ${rom.initModules} modules, ${rom.init.length} given flags`,
    ...rom.inferred.map(
      (b) =>
        `  ${b.addr} ${b.file}: ${b.compiler === undefined ? '' : `${b.compiler} `}${b.level} (${b.rule}: ${b.evidence})`,
    ),
    ...rom.init.map(
      (b) =>
        `  init ${b.addr} ${b.module}: ${b.compiler === undefined ? '' : `${b.compiler} `}${b.level} over ${b.objects.join(', ') || 'no object'}`,
    ),
  ];
}

export async function benchBuildFlags(cx: BenchContext, options: BuildFlagsOptions): Promise<BenchBuildFlagsReport> {
  const log = options.log ?? (() => {});
  const files = await readBuiltSignatures(cx);
  const { datasets, problems } = await loadDatasets(cx);
  if (problems.length > 0) throw new BenchError(`malformed datasets: ${problems.map((p) => p.detail).join('; ')}`);
  const chosen = tuningDatasets(datasets, options.only);
  if (chosen.length === 0)
    throw new BenchError(options.only === undefined ? 'no tuning datasets' : `no tuning dataset named ${options.only}`);
  const roms: BuildFlagsRom[] = [];
  for (const d of chosen) {
    if (d.map === undefined) throw new BenchError(`${d.name}: the dataset names no map`);
    const inputs = await readRealInputs(cx, d);
    const mapText = new TextDecoder().decode(await readFileBytes(join(cx.benchRoot, d.map)));
    const rom = judgeRom(d, inputs, mapText, files, options.runner);
    roms.push(rom);
    for (const line of buildFlagsText(rom)) log(line);
  }
  return { schema: BENCH_BUILD_FLAGS_SCHEMA, roms: roms.sort((a, b) => compareCodeUnits(a.name, b.name)) };
}
