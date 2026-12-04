// g1.corpus (architecture §5, §13): the `as` round-trip corpus, every check of the five gates it merges (D127):
//
//   thumb     every printed Thumb mnemonic of the corpus (all 65,536 halfwords) assembles with arm-none-eabi-as to its
//             own bytes; the raw count per RawReason is recorded (was g1.thumb-roundtrip)
//   bl        every printed `bl` pair of the corpus (every prefix with boundary suffixes, the +-4 MiB extremes and a
//             seeded sample of 65,536) assembles to its own bytes (was g1.bl-sample)
//   arm       every printed ARM mnemonic of the corpus (each row's field classes at their boundaries, all 16 conditions,
//             the PC-relative extremes, and a seeded sample of at least 2^20 words) assembles to its own bytes, and every
//             ARM row the decoder can reach has a coverage entry recording which field classes were swept exhaustively
//             and which only sampled (was g1.arm-sample)
//   encoder   the in-process `assemble` produces the same bytes as arm-none-eabi-as for every text the printer emitted
//             in the corpus (was g1.encoder-agrees)
//   context   every PC-relative and branch form agrees with as at a 0-mod-4 and a 2-mod-4 address and at its offset
//             extremes (minimum, maximum, maximum + 1 falling back to raw), under the shared dialect preamble (was
//             g1.context-corpus)
//
// Every check runs and every failure is reported, so one gate run says all that the five said.
//
// FROZEN input: romlift/corpus-summary@1, the last stdout line of `npm run corpus -- --json --reuse`
// (exit 0 when every section agrees, 1 when one does not; both print the summary). This gate reads
// {schema, inputsDigest, options.armSample, sections.{thumb, bl, arm}.{cases, mnemonic, raw, agree, disagree, rawByReason,
// examples}, sections.arm.coverage{<specId>: {exhaustive[], sampled[]}}, encoderAgrees.{checked, disagree, examples},
// context.{checked, disagree, alignments[], extremes, examples}}.
//
// The ARM rows are enumerated through the public decoder: one word per (bits 27..20, bits 7..4) bucket
// key under four fills of the other bits, which reaches every row the decode buckets can select.
import { type ExecResult, type GateContext, byCodeUnit, gate, withLock } from './gate.ts';

type RawReason = 'undefined' | 'unpredictable' | 'sbz-set' | 'as-alias' | 'no-roundtrip';
const RAW_REASONS: readonly RawReason[] = ['undefined', 'unpredictable', 'sbz-set', 'as-alias', 'no-roundtrip'];

interface CorpusSection {
  readonly cases: number;
  readonly mnemonic: number;
  readonly raw: number;
  readonly agree: number;
  readonly disagree: number;
  readonly rawByReason: Readonly<Partial<Record<RawReason, number>>>;
  readonly examples: readonly unknown[];
}

interface ArmCoverage {
  readonly exhaustive: readonly string[];
  readonly sampled: readonly string[];
}

interface CorpusSummary {
  readonly schema: string;
  readonly inputsDigest: string;
  readonly options: { readonly armSample: number };
  readonly sections: {
    readonly thumb: CorpusSection;
    readonly bl: CorpusSection;
    readonly arm: CorpusSection & { readonly coverage: Readonly<Record<string, ArmCoverage>> };
  };
  readonly encoderAgrees: {
    readonly checked: number;
    readonly disagree: number;
    readonly examples: readonly unknown[];
  };
  readonly context: {
    readonly checked: number;
    readonly disagree: number;
    readonly alignments: readonly string[];
    readonly extremes: number;
    readonly examples: readonly unknown[];
  };
}

/** The slice of `@match-kit/isa/armv4t` this gate calls. */
type Decode = (
  mode: 'thumb' | 'arm',
  word: number,
  addr: number,
) => { readonly specId: string; readonly flow: { readonly kind: string } } | undefined;
type SpecOf = (id: string) => { readonly id: string; readonly mode: string } | undefined;

const THUMB_CASES = 65536;
const BL_CASES = 65536;
const ARM_SAMPLE_FLOOR = 1 << 20;
const FILLS: readonly number[] = [0x00000000, 0x000fff0f, 0x0005a50a, 0x000a5a05];
const ALIGNMENTS: readonly string[] = ['0-mod-4', '2-mod-4'];

function tail(run: ExecResult, lines = 30): string {
  return `${run.stdout}${run.stderr}`.trimEnd().split('\n').slice(-lines).join('\n');
}

/**
 * The corpus summary. `--reuse` regenerates only a stale corpus; the lock keeps gates that node:test runs in parallel
 * processes from regenerating it at the same time.
 */
async function corpusSummary(cx: GateContext): Promise<CorpusSummary> {
  const run = await withLock('corpus', () => cx.npm('corpus', ['--json', '--reuse']));
  if (run.code !== 0 && run.code !== 1)
    throw new Error(`npm run corpus -- --json --reuse exited ${run.code}:\n${tail(run)}`);
  const summary = cx.lastJson<CorpusSummary>(run.stdout);
  if (summary.schema !== 'romlift/corpus-summary@1') {
    throw new Error(`npm run corpus printed schema '${String(summary.schema)}', expected 'romlift/corpus-summary@1'`);
  }
  cx.digest('corpus', summary.inputsDigest);
  return summary;
}

function examples(list: readonly unknown[]): string {
  return JSON.stringify(list.slice(0, 5));
}

function rawCounts(section: CorpusSection): string {
  return RAW_REASONS.map((reason) => `${reason} ${section.rawByReason[reason] ?? 0}`).join(', ');
}

/** Every printed mnemonic of the section assembles to its own bytes. */
function assertSection(name: string, section: CorpusSection, minCases: number): string {
  if (section.cases < minCases)
    throw new Error(`the ${name} corpus has ${section.cases} cases, expected at least ${minCases}`);
  if (section.mnemonic <= 0) throw new Error(`the ${name} corpus printed no mnemonic`);
  if (section.disagree !== 0) {
    throw new Error(
      `${section.disagree} of ${section.mnemonic} printed ${name} mnemonics do not assemble to their bytes; first: ${examples(section.examples)}`,
    );
  }
  return `${name}: ${section.cases} cases, ${section.mnemonic} mnemonics, ${section.agree} agree, 0 disagree; raw ${section.raw} (${rawCounts(section)})`;
}

/** The ids of the ARM rows the decoder selects for some word, invalid decodings excluded. */
function reachableArmRows(decode: Decode): readonly string[] {
  const ids = new Set<string>();
  for (let high = 0; high < 0x100; high++) {
    for (let low = 0; low < 0x10; low++) {
      for (const fill of FILLS) {
        const word = (0xe0000000 | (high << 20) | (low << 4) | fill) >>> 0;
        const insn = decode('arm', word, 0x08000000);
        if (insn !== undefined && insn.flow.kind !== 'invalid' && insn.specId.startsWith('arm.')) ids.add(insn.specId);
      }
    }
  }
  return [...ids].sort(byCodeUnit);
}

/** The ARM section and its per-row coverage (was g1.arm-sample). */
function checkArm(cx: GateContext, summary: CorpusSummary): void {
  const arm = summary.sections.arm;
  const sample = summary.options.armSample;
  if (!(sample >= ARM_SAMPLE_FLOOR))
    throw new Error(`the ARM sample is ${sample} words, expected at least 2^20 = ${ARM_SAMPLE_FLOOR}`);
  cx.note(assertSection('arm', arm, sample));

  const specOf = cx.need<SpecOf>('specOf');
  const covered = Object.keys(arm.coverage).sort(byCodeUnit);
  if (covered.length === 0) throw new Error('the ARM corpus records no per-row coverage');
  const unknown = covered.filter((id) => {
    try {
      const spec = specOf(id);
      return spec === undefined || spec.id !== id || spec.mode !== 'arm';
    } catch {
      return true;
    }
  });
  if (unknown.length > 0)
    throw new Error(`coverage names ids that are not ARM rows: ${unknown.slice(0, 10).join(', ')}`);
  const reachable = reachableArmRows(cx.need<Decode>('decode'));
  const missing = reachable.filter((id) => arm.coverage[id] === undefined);
  if (missing.length > 0)
    throw new Error(`${missing.length} decodable ARM rows have no coverage entry: ${missing.slice(0, 10).join(', ')}`);
  // A raw-only row with no fields (arm.nv, arm.undefined) has nothing to sweep, so its entry is empty;
  // it decodes only as invalid, so only the rows decode can select must record a field class.
  const fieldless = (id: string): boolean =>
    (arm.coverage[id]?.exhaustive.length ?? 0) + (arm.coverage[id]?.sampled.length ?? 0) === 0;
  const empty = reachable.filter(fieldless);
  if (empty.length > 0)
    throw new Error(
      `${empty.length} decodable ARM rows record no covered field class: ${empty.slice(0, 10).join(', ')}`,
    );
  const rawOnly = covered.filter(fieldless);
  if (rawOnly.length > 0) cx.note(`fieldless raw-only arm rows: ${rawOnly.join(' ')}`);

  let exhaustive = 0;
  let sampled = 0;
  const sampledOnly: string[] = [];
  for (const id of covered) {
    const entry = arm.coverage[id];
    if (entry === undefined) continue;
    exhaustive += entry.exhaustive.length;
    sampled += entry.sampled.length;
    if (entry.sampled.length > 0) sampledOnly.push(`${id}[${entry.sampled.join(',')}]`);
  }
  cx.note(
    `arm coverage: ${covered.length} rows (${reachable.length} reachable by decode), ${exhaustive} field classes exhaustive, ${sampled} only sampled`,
  );
  if (sampledOnly.length > 0) cx.note(`arm classes covered only by sampling: ${sampledOnly.join(' ')}`);
}

/** `assemble` against `as` (was g1.encoder-agrees). */
function checkEncoder(cx: GateContext, summary: CorpusSummary): void {
  const { encoderAgrees } = summary;
  if (encoderAgrees.checked <= 0) throw new Error('no printed text was checked against assemble');
  if (encoderAgrees.disagree !== 0) {
    throw new Error(
      `assemble differs from as on ${encoderAgrees.disagree} of ${encoderAgrees.checked} texts; first: ${examples(encoderAgrees.examples)}`,
    );
  }
  cx.note(`assemble equals as on all ${encoderAgrees.checked} printed texts`);
}

/** The address-dependent forms (was g1.context-corpus). */
function checkContext(cx: GateContext, summary: CorpusSummary): void {
  const { context } = summary;
  const absent = ALIGNMENTS.filter((alignment) => !context.alignments.includes(alignment));
  if (absent.length > 0)
    throw new Error(
      `the context corpus lacks the ${absent.join(' and ')} alignment (has ${context.alignments.join(', ')})`,
    );
  if (context.extremes <= 0) throw new Error('the context corpus checked no offset extreme');
  if (context.checked <= 0) throw new Error('the context corpus checked no address-dependent form');
  if (context.disagree !== 0) {
    throw new Error(
      `${context.disagree} of ${context.checked} address-dependent forms disagree with as; first: ${examples(context.examples)}`,
    );
  }
  cx.note(
    `context: ${context.checked} forms at ${context.alignments.join(', ')}, ${context.extremes} offset extremes, 0 disagree`,
  );
}

gate({
  id: 'g1.corpus',
  phase: 1,
  tier: 'ci',
  inputs: ['toolchain'],
  needs: ['decode', 'encode', 'format', 'parse', 'assemble', 'roundTrips', 'specOf', 'DIALECT', 'assembleWithBinutils'],
  async run(cx) {
    const summary = await corpusSummary(cx);
    const checks: readonly (readonly [string, () => void])[] = [
      ['thumb', () => cx.note(assertSection('thumb', summary.sections.thumb, THUMB_CASES))],
      ['bl', () => cx.note(assertSection('bl', summary.sections.bl, BL_CASES))],
      ['arm', () => checkArm(cx, summary)],
      ['encoder', () => checkEncoder(cx, summary)],
      ['context', () => checkContext(cx, summary)],
    ];
    const failures: string[] = [];
    for (const [name, check] of checks) {
      try {
        check();
      } catch (error) {
        failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (failures.length > 0) throw new Error(`the corpus fails: ${failures.join(' | ')}`);
  },
});
