# The romlift command

`romlift <command> [options]`. Five commands: `init` creates a project, and `generate`, `update`, `rename` and
`explain` work inside one (a project is found from the working directory upward, by its `decomp.yaml`). No command
reads standard input or asks a question.

| | |
| --- | --- |
| `romlift help [command]`, `romlift <command> --help` | prints the usage of the program or of one command |
| `romlift --version` (`-V`, `-v`) | prints `romlift <version>` |

Inside a project, run it as `npx romlift …`: that is the version the project's `package.json` pins.

## init

```
romlift init <rom> [dir] [--name <name>] [--module-size <bytes>] [--no-signatures] [--no-lock] [--json]
```

Creates a matching-decompilation project from a ROM: `romlift.toml`, `decomp.yaml`, the build files (`Makefile`,
`setup.sh`, `AGENTS.md`, …), `src/*.c` and the generated tree. The ROM is copied to `baserom.gba` in the project.

`dir` defaults to the current directory. It is created when missing, and may hold only the ROM, `.git` and
dot-files, or a project an interrupted `init` left, whose `romlift.toml`, `decomp.yaml` and `baserom.gba` are absent
or what this run would write (`E_DIR_NOT_EMPTY` otherwise). A `.gitignore` that is already there is kept and extended with the patterns
it lacks (`I_GITIGNORE_EXTENDED`).

| Option | Meaning |
| --- | --- |
| `--name <name>` | the build name (`<name>.gba`, `<name>.elf`, `<name>.sha1`); letters, digits, `.`, `_` and `-`, a letter or digit first, at most 100 characters. Default: the game code of the ROM's header in lower case (`rom` when it is not four letters or digits), with `_build` added when `<name>.gba` would be the ROM you gave. A name that breaks the rule, or whose `<name>.gba` would be that ROM or `baserom.gba`, is refused (`E_NAME_INVALID`) |
| `--module-size <bytes>` | the size past which a C module closes at the next legal border (`0x…` or decimal): a positive multiple of 4, at most `0x2000000`; default `0x10000` |
| `--no-signatures` | skips the library signatures: no library is named, and `romlift.toml` says `[signatures] enabled = false` |
| `--no-lock` | skips writing `package-lock.json`, which asks the npm registry (up to a minute); `./setup.sh` writes it on its first run |
| `--json` | prints NDJSON: the diagnostics, then a summary |

Nothing is written unless every self-check passes: the model must cover the ROM without gap or overlap, every
instruction must print as text that assembles back to its bytes, and the emitted files, read back, must lay out to
the ROM.

## generate

```
romlift generate [--rom <rom>] [--dry-run] [--out <dir>] [--json]
```

Regenerates the project's tree (`asm/`, `data/`, `expected/`, `ldscript.txt`, `symbols.ld`, `objdiff.json`,
`modules.mk`) from its ROM and `romlift.toml`, and keeps the `INCLUDE_ASM` lines of `src/*.c` in step with the
modules' functions (a missing `src/<module>.c` is written). It never writes `romlift.toml`, and it changes a C file
only on `INCLUDE_ASM` lines. Run it after every edit of `romlift.toml`: `make` stops on a tree older than the file.

| Option | Meaning |
| --- | --- |
| `--rom <rom>` | reads this ROM instead of the project's `baserom.gba`; it must have the SHA-1 `romlift.toml` records |
| `--dry-run` | prints the write plan (what would be written, edited, deleted and kept) and changes nothing |
| `--out <dir>` | writes the tree into this directory instead of the project: an empty directory, or one an earlier `--out` run wrote. A file there with other content is never replaced (`E_PATH_NOT_OWNED`) |
| `--json` | prints NDJSON: the ops (with `--dry-run`), the diagnostics, then a summary |

## update

```
romlift update [--write] [--json]
```

Runs the analysis afresh and proposes what it finds that `romlift.toml` lacks (functions, entry points, symbols,
library modules, a module's compiler and flags), and the module borders a `runs_at` override needs, as a patch that keeps the file's comments and order. Without
`--write` it only prints the patch.

| Option | Meaning |
| --- | --- |
| `--write` | saves the patched `romlift.toml`; run `generate` after it |
| `--json` | prints NDJSON: one line per proposal, the patch, the diagnostics, then a summary |

## rename

```
romlift rename <old> <new> [--json]
```

Renames a function, entry point or symbol: its `romlift.toml` entry (its `from` key is dropped, since the name is now yours) and
the identifier in `src/`, `include/` and the hand-written sources of modules, never inside comments or strings. A
default data name `gUnk_<ADDR>` gets a `[symbols]` entry; other default names (`unk_…`, a chunk's) need an entry
first. `<old>` may be an alias. Nothing is changed when `<new>` is taken or is not a C identifier. Run `generate`
after it, then `make`.

## explain

```
romlift explain <addr> [--rom <rom>] [--signatures <dir>] [--json]
```

Says what romlift decided about one address: whether it is code, which function owns it, which rules proposed,
accepted or rejected a function there (each with what it rests on), and the file chunk and item that hold it.

`<addr>` is `0x` and hex digits, eight hex digits, a decimal number or, inside a project, a function, entry point or symbol name
(or alias) of `romlift.toml`.

| Option | Meaning |
| --- | --- |
| `--rom <rom>` | analyses this bare ROM as `init` would, without a project. Without it, the project's ROM and `romlift.toml` are read |
| `--signatures <dir>` | with `--rom`: the directory of signature files to use (default `$ROMLIFT_SIGNATURES`, else the package's own directory) |
| `--json` | prints NDJSON: the report line, the diagnostics, then a summary |

## Environment variables

| Variable | Meaning |
| --- | --- |
| `ROMLIFT_SIGNATURES` | a directory of signature files that `init`, `update` and `explain --rom` read instead of the package's own (which is empty in the npm package) |
| `ROMLIFT_MAX_OLD_SPACE_MIB` | the heap limit of a romlift run in MiB, a whole number from 64; default 1024. Raise it when a command is aborted with Node's "heap out of memory" |
| `ROMLIFT_CLI` | read by a project's `setup.sh` and `Makefile`: the command to run instead of `npx romlift`, such as `node /path/to/romlift/dist/cli/bin.js` for a source checkout. While it is set, `setup.sh` does not install romlift with npm and `init` does not write `package-lock.json` (`W_LOCKFILE_DEFERRED`) |
| `AGBCC_URL` | read by a project's `setup.sh`: a mirror to fetch agbcc from instead of the repository the project records |
| `PREFIX` | read by a project's `setup.sh` and `Makefile`: the prefix of the binutils programs; default `arm-none-eabi-` |
| `HOSTCC` | read by a project's `setup.sh` and `Makefile`: the host C compiler; default `cc` |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | ok. Warnings and notes may have been printed |
| `1` | an error in the input or the project: a ROM that is not a GBA ROM, an invalid `romlift.toml`, a refused write, a locked project. |
| `2` | the command line is not usable: an unknown command or option, a missing or malformed argument |
| `3` | a self-check failed: romlift's own output would not reproduce the ROM, so it wrote nothing. This is a limit or a bug of romlift for that ROM or configuration; the diagnostic names the address |
| `70` | a bug in romlift: an internal error. Please report it |

Before any command runs, the bin exits `1` on a Node.js older than 24.7 and `2` on a `ROMLIFT_MAX_OLD_SPACE_MIB`
that is not a number of MiB, each with one line on standard error.

## Output

Without `--json`, diagnostics go to standard error, one per line:

```
W_SIGNATURES_ABSENT warning <path>: no signature files were found, …
```

that is, the code, the severity (`error`, `warning` or `info`), where it applies (an address, a path) and the
message. What the command did goes to standard output, ending in a summary line:

```
init: ok (exit 0): delete 0, edit 0, entry_points 1, functions 4, keep 0, modules 3, write 29
```

[diagnostics.md](diagnostics.md) lists every code.

## `--json`: NDJSON

With `--json`, standard output is NDJSON: one JSON object per line, each with a `type`, keys sorted, addresses as
strings of `0x` and eight upper-case hex digits. **The last line is the summary**, on success and on failure,
including a usage error (exit 2) and an internal error (exit 70), whose text also goes to standard error. The
exceptions print no NDJSON summary: the two refusals before any command runs ([Exit codes](#exit-codes)), and a run
killed by a signal, as one that reaches the heap limit is. Treat a missing summary as a failure. Nothing in the output
depends on the time or the locale.

| `type` | Printed by | Members |
| --- | --- | --- |
| `summary` | every command, last | `ok` (boolean), `exitCode` (the process exit code), `counts` (an object of numbers, when the command counts something) |
| `diagnostic` | every command | `code`, `severity` (`error`, `warning`, `info`), `message`; when they apply: `addr`, `span` (`start`, `end`), `path`, `cites` (the addresses the decision read), `rule` |
| `op` | `generate --dry-run` | `op` (`write`, `edit`, `delete` or `keep`), `path` |
| `proposal` | `update` | `kind` (`function`, `symbol`, `module`, `build` or `override`), `addr`, `source`, and per kind `name`, `mode`, `size`, `entryPoint`, `symbolType`, `moduleKind`, `library`, `compiler`, `cflags`, `evidence`, `end`, `rule`, `from` |
| `patch` | `update`, `rename` | `path` (`romlift.toml`), `written`; from `update` also `changed` and `diff` (the patch as text) |
| `edit` | `rename` | `op`, `path`, `identifiers` (how many were renamed in the file) |
| `explain` | `explain` | `addr`, `claim`, `owner` (`entry`, `origin`, `provenance`), `name`, `chunk` (`name`, `kind`, `module`), `item` (`kind`, `span`, and what the kind carries), `signature` (when a library signature named it: `library`, `version`, `name`, `rule`), `events` (each rule's proposal, acceptance, rejection, verdict or claim, with `kind`, `at`, `rule`, `round`, `cites`, `detail`), `rules` (each rule cited, with `id`, `summary`, `restsOn`, `recovers`, `reads`, `adds`, `origin`) |

For example, `romlift generate --bogus --json` prints on standard output and exits 2:

```json
{"code":"E_USAGE","message":"unknown option '--bogus' for command 'generate'","severity":"error","type":"diagnostic"}
{"exitCode":2,"ok":false,"type":"summary"}
```

A script should read the last line for the outcome and the `diagnostic` lines for the reasons, and should treat a
`type` or a member it does not know as something to ignore: later versions may add both.
