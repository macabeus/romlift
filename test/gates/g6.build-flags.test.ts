// g6.build-flags (D126): the build flags romlift infers on every tuning ROM, judged against what the reference decomps'
// own Makefiles build each object with. `npm run bench -- build-flags --json` makes each object of the reference map a
// `c` module and lists every one inferBuildFlags gives flags, then lists every module `init` gives flags with the
// objects it overlaps. Per ROM:
//
//   - every object of KNOWN below (an object the Makefile builds at another level than the default -O2, or with
//     another compiler) that REQUIRED names is given exactly its level and, where KNOWN names one, its compiler;
//   - every object given flags is one of KNOWN, with its level and compiler (when the inference names one), or an
//     unjudged object: one that is no C (a path under asm/ or data/, an archive member), whose level no Makefile states;
//     a C object KNOWN does not list builds at -O2 and must be given nothing;
//   - every init module given flags overlaps only objects that are KNOWN at that level or unjudged.
//
// KNOWN comes from the Makefiles of the reference checkouts (D126 lists them): kleod builds src/eeprom.c with
// old_agbcc -O1; tmc src/eeprom.c with -O1; FE7J src/irq.c, random.c, hardware.c, move-data.c and oam.c with -O0 and
// its SRAM library (hand asm in asm/agb-sram.s) with -O1; pokeemerald src/agb_flash*.c with -O1 and src/siirtc.c with
// -O0; sa2 and sa3 src/lib/agb_flash/*.c with -O1. An object of KNOWN that REQUIRED leaves out (sa2's and sa3's
// agb_flash_*.o, whose code no signature places and which hold no ID string of their own) may be given nothing.
//
// Expected output (bench/src/build-flags.ts):
//   npm run bench -- build-flags --json   exit 0; the last stdout line is
//   {"schema":"romlift/bench-build-flags@1","roms":[{"name","objects","inferred":[{"file","addr","compiler"?,"level",
//     "rule","evidence"}],"mixed","initModules","init":[{"module","objects","addr","compiler"?,"level","rule",
//     "evidence"}]}]}
import { type ExecResult, byCodeUnit, gate } from './gate.ts';

interface Inferred {
  readonly addr: string;
  readonly compiler?: string;
  readonly level: string;
  readonly rule: string;
  readonly evidence: string;
}

interface BuildFlagsRom {
  readonly name: string;
  readonly objects: number;
  readonly inferred: readonly (Inferred & { readonly file: string })[];
  readonly mixed: number;
  readonly initModules: number;
  readonly init: readonly (Inferred & { readonly module: string; readonly objects: readonly string[] })[];
}

interface Known {
  readonly level: string;
  readonly compiler?: string;
}

const O0: Known = { level: '-O0' };
const O1: Known = { level: '-O1' };

/** Per tuning ROM, the objects the Makefile builds otherwise than agbcc -O2 (the header's list). */
const KNOWN: Readonly<Record<string, Readonly<Record<string, Known>>>> = {
  fe7j: {
    'src/irq.o': O0,
    'src/random.o': O0,
    'src/hardware.o': O0,
    'src/move-data.o': O0,
    'src/oam.o': O0,
    'asm/agb-sram.o': O1,
  },
  klonoa: { 'src/eeprom.o': { level: '-O1', compiler: 'old_agbcc' } },
  pokeemerald: {
    'src/agb_flash.o': O1,
    'src/agb_flash_1m.o': O1,
    'src/agb_flash_mx.o': O1,
    'src/siirtc.o': O0,
  },
  sa2: {
    'src/lib/agb_flash/agb_flash.o': O1,
    'src/lib/agb_flash/agb_flash_512k.o': O1,
    'src/lib/agb_flash/agb_flash_le_512k.o': O1,
    'src/lib/agb_flash/agb_flash_mx_512k.o': O1,
  },
  sa3: {
    'src/lib/agb_flash/agb_flash.o': O1,
    'src/lib/agb_flash/agb_flash_1m.o': O1,
    'src/lib/agb_flash/agb_flash_le.o': O1,
    'src/lib/agb_flash/agb_flash_mx.o': O1,
    'src/lib/agb_flash/agb_flash_sst.o': O1,
  },
  tmc: { 'src/eeprom.o': O1 },
};

/** The objects of KNOWN that must be given their flags. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  fe7j: ['src/irq.o', 'src/random.o', 'src/hardware.o', 'src/move-data.o', 'src/oam.o', 'asm/agb-sram.o'],
  klonoa: ['src/eeprom.o'],
  pokeemerald: ['src/agb_flash.o', 'src/agb_flash_1m.o', 'src/agb_flash_mx.o', 'src/siirtc.o'],
  sa2: ['src/lib/agb_flash/agb_flash.o'],
  sa3: ['src/lib/agb_flash/agb_flash.o'],
  tmc: ['src/eeprom.o'],
};

/** An object no Makefile states a level for: no C (asm/, data/), or an archive member. */
function unjudged(file: string): boolean {
  return /(^|\/)(asm|data)\//.test(file) || file.endsWith(')');
}

function tail(run: ExecResult, lines = 30): string {
  return `${run.stdout}${run.stderr}`.trimEnd().split('\n').slice(-lines).join('\n');
}

function buildText(b: Pick<Inferred, 'compiler' | 'level'>): string {
  return `${b.compiler === undefined ? '' : `${b.compiler} `}${b.level}`;
}

/** Why `b`, given to `file`, is not what the ROM's KNOWN says, or undefined. */
function wrong(rom: string, file: string, b: Pick<Inferred, 'compiler' | 'level'>): string | undefined {
  const known = KNOWN[rom]?.[file];
  if (known === undefined)
    return unjudged(file) ? undefined : `${file} is built with agbcc -O2, but was given ${buildText(b)}`;
  if (known.level !== b.level || (b.compiler ?? 'agbcc') !== (known.compiler ?? 'agbcc'))
    return `${file} is built with ${known.compiler ?? 'agbcc'} ${known.level}, but was given ${buildText(b)}`;
  return undefined;
}

gate({
  id: 'g6.build-flags',
  phase: 6,
  tier: 'real',
  inputs: ['roms', 'elfs'],
  needs: ['inferBuildFlags', 'optimisationLevel', 'libraryIdStrings'],
  async run(cx) {
    const run = await cx.npm('bench', ['build-flags', '--json']);
    if (run.code !== 0) throw new Error(`bench build-flags --json exited ${run.code}:\n${tail(run)}`);
    const result = cx.lastJson<{ readonly schema: string; readonly roms: readonly BuildFlagsRom[] }>(run.stdout);
    if (result.schema !== 'romlift/bench-build-flags@1')
      throw new Error(`bench build-flags printed schema '${String(result.schema)}'`);
    const problems: string[] = [];
    for (const dataset of cx.datasets) {
      const rom = result.roms.find((r) => r.name === dataset.name);
      if (rom === undefined) {
        problems.push(`${dataset.name}: not judged`);
        continue;
      }
      const given = new Map(rom.inferred.map((b) => [b.file, b] as const));
      for (const file of REQUIRED[dataset.name] ?? []) {
        const b = given.get(file);
        if (b === undefined) problems.push(`${dataset.name}: ${file} was given no flags`);
      }
      for (const b of rom.inferred) {
        const why = wrong(dataset.name, b.file, b);
        if (why !== undefined) problems.push(`${dataset.name}: ${why} (${b.rule}: ${b.evidence})`);
      }
      for (const m of rom.init) {
        for (const file of m.objects) {
          const why = wrong(dataset.name, file, m);
          if (why !== undefined) problems.push(`${dataset.name}: init's ${m.module} over ${why}`);
        }
      }
      const known = Object.keys(KNOWN[dataset.name] ?? {}).sort(byCodeUnit);
      const missed = known.filter((f) => !given.has(f));
      cx.note(
        `${dataset.name}: ${rom.objects} objects, ${rom.inferred.length} given flags (${rom.inferred.filter((b) => unjudged(b.file) && KNOWN[dataset.name]?.[b.file] === undefined).length} unjudged), ${rom.mixed} mixed; ` +
          `${known.length - missed.length} of ${known.length} known objects given their flags${missed.length === 0 ? '' : ` (not ${missed.join(', ')})`}; ` +
          `init ${rom.init.length} of ${rom.initModules} modules given flags`,
      );
    }
    if (problems.length > 0) throw new Error(`build flags: ${problems.join('; ')}`);
  },
});
