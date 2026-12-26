# Diagnostics

Every message romlift prints about your ROM or project carries a code. The first letter is the severity:

- `E_…` is an **error**. The command stops, or refuses that part of the work, and exits 1 (exit 3 for the
  self-checks, 2 for `E_USAGE`, 70 for `E_INTERNAL`).
- `W_…` is a **warning**. The command goes on and exits 0; something was left out, kept as you wrote it, or needs a
  look.
- `I_…` is a **note** (`info`): what romlift did and why.

The message itself names the address, file or line and is more specific than the table below. With `--json` each
diagnostic is one NDJSON line ([cli.md](cli.md)). A unit test of the repository
(`test/unit/diagnostics/reference.test.ts`) keeps this page equal to the codes the source defines, severity included.

## The ROM

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_ROM_NOT_GBA` | error | the file is not a GBA cartridge image: shorter than the 192-byte header, larger than 32 MiB, an odd number of bytes, or the header's fixed byte or checksum is wrong | check that the file is a plain, unpatched, uncompressed `.gba` dump |
| `E_ROM_SHA1_MISMATCH` | error | the ROM is not the one `romlift.toml` records in `[rom] sha1` | put the original ROM at `baserom.gba`; a project is tied to one ROM |

## romlift.toml and decomp.yaml

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_TOML_PARSE` | error | `romlift.toml` is not valid TOML | fix the syntax at the line and column given |
| `E_TOML_SCHEMA` | error | `romlift.toml` has an unknown key, lacks a required one or holds a wrong value | see [romlift-toml.md](romlift-toml.md) for the key at the line given |
| `E_TOML_KEY_SPELLING` | error | an address key is not `0x` followed by eight upper-case hex digits | write it as `0x08000470` |
| `E_DUPLICATE_ADDRESS` | error | an address is listed twice | keep one entry; a function is in `[functions]` or in `[entry_points]`, not both |
| `E_FUNCTION_MISALIGNED` | error | a function or entry point is at no instruction address of its mode (odd for Thumb, not a multiple of 4 for ARM), or its `size` is odd | use the address of the first instruction, not a pointer value with bit 0 set; set `mode = "arm"` for ARM code |
| `E_UNKNOWN_COMPILER` | error | `[build] compiler` or a module's `compiler` is not a compiler romlift knows | use `"agbcc"` or `"old_agbcc"` |
| `E_TOML_PATCH_REFUSED` | error | `update` or `rename` cannot edit an entry in place because the file was restructured by hand (an entry over several lines, a re-ordered table) | paste the entries the message prints, or put the entry back on one line |
| `E_DECOMP_YAML_INVALID` | error | `decomp.yaml` is not valid or lacks its `tools.romlift` block | restore the file `init` wrote; its `config` is always `romlift.toml` |
| `W_BUILD_NAME_IGNORED` | warning | `[build] name` differs from the build name `init` wrote into the project's files, so the edit changes nothing `make` builds | put the key back, or rename the build in every file the project's `AGENTS.md` lists under "The build name" |
| `E_STALE_CONFIG` | error | `romlift.toml` changed on disk while `update` or `rename` ran, so the patch was not saved | run the command again |

## Modules, names and overrides

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_MODULE_BORDER` | error | a module starts at an address that is not a legal border, such as the middle of a function or of a literal pool | use one of the nearest legal borders the message names; `romlift explain <addr>` shows what lies there |
| `E_MODULE_ORDER` | error | the module starts do not increase from the ROM's base | put the `[[modules]]` blocks in ROM order; the first starts at `0x08000000` |
| `E_MODULE_KIND_INVALID` | error | a `kind = "c"` module holds the cartridge header or the startup code, which no C file defines | make that module `kind = "asm"` |
| `E_MODULE_NAME_DUPLICATE` | error | two modules have the same name, or names that differ only in letter case | rename one |
| `E_MODULE_SIZE` | error | a module's contents do not add up to its span | a self-check: report it as a bug, with the message |
| `E_NAME_INVALID` | error | a function, alias, symbol or module name is not a legal name (see "Addresses and names" in [romlift-toml.md](romlift-toml.md)), or the build name given to `init --name` is not one or would make `make` write over a ROM ([cli.md](cli.md#init)) | change the name |
| `E_NAME_COLLISION` | error | two labels would get the same name, or a name clashes with one the linker script defines (`__load_<module>`, a section name) | rename one of them |
| `E_ENTRY_POINT_OUTSIDE` | error | an `[entry_points]` entry lies inside no function | move the line to `[functions]`, or correct its address |
| `E_OVERRIDE_INVALID` | error | a `runs_at` override is not legal: its range does not start and end on module borders, or its run address is inside the ROM, overlaps another range or breaks word alignment | run `romlift update --write` to add the borders; check `start`, `size` and `runs_at` |
| `E_DATA_RANGE_INVALID` | error | a module's `data_start` cannot start a C data range: the module is not `kind = "c"`, the address is not word-aligned, lies before the end of the ROM's code, is not past the module's start, is inside a `runs_at` range, or overlaps another module's range | move `data_start` to where the C file's read-only data begins |
| `E_MODULE_SOURCE_INVALID` | error | a module's `source` cannot be used: the module is not `kind = "asm"` or has `generated = false`, the path is not a relative `.s` path of letters, digits, `_`, `.`, `+` and `-`, lies under a directory romlift generates or under `build/`, or another module names it too | use a path such as `src/asm/<name>.s` on an `asm` module |
| `W_DATA_RANGE_TO_ROM_END` | warning | a C data range runs to the end of the ROM because no module starts after its `data_start` | add a `data` module where the C file's data ends |
| `W_OVERRIDE_IGNORED` | warning | an override without `runs_at` changes nothing; the message says why | remove it, or list the function it was meant to add in `[functions]` |
| `W_OVERRIDE_OUTSIDE_ROM` | warning | an override's range reaches outside the ROM; only the part inside applies | correct `start` or `size` |
| `W_FUNCTION_OUTSIDE_ROM` | warning | a `[functions]` entry lies outside the ROM and is ignored | remove it, or name a RAM address in `[symbols]` instead |
| `W_SYMBOL_UNPLACED` | warning | a `[symbols]` entry lies inside an instruction, a literal pool word or a table entry, where no label can be defined; its name is not printed | correct the address, or remove the entry |
| `W_POOL_WORD_PAST_SYMBOL` | warning | code loads addresses just past an unsized RAM symbol, which print as separate `gUnk_<ADDR>` names | give the symbol a `size`, and those words print as `name + offset` |
| `W_CROSS_MODULE_SHORT_BRANCH` | warning | a short Thumb branch crosses a module border that was moved by hand, so it is printed as raw bytes | harmless for matching; move the border out of the function to get the mnemonic back |
| `W_INTERWORKING_BRANCH` | warning | a `b` or `bl` names a function of the other instruction set, so it is printed as raw bytes | the function's `mode` probably contradicts its callers: check it |

## The analysis

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `W_UNLISTED_FUNCTION` | warning | the analysis finds a function that `[functions]` does not list; it is reported and changes nothing | `romlift update --write` adds it, if it is one |
| `W_LISTED_INVALID` | warning | a function listed with a `from` key (a name romlift proposed) fails one of the analysis's validity rules; it is kept as listed | check the entry with `romlift explain <addr>`; the file decides |
| `W_SEED_MALFORMED` | warning | an entry given to the analysis has an address, mode or size that cannot be used; it is left out | correct the entry the message names |
| `W_SETTLE_LIMIT` | warning | the analysis did not settle whether the `bl` instructions of a function are calls within its round limit; its last reading is kept | check that function's boundaries; report it if they are wrong |
| `W_FIXPOINT_LIMIT` | warning | a pass of the analysis stopped at its round limit before it was done | functions may be missing: run `romlift update`, and report it |
| `W_WALK_LIMIT` | warning | one candidate function was longer than the analysis follows, and is not taken as a function | if it is a real function, list it in `[functions]` with its `size` |
| `W_CANDIDATE_BUDGET` | warning | the analysis judged as many candidate functions as its budget allows and stopped looking for more | functions may be missing: report it with the ROM's SHA-1 |
| `W_READING_BUDGET` | warning | the analysis dropped cached work to stay within its memory budget; the result is the same, later | nothing |
| `E_ANALYSIS_JSON` | error | a saved analysis document is not valid | not raised by the five commands; report it if you see it |

## Self-checks and generated files

A failed self-check (exit code 3) means romlift's output would not reproduce the ROM, so nothing was written. It is
a limit or a bug of romlift for that ROM or configuration, not a mistake of yours: report it with the message.

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_SELF_CHECK_TILING` | error | the model does not cover the ROM exactly: a gap or an overlap between items, functions or modules | undo the last `romlift.toml` edit if one caused it; report it |
| `E_SELF_CHECK_REENCODE` | error | an instruction would not print as text that assembles back to its bytes | report it |
| `E_SELF_CHECK_TEXT` | error | a generated file, read back and laid out, differs from the ROM, or a file is missing | undo the last `romlift.toml` edit if one caused it; report it |
| `E_PATH_CASE_COLLISION` | error | two generated files would have the same path, exactly or on a file system that ignores case | rename one of the two functions or modules |
| `E_PATH_INVALID` | error | a generated path is not a path inside the project | change the name it comes from |
| `E_PATH_TOO_LONG` | error | a file name would be longer than 255 bytes | shorten the function or module name |
| `E_PATH_NOT_OWNED` | error | a generated file would replace a file romlift did not write: outside the generated directories, or in a `generate --out` directory romlift has not written before | move your file away, or give `--out` an empty directory |
| `E_STALE_EDIT` | error | a C file changed between the moment its edit was planned and the write | run the command again |
| `W_UNOWNED_FILE` | warning | a file under a generated directory (`asm/`, `data/`, `expected/`) is not one romlift wrote; it is left in place | move it out: those directories are regenerated |

## C files

`generate` keeps the `INCLUDE_ASM` lines of `src/*.c` in step with each module's functions, and edits nothing else in
a C file. These codes say where it could not.

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `W_C_ORDER` | warning | a C file's `INCLUDE_ASM` lines and function definitions are not in the ROM order of its module | reorder them; the build needs ROM order to match |
| `E_C_STUB_UNPLACED` | error | there is no safe place for the `INCLUDE_ASM` line of a function the module gained: the file ends inside a comment or an unclosed `#if`, the line would go inside an `#if` region or an included fragment, or the file includes something romlift does not read | add the line yourself where the message says |
| `E_C_STALE_DEFINITION` | error | a C file defines a function its module no longer has, as after a rename or removal in `romlift.toml` alone or in C alone | rename in both places (`romlift rename` does), or remove the definition |
| `E_C_CONDITIONAL_STUB` | error | an `INCLUDE_ASM` line inside an `#if` block names a function its module no longer has; romlift never edits conditional code | rename or remove the line |
| `E_C_FRAGMENT_STUB` | error | an `INCLUDE_ASM` line in a `src/*.c` file that another C file includes names a function its module no longer has; romlift never edits an included file | rename or remove the line |
| `E_C_MODULE_INCLUDED` | error | a C file includes another module's C file, which `make` also compiles by itself, so its functions would be built twice | include a file that is no module's source |
| `E_C_UNSCANNABLE` | error | a C file romlift cannot read exactly (the branches of a file-scope `#if` end differently, a definition never closes) needs an `INCLUDE_ASM` edit; nothing is edited | make the edit yourself, or end the branches alike |
| `W_C_UNSCANNABLE` | warning | such a file needs no edit as far as romlift can read; nothing in it is edited, and a definition in it may be missed | end the `#if` branches alike to let romlift read the file |
| `E_C_DEFINITION_MOVED` | error | a C file defines a function that `romlift.toml` now puts in another module | move the definition to that module's C file |
| `W_C_FILE_UNUSED` | warning | a `src/*.c` file is the source of no module, as after a module was renamed in `romlift.toml`; `make` no longer builds it | rename the file to its module's new name |

## init, the project and its files

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_DIR_NOT_EMPTY` | error | `init` was given a directory that holds other files than the ROM, `.git` and dot-files, or a project whose `romlift.toml`, `decomp.yaml` or `baserom.gba` differs from what `init` would write | use an empty directory; in an existing project, run `romlift generate` instead |
| `I_GITIGNORE_EXTENDED` | info | `init` found a `.gitignore` and appended the patterns it lacked (the ROM, what `make` builds, the generated tree) | nothing |
| `W_LOCKFILE_DEFERRED` | warning | `init` did not write `package-lock.json`: the npm registry could not be reached in time, npm is missing, or `ROMLIFT_CLI` is set | nothing: `./setup.sh` writes it on its first run that installs romlift with npm. `init --no-lock` skips the attempt |
| `E_PROJECT_NOT_FOUND` | error | the command was not run inside a romlift project: no `decomp.yaml` in the directory or any parent | change to the project's directory |
| `E_PROJECT_LOCKED` | error | another romlift run holds the project's lock (`.romlift/lock`) | wait for it; if no romlift is running, the message says how to remove the lock |
| `W_STALE_LOCK` | warning | a lock left by a process that is gone was taken over | nothing |
| `W_PROJECT_CONFIG_IGNORED` | warning | `explain --rom` ran inside a project: the bare ROM was analysed, not the project's `romlift.toml` | drop `--rom` to ask about the project |
| `W_PROJECT_ROM_ABSENT` | warning | `generate --rom` read another ROM path while `baserom.gba` is missing, which `make` needs | copy the ROM to `baserom.gba` |
| `E_IO_READ` | error | a file or directory could not be read | check the path and its permissions |
| `E_IO_WRITE` | error | a file could not be written | check permissions and free space, then run the command again |
| `E_TOOLCHAIN_MISSING` | error | `arm-none-eabi-as`, `-ld` or `-objcopy` is not on the `PATH` | not raised by the five commands, which run none of these tools (a project's `setup.sh` checks for them itself); install GNU binutils for ARM |
| `E_TOOLCHAIN_FAILED` | error | one of those tools exited with an error | not raised by the five commands; read its output above the message |

## rename

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_RENAME_UNKNOWN` | error | `<old>` is not a name or alias of `romlift.toml`; nothing is changed | check the spelling; a default name other than `gUnk_<ADDR>` needs an entry first |
| `E_RENAME_EXISTS` | error | `<new>` is already a name of the project; nothing is changed | choose another name |
| `E_RENAME_INVALID` | error | `<new>` is not a C identifier or not an assembler symbol name; nothing is changed | choose another name |
| `E_RENAME_SKIPPED_FILE` | error | a file rename cannot edit (a symbolic link, a file that is not UTF-8 text) contains `<old>`; nothing is changed | edit or remove that file first |
| `W_RENAME_SKIPPED` | warning | a file rename cannot edit was left alone; it does not contain `<old>` | nothing |
| `E_RENAME_INTERRUPTED` | error | an earlier write was interrupted (`.romlift/journal.json` exists); rename waits until it is finished | run `romlift generate`, which finishes it, then rename again |

## Library signatures in a project

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `W_SIGNATURES_ABSENT` | warning | no signature file was found, so no library is named; the project builds the same without them | set `ROMLIFT_SIGNATURES` to a directory of signature files, or silence it with `init --no-signatures` or `[signatures] enabled = false` |
| `W_SIGNATURE_FILE_SKIPPED` | warning | a signature file could not be read, repeats a library, or names a library or function that is not a legal name; it is skipped | rebuild or remove that file |
| `E_SIGNATURE_FILE_INVALID` | error | a signature file is not a signature file of the current format | not raised by the five commands, which skip such a file (`W_SIGNATURE_FILE_SKIPPED`); rebuild it with the romlift version in use |
| `W_SIGNATURE_LIBRARY_UNLISTED` | warning | `update` found a library's code, but `[signatures] libraries` does not name that library | add the library to the list to let `update` name its functions |
| `W_SIGNATURE_AMBIGUOUS` | warning | a library function fits at several places and nothing settles which; it is not named | name it by hand if you know which it is |
| `W_SIGNATURE_CONSTANT` | warning | a library function was recognised between two recognised neighbours although a word or two differ: constants the game was built with | nothing; check the name if in doubt |
| `W_SIGNATURE_POINTERS` | warning | a library's pointer table fits, but one of its words points elsewhere than expected; it is not named | nothing |
| `W_SIGNATURE_DROPPED` | warning | library matches that overlap a better match of another version were dropped | nothing |
| `W_LIBRARY_MODULE_DROPPED` | warning | a recognised library region could not get a module of its own; its functions keep their names | nothing; split the module by hand if you want one |
| `W_EVIDENCE_CONFLICT` | warning | a proposed name, function or module contradicts the analysis, `romlift.toml` or an earlier proposal; the proposal is dropped | nothing; `romlift explain <addr>` shows what was decided instead |

## Compiler and flags

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `I_BUILD_FLAGS_INFERRED` | info | `init` gave a C module the compiler or flags its code shows, with the evidence | nothing; change the keys if you know better |
| `I_BUILD_FLAGS_DATA_RANGE` | info | `init` or `update` gives C modules `-O0` or `-O1`, and they have no data range | nothing while their functions are assembly. Once you decompile one that loads an address, give its module `data_start` |
| `W_BUILD_FLAGS_DECOMPILED` | warning | `update` proposes `-O0` or `-O1` for a module that already has functions in C and no data range | after applying it, run `generate` and `make`. Put back the `INCLUDE_ASM` line of a function that no longer builds, or give the module `data_start` |
| `I_BUILD_FLAGS_MIXED` | info | a C module's code shows two optimisation levels, so none is proposed | the module may hold files built at two levels: split it where they change |
| `W_BUILD_FLAGS_DISAGREE` | warning | the `compiler` or `cflags` you set on a C module disagree with what its code shows; yours are kept | check them: the message gives the evidence. Remove the keys to let `update` propose them |
| `I_LIBRARY_BUILD_UNLOCATED` | info | the ROM holds the ID string of a library whose build is known, but no module could be tied to it | when you find the module that holds that library, set the keys the message gives |

## The command line

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_USAGE` | error | the command line is not usable: an unknown command or option, a missing or malformed argument (exit 2) | `romlift help <command>` |
| `E_INTERNAL` | error | a bug in romlift stopped the command (exit 70) | report it with the message |

## Building signature files

Raised only by the signature builder of a source checkout (`npm run signatures -- build <spec>`), never by the five
commands.

| Code | Severity | Meaning | What to do |
| --- | --- | --- | --- |
| `E_SIGNATURE_SPEC_INVALID` | error | a signature spec is not JSON or not a spec | fix the spec |
| `E_SIGNATURE_DATASET_UNKNOWN` | error | a spec reference names no known dataset, fixture or toolchain reference | correct the reference's `dataset` |
| `E_SIGNATURE_TOOLCHAIN_UNBUILT` | error | a spec reference names a toolchain reference that is not built | `npm run toolchain -- build` |
| `E_SIGNATURE_DATASET_SEALED` | error | a spec reference names a sealed held-out dataset, which is never signature data | use a tuning dataset |
| `E_SIGNATURE_DATASET_INVALID` | error | a reference dataset file lacks its ROM, ELF, map, SHA-1 or commit | complete the dataset file |
| `E_SIGNATURE_REFERENCE_SHA1` | error | a reference ROM's SHA-1 is not the one its dataset records | build the reference checkout at the recorded commit |
| `E_SIGNATURE_REFERENCE_INVALID` | error | a reference's ELF or map does not parse | rebuild the reference checkout |
| `E_SIGNATURE_REFERENCES_MISMATCH` | error | the references given to the builder are not the spec's, in its order | a bug of the build tool: report it |
| `E_SIGNATURE_OBJECTS_UNMATCHED` | error | no object of a reference's map matches the spec's object patterns | correct the spec's `objects` |
| `E_SIGNATURE_MEMBER_ID_INVALID` | error | a symbol and its object give no member id | correct the spec or the reference |
| `E_SIGNATURE_MEMBER_DUPLICATE` | error | one reference links two members of the same identity | narrow the spec's `objects` |
| `E_SIGNATURE_MEMBER_OUTSIDE_ROM` | error | a member's bytes run past the end of its reference ROM | check the reference's ELF against its ROM |
| `E_SIGNATURE_TABLE_UNPLACED` | error | a table's address lies in no object of its reference's map | correct the spec's `tables` |
| `E_SIGNATURE_ID_STRING_ABSENT` | error | a spec version names an ID string that one of its reference ROMs does not hold | correct the version's `idString` or its references |
| `E_SIGNATURE_NAME_DUPLICATE` | error | two members of one version have the same display name | review one in the spec's `reviewedNames` |
| `W_SIGNATURE_TABLE_MISSING` | warning | a table the spec names is no data symbol of the reference's ELF; skipped | correct or remove the table |
| `W_SIGNATURE_TABLE_UNSIZED` | warning | a table has no size the builder can find; skipped | nothing |
| `W_SIGNATURE_MEMBER_DIFFERS` | warning | a later reference's copy of a member differs from an earlier one's; the earlier one is kept | check whether the two are one version |
| `W_SIGNATURE_REVIEWED_UNUSED` | warning | a reviewed name's member id is no member of any version | remove it from `reviewedNames` |
