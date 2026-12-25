# bench/dataset/synthetic

The synthetic tier (architecture §8.1, D28): self-authored fixture ROMs, one phenomenon each, built
from our own assembly and C with binutils and agbcc (the `tools/agbcc` submodule, D120). Their builds are committed (a few KiB each;
`.gitignore` re-includes `*/build/**`), so unit, golden and gate tests read them with no toolchain;
`.github/workflows/fixtures.yml` rebuilds them on every pull request to prove they are reproducible.

## Layout

| Path | What it holds |
| --- | --- |
| `common/crt0.s` | The shared cartridge start: an ARM `b` at 0x08000000 over a GBA header that `checkRom` accepts (0x96 at 0xB2, the complement at 0xBD), then `start_vector` at 0x080000C0, which sets the stacks and calls `main` through a pool pointer with `mov lr, pc; bx r1` |
| `common/rom.ld` | The linker script: crt0 first, then the fixture's objects in `SRCS` order at the cartridge base; `.iwram` runs at 0x03000000 with its load address after the ROM code |
| `common/rules.mk` | The make rules every `build.mk` includes |
| `common/macros.inc` | `thumb_func_start`, `non_word_aligned_thumb_func_start`, `arm_func_start`, `func_end`, as romlift's dialect spells them |
| `<name>/build.mk` | `NAME`, `SRCS` (link order) and the toolchain record (`AGBCC_COMMIT`, `AS_VERSION`); `OLD_AGBCC_SRCS` (the C sources old_agbcc compiles) and `CFLAGS_<stem>` (a source's own flags) where a fixture needs them; its comment names the phenomenon and the rule the fixture makes decisive |
| `<name>/*.s`, `<name>/*.c` | The sources; C is compiled by agbcc (or old_agbcc, `OLD_AGBCC_SRCS`) `-O2 -mthumb-interwork -fhex-asm` without a preprocessor, so it holds no comments |
| `<name>/expect.json` | `{negative?, entries: [{addr, mode, extent?}], codeEnd?}`, frozen by `test/helpers/fixtures.ts` (`readExpect`, judged by `expectProblems` in `test/unit/fixtures/analysis.test.ts`; `g2.synthetic-analysis` until D127); some fixtures add keys the g4 and g6 gates read: `init: {args}` (`romlift init`'s extra arguments), `illegalBorder: {module, start}` (composite), `compilers: {<module>: {compiler, cflags}}` (multi-compiler) and `ramCopy: {start, size, runAt, mode?}` (code-copied-to-ram) |
| `c-data/expect-ranges.json` | The data range `g6.c-data-ranges` writes and the array it expects there |
| `library/spec.json`, `signatures.golden.json` | The signature spec over `library` and `library-ref2`, and the file the signature builder gives from it |
| `<name>/overlay/src/<module>.c` | The decompiled C a gate copies over the project `init` made (multi-compiler: every C module; c-data: the module with its `const` array); read by the host C preprocessor and agbcc in the project, never by the fixture's own build |
| `<name>/build/<name>.gba`, `.elf` | The committed build; also `<name>.map` for a `build.mk` with `MAP := yes` (the library fixtures) |

`common/` has no `build/common.gba`, so no fixture lister takes it for a fixture.

**Startup.** `_start` (0x08000000) and `start_vector` (0x080000C0) are the FUNC symbols of every
fixture's startup region, which ends at 0x080000F4. The bench counts a fixture's functions from the
end of that region on, as on the real tier, but `expect.json` lists them too, first, by address and
mode only (the analysis gives `_start` the extent of the whole region), because
`test/unit/fixtures/analysis.test.ts` allows a negative fixture no entry beyond its list.

**Exhaustive.** Every `expect.json` lists exactly the fixture's FUNC symbols inside the ROM (a FUNC
outside it, such as code linked to IWRAM, is none) and sets `negative: true`, which the gate reads as
"no entry beyond these": a false entry fails a positive fixture as it fails a negative one, so
disabling a rule that keeps a false entry out (`bl.target-inside-caller` on `far-jump`,
`walk.table-by-register` on `table-jump-hoisted`) breaks the expectation. The kind column below
keeps the categories of architecture §8.1. An extent is the ELF size; where the size ends in padding
that the walk does not reach (the `nop` after `bx pc` in `bx-pc-veneer`), the extent stops before it,
within the bench's 4-byte padding allowance.

## Commands

```
npm run fixtures -- rebuild [--only <name>] [--json]   # build into build/ and write the toolchain record
npm run fixtures -- check [--only <name>] [--json]     # rebuild into a temporary directory and compare
```

`check` compares the `.gba` bytes, the sorted `(name, value, size, type)` list of the ELF symbol table
and the toolchain record: an agbcc commit other than the record fails, a different `as --version` is a
note. agbcc is the checkout's own, `tools/agbcc` (the submodule at `templates/agbcc.json`'s commit, built
in place by its `build.sh` and `install.sh` when it is not yet built at that pin; `npm run agbcc` builds it
alone), and old_agbcc is beside it (`bin/old_agbcc`; make gets it as `OLD_AGBCC`, and a fixture whose
build.mk lists `OLD_AGBCC_SRCS` fails without it); binutils from the PATH. The commit recorded is the pin's.

The committed builds record macabeus/agbcc `a0f70c956e8f982ee2a1f67f9fbead46cbaef339` (D120) and
`GNU assembler (Arm GNU Toolchain 15.3.Rel1 (Build arm-15.149)) 2.45.1.20260126`. They were first made with
pret/agbcc `da598c1d918402c42c0c0d7128ba14567f3175e9`, of which that commit is a descendant: rebuilt with
it, every fixture's bytes are the same. The same bytes and symbol lists come out of binutils 2.43.1
(devkitARM) and 2.42 (Ubuntu 24.04 apt, agbcc built on Linux).

## The fixtures

The rule column names the rules the fixture is built to make load-bearing. Each was measured on the
merged analysis with that one rule disabled (`npm run bench -- ablate <rule> --tier synthetic`): an
entry, an extent or the code end of that fixture moves, and its `expect.json` fails.
`test/unit/fixtures/coverage.test.ts` holds the table of every rule of `RULES` and asserts it.
`code-copied-to-ram` and `code-end-unsized-last` guard the code end, which no single rule decides.

| Fixture | Kind | Phenomenon | Rule made load-bearing |
| --- | --- | --- | --- |
| `far-jump` | positive | agbcc's `bl .L @far jump` over a 2.4 KiB body (C) | `bl.target-inside-caller` |
| `table-jump-hoisted` | positive | agbcc switch with a hoisted load before the bounds check (C) | `walk.table-by-register` |
| `leaf-handler-pointer-table` | positive | three prologue-less handlers named only by a pointer table | `accept.pointer-table-run`, `seed.data-pointer` |
| `noreturn-call-then-next` | positive | `bl Fatal` to a noreturn function, zero padding, pool, next function (C) | `walk.noreturn-call-before-noncode`, `walk.trailing-zero-padding` |
| `bx-lr-stub-chain` | positive | unreferenced `bx lr` stubs tiling after a function, which pass the tiny-candidate veto | `gap.forward-chain` |
| `arm-pools-in-front` | positive | unreferenced ARM routine whose literals precede it | `gap.arm-scan` |
| `bx-pc-veneer` | positive | Thumb `bx pc; nop` into a two-instruction ARM body | `walk.bx-pc-veneer`, `seed.veneer` |
| `code-copied-to-ram` | positive | an ARM routine linked at 0x03000000, loaded after the ROM code; code end before it | (code end); its `ramCopy` range is the hand-written `runs_at` override of `g6.ram-code-mapped` and `g6.expected-bytes` |
| `swi-reset` | positive | `swi 0` followed by the pool | `walk.swi-before-noncode` |
| `shared-tail` | positive | `b` into another function's epilogue | `walk.branch-into-function` |
| `data-table-between-functions` | positive | halfword tables between functions, each followed by a function found another way | `seed.pool-pointer`, `accept.prologue-and-loaded`, `gap.end-anchor`, `gap.backward-prologue-chain` |
| `handwritten-2mod4` | positive | a trampoline at 2 mod 4 ending in `mov pc, r2` | `accept.tiles-after-accepted` (its `mov pc, r2` is trusted as a callee's; `computed-jump-callback` carries `walk.mov-pc-without-table`) |
| `unreferenced-leaf` | positive | an unreferenced leaf after a called one (C); the suppressed split: without the rule, `Leaf` is missed, lies in no found extent and has no prologue, so the held-out classifier must call it `glued` | `gap.forward-chain` |
| `data-named-between-data` | positive | a function named only by one word of a command table, between two blocks of data, calling an accepted function | `accept.prologue-and-calls-accepted` |
| `data-frame-not-function` | negative | three blocks of data named by a command table that decode as a word-aligned `push {lr}` frame: one without a call, one calling the middle of a function, one that never returns | `accept.prologue-and-calls-accepted` (its call, every-call and return clauses each decline one) |
| `ram-copy-args-straight-line` | negative | main loads a ROM address, an IWRAM address and a size and returns them (`pop {pc}`); the call of a copy loop after that return is reached only from a `beq`, with other values; a veneer jumps through an IWRAM pointer inside the range the stale values describe, into a data object that reads as ARM code | `seed.ram-copy` (its argument scan is straight-line; reading across the exit and the join point maps the pointer into the data and proposes a false ARM entry. The fixture covers the branch-target join and the exit stop together: either one alone suppresses the entry; test/unit/analysis/rules/seed/ram-copy.test.ts has a case per join point (the entry, a branch, a jump-table and a returning, noreturn or far `bl` target), and the exit and far/noret stops, which lie right before a join wherever they lie in a walked reading, decide no case alone) |
| `ram-code-entries` | positive | ARM routines copied to IWRAM and linked at their load address, past every other function, reached only through veneers that name their IWRAM addresses | `seed.ram-copy` |
| `ram-copy-memcpy` | rule-specific | the `ram-code-entries` block copied by `CopyBytes(dest, src, n)` (agbcc C, memcpy's argument order): the copy's roles come from what the callee does | `seed.ram-copy` (callee roles; a fixed source-first order loses the block) |
| `ram-copy-bios` | rule-specific | two ARM blocks copied to IWRAM by CpuSet (32-bit units) and CpuFastSet through `swi; bx lr` stubs; block B is 10 words, which CpuFastSet moves as 16 | `seed.ram-copy` (the BIOS control word; a byte count in r2 loses both blocks) |
| `ram-copy-setup-bound` | rule-specific | the `ram-code-entries` block copied after an argument setup of exactly 12 straight-line instructions, the profile's `ramCopy.argInsns` | `seed.ram-copy` (the argument window: one instruction shorter and the source is unknown, the block lost) |
| `ram-copy-call-via` | rule-specific | the `ram-code-entries` block, reached by loading an IWRAM address into r3 and `bl _call_via_r3` | `seed.ram-copy` (a `bl` to a `bx rN` stub of the loaded register is a jump through it) |
| `ram-copy-entry-boundaries` | rule-specific | a block copied by `CopyWords(src, dest, end)` (an end-pointer loop, `cmp r1, r2`), with a jump to a second entry the code before it falls into and one to a routine right after a literal pool | `seed.ram-copy` (the end-pointer copy; the interior entry declined; the pool word a boundary) |
| `gap-resume-2mod4` | rule-specific | libgcc's `_call_via_r0` .. `_call_via_r3`, 2 bytes each, only the first called | the gap scan's resume on a 2-mod-4 halfword (D60 a, driver traversal) |
| `veneer-array` | rule-specific | four `ldr r3, [pc, #k]; bx r3` stubs after data, pools after the array, the first two unreferenced | `gap.end-anchor` (veneer-array element, D60 b) |
| `push-lr-2mod4` | rule-specific | an unreferenced `push {r4, lr}` function on 2 mod 4 after a data halfword that reads as `movs`; both end readings valid | `gap.end-anchor` (`push {.., lr}` on 2 mod 4, ranked as a prologue, D60 c) |
| `entry-stub-table` | rule-specific | `movs r1, #k; b Common` entry stubs sharing one tail, one unreferenced inside another's extent | `claim.dead-code-in-extent` (the stub copy left free, D60 d) |
| `pointer-word-in-gap` | rule-specific | a callback word holding an accepted function + 1 before an unreferenced function, reading as code that runs into it | `gap.forward-chain` (declines a pointer to an accepted function, D60 f) |
| `local-subroutine` | rule-specific | a helper inside its caller's extent, called with `bl` | `bl.near-is-call` |
| `pops-unpushed-frame` | rule-specific | far `bl` to the caller's own epilogue past a 1.6 KiB table; callees before the entry, with a prologue, and already accepted | `bl.target-pops-unpushed-frame`, `bl.target-before-entry`, `bl.target-has-prologue`, `bl.target-beyond-callee` |
| `mov-lr-pc-bx` | rule-specific | ARM `mov lr, pc; bx r1` to an `adr`-named routine | `walk.mov-lr-pc-bx-is-call`, `seed.adr` |
| `adr-handler-block` | rule-specific | an `adr`-named block after the pool that branches back in | `gap.adr-block-absorb` |
| `dead-code-in-extent` | rule-specific | an unreachable stub-shaped block inside a function | `claim.dead-code-in-extent` |
| `prologueless-thumb-over-arm` | rule-specific | ARM `push {r4-r6, r8-r10, lr}` (0xE92D4770) reads as Thumb `bx lr` | `gap.arm-over-prologueless-thumb` |
| `mixer-tiled-hole` | rule-specific | Thumb mixers with ARM routines inside, filling holes | `gap.tiled-hole`, `gap.tiled-hole-inner` |
| `computed-jump-callback` | rule-specific | a callback trampoline ending in `mov pc, r1`, found only through validity (`seed.pool-pointer`, `accept.tiles-after-accepted`) | `walk.mov-pc-without-table` |
| `large-data-referenced` | rule-specific | a 4.2 KiB function with a prologue, named only from data, data before it and a callee after it: its entry lies beyond the 4,096-byte windows of the end-anchor and backward scans | `accept.prologue-and-end-anchored` |
| `inline-arm-switch` | rule-specific | a called Thumb entry whose body is the ARM code right after `add r2, pc, #0; bx r2` (m4a's umul3232H32); the ARM body is a FUNC of its own too | `walk.inline-arm-switch` |
| `recursive-far-call` | rule-specific | a recursive function (C) whose `bl` to itself lies 2.4 KiB past its entry, after a guard calling a never-returning `Fatal`; its only return follows that call | `bl.self-or-accepted` |
| `adr-function-label` | rule-specific | a Thumb `adr` (in a caller) and an ARM `adr` (after the target) take the word-aligned address of a Thumb function the caller also calls; the source names it by a local label | none of the analysis: the readable printer (core/model/resolver.ts `adrResolverFor`, labels.ts), whose `adr` must name a label that links to its target itself, never the Thumb function, which links to it plus one (D72 c, the owner's answer to Q7 of phase 3) |
| `adr-label-and-data` | negative | ARM `adr` of its own label and of a table of undefined words after its code | `seed.adr` (only past the extent, unclaimed, ARM code, D60 g) |
| `data-thumb-push-pop` | negative | five push/pop-shaped data records | `valid.calls-code`, `valid.decodes`, `valid.dense`, `valid.pool-not-code`, `valid.balanced-stack` |
| `thumb-pointer-run` | negative | four Thumb pointers decoding as shifts; a zero word before an unreferenced leaf | `gap.skip-padding-and-pointers`, `valid.returns-or-prologue` |
| `pointer-table-before-leaf` | negative | a Thumb-tagged pointer to a table of four Thumb pointers that reads as shifts into an unclaimed leaf, which returns | `valid.not-pointer-table` |
| `pool-word-push-lr` | negative | a far literal 0xBD00B500 (`push {lr}; pop {pc}`) | `claim.far-pools`, `valid.no-claimed-code` |
| `pool-padded-46c0` | negative | a pool after 0x46C0 padding whose word reads as a stub | `walk.pc-load-is-pool`, `claim.adjacent-pools` |
| `code-end-data-decodes` | negative | stub-shaped data after the last function; a `main` loop with no prologue | `seed.startup-pointer` (code end) |
| `code-end-unsized-last` | negative | the last function is hand-written asm without `.size` (FUNC size 0), an OBJECT and its `$d` right after it | (code end: the bench's ELF code end is that `$d`, D61 a; addr + size would put it at the function's entry, 8 bytes before) |
| `false-stub-2byte` | negative | a lone `b` fragment after a jump table's cases | `accept.tiny-anchored-at-start` (its not-a-branch condition), `walk.table-by-register` |
| `composite` | composite | five agbcc C sources around hand-written assembly (a shared tail, a 2-mod-4 entry, an ARM interrupt handler), cross-module calls and callback pool words, a jump table and a `.rodata` data tail; `--module-size 0x200` gives three C modules, one assembly-only and a data module, and `illegalBorder` moves `main_2` onto the shared tail | none of the analysis: `g4.e2e-fixtures` (init to the SHA-1, E_MODULE_BORDER), `g4.toml-mutations` |
| `multi-compiler` | multi-compiler | `main.c` by agbcc, `old.c` by old_agbcc with `-mno-thumb-interwork` (leaves return `bx lr`, not `pop {r1}; bx r1`; the non-leaf `pop {pc}`); `--module-size 0x80` makes each source its own C module (`main`, `main_2`), and `overlay/src` holds both decompiled | none of the analysis: `g4.multi-compiler` |
| `c-data` | C data | one C module reading a `const` table linked after the code; `overlay/src/main.c` decompiles it with the table as a C array | none of the analysis: `g4.c-data-fails-loud` (the ldscript's ASSERT, without a data range), `g6.c-data-ranges` (with one, the build matches) |
| `library`, `library-ref2` | library | two references that link `libfix`, a small self-authored library, each with members the other lacks | none of the analysis: the signature builder (`g6.signatures-rebuild`); each `build.mk` names the placement rule of every member |
| `library-game` | library | a game that links `libfix` among other neighbours, two of its functions having the bytes of a member | none of the analysis: the placement rules (`sig.*`) and their explain goldens (`g6.explain-coverage`) |

`seed.rom-entry`, `seed.call` and `walk.pc-load-is-pool` move outcomes in every fixture,
`claim.adjacent-pools` in most.

**Exempt** (D57): `bl.noreturn-before-noncode`, `region.startup`, `region.padding`,
`region.data-after-code`, `seed.listed`, `seed.override` and `valid.in-rom-unclaimed` move no entry, extent or
code end of a seedless discover run on any ROM; D57 says why for each, and the coverage test asserts that
disabling them moves no fixture outcome.

**Cited by the trail.** `g2.rule-coverage` also requires a decision event of the trail (accept, reject,
verdict, claim, absorb) to name each covered rule, and every one is named: an acceptance rule by the
`accept` event the driver emits beside the proposer's (`grow`), a walk rule by a `verdict` event for
each walk-slot answer of an accepted or absorbed reading (`Reading.steps`, recorded only while a trail
is on, and kept across the settle rounds, since an earlier round's `noreturn-call` or `padding` answer
decides a verdict that the last walk only applies), and the gap slots prefer and skip by a `verdict`
event at the cursor (`fillGaps`).