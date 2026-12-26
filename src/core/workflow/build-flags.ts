// Build-flag inference (D126): the compiler and flags a C module's code shows it was built with, from the ROM's bytes
// alone, which `init` writes into the [[modules]] it generates and `update` proposes for an existing project.
//
// Three rules, per `c` module (its functions are the analysis's whose entry lies in it; a module spans from its start
// to the next module's), the first that has evidence decides:
//
//   1. library (`build.library`): the module holds one library version's code (every function inside the regions
//      its signatures placed, or the module names the library with `library`/`version`), and that version has a build
//      (signatures/specs/<library>.json, LibraryVersion.build). A save-memory library whose ID string the ROM holds
//      but whose version no local build shows (or whose ID string is not the placed version's) gets its family's
//      flags, -O1, with no compiler (core/signatures/library-ids.ts). Code of a library beside other code is reported
//      (I_BUILD_FLAGS_MIXED), never given the library's flags.
//   2. frame pointer (`build.frame-pointer`): at least the profile's share of the module's Thumb functions set up a
//      frame pointer near their entry, which agbcc does at -O0 (CompilerProfile.buildLevels.framePointer).
//   3. level idioms (`build.level-idioms`): each `x & ~k` or `x == -k` in the module's Thumb code votes for the level
//      that spells it so (CompilerProfile.idioms.levelIdiomAt); at least `minVotes` votes, all for one level, decide
//      it; votes for both levels are reported (I_BUILD_FLAGS_MIXED), and fewer decide nothing.
//
// The evidence is compared with what the module builds with now (its compiler, default `[build] compiler`, and the
// compiler's default flags followed by its `cflags`; the last `-O` wins, as cc1 reads them). A module whose config
// sets `compiler` or `cflags` is the user's: nothing is inferred for it, and evidence that disagrees is reported
// (W_BUILD_FLAGS_DISAGREE). Any other module whose evidence differs gets a ModuleBuildFlags with only the keys that
// differ. A save-memory ID string that no module can be tied to is reported (I_LIBRARY_BUILD_UNLOCATED). What the new flags ask of a module's C is dataRangeNotes' (D129). Pure.
import type { Diagnostic } from '../../foundation/diagnostics/diagnostic.ts';
import { diagnostic } from '../../foundation/diagnostics/diagnostic.ts';
import type { Rom } from '../../foundation/rom/rom.ts';
import type { Addr, Span } from '../../foundation/rom/span.ts';
import { lowerBound } from '../../foundation/util/arrays.ts';
import { hexAddr } from '../../foundation/util/hex.ts';
import { cSourceOf } from '../../foundation/util/project-files.ts';
import { compareCodeUnits } from '../../foundation/util/sorted.ts';
import type { FunctionFact } from '../analysis/types.ts';
import { buildCompilerOf, isBuildCompilerId } from '../config/compilers.ts';
import type { BuildCompilerId } from '../config/compilers.ts';
import type { ModuleConfig, RomliftConfig } from '../config/schema.ts';
import type { CompilerProfile } from '../profile/types.ts';
import type { BuildFlagsRule, LibraryRegion, Proposal } from '../proposals/types.ts';
import { LIBRARY_ID_FAMILIES, libraryIdFamily, libraryIdStrings } from '../signatures/library-ids.ts';
import type { LibraryIdFamily, LibraryIdString } from '../signatures/library-ids.ts';
import type { SignatureFile } from '../signatures/schema.ts';
import { WorkflowCodes } from './codes.ts';

/** The flags and compiler the ROM shows for one C module, where they differ from what it builds with by default. */
export interface ModuleBuildFlags {
  readonly module: string;
  readonly start: Addr;
  /** Set only when the evidence names a compiler other than the module's default. */
  readonly compiler?: BuildCompilerId;
  /** Set only when the evidence's flags change what the module's default compiler is run with. */
  readonly cflags?: readonly string[];
  readonly rule: BuildFlagsRule;
  /** What the flags rest on, for a message: "EEPROM_V124: Nintendo's EEPROM library". */
  readonly evidence: string;
}

export interface BuildFlagsInputs {
  readonly rom: Rom;
  /** The analysis's functions, sorted by entry. */
  readonly functions: readonly Pick<FunctionFact, 'entry' | 'mode' | 'code'>[];
  readonly config: Pick<RomliftConfig, 'modules' | 'build'>;
  readonly profile: CompilerProfile;
  /** The library regions the signatures placed (listed libraries or not: a build is no name, D126). */
  readonly regions?: readonly LibraryRegion[];
  /** The built signature files, whose versions carry their builds. */
  readonly files?: readonly SignatureFile[];
  /** The ID-string families (default LIBRARY_ID_FAMILIES); the tests give others. */
  readonly families?: readonly LibraryIdFamily[];
}

export interface BuildFlagsResult {
  /** Per `c` module whose config sets neither `compiler` nor `cflags` and whose evidence differs, in module order. */
  readonly inferred: readonly ModuleBuildFlags[];
  /** I_BUILD_FLAGS_MIXED, W_BUILD_FLAGS_DISAGREE and I_LIBRARY_BUILD_UNLOCATED. */
  readonly diagnostics: readonly Diagnostic[];
}

/** What one rule found for a module: the flags it shows, the compiler when known, and why. */
interface Evidence {
  readonly compiler?: BuildCompilerId;
  readonly cflags: readonly string[];
  readonly rule: BuildFlagsRule;
  readonly evidence: string;
}

/** A rule's answer: evidence, a module that shows two levels (the message's reason), or nothing. */
type Finding =
  | { readonly kind: 'evidence'; readonly value: Evidence }
  | { readonly kind: 'mixed'; readonly why: string };

const LEVEL = /^-O([0-3s]?)$/;

/** The optimisation level a flag list gives, as cc1 reads it (the last `-O` wins; `-O` is `-O1`); `-O0` without one. */
export function optimisationLevel(flags: readonly string[]): string {
  let level = '-O0';
  for (const flag of flags) {
    const m = LEVEL.exec(flag);
    if (m !== null) level = m[1] === '' ? '-O1' : flag;
  }
  return level;
}

/** A flag list as a message spells it: `-O1`, or `old_agbcc -O1`. */
function flagsText(compiler: string | undefined, cflags: readonly string[]): string {
  return [...(compiler === undefined ? [] : [compiler]), ...cflags].join(' ');
}

// ---------------------------------------------------------------------------------------------------
// The modules and their functions.

/** A `c` module of the config with its span and its functions. */
interface ModuleCode {
  readonly module: ModuleConfig;
  readonly span: Span;
  readonly functions: readonly Pick<FunctionFact, 'entry' | 'mode' | 'code'>[];
}

function moduleCode(inputs: BuildFlagsInputs): readonly ModuleCode[] {
  const modules = [...inputs.config.modules].sort((a, b) => a.start - b.start);
  const out: ModuleCode[] = [];
  for (const [i, module] of modules.entries()) {
    if (module.kind !== 'c') continue;
    const span = { start: module.start, end: modules[i + 1]?.start ?? inputs.rom.end };
    const first = lowerBound(inputs.functions, span.start, (f) => f.entry);
    const last = lowerBound(inputs.functions, span.end, (f) => f.entry);
    out.push({ module, span, functions: inputs.functions.slice(first, last) });
  }
  return out;
}

/** The end of the code run that holds `entry` (the function's first instructions), or `entry` when none does. */
function codeEndAt(f: Pick<FunctionFact, 'entry' | 'code'>): Addr {
  return f.code.find((s) => s.start <= f.entry && f.entry < s.end)?.end ?? f.entry;
}

// ---------------------------------------------------------------------------------------------------
// Rule 1: the library's own build.

/** What the library rule reads beside the module. */
interface LibraryContext {
  readonly regions: readonly LibraryRegion[];
  readonly files: readonly SignatureFile[];
  readonly ids: readonly LibraryIdString[];
  readonly families: readonly LibraryIdFamily[];
}

/** The compiler a build names, when it is a registered one. */
function registered(compiler: string | undefined): BuildCompilerId | undefined {
  return compiler !== undefined && isBuildCompilerId(compiler) ? compiler : undefined;
}

/**
 * The build of `library`'s `version` in this ROM: the version's own (its signature file), unless the ROM's ID string of
 * the library is another; else the family's (an ID string the ROM holds, -O1, no compiler); else nothing.
 */
function libraryBuild(library: string, version: string | undefined, cx: LibraryContext): Evidence | undefined {
  const built = cx.files.find((f) => f.library === library)?.versions.find((v) => v.id === version);
  const family = libraryIdFamily(library, cx.families);
  const romIds = [...new Set(cx.ids.filter((i) => i.family.library === library).map((i) => i.id))].sort(
    compareCodeUnits,
  );
  const describe = (id: string): string => `${id}: ${family?.description ?? `the ${library} library`}`;
  const own = built?.build;
  if (own !== undefined && (built?.idString === undefined || romIds.length === 0 || romIds.includes(built.idString))) {
    const compiler = registered(own.compiler);
    return {
      ...(compiler === undefined ? {} : { compiler }),
      cflags: own.cflags,
      rule: 'library',
      evidence: describe(built?.idString ?? `${library}@${built?.id ?? '?'}`),
    };
  }
  const only = romIds.length === 1 ? romIds[0] : undefined;
  if (family === undefined || only === undefined) return undefined;
  const placed = built?.idString === undefined ? '' : `, whose code matches ${built.idString}'s`;
  return {
    cflags: family.cflags,
    rule: 'library',
    evidence: `${describe(only)}${placed}; no local build shows this version's compiler, and every known build of the library is ${flagsText(undefined, family.cflags)}`,
  };
}

function libraryFinding(code: ModuleCode, cx: LibraryContext): Finding | undefined {
  const { module, span, functions } = code;
  // Only the regions of a library whose build is known: the code of another (m4a, libgcc) says nothing of the level.
  const regions = cx.regions.flatMap((region) => {
    if (region.span.end <= span.start || span.end <= region.span.start) return [];
    const evidence = libraryBuild(region.library, region.version, cx);
    return evidence === undefined ? [] : [{ region, evidence }];
  });
  if (regions.length > 0 && functions.length > 0) {
    const owners = functions.map((f) =>
      regions.find(({ region: r }) => r.span.start <= f.entry && f.entry < r.span.end),
    );
    const placed = owners.filter((r) => r !== undefined);
    if (placed.length > 0) {
      const versions = [...new Set(placed.map(({ region: r }) => `${r.library}@${r.version}`))].sort(compareCodeUnits);
      const others = functions.length - placed.length;
      const first = placed[0];
      if (versions.length === 1 && others === 0 && first !== undefined)
        return { kind: 'evidence', value: first.evidence };
      const rest = others === 0 ? '' : ` and ${others} other function${others === 1 ? '' : 's'}`;
      return {
        kind: 'mixed',
        why: `it holds the code of ${versions.join(', ')}${rest}, which a library's own build need not share; split it at the library's borders`,
      };
    }
  }
  if (module.library !== undefined) {
    const evidence = libraryBuild(module.library, module.version, cx);
    if (evidence !== undefined) return { kind: 'evidence', value: evidence };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------
// Rule 2: the frame pointer of -O0.

function framePointerFinding(code: ModuleCode, rom: Rom, profile: CompilerProfile): Finding | undefined {
  const { framePointer } = profile.buildLevels;
  const thumb = code.functions.filter((f) => f.mode === 'thumb');
  if (thumb.length === 0) return undefined;
  const framed = thumb.filter((f) =>
    profile.idioms.setsFramePointer(rom, f.entry, codeEndAt(f), framePointer.insns),
  ).length;
  if (framed < framePointer.share * thumb.length) return undefined;
  return {
    kind: 'evidence',
    value: {
      cflags: framePointer.cflags,
      rule: 'frame-pointer',
      evidence: `${framed} of ${thumb.length} Thumb function${thumb.length === 1 ? '' : 's'} set${framed === 1 ? 's' : ''} up a frame pointer`,
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// Rule 3: the level idioms.

/** The votes of a module's Thumb code, per level. */
export function levelVotes(
  rom: Rom,
  functions: readonly Pick<FunctionFact, 'mode' | 'code'>[],
  profile: CompilerProfile,
): ReadonlyMap<string, number> {
  const votes = new Map<string, number>();
  for (const f of functions) {
    if (f.mode !== 'thumb') continue;
    for (const run of f.code) {
      for (let a = run.start; a + 2 <= run.end; ) {
        const idiom = profile.idioms.levelIdiomAt(rom, a, run.end);
        if (idiom === undefined) {
          a += 2;
          continue;
        }
        votes.set(idiom.level, (votes.get(idiom.level) ?? 0) + 1);
        a += idiom.size;
      }
    }
  }
  return votes;
}

function idiomFinding(code: ModuleCode, rom: Rom, profile: CompilerProfile): Finding | undefined {
  const votes = [...levelVotes(rom, code.functions, profile)].sort((a, b) => compareCodeUnits(a[0], b[0]));
  if (votes.length > 1) {
    const counts = votes.map(([level, n]) => `${n} for ${level}`).join(', ');
    return {
      kind: 'mixed',
      why: `the idioms that tell the levels apart vote ${counts}: it may hold objects built at two levels (split it where they change), or one vote is a stray`,
    };
  }
  const [only] = votes;
  if (only === undefined || only[1] < profile.buildLevels.minVotes) return undefined;
  const [level, n] = only;
  return {
    kind: 'evidence',
    value: { cflags: [level], rule: 'level-idioms', evidence: `${n} idiom votes for ${level}, 0 against` },
  };
}

// ---------------------------------------------------------------------------------------------------
// The modules' verdicts.

/** The compiler and flags a module builds with now: its compiler (default `[build] compiler`), defaults, then cflags. */
function currentBuild(
  module: ModuleConfig,
  config: Pick<RomliftConfig, 'build'>,
): { readonly compiler: BuildCompilerId; readonly flags: readonly string[] } {
  const compiler = module.compiler ?? config.build.compiler;
  return { compiler, flags: [...(buildCompilerOf(compiler)?.flags ?? []), ...(module.cflags ?? [])] };
}

/** The keys `evidence` changes against the module's default build (no `compiler` nor `cflags` in its config). */
function changedKeys(
  evidence: Evidence,
  config: Pick<RomliftConfig, 'build'>,
): { readonly compiler?: BuildCompilerId; readonly cflags?: readonly string[] } {
  const compiler = evidence.compiler !== undefined && evidence.compiler !== config.build.compiler;
  const defaults = buildCompilerOf(evidence.compiler ?? config.build.compiler)?.flags ?? [];
  const flags =
    optimisationLevel([...defaults, ...evidence.cflags]) !== optimisationLevel(defaults) ||
    evidence.cflags.some((f) => !LEVEL.test(f) && !defaults.includes(f));
  return {
    ...(compiler && evidence.compiler !== undefined ? { compiler: evidence.compiler } : {}),
    ...(flags ? { cflags: evidence.cflags } : {}),
  };
}

/** Whether the module's build gives what `evidence` shows: the same level and, when it names one, the same compiler. */
function agrees(
  evidence: Evidence,
  build: { readonly compiler: BuildCompilerId; readonly flags: readonly string[] },
): boolean {
  if (evidence.compiler !== undefined && evidence.compiler !== build.compiler) return false;
  return optimisationLevel(evidence.cflags) === optimisationLevel(build.flags);
}

/** The libraries a module can be tied to: those placed, those modules name, those inferred. */
function locatedLibraries(
  config: Pick<RomliftConfig, 'modules'>,
  regions: readonly LibraryRegion[],
  inferred: readonly string[],
): ReadonlySet<string> {
  return new Set([
    ...regions.map((r) => r.library),
    ...config.modules.flatMap((m) => (m.library === undefined ? [] : [m.library])),
    ...inferred,
  ]);
}

function unlocatedNote(id: LibraryIdString, cx: LibraryContext): Diagnostic {
  const build = cx.files
    .find((f) => f.library === id.family.library)
    ?.versions.find((v) => v.idString === id.id)?.build;
  const compiler = registered(build?.compiler);
  const cflags = build?.cflags ?? id.family.cflags;
  const keys = [
    ...(compiler === undefined ? [] : [`compiler = ${JSON.stringify(compiler)}`]),
    `cflags = [${cflags.map((f) => JSON.stringify(f)).join(', ')}]`,
  ].join(' and ');
  return diagnostic(
    WorkflowCodes,
    'I_LIBRARY_BUILD_UNLOCATED',
    `the ROM holds ${id.id} at ${hexAddr(id.addr)}, ${id.family.description}, built at ${flagsText(compiler, cflags)}; no signature placed its code and no module names ${id.family.library}, so no module is given its flags: if a c module holds it, give that module ${keys}`,
    { addr: id.addr },
  );
}

/** The build flags the ROM shows for the config's `c` modules (the header's rules), with the reports. */
export function inferBuildFlags(inputs: BuildFlagsInputs): BuildFlagsResult {
  const { rom, profile, config } = inputs;
  const families = inputs.families ?? LIBRARY_ID_FAMILIES;
  const cx: LibraryContext = {
    regions: inputs.regions ?? [],
    files: inputs.files ?? [],
    ids: libraryIdStrings(rom, families),
    families,
  };
  const inferred: ModuleBuildFlags[] = [];
  const diagnostics: Diagnostic[] = [];
  const libraries: string[] = [];
  for (const code of moduleCode(inputs)) {
    const { module } = code;
    const explicit = module.compiler !== undefined || module.cflags !== undefined;
    const library = libraryFinding(code, cx);
    const finding = library ?? framePointerFinding(code, rom, profile) ?? idiomFinding(code, rom, profile);
    if (finding === undefined) continue;
    const at = { addr: module.start };
    if (finding.kind === 'mixed') {
      if (!explicit)
        diagnostics.push(
          diagnostic(
            WorkflowCodes,
            'I_BUILD_FLAGS_MIXED',
            `the c module ${module.name} gets no inferred build flags: ${finding.why}`,
            at,
          ),
        );
      continue;
    }
    const evidence = finding.value;
    if (evidence.rule === 'library' && module.library !== undefined) libraries.push(module.library);
    const now = currentBuild(module, config);
    if (agrees(evidence, now)) continue;
    if (explicit) {
      diagnostics.push(
        diagnostic(
          WorkflowCodes,
          'W_BUILD_FLAGS_DISAGREE',
          `romlift.toml builds the c module ${module.name} with ${flagsText(now.compiler, [optimisationLevel(now.flags)])}, but its code shows ${flagsText(evidence.compiler, evidence.cflags)} (${evidence.evidence}); the config is kept`,
          at,
        ),
      );
      continue;
    }
    const keys = changedKeys(evidence, config);
    if (keys.compiler === undefined && keys.cflags === undefined) continue;
    inferred.push({
      module: module.name,
      start: module.start,
      ...keys,
      rule: evidence.rule,
      evidence: evidence.evidence,
    });
  }
  const located = locatedLibraries(config, cx.regions, libraries);
  const noted = new Set<string>();
  for (const id of cx.ids) {
    if (located.has(id.family.library) || noted.has(id.id)) continue;
    noted.add(id.id);
    diagnostics.push(unlocatedNote(id, cx));
  }
  return { inferred, diagnostics };
}

/** The modules of `config` with `inferred`'s keys set (what init writes, D126). */
export function withBuildFlags<C extends Pick<RomliftConfig, 'modules'>>(
  config: C,
  inferred: readonly ModuleBuildFlags[],
): C {
  if (inferred.length === 0) return config;
  const byStart = new Map(inferred.map((b) => [b.start, b] as const));
  return {
    ...config,
    modules: config.modules.map((m) => {
      const b = byStart.get(m.start);
      if (b === undefined) return m;
      return {
        ...m,
        ...(b.compiler === undefined ? {} : { compiler: b.compiler }),
        ...(b.cflags === undefined ? {} : { cflags: b.cflags }),
      };
    }),
  };
}

/** One module's inferred flags as a message spells them: `eeprom: -O1 (EEPROM_V124: Nintendo's EEPROM library)`. */
export function buildFlagsText(b: ModuleBuildFlags): string {
  return `${b.module}: ${flagsText(b.compiler, b.cflags ?? [])} (${b.evidence})`;
}

/** I_BUILD_FLAGS_INFERRED for each module init gave flags (D126). */
export function inferredNotes(inferred: readonly ModuleBuildFlags[]): readonly Diagnostic[] {
  return inferred.map((b) => diagnostic(WorkflowCodes, 'I_BUILD_FLAGS_INFERRED', buildFlagsText(b), { addr: b.start }));
}

/** The most function names a W_BUILD_FLAGS_DECOMPILED message lists. */
const NAMED_FUNCTIONS = 5;

/**
 * What to know before building the `inferred` modules with their new flags (D129). Below -O2, agbcc and old_agbcc also
 * write each address a function loads into .rodata, which the linker script places only in a data range. So for the
 * modules given -O0 or -O1 that have no `data_start`: W_BUILD_FLAGS_DECOMPILED for each whose C file defines functions
 * (`decompiled`, by module name; the flags change what that C compiles to, too), and one I_BUILD_FLAGS_DATA_RANGE
 * naming the others, whose functions are all INCLUDE_ASM.
 */
export function dataRangeNotes(
  inferred: readonly ModuleBuildFlags[],
  config: Pick<RomliftConfig, 'modules'>,
  decompiled: ReadonlyMap<string, readonly string[]> = new Map(),
): readonly Diagnostic[] {
  const ranged = new Set(config.modules.filter((m) => m.dataStart !== undefined).map((m) => m.start));
  const low = inferred.filter(
    (b) => b.cflags !== undefined && ['-O0', '-O1'].includes(optimisationLevel(b.cflags)) && !ranged.has(b.start),
  );
  const holdsC = (b: ModuleBuildFlags): boolean => (decompiled.get(b.module) ?? []).length > 0;
  const warnings = low.filter(holdsC).map((b) => {
    const names = decompiled.get(b.module) ?? [];
    const more = names.length > NAMED_FUNCTIONS ? ` and ${names.length - NAMED_FUNCTIONS} more` : '';
    return diagnostic(
      WorkflowCodes,
      'W_BUILD_FLAGS_DECOMPILED',
      `${cSourceOf(`${b.module}.c`)} already defines ${names.slice(0, NAMED_FUNCTIONS).join(', ')}${more} in C, matched with other flags than ${flagsText(b.compiler, b.cflags ?? [])}: with these it may stop matching, and a function that loads an address then also defines read-only data, which fails the link until the module has data_start. Put back the INCLUDE_ASM line of a function that no longer builds, or give the module a data range (AGENTS.md, "Data defined in C")`,
      { addr: b.start },
    );
  });
  const quiet = low.filter((b) => !holdsC(b));
  const [first] = quiet;
  if (first === undefined) return warnings;
  const modules = quiet.map((b) => b.module).join(', ');
  return [
    ...warnings,
    diagnostic(
      WorkflowCodes,
      'I_BUILD_FLAGS_DATA_RANGE',
      `${modules}: at -O0 and -O1 the compiler also writes each address a function loads into read-only data, so once you decompile such a function its module needs data_start (AGENTS.md, "Data defined in C"); nothing to do while it is INCLUDE_ASM`,
      { addr: first.start },
    ),
  ];
}

/** The build proposals of `update` (D126): one per inferred module. */
export function buildProposals(inferred: readonly ModuleBuildFlags[]): readonly Proposal[] {
  return inferred.map(
    (b): Proposal => ({
      kind: 'build',
      module: b.module,
      start: b.start,
      ...(b.compiler === undefined ? {} : { compiler: b.compiler }),
      ...(b.cflags === undefined ? {} : { cflags: b.cflags }),
      evidence: b.evidence,
      source: { kind: 'build', rule: b.rule },
    }),
  );
}
