# bench

The benchmark and regression harness (architecture §8). Development only: it is not published and
imports romlift only through `romlift`, `romlift/node` and `romlift/internal` (D37), and the instruction set as
`@match-kit/isa/armv4t` (D121).

It scores a seedless discover run of every dataset against the `FUNC` symbols of an ELF that rebuilds
the ROM, judges signatures afterwards, and runs the gates. ROMs, ELFs and maps are read from
`ROMLIFT_BENCH_ROOT` ([docs/benchmark-roms.md](../docs/benchmark-roms.md)) and are never committed. Held-out datasets
run sealed: counts and verdicts only (D25, D53).

Run it with `npm run bench -- <command>`; architecture §8.5 describes every command, and §8.4 what each family gates.
This page holds what the code does behind them.

| Path | What it holds |
| --- | --- |
| `dataset/real/` | one file per benchmark ROM: SHA-1s, ELF digest and commit, and the authored exception lists |
| `dataset/synthetic/` | the committed fixtures ([its index](dataset/synthetic/index.md)) |
| `dataset/toolchain/` | references built from a compiler's own libraries, for the signature specs (D123) |
| `overrides/` | hand-written `[[overrides]]` for a tuning ROM (klonoa's RAM code), which `g6.ram-code-mapped` reads |
| `baseline/` | what runs are compared with (below) |
| `results.json` | the committed artifact of the last lead run; only the lead of a change regenerates it (D43) |
| `src/` | the bench CLI (`cli.ts`) and its families |
| `tools/` | the scripts that are no `bench` command (below) |
| `web/` | the page `bench web` serves |
| `.local/`, `timings.json` | gitignored: builds, dumps and wall times |

`baseline/`:

| File | What it holds |
| --- | --- |
| `poc-2026-10-16.json` | the proof of concept's rows on the five ROMs it was scored on |
| `accepted-diffs.json` | the improvements accepted against those rows, each with its commit |
| `poc-dump-rows.json` | tmc's PoC row, which `export-poc --mode scored --pin` writes (D127 e) |
| `poc-digests.json` | the PoC's parity digest per ROM |
| `poc-source.json` | the sha256 of every PoC source file, which pins the checkout by content (D50) |
| `speed.json` | the speed baseline, written by `bench speed --write-baseline` |
| `readability.json` | the readability floors, written by `bench run --scaffold --write-readability-floor` |
| `objdiff-ceiling.json` | each tuning ROM's ceiling of gated objdiff differences |

The `parity` member of `results.json` is evidence that is no longer re-run: digests, row diffs and the lockstep of
every rule family, recorded before the PoC's LIFO worklist was deleted (docs/phase-2.md). `test/local/poc-parity.test.ts`
and `poc-lockstep.test.ts` check it.

## Tools

| Command | Does |
| --- | --- |
| `node --conditions=source bench/tools/objdiff-classes.ts [--only <rom>] [--json] [--write-ceiling]` | the objdiff family of `run --scaffold` alone, every difference sorted into its class (`src/objdiff-classes.ts`), with the gated, uncompared and same-word counts. `--write-ceiling` lowers each measured ROM's ceiling to its gated count; it never raises one, and refuses a ROM without one (D104 b) |
| `bench/tools/replay-regression.sh <from> <to> <out>` | replays a range of commits: per commit, in its own worktree with its own code, a fresh `bench run`, then `bench regression` against its parent's fresh artifact (trailers and base datasets checked), with a summary table |
| `npm run export-poc -- --mode <mode> [--only <rom>] [--pin]` | runs the read-only PoC (`ROMLIFT_POC`) and dumps into `bench/.local/poc/`: `scored` (its scored run and scaffold verdict; tmc's row is checked against `poc-dump-rows.json`, which `--pin` rewrites), `parity` (its parity view, and `poc-digests.json`), `queries` (the lockstep log; nothing replays it since D59) and `raw` (its raw printer's output on every fixture, for `test/local/poc-raw-printer.test.ts`) |
| `node --conditions=source bench/tools/seal-dataset.ts …` | creates a sealed held-out dataset without reading a symbol of its ELF |
| `node --conditions=source bench/tools/pin-poc.ts` | wrote the two PoC pins, `poc-source.json` and `poc-2026-10-16.json`; refuses to change one without `--force` |
| `node --conditions=source bench/tools/convert-poc-signatures.ts` | converts the PoC's signature files to schema 3, for the comparisons of `g6.signatures-rebuild` and `test/local/signatures-rebuild.test.ts` |
| `node --conditions=source bench/tools/ci-digests.ts` | the synthetic tier's analysis and tree digests, which `ci.yml` compares between two environments |

`npm run agbcc`, `npm run fixtures`, `npm run signatures` and `npm run toolchain` are in [AGENTS.md](../AGENTS.md) and
[signatures/index.md](../signatures/index.md); `pack-manifest.ts` is `prepack`'s and `postpack`'s.

## The emission families

Every `bench run` builds the model of each tuning ROM's discover run (`configFromDiscover`,
`buildModel`) and measures the readability family (`src/readability.ts`): the readable printer's shares over
the `PrintStats` of every code chunk (`mnemonicShare` = 1 - raw instructions / instructions,
`symbolicBranchShare`, `symbolicPoolShare`, each 1 over an empty denominator), each row's `readability`
member with its `floor` from `baseline/readability.json` (`null` when the ROM has none, which fails
`g3.readability`; an existing floor is never changed), and the row's `treeDigest` (sha256 over path, NUL, text, NUL of
the readable stream, as `g3.tree-determinism` computes it). Sealed datasets get no readability, tree or objdiff
numbers.

`run --scaffold` adds, per ROM:

- **the links**: each printer's tree written to a temporary directory as a fresh project (`planWrites` without a
  manifest, `applyWrites`) and linked (`linkCheck`). The raw link is the row's `scaffold.ok`, the readable one
  `objdiff.linked`;
- **the build a user makes**: a fresh directory holding only the ROM, then `init`, `./setup.sh` (agbcc from the
  checkout's `tools/agbcc`) and `make`, to the ROM's SHA-1 (`scaffold.init`; a sealed ROM's is its entry's `init`);
- **the objdiff family** (`src/objdiff.ts`, D34) on every function whose entry and extent agree with the ELF, against
  the dataset's `objectsDir` (its digest checked and recorded in `meta.inputs`), with the pinned objdiff-cli
  ([docs/benchmark-roms.md](../docs/benchmark-roms.md#objdiff-cli)): the row's `objdiff: {linked, scored, differences:
  {kind: count}, examples, classes: {counts, gated, uncompared, gatedExamples}}`.

The objdiff base of a function is its function writer's text under the dialect preamble, from the model of
the discover config with the reference ELF's names put in by address (FUNC names on the listed functions,
OBJECT and untyped symbols outside every function as data symbols), assembled alone with
`assembleWithBinutils`; the functions of one reference object are joined with `ld -r` (which keeps every
relocation) so objdiff-cli reads each reference object once. Only the objects the dataset's map links
define names, so a stale copy in a build directory makes no name ambiguous.
A difference has a kind: `instruction`, `resolved-call` (a `bl` the reference's assembler resolved to a
function of its own object at the offset the base relocates against: the same call, counted apart),
`relocation` (targets differ, or only the base relocates),
`missing-relocation` (the reference names a symbol where the base holds a plain value), `missing-symbol`,
`score`, `assemble`, `tool`, and `unnamed-target` (the reference targets a section symbol). Each is then sorted into a
class (`src/objdiff-classes.ts`, whose header defines them); architecture §8.4 says which classes are gated.

A lead run (without `--json`) also runs the memory family into the artifact's `memory` member, and writes the times of
every family to `timings.json`. `meta.families` records `readability` for every tuning ROM and `scaffold` only from
romlift's own raw link; `meta.toolchain.objdiff` is the objdiff-cli version of a `--scaffold` run. `bench regression`
fails on a readability share lower than the base artifact's (a base without the family is not compared).

## Speed

`bench speed` measures the analysis, and for `g3.speed-budget` two emission workloads per tuning ROM:
`generateCpuMs` (generate over a config built beforehand, then the write of its tree into a fresh temporary directory)
and `initCpuMs` (discover, `configFromDiscover`, generate and the write). A run whose check pass fails writes nothing
and gets no time. The baseline, `speed.json`, holds the analysis alone.

## Memory

`bench large-rom` spawns `src/large-rom.ts`, which also runs on its own: `init` and `generate` on the deterministic
32 MiB synthetic ROM (or the ROM `--rom` names, how the tuning ROMs are recorded), each in a child process under the
`romlift` bin's heap cap. Its last line is `{schema: 'romlift/bench-large-rom@1', romBytes, sha1, runs: [{command,
exitCode, maxRssMiB, maxOldSpaceSizeMiB, peakLiveHeapMiB, treeDigest?}]}`; `peakLiveHeapMiB`, the live heap after a full
GC, is recorded and not gated (D70 d). Architecture §9.4 has the cap and the budget.

`--bin` runs the bin's own commands instead (`src/large-rom-bin.ts`): `explain` and `explain --json` with `--rom`, then
`init`, `generate` and `update` with `--json` in one project, each a process from source under the same cap, with its
exit code, peak RSS and peak live heap (`src/rss-probe.ts`; `romlift/bench-large-rom-bin@1`).
`test/local/large-rom-bin.test.ts` requires it; no gate does.

## The signatures family

`src/signatures.ts` judges library signatures after the seedless discover run (D24), from the locally built
`signatures/*.json` ([signatures/index.md](../signatures/index.md) says how to build them). It matches, settles and
proposes through romlift's entry points (`matchSignatures`, `resolvePlacements`, `proposeFromSignatures`, D37) and
judges every function placement at an ELF `FUNC` or a dataset `untyped` row, every table an ELF `OBJECT` of its size or
a label (no `OBJECT` there, another symbol that is not a mapping symbol), every proposed `size` the ELF's with the
4-byte padding allowance (a FUNC whose size runs over another FUNC's start, or an unsized one, gives no size), and, on
a ROM a placed version names as a reference, every member symbol (the `MemberId` before '@') the ELF's own at the
placement.

| Command | Reports |
| --- | --- |
| `signatures` | each tuning ROM judged (`romlift/bench-signatures@1` `roms[]`: `libraries`, `placements`, `tables`, `sizes`, `names`, with one line per failing placement, table, size or name), each sealed ROM counted (`sealed[]`: `placements {total, atElfFunc, untyped, wrong}` by the §8.4 classifiers, `tables {total, object, label, wrong}`; counts only, `assertCountsOnly`) |
| `signatures --loo` | per multi-reference version of the specs and per reference R: the version rebuilt in memory without R, matched on R's ROM beside the other built files, against the full build there (`romlift/bench-signatures-loo@1` `runs[]`: `added`, `moved`, `missingShared`, by member id) |

`bench run` records the family on every tuning ROM when signature files are built: the row's `signatures` member
(the judged counts), `signatures` in `meta.families`, and their digest as `meta.inputs.signaturesDigest`, so a rebuilt
file clears a kept gate record. Without built files, a run that would write the artifact is refused while the committed
one carries the family, and a `--json` run says the family does not run.

`bench build-flags` (`src/build-flags.ts`, D126) reports the compiler and flags inferred on each tuning ROM, from the
same signature files; `g6.build-flags` judges them against the reference Makefiles' own.
