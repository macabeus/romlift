# Benchmark ROMs

romlift is judged against matching decompilations: a ROM together with an ELF that rebuilds it byte for byte. The ELF's `FUNC` symbols are the truth for function entries and extents ([architecture.md](architecture.md) §8). Symbol lists without types, such as `pokeemerald.sym`, are not enough.

## ROMs are never committed

ROMs are copyrighted. No ROM, ELF, map file or any other file derived from ROM bytes is ever committed to this repository. What may be committed is only what identifies or scores them: ROM SHA-1 hashes, the checkout commit of each ELF, the authored exception lists (`bench/dataset/real/<rom>.json`) and the results artifact (`bench/results.json`). The real benchmark tier therefore runs locally, where the ROMs are; CI checks the provenance of the committed artifact instead of re-running it.

All paths below are relative to the benchmark root, `<bench-root>`: the directory that holds the benchmark checkouts, which `ROMLIFT_BENCH_ROOT` names (by default the parent directory of the romlift checkout). The proof of concept, `<bench-root>/romlift-poc` (`ROMLIFT_POC`), is a separate checkout that is not part of this repository: `npm run export-poc`, `npm run bench -- doctor-real`, the real tier of `g6.signatures-rebuild` and part of `npm run test:local` read it. What `export-poc` produced for the benchmark is committed under `bench/baseline/`, so no gate and no `bench run` reads a PoC dump (D127 e).

## Tuning set: the five ROMs the proof of concept was tuned on, and tmc

The rules of the proof of concept were fixed against the first five pairs, so their scores are not held-out scores. `tmc` was a held-out ROM until the owner had it revealed and tuned on (D60; its dataset's `revealed` log records it). The PoC's pinned results never covered `tmc`, so it has no parity digest, and its PoC reference is the row committed in `bench/baseline/poc-dump-rows.json`, which `npm run export-poc -- --mode scored --pin` writes by running the pinned PoC on romlift's dataset (D127 e).

| Dataset name | Game | ROM | ELF | Map | Checkout (upstream) | ELF commit | ROM SHA-1 | ELF functions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `klonoa` | Klonoa: Empire of Dreams (USA) | `kleod/baserom.gba` | `kleod/kleod.elf` | `kleod/kleod.map` | testyourmine/kleod | `a57c1f0` | `a0a298d9dba1ba15d04a42fc2eb35893d1a9569b` | 559 |
| `sa2` | Sonic Advance 2 | `sa2/sa2.gba` | `sa2/sa2.elf` | `sa2/sa2.map` | SAT-R/sa2 | `393357f7c` | `7bcd6a07af7c894746fa28073fe0c0e34408022d` | 2,892 |
| `sa3` | Sonic Advance 3 | `sa3/sa3.gba` | `sa3/sa3.elf` | `sa3/sa3.map` | SAT-R/sa3 | `59df6083` | `685af3a2dc0f1b3f8922e73ec42c1dc92e210e39` | 4,693 |
| `fe7j` | Fire Emblem 7 (Japan) | `FireEmblem7J/FireEmblem7J.gba` | `FireEmblem7J/FireEmblem7J.elf` | `FireEmblem7J/FireEmblem7J.map` | MokhaLeee/FireEmblem7J | `f27a029` | `037702b1febd5c9535262165bf030551d153de81` | 7,735 |
| `pokeemerald` | Pokémon Emerald | `pokeemerald/pokeemerald.gba` | `pokeemerald/pokeemerald.elf` | `pokeemerald/pokeemerald.map` | pret/pokeemerald | `731ad5bfd` | `f3ae088181bf583e55daf962a92bb46f4f1d07b7` | 15,856 |
| `tmc` | The Legend of Zelda: The Minish Cap | `tmc/tmc.gba` | `tmc/tmc.elf` | `tmc/build/USA/tmc.map` | zeldaret/tmc | `6fb6dfb` | `b4bd50e4131b027c334547b4524e2dbbd4227130` | 8,636 |

ROM and ELF paths, SHA-1s and ELF commits of the five are those recorded in the PoC's `bench/dataset/real/*.json` and `bench/results.json` (generated 2026-10-16). ELF function counts are the PoC's scored truth after its startup-region rule (tmc's: romlift's scorer, same rule). tmc's, klonoa's and fe7j's ELFs give their last function no size; architecture §8.4 ("Code end") says where the scorer ends it (D61 a). `tmc` writes its ELF at the checkout root and its map under the build directory.

## Held-out set: two unseen ROMs

These pairs are the held-out gate, `g2.held-out`: the same thresholds on ROMs never used to tune the rules. The romlift rules must never be tuned on them: do not inspect their misses to invent or adjust a rule. They are run only to measure, and a failure there is fixed by finding the general compiler behaviour behind it and checking the fix on the tuning set first.

| Dataset name | Game | Checkout (upstream) | Checkout commit | ROM | ELF | Map |
| --- | --- | --- | --- | --- | --- | --- |
| `pokefirered` | Pokémon FireRed | `pokefirered/` (pret/pokefirered) | `037335f` | `pokefirered/pokefirered.gba` | `pokefirered/pokefirered.elf` | `pokefirered/pokefirered.map` |
| `pokeruby` | Pokémon Ruby | `pokeruby/` (pret/pokeruby) | `5784633` | `pokeruby/pokeruby.gba` | `pokeruby/pokeruby.elf` | `pokeruby/pokeruby.map` |

Both builds reproduce their checkout's own SHA-1 file. Their ROM SHA-1s, ELF digests and ELF commits are in their sealed dataset files (`bench/dataset/real/`), created by `node --conditions=source bench/tools/seal-dataset.ts`, which hashes the files, reads the checkout's `git rev-parse --short HEAD` and never reads a symbol. This document records only the paths, so nobody opens, hashes or inspects a held-out file to keep it current.

## Evaluation only: sa1

| Dataset name | Game | ROM | Checkout (upstream) | Commit | ROM SHA-1 | Role |
| --- | --- | --- | --- | --- | --- | --- |
| `sa1` | Sonic Advance | `sa1.gba` (at the benchmark root) | `sa1/` (SAT-R/sa1) | `fdd89564` | `eb00f101af23d728075ac2117e27ecd8a4b4c3e9` | objdiff evaluation only (`test/local/objdiff-json.test.ts`, architecture §6.8, phase-6.md Q12): an untouched project's every function at 100% in objdiff. Not tuning data, not held out, no dataset file; nothing reads its ELF or symbols |

## Codebase families and the reserve pool

Every dataset records its codebase family (architecture §8.2, D55). `g2.held-out` asks for sealed ROMs of more than one
family, one of them absent from the tuning set (D53). No such ROM is sealed now, so the gate waives both family
conditions and prints the waiver (architecture §8.4, "Held-out runs"; D60, D61 b). An admitted reserve pair of a fresh
family ends the waiver, and is still needed before romlift claims generality.

| Dataset | Family | In the tuning set? |
| --- | --- | --- |
| `klonoa` | `kleod` | yes |
| `sa2`, `sa3` | `sat-r` | yes |
| `fe7j` | `fe-gba` | yes |
| `pokeemerald` | `pret-gen3` | yes |
| `pokefirered`, `pokeruby` | `pret-gen3` | family yes, ROMs no |
| `tmc` | `zeldaret-tmc` | yes, since its reveal (D60) |

**Reserve pool.** Candidate checkouts for a fresh sealed pair when a held-out ROM is revealed or fails,
preferring families absent from the tuning set (now every family but `kleod`, `sat-r`, `fe-gba`,
`pret-gen3` and `zeldaret-tmc`). None is admitted yet: each counts only when its build
reproduces its own SHA-1 file and its ELF types functions, and it is then sealed on creation like the
pairs above. Candidates to evaluate, in order of preference: Kirby & the Amazing Mirror (a HAL codebase),
Pokémon Pinball: Ruby & Sapphire (a non-Gen-3 pret project), then siblings of tuning ROMs that count only
as their family (Fire Emblem 8, Fire Emblem 6, Sonic Advance).

## Other local resources

- agbcc: romlift's own `tools/agbcc` submodule (`npm run agbcc`, D120); each tuning checkout also has its own build in `tools/agbcc`.

### Building the checkouts on macOS

- sa2 and sa3: their tool builds need Apple's `ar` first in `PATH` (Homebrew's binutils makes archives Apple's `ld`
  rejects). sa2's checkout carried Linux ARM64 tool binaries that had to be rebuilt natively. `satr-agbcc/build.sh`
  fails on `old_agbcc` with gcc-13, but the main `agbcc` builds.
- klonoa: the kleod checkout carries two uncommitted changes to its tracked `Makefile`, also recorded in the `buildNote`
  of `bench/dataset/real/klonoa.json`. `CPP` is `$(TOOLCHAIN)cpp`, the cross preprocessor, instead of `$(CC) -E`,
  because Apple clang defines `__APPLE__`, which selects the IDE-only branches of `include/global.h` and
  `include/gba/defines.h`. The `asm/data/` pattern rule is moved before the `asm/` rule, because GNU Make 3.81 (the one
  macOS ships) takes the first matching pattern rule where later versions take the shortest stem, and `asm/data/` files
  must go through `preproc`. Neither changes the built bytes: the ROM matches the dataset's SHA-1.
- No other tuning checkout has a change to a tracked file.

### Reference objects (`objectsDir`)

The objdiff family (architecture §8.4, D34) diffs each emitted function against the reference project's own
relocatable object. Each tuning dataset records `objectsDir`, the narrowest directory holding every object its
map links (the map's object paths are relative to the directory `ld` ran in, which is `objectsDir` for all six),
and `objectsDigest`, the sha256 over every `*.o` under it (sorted relative path, NUL, bytes; `test/gates/gate.ts`
and `bench/src/objects.ts` compute the same value). `npm run bench -- doctor-real` checks both, and that every
object the map links exists there with the code and data sizes the map gives it (`<rom>.objects-linked`).
Measured on 18 October 2026:

| Dataset | `objectsDir` | `.o` files | Linked by the map | Archive members outside it | Digest |
| --- | --- | --- | --- | --- | --- |
| `fe7j` | `FireEmblem7J/build` | 232 | 232 | 12 | `040781bd…` |
| `klonoa` | `kleod-5b25cd6/build/kleod` | 197 | 33 | 7 | `337813b3…` |
| `pokeemerald` | `pokeemerald/build/emerald` | 969 | 859 | 34 | `d95f216b…` |
| `sa2` | `sa2/build/gba/sa2` | 1,027 | 508 | 24 | `8b5de59d…` |
| `sa3` | `sa3/build/gba/sa3` | 678 | 546 | 73 | `d254b602…` |
| `tmc` | `tmc/build/USA` | 922 | 920 | 1 | `32d4dc71…` |

The other objects under each directory are built but not linked (songs in klonoa, sa2 and pokeemerald, unused
units in sa2, sa3 and tmc); they are part of the digest, and no narrower directory covers the linked ones. The
archive members (libgcc, libc and libagbsyscall from each checkout's `tools/agbcc/lib` or `libagbsyscall/`) lie
outside every objects directory; the objdiff family has no reference object for the functions they define.
`sa3/permuter` and `sa3/expected` hold unrelated objects and are outside `sa3/build/gba/sa3`.

**klonoa's objects come from a separate checkout.** `kleod/kleod.elf` (the dataset's ELF, sha256 `5d57d920…`)
was linked on 19 September 2026 from commit `5b25cd6` of the kleod checkout; the checkout was later pulled to
`a57c1f0` (the `elfCommit` the PoC's and romlift's datasets record) without relinking, and on 18 October 2026
some of `kleod/build/kleod`'s objects were rebuilt from `a57c1f0`: three of the 33 objects the map links then
had other section sizes than the map gives them. `kleod-5b25cd6/` is a clone of the kleod checkout at
`5b25cd6` with the two Makefile changes of klonoa's `buildNote`, the built tools and `baserom.gba` copied in,
built with `make rom`: its ROM has the dataset's SHA-1, and its ELF with debug sections stripped
(`arm-none-eabi-objcopy --strip-debug`) is byte-identical to `kleod/kleod.elf` stripped the same way. Only the
DWARF differs, because it records the absolute build directory. No file of the `kleod/` checkout was changed.

### objdiff-cli

The bench uses `objdiff-cli 3.7.2`, the version pinned in `bench/tools/objdiff.version` (part of the source
digest), built from the `objdiff/` checkout (encounter/objdiff, `v3.7.2-5-g3c7b5b7`) without changing its
sources:

```
# from the romlift checkout (a clone or a worktree): the build lands in its own bench/.local
cargo build --release --manifest-path "$ROMLIFT_BENCH_ROOT/objdiff/Cargo.toml" -p objdiff-cli \
  --target-dir "$PWD/bench/.local/objdiff-target"
```

Every clone needs this build (or `ROMLIFT_OBJDIFF` naming one): without it `bench doctor-real` fails and `npm test`
skips the test that runs the pinned objdiff-cli. Only a linked `git worktree`
falls back to the main checkout's build.

`bench/src/objdiff-cli.ts` looks for it in this order: `ROMLIFT_OBJDIFF`; the repository's
`bench/.local/objdiff-target/release/objdiff-cli`, then the main checkout's when the repository is a linked
`git worktree`; `objdiff-cli` on the PATH; `objdiff/target/release/objdiff-cli` under the benchmark root, which may be
an older build than its checkout. `doctor-real` refuses any whose version is not the pinned one. The bench runs one one-shot diff per object pair
(`diff -1 <reference.o> -2 <base.o> -o - --format json -c functionRelocDiffs=name_address -c arm.archVersion=v4t`).
