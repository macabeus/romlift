// Where the built signature files are (architecture §7.1, D40): `$ROMLIFT_SIGNATURES` when it names a directory, else
// `<packageRoot>/signatures/`, whose `<library>.json` files `npm run signatures -- build` writes in a checkout
// (gitignored, and not in the npm package; the specs live in its `specs/` subdirectory, which is not read). Every
// `*.json` regular file of the directory is read and validated with parseSignatureFile; one that cannot be read, is not
// of schema 3 or repeats a library already read is skipped with W_SIGNATURE_FILE_SKIPPED, so a bad local file never
// stops a command. For no directory, or none holding a file, locateSignatures gives no file and no diagnostic;
// loadSignatureFiles, which the commands call, then adds W_SIGNATURES_ABSENT (signaturesAbsent) and the command
// proceeds without signatures.
import { join, resolve } from 'node:path';

import { diagnostic } from '../../foundation/diagnostics/diagnostic.ts';
import type { Diagnostic } from '../../foundation/diagnostics/diagnostic.ts';
import { compareCodeUnits } from '../../foundation/util/sorted.ts';
import { parseSignatureFile } from '../../core/signatures/schema.ts';
import type { SignatureFile } from '../../core/signatures/schema.ts';
import { ShellCodes } from '../codes.ts';
import { isDirectory, isRegularFile, listDir, readJson } from '../fs.ts';
import { packageRoot } from '../project/read-inputs.ts';
import type { IoResult } from '../fs.ts';

/** The environment variable naming a directory of built signature files. */
export const SIGNATURES_ENV = 'ROMLIFT_SIGNATURES';

/**
 * What a user can do about W_SIGNATURES_ABSENT, which ends with it (final-review clean-clone-2, end-to-end-user-2):
 * name a directory of signature files, or turn the signature layer off. Short, and nothing a user of the installed
 * package cannot do: how the files are built is the repository's documentation, not a diagnostic's.
 */
export const SIGNATURES_HOWTO = `To name them, set ${SIGNATURES_ENV} to a directory of signature files; to turn this notice off, use \`init --no-signatures\` or \`[signatures] enabled = false\` in romlift.toml`;

export interface LocateSignaturesOptions {
  /** The package whose `signatures/` directory is the default. */
  readonly packageRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** What a relative `$ROMLIFT_SIGNATURES` resolves against; default the package root. */
  readonly cwd?: string;
}

export interface LocatedSignatures {
  /** The directory read. */
  readonly dir: string;
  /** The valid files, one per library, sorted by library (code unit). */
  readonly files: readonly SignatureFile[];
  readonly diagnostics: readonly Diagnostic[];
}

/** The signature file at `path`, validated (E_IO_READ, E_SIGNATURE_FILE_INVALID). */
export async function readSignatureFile(path: string): Promise<IoResult<SignatureFile>> {
  return readJson(path, parseSignatureFile, 'E_SIGNATURE_FILE_INVALID');
}

/** The built signature files of `$ROMLIFT_SIGNATURES` or `<packageRoot>/signatures/`. */
export async function locateSignatures(options: LocateSignaturesOptions): Promise<LocatedSignatures> {
  const named = options.env[SIGNATURES_ENV];
  const dir = named !== undefined && named !== '' ? resolve(options.cwd ?? options.packageRoot, named) : join(options.packageRoot, 'signatures');
  const present = await isDirectory(dir);
  if (!present.ok) return { dir, files: [], diagnostics: [present.diagnostic] };
  if (!present.value) return { dir, files: [], diagnostics: [] };
  const names = await listDir(dir);
  if (!names.ok) return { dir, files: [], diagnostics: [names.diagnostic] };
  const diagnostics: Diagnostic[] = [];
  const byLibrary = new Map<string, SignatureFile>();
  for (const name of names.value) {
    const path = join(dir, name);
    if (!name.endsWith('.json')) continue;
    const regular = await isRegularFile(path);
    if (!regular.ok) {
      diagnostics.push(diagnostic(ShellCodes, 'W_SIGNATURE_FILE_SKIPPED', `${regular.diagnostic.message}; skipped`, { path }));
      continue;
    }
    if (!regular.value) continue;
    const read = await readSignatureFile(path);
    if (!read.ok) {
      diagnostics.push(diagnostic(ShellCodes, 'W_SIGNATURE_FILE_SKIPPED', `${read.diagnostic.message}; skipped`, { path }));
      continue;
    }
    if (byLibrary.has(read.value.library)) {
      diagnostics.push(diagnostic(ShellCodes, 'W_SIGNATURE_FILE_SKIPPED', `${path} is a second file of library ${read.value.library}; skipped`, { path }));
      continue;
    }
    byLibrary.set(read.value.library, read.value);
  }
  const libraries = Array.from(byLibrary.keys()).sort(compareCodeUnits);
  const files = libraries.flatMap((library) => {
    const file = byLibrary.get(library);
    return file === undefined ? [] : [file];
  });
  return { dir, files, diagnostics };
}

/**
 * W_SIGNATURES_ABSENT when the locator found no valid file (the directory it read is named), else undefined: what a
 * caller that proceeds without signatures reports (`init`, `update`, `explain --rom`).
 */
export function signaturesAbsent(located: LocatedSignatures): Diagnostic | undefined {
  if (located.files.length > 0) return undefined;
  return diagnostic(ShellCodes, 'W_SIGNATURES_ABSENT', `no signature files were found, so libraries (m4a, libgcc, …) are not named; the project builds the same without them. ${SIGNATURES_HOWTO}`, { path: located.dir });
}

/** The files a command uses and the notes on them (the locator's, then W_SIGNATURES_ABSENT when it found none). */
export interface LoadedSignatures {
  readonly files: readonly SignatureFile[];
  readonly diagnostics: readonly Diagnostic[];
}

/**
 * The built signature files of a command run in `io` (architecture-4): `dir` when given (a command's `--signatures`),
 * else `$ROMLIFT_SIGNATURES`, else the package's signatures/; the notes include W_SIGNATURES_ABSENT when none is found.
 * The one locator call of `init`, `update` and `explain --rom`; whether a run uses the
 * files (and so reports the notes) is the workflow's decision (core/workflow/signature-layer.ts signatureNotes).
 */
export async function loadSignatureFiles(io: { readonly env: Readonly<Record<string, string | undefined>>; readonly cwd: string }, options: { readonly dir?: string } = {}): Promise<LoadedSignatures> {
  const env = options.dir === undefined ? io.env : { ...io.env, [SIGNATURES_ENV]: options.dir };
  const located = await locateSignatures({ packageRoot: packageRoot(), env, cwd: io.cwd });
  const absent = signaturesAbsent(located);
  return { files: located.files, diagnostics: [...located.diagnostics, ...(absent === undefined ? [] : [absent])] };
}
