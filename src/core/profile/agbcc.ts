// The agbcc profile: the proof of concept's numbers (romlift-poc/src/analysis.ts) and its call order of
// every rule slot (D12, D48). Changing a number or an order here is a reviewed diff with its bench diff.
import type { Insn } from '@match-kit/isa/armv4t';

import { registerEffect } from '../../foundation/isa.ts';
import { contains, u16, u32 } from '../../foundation/rom/rom.ts';
import type { Rom, RomBytes } from '../../foundation/rom/rom.ts';
import type { Addr, Mode } from '../../foundation/rom/span.ts';
import type { BlSite, CompilerProfile, JumpTableMatch, LevelIdiom, Pipeline, ReadingSummary } from './types.ts';

/** The proof of concept's call order of every rule (§4.1): each analysis rule id in exactly one slot. */
export const AGBCC_PIPELINE: Pipeline = {
  // run(): the cartridge entry, then the Thumb pointers of the startup code; then what the project lists.
  seed: ['seed.rom-entry', 'seed.startup-pointer', 'seed.listed', 'seed.override'],
  // pointerCandidates(): the pool list, then the data list filtered by it.
  harvest: ['seed.pool-pointer', 'seed.data-pointer'],
  // accept(): calls, then veneers, then ARM adr targets, in push order; then the entries of code copied to IWRAM (D60 e).
  queue: ['seed.call', 'seed.veneer', 'seed.adr', 'seed.ram-copy'],
  walk: [
    'walk.pc-load-is-pool',
    'walk.table-by-register',
    'walk.mov-lr-pc-bx-is-call',
    'walk.mov-pc-without-table',
    'walk.bx-pc-veneer',
    'walk.inline-arm-switch',
    'walk.branch-into-function',
    'walk.trailing-zero-padding',
    'walk.noreturn-call-before-noncode',
    'walk.swi-before-noncode',
  ],
  // settle(): the verdict ladder in order, then the refinement of calls that never return.
  bl: [
    'bl.self-or-accepted',
    'bl.target-before-entry',
    'bl.near-is-call',
    'bl.target-inside-caller',
    'bl.target-has-prologue',
    'bl.target-beyond-callee',
    'bl.target-pops-unpushed-frame',
    'bl.noreturn-before-noncode',
  ],
  // whyInvalid(), in its order.
  validity: [
    'valid.in-rom-unclaimed',
    'valid.decodes',
    'valid.balanced-stack',
    'valid.returns-or-prologue',
    'valid.no-claimed-code',
    'valid.pool-not-code',
    'valid.not-pointer-table',
    'valid.dense',
    'valid.calls-code',
  ],
  // acceptable(), in its order; then the tiny-candidate veto of thumbCandidate().
  accept: [
    'accept.tiles-after-accepted',
    'accept.prologue-and-loaded',
    'accept.prologue-and-end-anchored',
    'accept.pointer-table-run',
    'accept.prologue-and-calls-accepted',
    'accept.tiny-anchored-at-start',
  ],
  // claim(): pools in the extent, pools beyond it, then the dead bytes of a dense extent.
  claim: ['claim.adjacent-pools', 'claim.far-pools', 'claim.dead-code-in-extent'],
  gap: {
    absorb: 'gap.adr-block-absorb',
    head: 'gap.tiled-hole',
    forward: { thumb: 'gap.forward-chain', arm: 'gap.arm-scan', after: ['gap.tiled-hole-inner'] },
    prefer: 'gap.arm-over-prologueless-thumb',
    skip: 'gap.skip-padding-and-pointers',
    endAnchor: 'gap.end-anchor',
    backward: 'gap.backward-prologue-chain',
  },
  region: ['region.startup', 'region.padding', 'region.data-after-code'],
  passes: ['patient', 'impatient'],
};

const FAR_JUMP = { minDistance: 1536, requiresPushedLr: false } as const;
const TABLE_JUMP = { maxBaseDistance: 0x400, maxEntries: 2048, maxTargetSpan: 0x10000 } as const;

/** Thumb `push {.., lr}`: the high byte of the halfword is 0xB5. */
function pushLr(rom: Rom, a: Addr): boolean {
  return contains(rom, a, 2) && (u16(rom, a) & 0xff00) === 0xb500;
}

function isPrologue(rom: Rom, a: Addr, mode: Mode): boolean {
  if (mode === 'thumb') return pushLr(rom, a) && (a & 3) === 0;
  return (a & 3) === 0 && contains(rom, a, 4) && (u32(rom, a) & 0xffff4000) >>> 0 === 0xe92d4000;
}

/** The proof of concept's padding: a zero byte, or a byte of a 0x46C0 halfword (`mov r8, r8`). */
function isPadding(rom: Rom, a: Addr): boolean {
  if (!contains(rom, a)) return false;
  const even = a - (a & 1);
  const b = rom.bytes;
  const off = a - rom.base;
  if ((b[off] ?? 1) === 0) return true;
  return contains(rom, even, 2) && b[even - rom.base] === 0xc0 && b[even - rom.base + 1] === 0x46;
}

/** A word the jump may index: a word-aligned ROM address just ahead of the jump at `pc`. */
function isTableBase(rom: RomBytes, v: number, pc: Addr): boolean {
  return contains(rom, v) && (v & 3) === 0 && v - pc > 0 && v - pc < TABLE_JUMP.maxBaseDistance;
}

/**
 * The register that reaches the jump, followed back through the run: through moves, adds and the word
 * load of the table slot to the pc-relative loads that set it, nearest first. The first of those loads
 * whose word is a table base names the table; a register written any other way (a constant, other
 * arithmetic, a call) is no longer followed, and the search ends when no register is.
 */
function tableBase(
  insns: readonly Insn[],
  cursor: number,
  rom: RomBytes,
): { readonly base: Addr; readonly load: Addr } | undefined {
  const jump = insns[cursor];
  if (jump === undefined || jump.flow.kind !== 'indirect') return undefined;
  let tracked = 1 << jump.flow.reg;
  for (let i = cursor - 1; i >= 0 && tracked !== 0; i--) {
    const insn = insns[i];
    if (insn === undefined) continue;
    if (insn.flow.kind === 'pool-load') {
      const rd = insn.flow.rd;
      if ((tracked & (1 << rd)) === 0) continue;
      tracked &= ~(1 << rd);
      if (contains(rom, insn.flow.pool, 4) && isTableBase(rom, u32(rom, insn.flow.pool), jump.addr))
        return { base: u32(rom, insn.flow.pool), load: insn.addr };
      continue;
    }
    const effect = registerEffect(insn);
    if ((effect.writes & tracked) === 0) continue;
    tracked &= ~effect.writes;
    for (const r of effect.from) tracked |= 1 << r;
  }
  return undefined;
}

/**
 * agbcc's switch: the table base the jump register is followed back to (tableBase), then the words from
 * that base while each is an even ROM address near the jump and the slot stays below the lowest target
 * past the base.
 */
function matchTableJump(insns: readonly Insn[], cursor: number, rom: RomBytes): JumpTableMatch | undefined {
  const jump = insns[cursor];
  const found = tableBase(insns, cursor, rom);
  if (jump === undefined || found === undefined) return undefined;
  const { base, load } = found;
  const pc = jump.addr;
  const targets: Addr[] = [];
  let lowest: Addr | undefined;
  while (targets.length < TABLE_JUMP.maxEntries) {
    const slot = base + 4 * targets.length;
    if ((lowest !== undefined && slot >= lowest) || slot + 4 > rom.end) break;
    const t = u32(rom, slot);
    if (!contains(rom, t) || (t & 1) !== 0 || Math.abs(t - pc) > TABLE_JUMP.maxTargetSpan) break;
    targets.push(t);
    if (t > base && (lowest === undefined || t < lowest)) lowest = t;
  }
  return targets.length === 0 ? undefined : { base, targets, load };
}

// ---------------------------------------------------------------------------------------------------
// The optimisation levels (D126): measured by compiling the same source at -O1 and -O2 with agbcc, and on 1,771
// objects of eight agbcc decomps whose levels their Makefiles give.

/** `mov r7, sp` (high-register mov, Rd r7, Rm sp). */
const MOV_R7_SP = 0x466f;
/** `add r7, sp, #0`. */
const ADD_R7_SP_0 = 0xaf00;

/** Whether the Thumb halfword at `a` starts a `bl` pair (prefix then suffix). */
function blPairAt(rom: Rom, a: Addr, end: Addr): boolean {
  return a + 4 <= end && (u16(rom, a) & 0xf800) === 0xf000 && (u16(rom, a + 2) & 0xf800) === 0xf800;
}

/** agbcc at -O0 keeps a frame pointer: `push {r7, lr}` (or more), then `mov r7, sp` or `add r7, sp, #0`. */
function setsFramePointer(rom: Rom, entry: Addr, end: Addr, insns: number): boolean {
  let a = entry;
  for (let n = 0; n < insns && a + 2 <= end && contains(rom, a, 2); n++) {
    const h = u16(rom, a);
    if (h === MOV_R7_SP || h === ADD_R7_SP_0) return true;
    a += blPairAt(rom, a, end) ? 4 : 2;
  }
  return false;
}

/** A format-4 ALU instruction `op rd, rs` of a low register pair: its opcode bits, rs and rd. */
function alu(h: number): { readonly op: number; readonly rs: number; readonly rd: number } {
  return { op: h & 0xffc0, rs: (h >> 3) & 7, rd: h & 7 };
}

const BICS = 0x4380;
const CMN = 0x42c0;
const NEGS = 0x4240;
const ANDS = 0x4000;
const CMP = 0x4280;

/**
 * `x & ~k` and `x == -k` (D126): agbcc -O1 writes `movs t, #k; bics x, t` and `movs t, #k; cmn x, t`, -O2 `movs t, #k;
 * negs t, t; ands x, t` and `movs t, #k; negs t, t; cmp x, t`. `t` is the movs register, and never `x`. It is the
 * second operand of bics, cmn and cmp (and negs's both). `ands` is commutative, so -O2 writes it either way: `ands x,
 * t` when the result stays in x's register, `ands t, x` when x is still needed or the result belongs elsewhere
 * (`int f(int x) { return x & ~3; }` is `adds r1, r0, #0; movs r0, #4; negs r0, r0; ands r0, r1`); both orders are the
 * -O2 spelling.
 */
function levelIdiomAt(rom: Rom, a: Addr, end: Addr): LevelIdiom | undefined {
  if (a + 4 > end || !contains(rom, a, 4)) return undefined;
  const first = u16(rom, a);
  if ((first & 0xf800) !== 0x2000) return undefined;
  const t = (first >> 8) & 7;
  const second = alu(u16(rom, a + 2));
  if ((second.op === BICS || second.op === CMN) && second.rs === t && second.rd !== t)
    return { level: '-O1', operation: second.op === BICS ? 'and-not' : 'equals-negative', size: 4 };
  if (second.op !== NEGS || second.rs !== t || second.rd !== t || a + 6 > end || !contains(rom, a + 4, 2))
    return undefined;
  const third = alu(u16(rom, a + 4));
  if ((third.op === ANDS || third.op === CMP) && third.rs === t && third.rd !== t)
    return { level: '-O2', operation: third.op === ANDS ? 'and-not' : 'equals-negative', size: 6 };
  if (third.op === ANDS && third.rd === t && third.rs !== t) return { level: '-O2', operation: 'and-not', size: 6 };
  return undefined;
}

function matchFarJump(site: BlSite, caller: ReadingSummary): boolean {
  if (Math.abs(site.target - site.site) < FAR_JUMP.minDistance) return false;
  return !FAR_JUMP.requiresPushedLr || caller.prologue;
}

export const AGBCC: CompilerProfile = {
  id: 'agbcc',
  pipeline: AGBCC_PIPELINE,
  // agbcc needs bl as a jump only beyond `b` range; the shortest seen in five ROMs is 1,960 bytes.
  farJump: FAR_JUMP,
  tableJump: TABLE_JUMP,
  density: { minHoles: 8, holeShift: 4 },
  pointerTableRun: 3,
  tinyFunctionInsns: 3,
  pointerWords: { minPointers: 4, minShare: 0.25 },
  anchorSlack: 3,
  extentPoolGap: 8,
  // seed.ram-copy (D60 e), both windows set from the tuning set's distribution with a stated margin, not
  // derived from a codegen property (an argument can take any number of instructions); measured with the
  // straight-line argument scan, one count per call or load site. argInsns: the shortest window that
  // recovers all three arguments of each of the 15 copy calls seed.ram-copy recognises on the six tuning
  // ROMs (fe7j 2, klonoa 1, pokeemerald 1, sa2 3, sa3 5, tmc 3) is 3 (6 calls), 4 (2), 6 (6, the m4a
  // CpuSet on every ROM) or 7 (1, a size computed as the difference of two pool literals behind a cmp; beq
  // guard), 6 + 2 + 6 + 1 = 15; the window is the maximum plus five, 12, so the tuning set's longest setup
  // is not its edge (7, 8, 12 and 16 give the same functions on all six; 6 loses tmc's 4,956-byte block).
  // Fixture ram-copy-setup-bound has a setup of exactly 12, so 11 fails it. jumpInsns: from an IWRAM
  // pointer load to the jump through it, the 46 load sites the rule finds on the six (fe7j 1, klonoa 1,
  // pokeemerald 1, sa2 2, sa3 2, tmc 39) take 1 (40), 2 (2), 3 (3) or 5 (1) instructions, 40 + 2 + 3 + 1
  // = 46; the window is 8, the maximum plus three. Only jumps at 1 decide a function on the six (1 to 16
  // give the same functions); the unit test pins 8 (found) and 7 (missed) on a jump 8 instructions out.
  ramCopy: { argInsns: 12, jumpInsns: 8 },
  gapScan: {
    backwardWindow: 4096,
    fillSlack: 3,
    armFrontPoolWords: 16,
    armMinInsnsForSkip: 16,
    prologueDistance: 4096,
    minInsns: 3,
  },
  // agbcc emits `.align 2, 0` before every function and literal pool; hand-written Thumb may sit on 2.
  alignment: { thumbFunction: 2, armFunction: 4, cFunction: 4, pool: 4, object: 4 },
  // D126: -O0 keeps a frame pointer in every function, so half of a module's Thumb functions is a wide margin (an
  // -O2 function sets one up only to address a large frame); the frame is set within the first four instructions
  // (push, then mov r7, sp, after at most a sub sp and a push of the high registers). Two votes, all for one level:
  // on 1,771 built objects of eight agbcc games no decided object was wrong and none had votes for both levels.
  buildLevels: { framePointer: { cflags: ['-O0'], share: 0.5, insns: 4 }, minVotes: 2 },
  idioms: {
    isPrologue,
    opensWithPushLr: pushLr,
    isPadding,
    matchTableJump,
    matchFarJump,
    setsFramePointer,
    levelIdiomAt,
  },
};
