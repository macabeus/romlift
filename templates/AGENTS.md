# AGENTS.md

Instructions for agents (and people) working in this repository: a matching decompilation of @@title@@. The goal is C
source that `make` builds into a ROM identical, byte for byte, to the original (SHA-1 in `@@sha1File@@`). The project
was created by [romlift](https://github.com/macabeus/romlift) @@romliftVersion@@ (`package.json` pins it).

## Build

| Command | What it does |
| --- | --- |
| `./setup.sh` | once per clone or git worktree, and again after a pull: checks the toolchain, builds agbcc into `tools/agbcc/bin`, copies `@@romFile@@` from the main worktree, installs romlift, generates the tree when `asm/` is absent or `romlift.toml` changed since the last `romlift generate` |
| `make` | builds `@@builtRom@@` and compares its SHA-1 with `@@sha1File@@`; exits 0 only on a match, the only verdict that counts |
| `make rom` | builds `@@builtRom@@` without the comparison |
| `npx romlift generate` | rewrites the generated files from `romlift.toml` and the ROM |
| `make expected` | builds each module's objdiff target, `build/expected/<module>.o` (no compiler; `objdiff.json` lists the C modules') |
| `make debug` | builds `build/debug/@@name@@.elf`: the ROM's ELF with DWARF debug information for the C modules ("Checking what code does at runtime with gba-kit") |
| `npx romlift rename <old> <new>` | renames a function, entry point or symbol of `romlift.toml`, or a default data name `gUnk_<ADDR>`, in it, in the C of `src/` and `include/` and in hand-written module sources together |
| `npx romlift update [--write]` | proposes what the analysis finds that `romlift.toml` lacks (functions, entry points, symbols, library modules, a module's compiler and flags, the borders of code that runs from RAM), as a patch that keeps its comments; `--write` saves it |
| `npx romlift explain <addr>` | explains what romlift decided about one address (or a name of `romlift.toml`): which function owns it, why (the rules), its chunk and item |
| `make clean` | removes `build/` (the objdiff targets and the debug ELF with it), the built ROM, its ELF and its map |

`@@romFile@@` is the original ROM. It is never committed (`.gitignore`); bring your own copy.

`npx romlift` runs the romlift version `package.json` pins, which `./setup.sh` installs (romlift is an npm package;
`package-lock.json` records the exact install, and `./setup.sh` writes it when it is missing). It needs
Node.js 24.7 or later, and the project builds on macOS and Linux (on Windows, inside WSL 2). When a romlift command aborts with Node's
"heap out of memory", raise its heap limit with `ROMLIFT_MAX_OLD_SPACE_MIB` (in MiB).

**`ROMLIFT_CLI`** runs another romlift instead, such as a source checkout you built: with
`ROMLIFT_CLI="node /path/to/romlift/dist/cli/bin.js" ./setup.sh`, setup.sh skips the npm install and runs that command
instead of `npx romlift`. Run every other romlift command of this file the same way then
(`node /path/to/romlift/dist/cli/bin.js generate` for `npx romlift generate`).

## What is generated and what is yours

- **Tool-owned, never edit:** `asm/`, `data/`, `expected/`, `ldscript.txt`, `symbols.ld`, `modules.mk`,
  `objdiff.json`. `romlift generate` rewrites them from `romlift.toml` and the ROM, and a hand edit is lost on the next
  run. They are not committed (`.gitignore`): `./setup.sh` generates them in a fresh clone or worktree, where `asm/` is
  absent. **After a `git pull` or a checkout that changes `romlift.toml`, run `npx romlift generate` (or `./setup.sh`)
  before `make`:** `modules.mk` records the SHA-1 of the `romlift.toml` it was generated from, and `make` stops with a
  message while they differ, rather than build a stale tree. After one that changes the romlift version `package.json`
  pins, run `./setup.sh` and then `npx romlift generate` yourself: neither `make` nor `./setup.sh` notices a new
  romlift. `.romlift/` is romlift's own state (the list of the files it generated, its lock), not committed either:
  never edit it.
- **Yours, commit them all:** `romlift.toml` (modules, function names and boundaries, symbols; the one place to change
  what is generated), `src/*.c`, any hand-written assembly a module builds from (`source`, below), `include/`
  (`global.h` with `gba/types.h` and `gba/io_reg.h`, the types and I/O registers decompiled C includes; `include_asm.h`
  and `macros.inc`, which the `INCLUDE_ASM` lines need), `Makefile`, `mk/*.mk`, `setup.sh`, `decomp.yaml` (the settings
  the project's tools share: the ROM, the build's paths, asmlift's compiler line), `package.json` (it pins the romlift
  version) and `package-lock.json`, `@@sha1File@@`, `.gitignore`, `.gitmodules`, `.github/workflows/build.yml`,
  `README.md` and this file. After `init`, romlift changes only these: `generate` writes a missing `src/<module>.c` and
  edits the `INCLUDE_ASM` lines of the others, `update --write` patches `romlift.toml`, and `rename` edits the name it
  renames. A later romlift version does not update the rest.
- **The build name** (`@@name@@`) is written into those files, not read from `romlift.toml` after `init`: changing
  `[build] name` alone changes nothing (`romlift generate` warns, `W_BUILD_NAME_IGNORED`). To rename the build, change
  `NAME` in the `Makefile`, `SHA1_FILE` in `setup.sh`, the names in `.gitignore` and `decomp.yaml`, and `@@sha1File@@`
  (its file name and the ROM name inside it) together with the key.

## Decompiling a function

Every module of kind `c` has a `src/<module>.c` holding one line per function, in ROM order:

```c
INCLUDE_ASM("asm/nonmatchings/<module>", FunctionName);
```

`INCLUDE_ASM` (`include/include_asm.h`) assembles the function's generated file,
`asm/nonmatchings/<module>/FunctionName.s`, in place. To decompile the function, replace that line with C that compiles
to the same bytes, then run `make`; never edit the `.s` file. Once the C defines it, `romlift generate` moves that file
to `asm/matchings/<module>/`, so `asm/nonmatchings/` lists only what is left. To go back to the assembly, delete the C
and run `npx romlift generate`, which writes the `INCLUDE_ASM` line and the file back; a line put back by hand fails in
the assembler until then, and `make` warns which.

Write decompiled C in `src/<module>.c` itself, or in a `src/*.c` file it `#include`s ("Included files and headers").

### Renaming a function or moving a boundary

Change the function's entry in `[functions]` of `romlift.toml` and run `npx romlift generate`: it rewrites the generated
files and brings the `INCLUDE_ASM` lines of `src/*.c` in line with them (it adds the line of a function the module
gained and removes the line of one it lost or renamed), and it never touches a line of C you wrote. So the C of a
function you have already decompiled must change with the entry: rename its definition too (`npx romlift rename` does
both), or move it to the other module's file when the edit moves the function. When only one of the two changed, in C or
in `romlift.toml`, `romlift generate` refuses and writes nothing (`E_C_STALE_DEFINITION`, `E_C_DEFINITION_MOVED`), since
the `INCLUDE_ASM` line it would add would define the function twice. When the other module's file does not exist yet (a
new module), create it with only the C: `romlift generate` adds its `#include "include_asm.h"` and the module's other
`INCLUDE_ASM` lines around it.

**`npx romlift rename <old> <new>`** renames the entry of `romlift.toml` named (or aliased) `<old>` on its one line,
drops its `from` key (the name is yours from then on), and renames every identifier `<old>` of `src/`, `include/` and
the modules' hand-written `source` files (never a comment, a string or a character literal; the `INCLUDE_ASM` line
included). It never runs `romlift generate`: run it next, and the chunk file follows. It refuses, changing nothing, when
`<new>` is not a C identifier or is already a name of the project (an entry, an alias or a module of `romlift.toml`, or
a name the generated files use, such as a default `unk_…`, `gUnk_…` or `_0800…` label), when `<old>` names nothing, or
when a file it cannot edit names `<old>`: a symbolic link (an edit would replace the link with a file), a file that is
not UTF-8 text, or a binary. It warns (`W_RENAME_SKIPPED`) of every other such file it left alone.

It renames what `romlift.toml` lists (every function is listed) and the default data names `gUnk_<ADDR>`: renaming one
adds its `[symbols]` entry under the new name (`0x03004FD4 = "gPlayer"`); add `size` to that entry when you know it.
Every RAM address the code loads has such a name until you give it one: `symbols.ld` defines `gUnk_<ADDR>`, so C can
name it at once (`extern u32 gUnk_03004FD4;`). The exception is the BIOS's top of IWRAM, 0x03007F00 to 0x03007FFF (its
stacks, and the words at 0x03007FF8, 0x03007FFC and 0x03007FF0 that GBA projects usually name `INTR_CHECK`,
`INTR_VECTOR` and `SOUND_INFO_PTR`), whose words stay numbers, as the C's constants compile; this project's headers do
not define them, so add the constants to a header of yours when C needs them. A word inside a sized symbol prints as
`name + offset` instead, and a symbol without `size` is sized by the furthest access the code makes through its address.
Any other default name (`unk_<ADDR>`, a chunk's) needs its entry first.

**To rename a `c` module,** change its `name` in `[[modules]]` and move its source in the same step
(`git mv src/<old>.c src/<new>.c`), then run `npx romlift generate`: it replaces the file's
`INCLUDE_ASM("asm/nonmatchings/<old>", …)` lines with the new directory's and keeps your C. Renamed in `romlift.toml`
alone, the old file is left unbuilt (`W_C_FILE_UNUSED`), and if it holds decompiled C `romlift generate` refuses
(`E_C_DEFINITION_MOVED`) until you move it.

### Entry points

`[functions]` lists the functions: each gets its own file and is decompiled on its own. `[entry_points]` lists the other
names code reaches inside a function's code, as hand-written code and libraries have them: a second entry that falls
into the code around it, a shared tail, an ARM part inside a Thumb function (m4a's `SoundMainRAM`), or the startup code
the cartridge entry branches to (`init` puts it there):

```toml
[entry_points]
0x080000C0 = { name = "Init", mode = "arm" }
```

An entry point is a global label inside the file of the nearest function below it, with no file of its own, and the
analysis does not cut that function there. `romlift generate` refuses one that lies inside no function
(`E_ENTRY_POINT_OUTSIDE`). A function whose code holds an entry point cannot become one C function as it stands: C has
no second entry into a function. To split such code the way its source did, move the line from `[entry_points]` to
`[functions]` (an address is in one table only) and run `npx romlift generate`; to fold a function into the one
before it, move its line the other way. `npx romlift rename` renames entry points like functions.

### `#if` blocks

`INCLUDE_ASM` lines inside `#if`/`#ifdef` blocks are yours: `romlift generate` never edits them and puts new ones
outside them, and when an edit leaves one naming a function its module no longer has it refuses (`E_C_CONDITIONAL_STUB`)
until you rename or remove it. A definition inside such a block holds nothing for the default build: the function keeps
its `INCLUDE_ASM` line, in the block's `#else` branch or outside the block, unless every branch of a block with an
`#else` defines it (`#ifdef NONMATCHING` C `#else` a `NAKED` definition `#endif`).

romlift reads an `#if` block inside a function as the compiler would, one branch at a time, so a branch may open a
brace the other does not (`#ifndef NONMATCHING` around a `do {` and its `} while (0);`). At file scope, the branches
of a block must end alike: a head split across `#if`/`#else` is fine, but a macro call with no `;` in one branch
(`ASM_FUNC("…", void f(void))`) against a definition in the other is not. romlift cannot read such a file exactly:
while its `INCLUDE_ASM` lines already match `romlift.toml` it only warns (`W_C_UNSCANNABLE`) and edits nothing, and
when they would have to change it refuses (`E_C_UNSCANNABLE`): change them yourself, or end the branches alike.

### Included files and headers

A `src/*.c` file directly under `src/` that `src/<module>.c` `#include`s at file scope, and those it includes in turn,
are part of the module: romlift reads their C and their `INCLUDE_ASM` lines. It never edits an included file: when a
`romlift.toml` edit means an `INCLUDE_ASM` line in it must go or be renamed, `romlift generate` refuses
(`E_C_FRAGMENT_STUB`, naming the file), and when a new line's place in ROM order lies inside it, it refuses too
(`E_C_STUB_UNPLACED`); change the included file yourself, then run `npx romlift generate` again. romlift reads no other
included code: when `src/<module>.c` includes a file of another name (`#include "part.inc"`, a file in a subdirectory of
`src/`, any quoted include but a `.h`), `romlift generate` refuses to add an `INCLUDE_ASM` line to `src/<module>.c`
(`E_C_STUB_UNPLACED`), since that file may define the function.

Never `#include` another module's source: `make` compiles it on its own, so its functions would be built twice, and
`romlift generate` refuses (`E_C_MODULE_INCLUDED`), even under `#if 0`. To make an included file a module of its own,
remove its `#include` in the same step as you add the module to `romlift.toml`; `romlift generate` then gives the file
the new module's `INCLUDE_ASM` lines.

A file that gains an `INCLUDE_ASM` line and has no other left of its own gains `#include "include_asm.h"` too, unless it
already gets the macro: from its own lines, from a `src/*.c` it includes, or from a header either includes (one that
`#define`s it or includes `include_asm.h`, at any depth). So a `global.h` that defines the macro and includes
`macros.inc` itself is left alone, since a second `macros.inc` would stop the assembler.

romlift finds a header as the Makefile's `cpp -nostdinc -I include -I tools/agbcc/include` does, symbolic links
included: `#include "…"` in the including file's own directory first (its links followed), then in `include/`, then in
`tools/agbcc/include/` (agbcc's `<string.h>`, `<stdint.h>` and the rest, which `./setup.sh` installs); `#include <…>` in
the last two only. It does not evaluate an `#if` around an `#include`, an `#include` spelled with a macro, or an include
directory you add to `CPPFLAGS`. When a header it does not reach for one of these reasons defines `INCLUDE_ASM` and
romlift adds `#include "include_asm.h"` anyway, `make` stops in the assembler (`Macro … was already defined`): delete
that line.

### Entries named by library signatures

romlift recognises library code (m4a, libgcc, libc, the BIOS call stubs, …) by its bytes and names it: such an entry of
`[functions]` or `[symbols]` carries `from = "sig:<library>@<version>"`, and the library gets an `asm` module of its own
(`[[modules]]` with `library` and `version`). Every `romlift generate` checks an entry with `from` against the code it
finds (a warning, `W_LISTED_INVALID`, when they disagree); the TOML still decides. Rename such an entry like any other:
the rename drops its `from`. `npx romlift update --write` renames only entries that still carry a default name, so a
name you gave is never replaced. `[signatures] libraries` holds the libraries `init` placed; remove the key, or add a
library, to let `update` use another. `update` warns (`W_SIGNATURE_LIBRARY_UNLISTED`) when a library the list leaves out
has code in the ROM.

romlift names a library only when it has that library's signature file. When it finds none, `init` names no library and
says so (`W_SIGNATURES_ABSENT`); set `ROMLIFT_SIGNATURES` to a directory of signature files to give it some. When the
files arrive after `init`, `update --write` renames the library's functions but adds no library module where `init`'s
default modules already lie (`W_LIBRARY_MODULE_DROPPED`, naming the region): it only inserts modules. To give the
library its `asm` module by hand, in `romlift.toml`: delete the `[[modules]]` blocks with default names (`main_<n>`,
`asm_<ADDR>`) that start inside the region the warning names; add, at the region's start,

```toml
[[modules]]
name = "m4a"
start = 0x0804F284
kind = "asm"
library = "m4a"
version = "2001"
```

and, when the region ends inside code a deleted module held, a `[[modules]]` of the kind it had at the region's end
(a `c` module needs a name of its own, such as `main_<ADDR>`). Move any decompiled C out of the deleted modules' files
first; a `src/<module>.c` left holding only `INCLUDE_ASM` lines can be deleted (`romlift generate` warns
`W_C_FILE_UNUSED` while it exists). Then run `npx romlift generate` and `make`.

### Compiler and flags

Each C module is compiled by `tools/agbcc/bin/<compiler>` (`[[modules]] compiler` in `romlift.toml`, default
`[build] compiler`), with the flags `modules.mk` lists; `mk/<compiler>.mk` holds the recipe. `[[modules]] cflags` follow
the compiler's default flags, and the last `-O` wins: `cflags = ["-O1"]` builds the module at -O1.

`init` writes, and `update` proposes, the `compiler` and `cflags` a module's code shows, printing the evidence. The
first of these to find some decides:

- a library's own build, where that is known (Nintendo's save libraries): a library signature must have placed the
  module's code, or the module must name the library with its `library` key. A save library's ID string in the ROM, such
  as `EEPROM_V124`, does not say where its code lies: alone, it only gives a note with the keys to set
  (`I_LIBRARY_BUILD_UNLOCATED`);
- the frame pointer that functions set up at -O0;
- the spelling -O1 gives `x & ~k` and `x == -k`.

Neither ever changes a module whose `compiler` or `cflags` you set: when the code of such a module shows another build
than the one you gave it, they warn (`W_BUILD_FLAGS_DISAGREE`, with the evidence) and keep yours.

At -O0 and -O1 the compiler also writes each address a function loads into `.rodata`, as a word nothing reads: the
original build did too, so once such a function is C, its module needs a data range (`data_start`, "Data defined in C").
`init` and `update` say so when they give a module one of these levels (`I_BUILD_FLAGS_DATA_RANGE`), and `update` warns
when the module already holds C, which was matched with other flags (`W_BUILD_FLAGS_DECOMPILED`).

## romlift.toml reference

`romlift.toml` is the one file that decides what is generated. `init` writes it, `update --write` and `rename` patch it
(keeping your comments), and you edit it by hand; `romlift generate` only reads it. An unknown key or a wrong value is
refused with its line (`E_TOML_SCHEMA`). Addresses are written `0x` plus hex digits; an address used as a key is `0x`
plus exactly eight upper-case hex digits (`0x08000470`; anything else is `E_TOML_KEY_SPELLING`). An address is listed
once in `[functions]` and `[entry_points]` together, and once in `[symbols]` (`E_DUPLICATE_ADDRESS`).

| Key | Value | Meaning |
| --- | --- | --- |
| `schema` | `1` | the format's version |
| `[rom] path` | `"@@romFile@@"` | the ROM in the project; always this name |
| `[rom] sha1` | 40 lower-case hex digits | the ROM the project was made from; every command refuses another (`E_ROM_SHA1_MISMATCH`) |
| `[build] name` | letters, digits, `.`, `_` and `-` | the build name `init` used (`<name>.gba`, `<name>.sha1`); read by `init` only, see "The build name" above |
| `[build] compiler` | `"agbcc"` or `"old_agbcc"` | the compiler of every C module that names none |
| `[signatures] enabled` | `true` or `false` | whether romlift uses library signatures in this project (`init --no-signatures` writes `false`) |
| `[signatures] libraries` | array of library names; optional | the libraries whose signature files are used; absent, every file found is |

`[[modules]]`, one block per module, in ROM order (the link order):

| Key | Value | Meaning |
| --- | --- | --- |
| `name` | letters, digits and `_`, not starting with a digit | names the module's files (`src/<name>.c`, `asm/<name>.s`, `data/<name>.s`) and its object |
| `start` | address | where the module begins; it ends where the next one starts. Not every address is a legal start (`E_MODULE_BORDER` says why; `npx romlift explain <addr>` shows what lies there) |
| `kind` | `"c"`, `"asm"` or `"data"` | `c`: built from `src/<name>.c`, one `INCLUDE_ASM` line per function until it is decompiled; `asm`: built from generated assembly, or from `source`; `data`: no code |
| `data_start` | address; optional, `c` only | the module's C data range ("Data defined in C") |
| `source` | a `.s` path in the project; optional, `asm` only | hand-written assembly the module is built from ("Hand-written assembly") |
| `compiler` | `"agbcc"` or `"old_agbcc"`; optional, `c` only | this module's compiler instead of `[build] compiler` |
| `cflags` | array of strings; optional, `c` only | flags after the compiler's default ones; the last `-O` wins |
| `library`, `version` | strings; optional | the library a signature recognised in the module, and which release of it |
| `generated` | `true` (default) or `false` | `false`: romlift neither writes nor deletes this module's files, and gives it no objdiff target |

`[functions]`, `[entry_points]` and `[symbols]` map an address to a name, as a string (`0x08000470 = "AgbMain"`) or as
a table with more keys (`0x080000FC = { name = "IntrMain", mode = "arm" }`):

| Key | In | Meaning |
| --- | --- | --- |
| `name` | all three | the name, an assembler symbol (a letter or `_`, then letters, digits, `_`, `.` and `$`). Unique in its module, and in the project unless every use is private to its own module, as a `static` function's name is (`E_NAME_COLLISION`) |
| `mode` | functions, entry points | `"thumb"` (default) or `"arm"`. A Thumb address is even here: the function's address, not the pointer to it with bit 0 set (`E_FUNCTION_MISALIGNED`) |
| `size` | all three | bytes. A function's or entry point's extent when you know it (even; otherwise the analysis finds it); a symbol's size, which makes a word pointing inside it print as `name + offset` |
| `type` | symbols | for a sized symbol in the ROM: `"pointers"` prints it as words that name labels, `"bytes"` as bytes that are never read as pointers |
| `aliases` | all three | array of other names defined at the same address, for code that still uses an old name; `rename` finds an entry by an alias too |
| `from` | all three | where a name romlift proposed came from (`"sig:m4a@2001"`, "Entries named by library signatures"); `rename` drops it |

`[[overrides]]`, facts the analysis cannot find, written by hand:

| Key | Value | Meaning |
| --- | --- | --- |
| `start`, `size` | address, bytes | the range |
| `kind` | `"code"` or `"data"` | `data`: the range is data, no function extends into it; `code`: the range is code |
| `mode` | `"thumb"` (default) or `"arm"`; `code` only | its instruction set |
| `runs_at` | address; optional | the range is copied to this address and runs there ("Code that runs from RAM") |

An override that changes nothing is reported (`W_OVERRIDE_IGNORED`), an illegal one refused (`E_OVERRIDE_INVALID`).
Every diagnostic romlift prints carries its code (`E_…` an error, `W_…` a warning, `I_…` a note) and says what to
do; with `--json` a command prints them as NDJSON lines.

## Comparing a function with objdiff

`romlift generate` writes, for each module it generates (none for one with `generated = false` or a `source`),
`expected/<module>.s`: the module as its build unit assembles it while every function is `INCLUDE_ASM` (a C module's
generated `.s` files, each included as `INCLUDE_ASM` would include it). `make expected` assembles it as it is into
`build/expected/<module>.o`, the target object: the symbols, relocations and bytes `build/src/<module>.o` had before you
decompiled anything. `objdiff.json` lists one unit per C module, in ROM order, with that target, the object `make`
builds from `src/<module>.c`, `build/src/<module>.o`, and the compiler and flags the module builds with (`scratch`).
Open the project in objdiff (or run `objdiff-cli`) after `make expected`: it runs `make build/src/<module>.o` itself
before each diff (`build_base`), never `make expected` (`build_target` is false), so run `make expected` again after a
`romlift generate` that changed `expected/`. Decompiling or reverting a function changes only the path
`expected/<module>.s` includes its file from (`asm/nonmatchings/` or `asm/matchings/`), not the target, so it needs no
`make expected`; a change to `romlift.toml` may. Before you change anything, objdiff scores every function at 100%. Use
objdiff 3.7.2 or later (the version romlift is tested with): older releases cannot load the targets (`Unsupported ARM
implicit relocation`).

## Drafting a function with asmlift

[asmlift](https://github.com/macabeus/asmlift) (`npm install -g @asmlift/cli`) turns one function's assembly into C
and scores it against the function's objdiff target. `decomp.yaml` and `objdiff.json` configure it, so it needs no
flags of its own:

```sh
make expected
make debug
asmlift asm/nonmatchings/<module>/<Function>.s --score-against build/expected/<module>.o
```

`make debug` builds the ELF asmlift reads names and types from, `build/debug/@@name@@.elf` (`tools.asmlift.elf` in
`decomp.yaml`). With a global's type it can write a struct's field by its name; the type is there once some C of the
project uses that global. asmlift stops with an error while the file is missing, as after `make clean`, and reads old
types when it is stale: run `make debug` again after changing the C or a header.

asmlift's score is evidence, `make` is the verdict. Its README documents the rest.

## Checking what code does at runtime with gba-kit

Reading assembly says what a function computes; running it says when it runs, who calls it and what it changes. Use
that before you name a function, a global or a struct field, and when two readings of the same code are both
plausible. [gba-kit](https://github.com/macabeus/gba-kit) runs the ROM without a window, from a Node.js script, and
reads names, source lines and types from the build's ELF.

`make debug` builds that ELF, `build/debug/@@name@@.elf`: every C module compiled again with `-g`, linked as the ROM
is. Debug information is not loaded, so its bytes are the ROM's (the recipe fails otherwise) and every address in it is
an address of `@@builtRom@@`. `@@name@@.elf`, which `make` links, has the symbols but no debug information: names
resolve in it, source lines and types do not. Functions still in `INCLUDE_ASM` have a symbol and nothing else in both.

Keep the scripts in a directory with a `package.json` of its own, `runtime/`, so that installing gba-kit does not
depend on this project's `package.json`:

```sh
mkdir -p runtime && cd runtime
npm init -y
npm install @gba-kit/gba-node @gba-kit/debug-info
```

`runtime/who-calls.mjs`, which counts the calls of one function in the ten seconds after power-on and names the callers:

```js
import { HeadlessRuntime } from '@gba-kit/gba-node';

const name = process.argv[2];
const runtime = await HeadlessRuntime.create({
  romPath: '../@@builtRom@@',
  elfPath: '../build/debug/@@name@@.elf',
  outputDir: 'out',
  logFn: () => {},
});
const { engine } = runtime;
if (engine.symbolToAddress(name) === null) throw new Error(`${name} is not a symbol of the ELF`);

const calls = engine.watchExecution(name, { maxHits: 8 });
await engine.wait({ frames: 600 });
calls.stop();

console.log(`${name}: ${calls.count} calls in 600 frames`);
for (const hit of calls.hits) {
  console.log('  called from', JSON.stringify(hit.callerLocation ?? engine.addressToSymbol(hit.lr)));
}
```

```sh
make && make debug
cd runtime && node who-calls.mjs AgbMain
```

The same `engine` presses buttons (`press`), waits for a frame count, a memory value or an address to execute
(`wait`), records every write to a global with the instruction that made it (`watchSymbol`, `watchMemory`), reads and
writes memory and C variables (`read16`, `write16`, `readVariable`, `writeVariable`), and saves screenshots and
savestates into `out/` (`takeScreenshot`, `saveState`; `loadState` resumes from one).
gba-kit's [scripting guide](https://github.com/macabeus/gba-kit/blob/main/docs/scripting.md) documents all of it.

What keeps a runtime result worth citing:

- **Take every address from the ELF**, by name (`symbolToAddress`, `readVariable`, a struct member's layout), never
  typed by hand: a script then fails when a name changes, instead of reading the wrong bytes.
- **Change one thing between two runs** that are otherwise the same (one write, one button), and report what moved.
  A value that merely correlates with something on screen is not yet evidence.
- **A name claims what the script observed, no more.** "Never called in the first ten seconds" is not "dead code":
  most of a game is out of reach of power-on, so start from a savestate at the place the code belongs to.
- **Run `make debug` again after changing the C**: the ELF is the tree as it was when you built it.
- **It is evidence for names and comments, never for matching.** `make` stays the only verdict on the bytes.

Commit the scripts a name or a comment rests on, and say in the comment which script shows it. `runtime/out/` and
`node_modules/` are in `.gitignore`: a savestate holds the game's memory, so it is not committed either.

## Hand-written assembly

Code the original developers wrote in assembly (ARM handlers, interrupt code, `crt0`-like stubs) has no C to find.
`init` puts each run of it in an `asm` module, and you may split one where the original files were split: any start
`generate` accepts is a legal border, including one between two hand-written functions. To keep the code in a file of
your own, under its real names, give its module a `source`:

```toml
[[modules]]
name = "rand_arm"
start = 0x08000278
kind = "asm"
source = "src/asm/rand_arm.s"
```

romlift then writes nothing for that module (no `asm/rand_arm.s`, no chunk files) and `make` assembles
`build/rand_arm.o` from your file. The path is relative to the project, ends in `.s` and lies outside the tool-owned
directories and `build/`. The file must put its bytes in `.text` and define, with `.global`, every label of the module
that other code names (`make` reports a missing one as an undefined reference): use romlift's names, or rename them with
`npx romlift rename`, which edits your `source` files too. Give a Thumb function `.thumb_func` and `.type <name>,
%function`, an ARM one `.arm` and `.type`, as the generated files do.

## Code that runs from RAM

Some code is copied from the ROM to RAM and runs there (m4a's `SoundMainRAM`, an interrupt handler). romlift does not
find it by itself: declare each such range in `romlift.toml` by hand, with its load address in the ROM, its size and the
address it runs at,

```toml
[[overrides]]
start = 0x0804F318
size = 0x3A4
kind = "code"
mode = "thumb"
runs_at = 0x03000388
```

then run `npx romlift update --write` (it adds the module borders the range needs: a range that runs from RAM is a
module of its own, `ram_<RUNADDR>`) and `npx romlift generate`. The linker script places that module at its run address,
loaded at its ROM address, and defines `__load_<module>`, its load address, which the code that copies it names.
`runs_at` must lie outside the ROM and away from every other range's run addresses, keep its ROM start's word alignment
(`runs_at` minus `start` a multiple of 4) and end inside the 32-bit address space; `romlift generate` refuses anything
else with `E_OVERRIDE_INVALID`. No function or symbol may be named `__load_<module>`, the linker script's name for a
range's load address, and the range's module may not be named `text`, `c_data_<m>` for a C module `m`, or `rodata_<m>`
for a C module with `data_start`: the linker script names the module's section `.<module>`, and those are its other
sections' names (`E_NAME_COLLISION`).

## Data defined in C

The linker script places the code (`.text`) of a C object. A C file that defines data (a `const` array, a string table,
an initialised or zero-initialised global) fails the link with:

```
src/<module>.c defines data; see AGENTS.md (only read-only data is placed, in a data range: data_start)
```

unless its module declares a **data range**: the bytes from `data_start` to the next module's start (or the ROM's end)
are then that C file's read-only data, and a `const` array defined there replaces its slice of the ROM. Declare it in
`romlift.toml` on the `c` module whose C defines the data, then run `npx romlift generate`:

```toml
[[modules]]
name = "main"
start = 0x080000F4
kind = "c"
data_start = 0x0800014C
```

`data_start` must be word-aligned, lie past the module's start and anywhere in the data after the code, not only right
after the module's own code (`romlift generate` refuses an address where code lies, inside a module that runs from RAM,
or overlapping another module's range, with `E_DATA_RANGE_INVALID`), and the range cuts only its own module or a `data`
module: a `data` module starting at `data_start` is dropped, one that holds it ends there. The range ends at the next
module of any kind, or at the ROM end when none follows, which `romlift generate` warns of (`W_DATA_RANGE_TO_ROM_END`):
to end it where the file's data ends, add a `data` module there. The linker script then places `src/<module>.c`'s
`.rodata` at `data_start` and checks that it is the range's exact size:

```
src/<module>.c's read-only data is not the <size> bytes of its data range [<data_start>, <end>); if the range ends in the zero padding before an aligned object, extend it over that object, as the original file did; see AGENTS.md
```

The size counts only what the C defines, so a range that ends in the zeros padding the next object to its alignment can
never match: the padding belongs to that object's file, and the C gets it only by defining that object too. Move the
range's end (the `data` module after it) past the next object and define it in the same file.

So the C file must define every byte of the range, in ROM order, with nothing between: no generated file holds those
bytes any more. Every label of the range that assembly still names (`gUnk_<ADDR>`, or its `[symbols]` name) must be a
symbol of that C file, under the same name. Data the C file puts in RAM (initialised or zero-initialised globals) still
fails the link with the first message: keep it in assembly and refer to it by its symbol (`extern`).
