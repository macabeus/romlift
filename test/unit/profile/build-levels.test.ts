// The optimisation-level idioms of the agbcc profile (D126), on synthetic Thumb halfwords: the frame pointer of -O0
// (`mov r7, sp` or `add r7, sp, #0` within the first instructions of an entry, a `bl` pair counted once) and the
// spellings of `x & ~k` and `x == -k` that tell -O1 from -O2, with the register checks that keep stray sequences out.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AGBCC } from '../../../src/core/profile/agbcc.ts';
import type { Rom } from '../../../src/foundation/rom/rom.ts';
import { romWith } from '../../helpers/analysis.ts';

const AT = 0x0800_0200;

/** Little-endian bytes of Thumb halfwords. */
function halves(...values: readonly number[]): Uint8Array {
  const out = new Uint8Array(2 * values.length);
  values.forEach((v, i) => new DataView(out.buffer).setUint16(2 * i, v, true));
  return out;
}

function romOf(...values: readonly number[]): Rom {
  return romWith([{ at: AT, bytes: halves(...values) }]);
}

const PUSH_R7_LR = 0xb580;
const MOV_R7_SP = 0x466f;
const ADD_R7_SP_0 = 0xaf00;
const SUB_SP_8 = 0xb082;
const NOP = 0x46c0;
const BL_HI = 0xf000;
const BL_LO = 0xf800;

/** `movs r<t>, #k`. */
const movs = (t: number, k: number): number => 0x2000 | (t << 8) | k;
/** Format-4 ALU `op rd, rs`. */
const alu = (op: number, rd: number, rs: number): number => op | (rs << 3) | rd;
const BICS = 0x4380;
const CMN = 0x42c0;
const NEGS = 0x4240;
const ANDS = 0x4000;
const CMP = 0x4280;

function framed(values: readonly number[], insns = AGBCC.buildLevels.framePointer.insns, end?: number): boolean {
  const rom = romOf(...values);
  return AGBCC.idioms.setsFramePointer(rom, AT, end ?? AT + 2 * values.length, insns);
}

test('the frame pointer: mov r7, sp or add r7, sp, #0 within the first four instructions', () => {
  assert.equal(framed([PUSH_R7_LR, MOV_R7_SP]), true);
  assert.equal(framed([PUSH_R7_LR, SUB_SP_8, ADD_R7_SP_0]), true);
  assert.equal(framed([PUSH_R7_LR, SUB_SP_8, NOP, MOV_R7_SP]), true);
  assert.equal(framed([PUSH_R7_LR, SUB_SP_8, NOP, NOP, MOV_R7_SP]), false, 'the fifth instruction is past the window');
  assert.equal(framed([PUSH_R7_LR, NOP]), false);
});

test('the frame pointer: a bl pair is one instruction', () => {
  assert.equal(framed([BL_HI, BL_LO, NOP, NOP, MOV_R7_SP]), true);
  assert.equal(framed([NOP, NOP, NOP, NOP, MOV_R7_SP]), false);
});

test('the frame pointer: read from the entry only, never past the end of its code run', () => {
  // A mov r7, sp in the middle of a function, at the fifth instruction or later, is no frame pointer of its entry.
  assert.equal(framed([PUSH_R7_LR, SUB_SP_8, NOP, NOP, NOP, NOP, MOV_R7_SP]), false);
  assert.equal(framed([PUSH_R7_LR, MOV_R7_SP], 4, AT + 2), false);
});

function idiom(...values: readonly number[]): ReturnType<typeof AGBCC.idioms.levelIdiomAt> {
  return AGBCC.idioms.levelIdiomAt(romOf(...values), AT, AT + 2 * values.length);
}

test('the level idioms: -O1 spells x & ~k with bics and x == -k with cmn', () => {
  assert.deepEqual(idiom(movs(1, 8), alu(BICS, 0, 1)), { level: '-O1', operation: 'and-not', size: 4 });
  assert.deepEqual(idiom(movs(2, 3), alu(CMN, 4, 2)), { level: '-O1', operation: 'equals-negative', size: 4 });
});

test('the level idioms: -O2 negates first, then ands or cmp', () => {
  assert.deepEqual(idiom(movs(1, 8), alu(NEGS, 1, 1), alu(ANDS, 0, 1)), {
    level: '-O2',
    operation: 'and-not',
    size: 6,
  });
  assert.deepEqual(idiom(movs(3, 1), alu(NEGS, 3, 3), alu(CMP, 5, 3)), {
    level: '-O2',
    operation: 'equals-negative',
    size: 6,
  });
});

// agbcc -O2 on `int f(int x) { return x & ~3; }`: adds r1, r0, #0; movs r0, #4; negs r0, r0; ands r0, r1; bx lr. The
// negated constant is the destination, since ands is commutative; -O1 writes movs r1, #3; bics r0, r1 for the same C.
test('the level idioms: -O2 writes ands in either operand order, cmp only with t second', () => {
  assert.deepEqual(idiom(movs(0, 4), alu(NEGS, 0, 0), alu(ANDS, 0, 1)), {
    level: '-O2',
    operation: 'and-not',
    size: 6,
  });
  assert.deepEqual(idiom(movs(2, 8), alu(NEGS, 2, 2), alu(ANDS, 2, 0)), {
    level: '-O2',
    operation: 'and-not',
    size: 6,
  });
  assert.equal(idiom(movs(0, 4), alu(NEGS, 0, 0), alu(CMP, 0, 1)), undefined, 'cmp t, x is not how x == -k is spelt');
  assert.equal(idiom(movs(0, 4), alu(NEGS, 0, 0), alu(ANDS, 0, 0)), undefined, 'ands t, t has no x');
  assert.equal(idiom(movs(0, 4), alu(NEGS, 0, 0), alu(ANDS, 2, 1)), undefined, 'ands of two other registers');
  // The -O1 spelling is unchanged: bics is not commutative, so only `bics x, t` is one.
  assert.equal(idiom(movs(1, 3), alu(BICS, 1, 0)), undefined, 'bics t, x is another operation');
});

test('the level idioms: the registers must agree, and t is never x', () => {
  assert.equal(idiom(movs(1, 8), alu(BICS, 0, 2)), undefined, 'bics reads another register than the movs wrote');
  assert.equal(idiom(movs(1, 8), alu(BICS, 1, 1)), undefined, 'x is t');
  assert.equal(idiom(movs(1, 8), alu(CMN, 1, 1)), undefined, 'x is t');
  assert.equal(idiom(movs(1, 8), alu(NEGS, 1, 2), alu(ANDS, 0, 1)), undefined, 'negs of another register');
  assert.equal(idiom(movs(1, 8), alu(NEGS, 2, 1), alu(ANDS, 0, 2)), undefined, 'negs into another register');
  assert.equal(idiom(movs(1, 8), alu(NEGS, 1, 1), alu(ANDS, 0, 2)), undefined, 'ands of another register');
  assert.equal(idiom(movs(1, 8), alu(NEGS, 1, 1), alu(CMP, 1, 1)), undefined, 'x is t');
  assert.equal(idiom(NOP, alu(BICS, 0, 1)), undefined, 'no movs');
  assert.equal(idiom(movs(1, 8), alu(ANDS, 0, 1)), undefined, 'ands without negs is neither level');
});

test('the level idioms: never past the end', () => {
  const rom = romOf(movs(1, 8), alu(NEGS, 1, 1), alu(ANDS, 0, 1));
  assert.equal(AGBCC.idioms.levelIdiomAt(rom, AT, AT + 4), undefined);
  assert.equal(AGBCC.idioms.levelIdiomAt(rom, AT, AT + 2), undefined);
});
