# romlift.toml

`romlift.toml` is the one file that decides what romlift generates for a project: its modules, the functions with
their names and boundaries, the symbols, and the facts the analysis cannot find by itself.

- `romlift init` writes it. `romlift update --write` and `romlift rename` patch it, keeping your comments and the
  order of your lines. You edit it by hand.
- `romlift generate` only reads it, and never writes it. Run `generate` after every edit: `make` stops on a
  generated tree older than the file.
- An unknown key or a wrong value is refused with its line (`E_TOML_SCHEMA`); nothing is generated from a file that
  has an error.

The project's own `AGENTS.md` has the same reference with the workflows around it. Codes such as `E_TOML_SCHEMA` are
explained in [diagnostics.md](diagnostics.md).

## An example

```toml
schema = 1

[rom]
path = "baserom.gba"
sha1 = "f82a36b50ba1430db8759addb25e0191713badb5"

[build]
name = "mygame"
compiler = "agbcc"

[signatures]
enabled = true
libraries = ["libgcc", "m4a"]

[[modules]]
name = "rom_header"
start = 0x08000000
kind = "asm"

[[modules]]
name = "crt0"
start = 0x080000C0
kind = "asm"

[[modules]]
name = "main"
start = 0x080000F4
kind = "c"

[[modules]]
name = "eeprom"
start = 0x0804E800
kind = "c"
data_start = 0x08052000
compiler = "old_agbcc"
cflags = ["-O1"]

[[modules]]
name = "m4a"
start = 0x0804F000
kind = "asm"
library = "m4a"
version = "2001"

[[modules]]
name = "ram_03000388"
start = 0x0804F318
kind = "asm"

[[modules]]
name = "m4a_0804F6BC"
start = 0x0804F6BC
kind = "asm"
library = "m4a"
version = "2001"

[[modules]]
name = "rand_arm"
start = 0x08051000
kind = "asm"
source = "src/asm/rand_arm.s"

[[modules]]
name = "data"
start = 0x08051BD4
kind = "data"

[[modules]]
name = "data_2"
start = 0x08052100
kind = "data"

[functions]
0x08000000 = { name = "Start", mode = "arm" }
0x080000F4 = "AgbMain"
0x0804F318 = { name = "SoundMainRAM", size = 0x3A4, from = "sig:m4a@2001" }

[entry_points]
0x080000C0 = { name = "Init", mode = "arm" }

[symbols]
0x03005220 = "gFrameCounter"
0x03002920 = { name = "gEntityInfo", size = 0x400, aliases = ["gUnk_03002920"] }
0x08189E84 = { name = "gSpriteTable", size = 0x40, type = "pointers" }
0x08189EC4 = { name = "gFontGlyphs", size = 0x200, type = "bytes" }

[[overrides]]
start = 0x0804F318
size = 0x3A4
kind = "code"
mode = "thumb"
runs_at = 0x03000388
```

The code of the override is a module of its own, `ram_03000388`, and `m4a` resumes after it: `romlift update --write`
adds both modules from the `[[overrides]]` block. The read-only data of `src/eeprom.c` is the 0x100 bytes from its
`data_start` to `data_2`.

## Addresses and names

- An **address** value is an integer, usually written in hex: `0x080000F4`.
- An **address used as a key** (in `[functions]`, `[entry_points]`, `[symbols]`) is `0x` plus exactly eight
  upper-case hex digits: `0x08000470`. Anything else is `E_TOML_KEY_SPELLING`.
- An address is listed once: in one of `[functions]` and `[entry_points]`, and once in `[symbols]`
  (`E_DUPLICATE_ADDRESS`).
- A function's address is the address of its first instruction: even for Thumb (not the pointer value with bit 0
  set), a multiple of 4 for ARM (`E_FUNCTION_MISALIGNED`).
- A **function or symbol name** is an assembler symbol: a letter or `_`, then letters, digits, `_`, `.` and `$`, at
  most 200 characters (`E_NAME_INVALID`). It is unique in its module, and in the project unless every use is private
  to its own module, as a `static` function's name is (`E_NAME_COLLISION`). To be used from C it must also
  be a C identifier, which `rename` requires.
- A **module name** is letters, digits and `_`, not starting with a digit, at most 200 characters, unique whatever
  the letter case (`E_MODULE_NAME_DUPLICATE`): it names files and an object.

## Top level, `[rom]`, `[build]`, `[signatures]`

| Key | Value | Meaning |
| --- | --- | --- |
| `schema` | `1` | the format's version |
| `[rom] path` | `"baserom.gba"` | the ROM in the project; always this name |
| `[rom] sha1` | 40 lower-case hex digits | the ROM the project was made from; every command refuses another (`E_ROM_SHA1_MISMATCH`) |
| `[build] name` | letters, digits, `.`, `_` and `-`, a letter or digit first, at most 100 characters | the build name `init` used (`<name>.gba`, `<name>.sha1`). Only `init` reads it: it wrote the name into the `Makefile` and the other write-once files, so changing the key alone changes nothing (`W_BUILD_NAME_IGNORED`); the project's `AGENTS.md` lists what to change together |
| `[build] compiler` | `"agbcc"` or `"old_agbcc"` | the compiler of every C module that names none (`E_UNKNOWN_COMPILER` for another value) |
| `[signatures] enabled` | `true` or `false` | whether `init` and `update` use library signatures in this project; `init --no-signatures` writes `false` |
| `[signatures] libraries` | array of library names; optional | the libraries whose signature files are used. Absent, every file found is. `init` writes the libraries it placed; `update` warns (`W_SIGNATURE_LIBRARY_UNLISTED`) when the ROM holds a library the list leaves out |

All of these are required except `libraries`. The tables below may be absent or empty.

## `[[modules]]`

One block per module, in ROM order, which is the link order. A module runs from its `start` to the next module's
`start` (or the ROM's end), so the starts must increase (`E_MODULE_ORDER`) and the modules cover the whole ROM.

| Key | Value | Meaning |
| --- | --- | --- |
| `name` | a module name | names the module's files (`src/<name>.c`, `asm/<name>.s`, `data/<name>.s`) and its object |
| `start` | address | where the module begins. Not every address is a legal start: it must fall between two things the analysis can separate, such as two functions, or code and data (`E_MODULE_BORDER` names the nearest legal starts; `romlift explain <addr>` shows what lies at one) |
| `kind` | `"c"`, `"asm"` or `"data"` | `c`: built from `src/<name>.c`, with one `INCLUDE_ASM` line per function until it is decompiled. `asm`: built from generated assembly, or from `source`. `data`: no code. The cartridge header and the startup code are never `c` (`E_MODULE_KIND_INVALID`) |
| `data_start` | address; optional, `c` only | starts the module's C data range: the bytes from it to the next module are the read-only data `src/<name>.c` defines. Word-aligned and in the ROM's data, after all of its code, not only the module's own (`E_DATA_RANGE_INVALID`). Without a module after it the range runs to the ROM's end (`W_DATA_RANGE_TO_ROM_END`); a `data` module ends it |
| `source` | a relative `.s` path; optional, `asm` only | a hand-written assembly file the module is built from. romlift then writes no file for the module. The path is made of letters, digits, `_`, `.`, `+` and `-`, with no segment starting with a dot, and lies outside `asm/`, `data/`, `expected/` and `build/`, and one module names it (`E_MODULE_SOURCE_INVALID`). The file must define, with `.global` and in `.text`, every label of the module that other code names |
| `compiler` | `"agbcc"` or `"old_agbcc"`; optional, `c` only | this module's compiler instead of `[build] compiler` |
| `cflags` | array of strings; optional, `c` only | flags added after the compiler's default ones (`-mthumb-interwork -Wimplicit -Wparentheses -O2 -fhex-asm`). The last `-O` wins: `cflags = ["-O1"]` builds the module at `-O1` |
| `library`, `version` | strings; optional | the library a signature recognised in the module, and which release of it |
| `generated` | `true` or `false`; optional, default `true` | `false`: romlift neither writes nor deletes this module's files, and gives it no objdiff target |

### How `compiler` and `cflags` are inferred

`init` writes `compiler` and `cflags` on a C module, and `update` proposes them, when the module's code shows how it
was built. The first of these that has evidence decides:

1. **A library's own build.** The module is the code of a library whose build is known, such as Nintendo's save
   libraries. A library signature must have placed that code, or the module must name the library with `library`. The
   ID string of a save library (`EEPROM_V124`, `FLASH1M_V103`, `SRAM_V113`, …) tells which build it is, but not where
   its code lies: alone, it only gives a note with the keys to set (`I_LIBRARY_BUILD_UNLOCATED`).
2. **`-O0`.** At least half of the module's Thumb functions set up a frame pointer (`r7` from `sp`) in their first
   four instructions.
3. **`-O1` or `-O2`.** The compiler spells `x & ~k` and `x == -k` differently at the two levels. At least two such
   places, all of one level, decide it.

Each is printed with its evidence (`I_BUILD_FLAGS_INFERRED`). A module that shows two levels gets no flags and a
note (`I_BUILD_FLAGS_MIXED`): it may hold objects built at two levels, to be split where they change. **A module on
which you set `compiler` or `cflags` is never changed**; when its code shows another build, romlift warns
(`W_BUILD_FLAGS_DISAGREE`) and keeps yours. `-O2` with `agbcc` is the default, so it is written as no key at all.

At `-O0` and `-O1` the compiler also writes each address a function loads into read-only data. A module with one of
these levels therefore needs `data_start` once such a function is C, and the link fails until it has one. `init` and
`update` print a note when they give a module such a level (`I_BUILD_FLAGS_DATA_RANGE`). `update` warns instead when the
module already holds C, which was matched with other flags and may stop matching (`W_BUILD_FLAGS_DECOMPILED`).

## `[functions]`, `[entry_points]`, `[symbols]`

Each maps an address to a name, as a string or as an inline table with more keys:

```toml
[functions]
0x08000470 = "AgbMain"
0x080000FC = { name = "IntrMain", mode = "arm" }
```

- **`[functions]`** lists every function. Each gets a file of its own under `asm/` and is decompiled on its own.
  `generate` takes the function set from this table exactly: a function the analysis would find but the table does
  not list is only reported (`W_UNLISTED_FUNCTION`; `update` proposes it).
- **`[entry_points]`** lists the other names that code reaches inside a function: a second entry that falls into the
  code around it, a shared tail, an ARM part inside a Thumb function, the startup code the cartridge entry branches
  to. An entry point is a global label inside the file of the function that holds it, and the function is not cut
  there. One that lies inside no function is refused (`E_ENTRY_POINT_OUTSIDE`). To split a function at an entry
  point, move its line to `[functions]`; to fold a function into the one before it, move its line the other way.
- **`[symbols]`** names data in the ROM and addresses in RAM.

| Key | In | Meaning |
| --- | --- | --- |
| `name` | all three | the name; required in the table form |
| `mode` | functions, entry points | `"thumb"` (default) or `"arm"` |
| `size` | all three | bytes; optional. For a function or an entry point: its extent when you know it (even; without it the analysis finds the extent). For a symbol: its size, which makes a word that points inside it print as `name + offset`, and lets `type` apply |
| `type` | symbols | optional, for a sized symbol in the ROM: `"pointers"` prints it as words that name labels; `"bytes"` prints it as bytes that are never read as pointers |
| `aliases` | all three | optional array of other names defined at the same address, for code that still uses an old name; `rename` finds an entry by an alias too |
| `from` | all three | optional: where a name that romlift proposed came from, such as `"sig:m4a@2001"` for a library signature. `generate` checks such an entry against the code it finds (`W_LISTED_INVALID`); `rename` drops the key, since the name is then yours; `update` renames only entries that still have a default name |

A symbol inside an instruction, a literal pool word or a table entry cannot be a label and is not printed
(`W_SYMBOL_UNPLACED`). A function entry outside the ROM is ignored with a warning (`W_FUNCTION_OUTSIDE_ROM`).

## `[[overrides]]`

Facts the analysis cannot find, written by hand, one block per range.

| Key | Value | Meaning |
| --- | --- | --- |
| `start` | address | where the range begins |
| `size` | bytes | its length |
| `kind` | `"code"` or `"data"` | `data`: the range is data, and no function extends into it. `code`: the range is code |
| `mode` | `"thumb"` (default) or `"arm"`; optional, `code` only | its instruction set |
| `runs_at` | address; optional | the range is copied to this address and runs there, as code run from RAM is. The range becomes a module of its own (`update --write` adds its borders), linked at `runs_at` and loaded at `start`, and the linker script defines `__load_<module>` |
| `from` | string; optional | where a proposed override came from |

`runs_at` must lie outside the ROM, away from every other range's run addresses, and differ from `start` by a
multiple of 4 (`E_OVERRIDE_INVALID`). An override without `runs_at` that changes nothing is reported with the
reason (`W_OVERRIDE_IGNORED`), such as a `code` override where a function already starts. A range that reaches
outside the ROM applies only inside it (`W_OVERRIDE_OUTSIDE_ROM`).

There is no key that turns an analysis rule off: what the analysis gets wrong for a ROM is corrected by listing the
functions as they are, and by overrides.
