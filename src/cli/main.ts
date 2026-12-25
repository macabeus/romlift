#!/usr/bin/env -S node --max-old-space-size=1024
// The `romlift` entry point (architecture §2.1). `main` is the whole command line as a function: it
// prints usage or help, parses, runs the command and maps a thrown error to exit 70. It never reads
// stdin and never prompts. Run as the process's main module, it wires itself to the process. The `romlift` bin is
// bin.ts, which checks the Node version and runs this file in a child Node with V8's old space capped at 1,024 MiB,
// the cap g3.large-rom measures under (D68 b, D69, D72: the owner's answer to Q7, which replaces Q6's 384;
// bench/src/large-rom.ts LARGE_ROM_MAX_OLD_SPACE_MIB). The first line carries the same cap for a built main.js
// executed directly. Run directly on a Node older than the supported one, it refuses as the bin does: there
// `import.meta.main` is undefined (before Node 24.2), so the entry block also tells by the script's path.
import { IsaInvariantError } from '@match-kit/isa/armv4t';

import { RomliftInvariantError } from '../api/rom.ts';
import { isMainScript, unsupportedNodeMessage } from '../shell/launcher.ts';
import { packageVersion } from '../shell/project/read-inputs.ts';
import { parseArgs } from './args.ts';
import { failureNdjson, helpPointer } from './commands/command-common.ts';
import { COMMANDS } from './commands/index.ts';
import { ExitCode, isExitCode } from './exit-codes.ts';
import { HELP_FLAG, PROGRAM, commandHelp, findCommand, usageText } from './registry.ts';
import type { CliIo, CommandSpec } from './registry.ts';

function isHelpToken(token: string | undefined): boolean {
  return token === `--${HELP_FLAG}` || token === '-h';
}

/** `romlift --version` (final-review end-to-end-user-12): the version of the package the bin runs from. */
function isVersionToken(token: string | undefined): boolean {
  return token === '--version' || token === '-V' || token === '-v';
}

/** `romlift help [command]`: the usage, or that command's help; no command of the registry is called `help`. */
const HELP_COMMAND = 'help';

/** Whether the line asks for NDJSON: a `--json` before any `--`. Every command spells the flag so. */
function wantsJson(argv: readonly string[]): boolean {
  const end = argv.indexOf('--');
  return (end < 0 ? argv : argv.slice(0, end)).includes('--json');
}

/**
 * One stderr line for an error nothing caught: a bug in romlift, reported without a stack. A broken invariant of the
 * instruction set (@match-kit/isa's IsaInvariantError, D121) is named as one, like romlift's own.
 */
function internalErrorText(error: unknown): string {
  const invariant = error instanceof RomliftInvariantError || error instanceof IsaInvariantError;
  const kind = invariant ? 'invariant violated' : 'internal error';
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return `${kind}: ${detail.replace(/\s*\n\s*/g, ' ')}`;
}

/** Runs one command line; the returned code is the process exit code. */
export async function main(
  argv: readonly string[],
  io: CliIo,
  commands: readonly CommandSpec[] = COMMANDS,
): Promise<ExitCode> {
  try {
    if (argv.length === 0 || isHelpToken(argv[0])) {
      io.stdout(usageText(commands));
      return ExitCode.ok;
    }
    if (argv.length === 1 && isVersionToken(argv[0])) {
      const version = await packageVersion();
      if (!version.ok) {
        io.stderr(`${PROGRAM}: ${version.diagnostic.message}\n`);
        return ExitCode.errors;
      }
      io.stdout(`${PROGRAM} ${version.value}\n`);
      return ExitCode.ok;
    }
    const asksHelp = argv[0] === HELP_COMMAND && findCommand(commands, HELP_COMMAND) === undefined;
    if (asksHelp) {
      // Whatever follows the command's name is ignored: `help init rom.gba` prints init's help and never runs init.
      const spec = argv[1] === undefined ? undefined : findCommand(commands, argv[1]);
      if (argv.length === 1 || spec !== undefined) {
        io.stdout(spec === undefined ? usageText(commands) : commandHelp(spec));
        return ExitCode.ok;
      }
    }
    // `help <unknown>` is that unknown command's usage error; no command of the registry can run from here.
    const parsed = parseArgs(asksHelp ? argv.slice(1) : argv, commands);
    if (!parsed.ok) {
      // A known command's mistake points at that command's help; only a line that names no command gets the usage.
      const pointer = parsed.command === undefined ? `\n${usageText(commands)}` : helpPointer(parsed.command);
      io.stderr(`${PROGRAM}: ${parsed.message}\n${pointer}`);
      if (wantsJson(argv)) io.stdout(failureNdjson('E_USAGE', parsed.message, ExitCode.usage));
      return ExitCode.usage;
    }
    if (parsed.args.flags[HELP_FLAG] === true) {
      io.stdout(commandHelp(parsed.spec));
      return ExitCode.ok;
    }
    const code: unknown = await parsed.spec.run(parsed.args, io);
    if (!isExitCode(code))
      throw new RomliftInvariantError(`command '${parsed.spec.name}' returned ${String(code)}, not an exit code`);
    return code;
  } catch (error) {
    const text = internalErrorText(error);
    io.stderr(`${PROGRAM}: ${text}\n`);
    if (wantsJson(argv)) io.stdout(failureNdjson('E_INTERNAL', text, ExitCode.internal));
    return ExitCode.internal;
  }
}

/**
 * The error codes of a write to a reader that has gone: EPIPE on a pipe, and ENOTCONN, which macOS can report
 * instead on a socket-pair stdout (Node's `spawn` with `stdio: 'pipe'`) closed by its reader (correctness-ci-1).
 */
const CLOSED_READER_CODES: ReadonlySet<string> = new Set(['EPIPE', 'ENOTCONN']);

/** The part of a stream exitQuietlyOnEpipe listens on. */
export interface ErrorEmitter {
  on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown;
}

/**
 * A reader that closes the pipe early (`romlift generate --dry-run --json | head`) is not an error of romlift: on
 * EPIPE or ENOTCONN the process exits quietly with the code it has so far (0 while the command still runs).
 * Any other error is thrown. `exit` is the process's own, replaced only by the unit test.
 */
export function exitQuietlyOnEpipe(stream: ErrorEmitter, exit: () => void = () => process.exit()): void {
  stream.on('error', (error) => {
    if (error.code === undefined || !CLOSED_READER_CODES.has(error.code)) throw error;
    exit();
  });
}

const isMain = isMainScript(import.meta.url, import.meta.main);
const unsupportedNode = isMain ? unsupportedNodeMessage(process.versions.node) : undefined;
if (unsupportedNode !== undefined) {
  process.stderr.write(unsupportedNode);
  process.exitCode = ExitCode.errors;
} else if (isMain) {
  exitQuietlyOnEpipe(process.stdout);
  exitQuietlyOnEpipe(process.stderr);
  const io: CliIo = {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
    drained: () =>
      process.stdout.writableNeedDrain
        ? new Promise((resolve) => process.stdout.once('drain', resolve))
        : Promise.resolve(),
    cwd: process.cwd(),
    env: process.env,
  };
  process.exitCode = await main(process.argv.slice(2), io);
}
