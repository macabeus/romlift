// Diagnostic codes raised by core/workflow (architecture §9.1, D45): `init`'s verdict on the directory it is given
// (init.ts initDirVerdict and replacedProblems, D75 j), which the shell only lists and hashes; the refusal of `update
// --write` and of `rename` to save over a config that changed since it was read (update.ts staleConfigProblems,
// rename.ts staleRenameConfig); what the reconciliation of a project's C files cannot fix (c-stubs.ts, D77 a);
// `rename`'s refusals (rename.ts planRename, renameJournalProblems, D92); the signature layer of `init` and `update`
// (architecture §7.3, §7.4): the proposal screen's contradictions (proposals.ts checkProposals), the library regions no
// module could take (signature-layer.ts) and the libraries [signatures] leaves out (update.ts); and the build flags a C
// module's code shows (build-flags.ts, D126).
import { defineCodes } from '../../foundation/diagnostics/diagnostic.ts';

export const WorkflowCodes = defineCodes({
  E_DIR_NOT_EMPTY: {
    severity: 'error',
    meaning:
      'init was given a directory that holds other files than the ROM, .git and dot-files and is not a romlift project, or a project whose romlift.toml, decomp.yaml or baserom.gba init would replace',
  },
  E_C_DEFINITION_MOVED: {
    severity: 'error',
    meaning:
      'a src/<module>.c defines a function romlift.toml now puts in another module (a move or split of decompiled code), whose INCLUDE_ASM or chunk there would define it twice (c-stubs.ts)',
  },
  W_C_FILE_UNUSED: {
    severity: 'warning',
    meaning:
      'a src/*.c file is the source of no module of romlift.toml (a renamed c module), so make no longer builds it (c-stubs.ts)',
  },
  E_STALE_CONFIG: {
    severity: 'error',
    meaning:
      'romlift.toml changed on disk while update or rename ran, so its patch, made from the text it read, is not saved',
  },
  E_RENAME_UNKNOWN: {
    severity: 'error',
    meaning:
      'rename was given an old name that is no [functions], [entry_points] or [symbols] entry of romlift.toml nor an alias of one; nothing is changed (rename.ts)',
  },
  E_RENAME_EXISTS: {
    severity: 'error',
    meaning:
      'rename was given a new name that romlift.toml already has: a function, a symbol, an alias or a module; nothing is changed (rename.ts)',
  },
  E_RENAME_INVALID: {
    severity: 'error',
    meaning:
      'rename was given a new name that is not a C identifier (a letter or _, then letters, digits and _, not a C keyword) or not an assembler symbol name; nothing is changed (rename.ts)',
  },
  W_EVIDENCE_CONFLICT: {
    severity: 'warning',
    meaning:
      'a proposal contradicts the analysis (a function where it found one of the other mode or claims the bytes as a pool, table or data; a table over found code), the config (a listed function of the other mode, a data override under a function, a code override under a table, a module border inside a runs_at range, a name taken at another address) or an earlier proposal (its name); the proposal is dropped and nothing else changes (proposals.ts)',
  },
  W_LIBRARY_MODULE_DROPPED: {
    severity: 'warning',
    meaning:
      'a library region the signatures placed in the code could take no module of its own: no legal border inside it, or a module of the config starts inside it; its functions keep their names, and no library module is proposed for it (signature-layer.ts)',
  },
  W_SIGNATURE_LIBRARY_UNLISTED: {
    severity: 'warning',
    meaning:
      "update found a library's code in the ROM, but `[signatures] libraries` of romlift.toml does not name that library, so its functions keep their names; add the library to the list to let update name them (update.ts)",
  },
  I_BUILD_FLAGS_INFERRED: {
    severity: 'info',
    meaning:
      "init gave a C module the build compiler or flags the ROM's code shows (a library's own build, -O0's frame pointer, or the idioms of -O1), with the evidence (build-flags.ts, D126)",
  },
  I_BUILD_FLAGS_DATA_RANGE: {
    severity: 'info',
    meaning:
      'init wrote or update proposes -O0 or -O1 for C modules without a data range: at those levels the compiler also writes each address a function loads into read-only data, so once such a function is C its module needs data_start; nothing to do while its functions are INCLUDE_ASM (build-flags.ts, D129)',
  },
  W_BUILD_FLAGS_DECOMPILED: {
    severity: 'warning',
    meaning:
      "update proposes -O0 or -O1 for a C module without a data range whose C file already defines functions: that C was matched with the module's present flags, so it may stop matching, and a function in it that loads an address makes the link fail until the module has data_start (build-flags.ts, D129)",
  },
  I_BUILD_FLAGS_MIXED: {
    severity: 'info',
    meaning:
      "a C module's code shows two optimisation levels (idioms of both -O1 and -O2, or a library's code beside other code), so no level is proposed for it: it may hold objects built at two levels, to be split where they change, or one idiom is a stray (build-flags.ts, D126)",
  },
  W_BUILD_FLAGS_DISAGREE: {
    severity: 'warning',
    meaning:
      "the compiler or flags romlift.toml gives a C module disagree with what the ROM's code shows; the config wins and is not changed (build-flags.ts, D126)",
  },
  I_LIBRARY_BUILD_UNLOCATED: {
    severity: 'info',
    meaning:
      "the ROM holds the ID string of a library whose build is known (Nintendo's save-memory libraries), but no signature placed its code and no module names the library, so no module is given its flags (build-flags.ts, D126)",
  },
  E_RENAME_SKIPPED_FILE: {
    severity: 'error',
    meaning:
      "a file under src/ or include/ that rename does not edit (a symbolic link, a file that is not UTF-8 text or holds a NUL) names the old name as an identifier's bytes, so the rename would leave it behind; nothing is changed (rename.ts, D95 c)",
  },
  W_RENAME_SKIPPED: {
    severity: 'warning',
    meaning:
      'a file under src/ or include/ that rename does not edit (a symbolic link, a file that is not UTF-8 text or holds a NUL), which does not name the old name, or a link to nothing or to a directory through which no file is read that rename does not edit by its own path (each file behind a link to a directory is read since correctness-r2-3; rename.ts, D95 c)',
  },
  E_RENAME_INTERRUPTED: {
    severity: 'error',
    meaning:
      'the project holds the journal of an interrupted write (.romlift/journal.json), which the next generate finishes; rename changes nothing until it has (rename.ts)',
  },
});

export type WorkflowCode = keyof typeof WorkflowCodes;
