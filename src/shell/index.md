# src/shell

The only code that touches the file system, processes, hashing (`node:crypto`) or the environment:
locating and loading a project, reading signature specs, reference builds and built signature files, running binutils
and npm, applying a write plan atomically under a lock. The shell decides nothing; every policy is a pure function in
`core/` (D17, D36). Only `fs.ts` lists directories, sorted by code unit (D5).

## Shared

| Path | Responsibility |
| --- | --- |
| `fs.ts` | the file primitives: `listDir`, `isDirectory`, `isRegularFile`, `readText`, `readTextIfPresent` (absent is `undefined`), `readJson`, `readBytes`, `atomicWrite`. Absence is read through `isAbsentError` everywhere in the shell: ENOENT, ENOTDIR or ELOOP (a link loop, D99 c); any other failure is E_IO_READ, never read as absent. The exceptions: `project/apply-writes.ts`' removal of a file takes ENOENT alone as already gone; `project/lock.ts` reads an unreadable lock (a directory there) as one it cannot take, E_PROJECT_LOCKED; and `project/disk-state.ts` keeps three catch-all sites (`snapshotEntry`, `oneFile`, `readExecutables`) |
| `codes.ts` | the shell's diagnostic codes, outside the core union (architecture §9.1) |
| `hash.ts`, `rom.ts`, `temp-dir.ts` | SHA-1 and SHA-256 (D44), reading a ROM file, a scratch directory removed after its callback |
| `launcher.ts` | the `romlift` bin's launcher (`cli/bin.ts`): refuses a Node older than `engines.node` with a message and exit 1, then runs `cli/main.ts` in a child Node under the heap cap (1,024 MiB, or `ROMLIFT_MAX_OLD_SPACE_MIB`), forwarding signals and the exit code; written in syntax an old Node parses |

## Projects

| Path | Responsibility |
| --- | --- |
| `project/locate.ts` | finding a project from the working directory upward, and `projectConfigIgnored` (`W_PROJECT_CONFIG_IGNORED`: `explain --rom` inside a project) |
| `project/read-inputs.ts` | reading a project into `ProjectInputs`: its ROM, TOML, `src/*.c`, the chunk files of the tree on disk (`readChunkFiles`) and the headers the C reconciliation follows (`readHeaderTexts`, below). A missing project ROM is E_IO_READ naming the remedies; `generate --rom` while the project's own ROM is missing warns `W_PROJECT_ROM_ABSENT`. Also the texts `rename` edits, the scaffold inputs and `init`'s directory |
| `project/disk-state.ts`, `project/apply-writes.ts`, `project/lock.ts`, `project/spelling.ts` | the disk snapshot, the manifest and journal a plan reads, applying a write plan atomically (an edit hashed again right before its write and judged by core's `staleEdit`), the project lock and case-only renames |
| `project/write-project.ts`, `project/fresh-tree.ts`, `project/templates.ts` | the writes of `init` and `generate`, a tree written into a fresh directory, the scaffold templates and the agbcc pin |
| `project/rename-project.ts` | `rename` on disk: the identifier edits and the TOML's patch, under the lock |
| `project/verify-run.ts` | `runToolchainChecks`: carries out `core/workflow/verify.ts`'s toolchain plan (writes the tree into a temporary directory, finds binutils, assembles and links), the tree checks the gates run (D108; the bench calls `linkCheck` itself) |
| `config/load.ts`, `config/save.ts` | reading `decomp.yaml` and `romlift.toml`, and saving `romlift.toml` (`init`, `update --write`, `rename`), through a temporary file and a rename |

`readHeaderTexts` reads every file under `include/` and every `.h` under `src/`, listed by `disk-state.ts`'s
`filesUnder` with `followLinks`: it follows a symbolic link to a directory, but enters none to the project directory, to
a directory it is already inside or to one above the project (the disk snapshot's listing never follows one). Then it
reads every file an `#include` of the C or of a header read names, as `cpp -nostdinc -I include -I tools/agbcc/include`
opens it, from the including file's real directory (agbcc's directory is never listed, D125).
`ProjectInputs.headerRealPaths` gives each header's real path for that resolution.

## Signatures

| Path | Responsibility |
| --- | --- |
| `signatures/build-from-references.ts` | building a signature file from a spec's reference ELFs, maps and ROMs (`npm run signatures`, a maintainer's tool, D108); an unreadable reference names the decomp checkout it needs under `ROMLIFT_BENCH_ROOT` |
| `signatures/locate.ts` | locating the built files (`ROMLIFT_SIGNATURES`, else the package's `signatures/`); `loadSignatureFiles` is the one call of the three commands that read them (`init`, `update`, `explain --rom`; D95 b). `W_SIGNATURES_ABSENT` says how to name a directory of signature files or turn the notice off |

## Toolchain

| Path | Responsibility |
| --- | --- |
| `toolchain/binutils.ts`, `toolchain/link-check.ts` | finding and running `arm-none-eabi-{as,ld,objcopy}`, and the assemble and link checks over an emitted tree |
| `toolchain/corpus.ts`, `toolchain/corpus-inputs.ts` | the round-trip corpus run and its inputs digest (`npm run corpus`, D55); an unreadable corpus input stops the digest rather than dropping out of it |
| `toolchain/npm.ts` | `init`'s lock step (`package-lock.json`): calls `onStart` before npm runs and, while it runs, kills npm's process group on SIGINT, SIGTERM or SIGHUP before dying on the signal; with `ROMLIFT_CLI` set it runs no npm (`W_LOCKFILE_DEFERRED` says so) |
