// The `romlift` bin's launcher (cli/bin.ts calls runLauncher and nothing else). It refuses a Node older than the
// supported one with a message and exit 1, then runs the command line (cli/main.ts) in a child Node whose old space is
// capped (1,024 MiB, or ROMLIFT_MAX_OLD_SPACE_MIB), with this process's streams, and exits as the child did. An older
// Node must be refused instead of running nothing: before Node 24.2 `import.meta.main` is undefined, so main.ts's
// entry block was skipped and every command printed nothing and exited 0. This file and bin.ts are therefore written
// in syntax every Node that can load an ES module parses (no `??`, no `?.`, no top-level await, nothing newer than
// ES2018; `tsc` only strips the types) and import nothing but Node's own modules.
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The lowest Node that runs romlift: package.json's `engines.node` (`>=24.7`), which a unit test holds equal. */
export const NODE_FLOOR: readonly [number, number] = [24, 7];

/** V8's old-space cap of a romlift run, in MiB, unless HEAP_CAP_ENV names another (main.ts's first line holds the same). */
export const DEFAULT_HEAP_CAP_MIB = 1024;

/** The environment variable that replaces the heap cap: a whole number of MiB. */
export const HEAP_CAP_ENV = 'ROMLIFT_MAX_OLD_SPACE_MIB';

/**
 * Why Node `version` (`process.versions.node`, e.g. `22.12.0`) cannot run romlift, as the line the bin prints, or
 * undefined when it can. A version that does not parse is refused too.
 */
export function unsupportedNodeMessage(version: string): string | undefined {
  const match = /^(\d+)\.(\d+)\./.exec(version);
  const major = match === null ? -1 : Number(match[1]);
  const minor = match === null ? -1 : Number(match[2]);
  if (major > NODE_FLOOR[0] || (major === NODE_FLOOR[0] && minor >= NODE_FLOOR[1])) return undefined;
  return (
    'romlift: Node.js ' +
    NODE_FLOOR[0] +
    '.' +
    NODE_FLOOR[1] +
    ' or later is required, and this is Node.js ' +
    version +
    '. Install a newer Node.js (https://nodejs.org) and run the command again.\n'
  );
}

/** The heap cap `value` (HEAP_CAP_ENV's, undefined or empty when unset) asks for, or the line that says why it is not one. */
export function heapCapOf(
  value: string | undefined,
): { readonly ok: true; readonly mib: number } | { readonly ok: false; readonly message: string } {
  if (value === undefined || value === '') return { ok: true, mib: DEFAULT_HEAP_CAP_MIB };
  const mib = /^[1-9]\d{0,6}$/.test(value) ? Number(value) : 0;
  if (mib >= 64) return { ok: true, mib: mib };
  return {
    ok: false,
    message:
      'romlift: ' +
      HEAP_CAP_ENV +
      ' is the heap limit in MiB, a whole number from 64 (default ' +
      DEFAULT_HEAP_CAP_MIB +
      "), not '" +
      value +
      "'\n",
  };
}

/** What the bin adds when the command was aborted, which is how V8 ends a process that reached its heap limit. */
export function heapHint(mib: number): string {
  return (
    'romlift: the command was aborted. If Node.js reported "heap out of memory" above, raise the heap limit (now ' +
    mib +
    ' MiB): ' +
    HEAP_CAP_ENV +
    '=' +
    2 * mib +
    ' romlift ...\n'
  );
}

/** The file beside the launcher that holds the command line: `main` with the launcher's own extension (.js built, .ts from source). */
export function mainPathOf(launcherPath: string): string {
  return launcherPath.replace(/bin(\.[cm]?[jt]s)$/, 'main$1');
}

/**
 * The Node arguments of the process that runs the command: the heap cap first, then the options this Node was started
 * with (`--conditions=source` from a checkout; a later `--max-old-space-size` given to node itself wins, as in Node),
 * then main and the command line.
 */
export function childArguments(
  mib: number,
  execArgv: readonly string[],
  mainPath: string,
  args: readonly string[],
): string[] {
  return ['--max-old-space-size=' + mib].concat(execArgv, [mainPath], args);
}

/**
 * Whether the module at `moduleUrl` is the script Node was started with: `main` (the module's `import.meta.main`)
 * where Node has it, else by the script's path.
 */
export function isMainScript(moduleUrl: string, main: unknown): boolean {
  if (typeof main === 'boolean') return main;
  const script = process.argv[1];
  if (script === undefined) return false;
  try {
    return realpathSync(script) === realpathSync(fileURLToPath(moduleUrl));
  } catch (_error) {
    return false;
  }
}

/** The signals passed on to the command; one sent to the whole foreground group reaches it directly as well. */
const FORWARDED: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** Runs the command line of this process through the main beside the launcher module at `launcherUrl`. */
export function runLauncher(launcherUrl: string): void {
  const refusal = unsupportedNodeMessage(process.versions.node);
  if (refusal !== undefined) {
    process.stderr.write(refusal);
    process.exitCode = 1;
    return;
  }
  const cap = heapCapOf(process.env[HEAP_CAP_ENV]);
  if (!cap.ok) {
    process.stderr.write(cap.message);
    process.exitCode = 2;
    return;
  }
  const main = mainPathOf(fileURLToPath(launcherUrl));
  const child = spawn(process.execPath, childArguments(cap.mib, process.execArgv, main, process.argv.slice(2)), {
    stdio: 'inherit',
  });
  const forward = function (signal: NodeJS.Signals): void {
    child.kill(signal);
  };
  FORWARDED.forEach(function (signal) {
    process.on(signal, forward);
  });
  child.on('error', function (error: Error) {
    process.stderr.write('romlift: could not start ' + process.execPath + ': ' + error.message + '\n');
    process.exit(70);
  });
  child.on('exit', function (code: number | null, signal: NodeJS.Signals | null) {
    if (signal === null) {
      process.exit(code === null ? 70 : code);
      return;
    }
    // V8 aborts when the heap limit is reached, after its own "heap out of memory" report: say how to raise it.
    if (signal === 'SIGABRT') process.stderr.write(heapHint(cap.mib));
    // The command died on a signal: die on the same one, so the caller sees what it would have seen without a launcher.
    FORWARDED.forEach(function (name) {
      process.removeListener(name, forward);
    });
    process.kill(process.pid, signal);
  });
}
