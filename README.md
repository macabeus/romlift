# romlift

romlift turns a Game Boy Advance ROM into a matching-decompilation project: a repository whose `make` rebuilds the
ROM byte for byte, with the code split into functions and modules, ready to be rewritten in C one function at a time.

```sh
npx romlift init /path/to/your-rom.gba mygame
cd mygame
./setup.sh
make
```

`make` ends with `<name>.gba: OK` when the ROM it built has the SHA-1 of the one you gave. No file is edited by hand
to get there.

## What it is, and what it is not

romlift is a disassembler and a project scaffolder for games compiled with agbcc, the GCC 2.95 of Nintendo's GBA
SDK. It:

- decodes Thumb and ARM code with its own decoder and prints assembly that GNU `as` assembles back to the same bytes;
- finds function boundaries, literal pools, jump tables and data, and can say why for any address (`romlift explain`);
- writes one configuration file, `romlift.toml`, and generates everything else from it and the ROM: `asm/`, `data/`,
  the linker script, one C file per module with an `INCLUDE_ASM` line per function, objdiff targets, a `Makefile`,
  `setup.sh` and a CI workflow;
- checks its own output before writing it: a project is written only when the generated files, read back, lay out
  to the ROM's bytes;
- keeps the project in step as you work: `generate` after an edit of `romlift.toml`, `update` for what the
  analysis finds that the file lacks, `rename` for a function or symbol in the configuration and the C together.

It is not a decompiler: it writes no C beyond the stubs, and turning a function into matching C is your work, or that
of tools such as [asmlift](https://github.com/macabeus/asmlift), which the project is configured for. It does not
extract graphics, sound or text into editable assets, and the build it sets up is not shiftable: data stays as bytes
of the original ROM, and code is expected at its original address. It does not contain or download any ROM.

## Requirements

romlift and the projects it creates run on **macOS and Linux**. On Windows, use WSL 2; native Windows is not
supported.

- **Node.js 24.7 or later**, with npm. An older Node is refused with a message.
- **GNU binutils for ARM** (`arm-none-eabi-as`, `-ld`, `-objcopy`): `brew install arm-none-eabi-binutils` on macOS,
  `apt install binutils-arm-none-eabi` on Debian and Ubuntu.
- **`make`, `git`, a POSIX shell and a C compiler, `gcc` included**: Xcode's command line tools on macOS,
  `apt install build-essential git` on Debian and Ubuntu. `setup.sh` fetches agbcc with `git` and builds it from
  source with the host compiler.
- **Your own copy of the ROM.** See [ROMs](#roms).

`romlift init` itself needs only Node.js. The other tools are needed by `./setup.sh` and `make`, and `setup.sh`
names any that is missing before it does anything else. Optional:
[objdiff](https://github.com/encounter/objdiff) 3.7.2 or later opens the generated `objdiff.json`.

## Quick start

```sh
npx romlift init /path/to/your-rom.gba mygame
cd mygame
./setup.sh
make
```

1. **`npx romlift init <rom> [dir]`** analyses the ROM and writes the project into `dir` (default: the current
   directory, which may hold nothing but the ROM, `.git` and dot-files). The ROM is copied to `baserom.gba`. `npx`
   asks before it downloads romlift the first time; `npx --yes romlift` skips the question. `init` also writes
   `package-lock.json`, which asks the npm registry and can take up to a minute; `--no-lock` leaves that to
   `setup.sh`.
2. **`./setup.sh`** checks the tools and the ROM's SHA-1, fetches and builds agbcc into `tools/agbcc` (a few minutes,
   once), installs the romlift version the project's `package.json` pins, and generates the disassembly when it is
   absent. Run `git init` before it if you want the project in Git: it then registers `tools/agbcc` as a submodule.
3. **`make`** builds `<name>.gba` and compares its SHA-1 with the original's. `<name>` is the game code of the ROM's
   header in lower case, or what `init --name` gave.

To install romlift instead of running it through `npx`: `npm install --global romlift`, then `romlift init …`. Inside
a project, `npx romlift` always runs the version that project pins.

From there, the generated `README.md` and `AGENTS.md` of the project describe the work: replacing an `INCLUDE_ASM`
line with C, checking it with `make`, comparing a function in objdiff, naming functions and data.

## Commands

| Command | Where | What it does |
| --- | --- | --- |
| `romlift init <rom> [dir]` | anywhere | creates a project from a ROM: `romlift.toml`, `decomp.yaml`, the build files, `src/*.c` and the generated tree |
| `romlift generate` | in a project | regenerates `asm/`, `data/`, `expected/`, the linker script, `objdiff.json` and `modules.mk` from `romlift.toml` and the ROM, and keeps the `INCLUDE_ASM` lines of `src/*.c` in step; never writes `romlift.toml` |
| `romlift update [--write]` | in a project | shows what the analysis finds that `romlift.toml` lacks, as a patch that keeps your comments; `--write` saves it |
| `romlift rename <old> <new>` | in a project | renames a function or symbol in `romlift.toml`, in the C of `src/` and `include/` and in hand-written assembly together; run `generate` after it |
| `romlift explain <addr>` | in a project, or anywhere with `--rom <rom>` | says what romlift decided about one address and which rules decided it; in a project, `<addr>` may be a function or symbol name |

In a project:

```sh
npx romlift generate --dry-run
npx romlift update --write
npx romlift rename sub_08000104 UpdatePlayer
npx romlift generate
npx romlift explain 0x08000104
npx romlift explain UpdatePlayer
```

`romlift help <command>` (or `romlift <command> --help`) prints a command's options, and `romlift --version` the
version. Every command takes `--json` and prints NDJSON for scripts and agents; none reads standard input or asks a
question. Exit codes: `0` ok, `1` an error in the input or the project, `2` a command line that is not usable, `3` a
failed self-check, `70` a bug in romlift. [docs/cli.md](docs/cli.md) is the full reference: every option, the
environment variables, the `--json` lines and the exit codes.

## What a generated project contains

| Path | What it is |
| --- | --- |
| `romlift.toml` | the project: modules, function names and boundaries, symbols, overrides. Yours; the one file that decides what is generated ([reference](docs/romlift-toml.md)) |
| `src/<module>.c` | one C file per `c` module, an `INCLUDE_ASM` line per function until you decompile it. Yours |
| `include/` | `global.h`, GBA types and I/O register names, the `INCLUDE_ASM` macro. Yours |
| `Makefile`, `mk/`, `setup.sh`, `.github/workflows/build.yml` | the build, the setup of a checkout, and a CI workflow that builds only when you give it a private URL of your ROM. Written once, yours |
| `README.md`, `AGENTS.md` | the project's own guide for people and for coding agents, with the whole workflow |
| `decomp.yaml`, `package.json`, `<name>.sha1` | settings other tools read, the romlift version the project pins, and the SHA-1 `make` checks |
| `asm/`, `data/`, `expected/`, `ldscript.txt`, `symbols.ld`, `modules.mk`, `objdiff.json` | generated from `romlift.toml` and the ROM, never edited, not committed (`.gitignore`): `./setup.sh` generates them in a fresh clone |
| `tools/agbcc` | the compiler, fetched and built by `setup.sh` from [macabeus/agbcc](https://github.com/macabeus/agbcc) at a pinned commit (`AGBCC_URL=<mirror> ./setup.sh` fetches it from elsewhere) |
| `baserom.gba` | your ROM, ignored by Git |

What that gives you beyond a build that matches:

- **objdiff targets.** `make expected` builds each module's target object, and `objdiff.json` lists the C modules,
  so objdiff scores each function against the original as you write it.
- **Per-module compiler and flags.** A C module builds with `agbcc` or `old_agbcc` and its own flags. `init` proposes
  them where the code shows them (a save library's known build, the frame pointer of `-O0`, the idioms of `-O1`) and
  prints the evidence; what you set in `romlift.toml` always wins.
- **A debug ELF.** `make debug` builds the ROM's ELF with DWARF for the C modules, for tools that read symbols,
  source lines and types beside a running game, such as [gba-kit](https://github.com/macabeus/gba-kit).
- **asmlift configuration.** `decomp.yaml` and `objdiff.json` carry what
  [asmlift](https://github.com/macabeus/asmlift) needs to draft a function and score it.
- **Hand-written code and RAM code.** A module can be built from an assembly file of your own
  (`[[modules]] source`), read-only data can be defined in C (`data_start`), and code the game copies to RAM is
  declared with an override (`runs_at`).

## Library signatures

romlift can recognise known libraries in a ROM (m4a, libgcc, libc, the BIOS call stubs, the save and serial
libraries) from **signature files**, name their functions and give each library a module of its own.

**The npm package contains no signature files.** As installed, romlift names no library: `init` prints the warning
`W_SIGNATURES_ABSENT` and library code stays in ordinary modules under default names (`sub_08001234`). The project
builds and matches the same either way; only the names and the module split differ. `init --no-signatures` turns the
feature and the warning off for a project.

When you have signature files, name their directory in `ROMLIFT_SIGNATURES`:

```sh
export ROMLIFT_SIGNATURES=/path/to/signature-files
npx romlift init /path/to/your-rom.gba mygame
```

`update` and `explain --rom` read the same variable. Signature files are built from reference decompilations with a
maintainer's tool of the source repository; [Running from a source checkout](#running-from-a-source-checkout) says
what that needs.

## Limitations

- **agbcc games only.** The analysis rules describe the code agbcc and its assembler emit. On a game built with
  another compiler, expect poor function boundaries. `init` still writes a project only when its self-checks pass.
- **How far it has been measured.** The rules were developed on six games that have public matching decompilations
  (Klonoa: Empire of Dreams, Sonic Advance 2 and 3, Fire Emblem 7 (Japan), Pokémon Emerald, The Legend of Zelda: The
  Minish Cap) and measured on two more that were never used to develop them (Pokémon FireRed and Ruby), which are of
  the same family as Emerald. There is no measurement yet on a codebase unlike all of these, so expect some wrong
  boundaries on a new game; `romlift.toml` is where you correct them.
- **Code that runs from RAM is not found.** Declare each range by hand (`[[overrides]]` with `runs_at`).
- **Data in C is read-only data in a declared range.** Initialised and zero-initialised globals stay in assembly.
- **Not shiftable, no assets.** Data is emitted as bytes and words of the ROM, not as typed, editable assets.
- **Write-once files are not upgraded.** A later romlift regenerates the generated tree, but never rewrites the
  `Makefile`, `setup.sh`, `AGENTS.md` and the other files `init` wrote once.
- **Memory.** The command runs Node with a 1,024 MiB heap. If a command is aborted for memory, raise it:
  `ROMLIFT_MAX_OLD_SPACE_MIB=4096 npx romlift generate`.
- **Network at setup.** `./setup.sh` fetches agbcc from GitHub and romlift from the npm registry.
- **No native Windows.**

## ROMs

**You must supply your own, legally obtained ROM.** romlift distributes no ROM and no part of one: the package and
its repository hold no game code or data, and the tool downloads none. A generated project keeps the ROM and
everything generated from it out of Git (`.gitignore`), so that a repository you publish holds your `romlift.toml`
and your C, not the game. Keeping it that way, and what you may publish, is your responsibility under the law that
applies to you. romlift is not affiliated with or endorsed by Nintendo or any game's publisher.

## Reporting bugs

Open an issue at <https://github.com/macabeus/romlift/issues> with:

- `romlift --version`, `node --version` and your operating system;
- the command you ran and everything it printed (add `--json` for the exact diagnostics);
- the ROM's SHA-1, which `romlift.toml` records.

**Never attach a ROM, a part of one, or generated `asm/` or `data/` files.** An address and the output of
`romlift explain <addr>` are usually enough to reproduce a wrong boundary. Every diagnostic has a code (`E_…`,
`W_…`, `I_…`); [docs/diagnostics.md](docs/diagnostics.md) lists them all. Exit code 70 (`internal error` or
`invariant violated` in the message) is always a bug in romlift.

## Running from a source checkout

To try a commit that is not released, build a checkout:

```sh
git clone https://github.com/macabeus/romlift.git
cd romlift
npm ci
npm run build
```

Then name its command in `ROMLIFT_CLI` to create and build a project with it:

```sh
export ROMLIFT_CLI="node /path/to/romlift/dist/cli/bin.js"
romlift() { node /path/to/romlift/dist/cli/bin.js "$@"; }
romlift init /path/to/your-rom.gba mygame
cd mygame
./setup.sh
make
```

`ROMLIFT_CLI` makes `./setup.sh` run that command instead of installing romlift with npm, and makes `init` skip
writing `package-lock.json`. The shell function is there because `$ROMLIFT_CLI init …` works in bash but not in zsh,
which does not split a variable into words. Inside the project, run `romlift generate` and the other commands
through the function wherever the project's guide says `npx romlift`.

**Building signature files** needs more than the checkout:

- the matching decompilations the specs in `signatures/specs/` take their references from (fe7j, klonoa,
  pokeemerald, sa2, sa3 and tmc), each built, with its ROM, ELF and map, in the directory `ROMLIFT_BENCH_ROOT` names
  ([docs/benchmark-roms.md](docs/benchmark-roms.md) lists the repositories and commits);
- the `tools/agbcc` submodule, fetched and built (`git submodule update --init tools/agbcc`, then `npm run agbcc`):
  the `libc` spec takes one reference from its C library.

```sh
for s in signatures/specs/*.json; do npm run signatures -- build "$s" || exit 1; done
```

The files land in the checkout's `signatures/` directory, which a romlift run from that checkout reads by itself;
`ROMLIFT_SIGNATURES=/path/to/romlift/signatures` points any other romlift at them. They are derived from the bytes of
the reference ROMs and are not committed.

Contributors and agents: [AGENTS.md](AGENTS.md) has the commands, the code rules and the benchmark rules.

## Documentation

| Document | Contents |
| --- | --- |
| [docs/cli.md](docs/cli.md) | the commands and their options, the environment variables, `--json` output, exit codes |
| [docs/romlift-toml.md](docs/romlift-toml.md) | every key of `romlift.toml` |
| [docs/diagnostics.md](docs/diagnostics.md) | every diagnostic code: what it means and what to do |
| [CHANGELOG.md](CHANGELOG.md) | what each release changes |
| [docs/architecture.md](docs/architecture.md) | the design: layers, the analysis, the printer, emission, signatures, the benchmark and its gates |
| [docs/decisions.md](docs/decisions.md) | the decision records, with the alternatives rejected |
| [docs/benchmark-roms.md](docs/benchmark-roms.md) | the games romlift is measured on, and the rule that ROMs are never committed |
| [docs/history.md](docs/history.md) | how romlift was built, phase by phase, with links to each phase's record |

These documents are in the repository, not in the npm package.

## License

[MIT](LICENSE)
