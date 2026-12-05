# Changelog

What each release of romlift changes for someone who uses it. Changes that have not been released yet are under
"Unreleased".

## Unreleased

The first release.

### One command from a ROM to a build that matches

- `romlift init <rom> [dir]` analyses a Game Boy Advance ROM and writes a matching-decompilation project. Then
  `./setup.sh` and `make` rebuild the ROM byte for byte, with no file edited by hand.
- A project is written only when romlift's self-checks pass: the model covers the ROM without gap or overlap, every
  instruction prints as text that assembles back to its bytes, and the generated files, read back, lay out to the
  ROM.
- Runs on macOS and Linux (Windows through WSL 2) with Node.js 24.7 or later. An older Node is refused with a
  message.

### Analysis

- A Thumb and ARM decoder and a printer whose output GNU `as` assembles back to the same bytes; what cannot be
  printed as a mnemonic is printed as raw bytes with the instruction in a comment.
- Function boundaries, literal pools, jump tables, data between functions, entry points inside functions and
  hand-written assembly are found by rules written for the code agbcc emits. `romlift explain <addr>` names the rules
  that decided any address and what each rests on.
- Modules are proposed from the ROM: the header and startup code, C modules of a size you choose
  (`init --module-size`), hand-written assembly and data.
- Each C module's compiler and flags are proposed where the code shows them: a save library's known build, the frame
  pointer of `-O0`, the idioms of `-O1` and `-O2`.

### The project

- One configuration file, `romlift.toml`, holds modules, functions, entry points, symbols and overrides. Everything
  else under `asm/`, `data/` and `expected/`, the linker script, `modules.mk` and `objdiff.json` is generated from it
  and the ROM, and is not committed.
- One C file per module, with an `INCLUDE_ASM` line per function. `romlift generate` keeps those lines in step with
  `romlift.toml` and changes nothing else in your C.
- `Makefile`, `setup.sh` (it fetches and builds agbcc at a pinned commit and installs the romlift version the
  project pins), a CI workflow, GBA headers, and a `README.md` and an `AGENTS.md` that describe the whole workflow to
  people and to coding agents.
- Per-module compilers (`agbcc`, `old_agbcc`) and flags, modules built from an assembly file of your own
  (`source`), read-only data defined in C (`data_start`), and code that runs from RAM (`runs_at`).
- objdiff targets (`make expected`, `objdiff.json`), a debug ELF with DWARF for the C modules (`make debug`), and the
  configuration asmlift reads (`decomp.yaml`).

### Commands

- `init`, `generate` (`--dry-run`, `--out`), `update` (`--write`), `rename` and `explain`; `help [command]` and
  `--version`.
- `update` proposes what the analysis finds that `romlift.toml` lacks, as a patch that keeps your comments.
- `rename` renames a function or symbol in `romlift.toml`, in the C and in hand-written assembly together.
- Every command takes `--json` and prints NDJSON that always ends in a summary line, and none reads standard input.
  Exit codes: 0 ok, 1 an error in the input or the project, 2 a command line that is not usable, 3 a failed
  self-check, 70 a bug.
- Every diagnostic has a code; `docs/diagnostics.md` in the repository explains each.

### Library signatures

- romlift can recognise m4a, libgcc, libc, the BIOS call stubs and the save and serial libraries from signature
  files, name their functions and give each library a module.
- The package contains no signature files. Without them no library is named (`W_SIGNATURES_ABSENT`) and the project
  builds the same. `ROMLIFT_SIGNATURES` names a directory of signature files to use; they are built from reference
  decompilations with a tool of the source repository.

### Known limitations

- The analysis is written for agbcc games, and has been measured on eight of them.
- Code that runs from RAM is declared by hand. Initialised and zero-initialised globals stay in assembly.
- The build is not shiftable, and no graphics, sound or text is extracted.
- No native Windows.
