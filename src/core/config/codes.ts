// Diagnostic codes raised by core/config (architecture §6.5, §9.1, D45): the TOML parser and its key checks, the patch
// planner and `rename`'s one-line patch, the decomp.yaml reader and the check of a project's ROM against [rom] sha1
// (rom-sha1.ts, D75 h).
import { defineCodes } from '../../foundation/diagnostics/diagnostic.ts';

export const ConfigCodes = defineCodes({
  E_TOML_PARSE: { severity: 'error', meaning: 'romlift.toml is not TOML (smol-toml refused it at a line and column)' },
  E_TOML_KEY_SPELLING: {
    severity: 'error',
    meaning:
      'a [functions], [entry_points] or [symbols] key is not 0x followed by eight upper-case hex digits (0x08000470)',
  },
  E_DUPLICATE_ADDRESS: {
    severity: 'error',
    meaning: 'an address is listed twice in one address table, or in both [functions] and [entry_points]',
  },
  E_FUNCTION_MISALIGNED: {
    severity: 'error',
    meaning:
      'a [functions] or [entry_points] key is no instruction address of its mode: odd for Thumb (a pointer value, bit 0 set), or not word-aligned for ARM; or the entry has an odd size (keys.ts; core/model raised it in fix round 5)',
  },
  E_TOML_SCHEMA: {
    severity: 'error',
    meaning: 'romlift.toml is TOML but not schema 1: an unknown key, a missing one or a wrong value',
  },
  E_UNKNOWN_COMPILER: {
    severity: 'error',
    meaning: "[build] compiler or a module's compiler names no registered build compiler (core/config/compilers.ts)",
  },
  E_ROM_SHA1_MISMATCH: {
    severity: 'error',
    meaning: "the ROM is not the one the project's romlift.toml records in [rom] sha1",
  },
  E_TOML_PATCH_REFUSED: {
    severity: 'error',
    meaning:
      'the patch planner cannot edit an entry line by line (a hand-restructured table, a block entry); paste the entries it prints',
  },
  E_DECOMP_YAML_INVALID: {
    severity: 'error',
    meaning: 'decomp.yaml does not meet the decomp_settings spec or has no valid tools.romlift block',
  },
  W_BUILD_NAME_IGNORED: {
    severity: 'warning',
    meaning:
      "romlift.toml's [build] name is not the build name decomp.yaml records: init wrote the name into the scaffold, which is never rewritten, so the edit changes nothing make builds (decomp-yaml.ts)",
  },
});

export type ConfigCode = keyof typeof ConfigCodes;
