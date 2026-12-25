// The signature placement rules' registry and the matcher's policy (architecture §4.1 "sig", §7.2, D93), exported from
// `romlift/internal` only, like the analysis RULES and outside semver: g6.explain-coverage reads SIGNATURE_RULES; a
// matcher policy with stages left out (SIGNATURE_POLICY, SIGNATURE_RULE_ORDER) shows what a rule decides; the bench
// reads isSealedDataset, the sealing rule the signature builder applies too.
export { SIGNATURE_RULES } from '../core/signatures/rules/index.ts';
export { SIGNATURE_POLICY, SIGNATURE_RULE_ORDER } from '../core/signatures/policy.ts';
export { isLibraryName } from '../core/signatures/schema.ts';
export { isSealedDataset } from '../core/signatures/sealing.ts';
