// Diagnostic codes raised by the command line itself (architecture §9.1); outside the core union, like the shell's.
// They exist so a `--json` run always ends in NDJSON: a command line that is not usable, or a bug that stops a
// command, is one `diagnostic` line and the summary, as every other failure is.
import { defineCodes } from '../foundation/diagnostics/diagnostic.ts';

export const CliCodes = defineCodes({
  E_USAGE: {
    severity: 'error',
    meaning: 'the command line is not usable: an unknown command or option, a missing or malformed argument (exit 2)',
  },
  E_INTERNAL: {
    severity: 'error',
    meaning: 'a bug in romlift stopped the command: an invariant was violated or an error was not handled (exit 70)',
  },
});

export type CliCode = keyof typeof CliCodes;
