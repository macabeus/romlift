// Build-flag inference (D126), exported from `romlift` for the bench (g6.build-flags) and for tools: the compiler and
// flags a C module's code shows (core/workflow/build-flags.ts), and the save-memory libraries' ID strings
// (core/signatures/library-ids.ts).
export {
  buildFlagsText,
  inferBuildFlags,
  levelVotes,
  optimisationLevel,
  withBuildFlags,
} from '../core/workflow/build-flags.ts';
export type { BuildFlagsInputs, BuildFlagsResult, ModuleBuildFlags } from '../core/workflow/build-flags.ts';
export { LIBRARY_ID_FAMILIES, libraryIdFamily, libraryIdStrings } from '../core/signatures/library-ids.ts';
export type { LibraryIdFamily, LibraryIdString } from '../core/signatures/library-ids.ts';
export type { BuildFlagsRule } from '../core/proposals/types.ts';
export type { BuildLevels, LevelIdiom } from '../core/profile/types.ts';
