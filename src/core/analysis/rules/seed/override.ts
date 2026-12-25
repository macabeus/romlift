// seed.override: the options' seeds whose rule is 'seed.override', sorted by entry (Thumb before ARM at one
// address): one at the start of each `code` override of the project (driver/seeds.ts). A run without such an
// override gets no proposal from it.
import type { Seed } from '../../types.ts';
import { defineRule } from '../define-rule.ts';

function bySeed(a: Seed, b: Seed): number {
  if (a.entry !== b.entry) return a.entry - b.entry;
  return a.mode === b.mode ? 0 : a.mode === 'thumb' ? -1 : 1;
}

export default defineRule({
  meta: {
    id: 'seed.override',
    summary: 'the project TOML overrides the analysis there',
    restsOn: 'the owner knows better than the rules: an override marks code the rules cannot prove',
    recovers: 'code the rules miss or would split differently',
    reads: ['candidates'],
    adds: ['candidates'],
    origin: 'override',
  },
  kind: 'seed',
  seeds(v) {
    return v.seeds
      .filter((s) => s.rule === 'seed.override')
      .sort(bySeed)
      .map((s) => ({ entry: s.entry, mode: s.mode, cites: [s.entry] }));
  },
});
