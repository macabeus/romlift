import assert from 'node:assert/strict';
import { test } from 'node:test';

import { displayTitle, parseHeader } from '../../../src/foundation/rom/header.ts';
import { syntheticRom } from './synthetic.ts';

test('parseHeader reads title, game code, maker code and version', () => {
  const bytes = syntheticRom({ title: 'POCKET DEMO', gameCode: 'APDJ', makerCode: '8P', version: 1 });
  assert.deepEqual(parseHeader(bytes), { title: 'POCKET DEMO', gameCode: 'APDJ', makerCode: '8P', version: 1 });
});

test('parseHeader trims trailing NULs and surrounding spaces', () => {
  const bytes = syntheticRom({ title: '  SPACED  \0\0', gameCode: 'AB\0\0' });
  const header = parseHeader(bytes);
  assert.equal(header.title, 'SPACED');
  assert.equal(header.gameCode, 'AB');
});

test('parseHeader uses the full 12-byte title and nothing beyond it', () => {
  const bytes = syntheticRom({ title: 'TWELVE CHARS' });
  assert.equal(parseHeader(bytes).title, 'TWELVE CHARS');
});

test('parseHeader is lenient on images shorter than the header', () => {
  assert.deepEqual(parseHeader(new Uint8Array(0)), { title: '', gameCode: '', makerCode: '', version: 0 });
  const partial = syntheticRom().subarray(0, 0xa4);
  assert.equal(parseHeader(partial).title, 'FIXT');
});

test('displayTitle keeps printable ASCII on one line and falls back when nothing is left', () => {
  assert.equal(displayTitle('KLONOA', 'akle'), 'KLONOA');
  assert.equal(displayTitle('', 'rom'), 'rom', 'a zeroed title field');
  assert.equal(displayTitle('\u0001\n\u00ff', 'rom'), 'rom');
  assert.equal(displayTitle('TWO\nLINES', 'rom'), 'TWO LINES', 'a line break would split a heading');
  assert.equal(displayTitle('A\0B  C\u0080', 'rom'), 'A B C');
});
