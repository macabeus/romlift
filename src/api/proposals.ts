// The proposal screen and the signature layer of `init`, `update` and `explain --rom` (architecture §7.3, §7.4,
// roadmap 6.D, D93, D95 b), exported from `romlift`: checkProposals (core/workflow/proposals.ts; its types are in
// api/signatures-types.ts), the signature layer (core/workflow/signature-layer.ts), core/layout's planning of library
// modules and runs_at borders, and the readers of explain's signature part.
export { checkProposals, proposalAddr } from '../core/workflow/proposals.ts';
export {
  droppedRegionNotes,
  foldSignatures,
  isDefaultName,
  librariesOf,
  libraryModuleProposals,
  signatureLayer,
  signaturesOver,
  updateProposals,
} from '../core/workflow/signature-layer.ts';
export type { LibraryModules, RomSignatures, SignatureLayer } from '../core/workflow/signature-layer.ts';
export { signatureFromConfig, signatureFromPlacements, signatureOfKey } from '../core/workflow/explain.ts';
export { freeModuleName, placeLibraries, runsAtName } from '../core/layout/infer-modules.ts';
export { planLibraryModules, planRunsAtBorders, regionsWithoutModule } from '../core/layout/module-proposals.ts';
export type {
  LibraryModuleDrop,
  LibraryModulePlan,
  ModuleAt,
  RunsAtBorderPlan,
  RunsAtOverride,
  RunsAtRefusal,
} from '../core/layout/module-proposals.ts';
export type { LibraryDropReason, LibraryPlacement } from '../core/layout/infer-modules.ts';
export type { RunsAtRange } from '../core/layout/types.ts';
