# AGENTS.md

How to work in the romlift repository.

romlift turns a GBA ROM into a matching-decompilation project. Its design is fixed by
[docs/architecture.md](docs/architecture.md) (definitive), [docs/decisions.md](docs/decisions.md) (every
contestable choice, cited as `D<n>`) and [docs/roadmap.md](docs/roadmap.md) (build order, file ownership
and the exit commands of each phase). Follow them; a decision changes only through a commit to
`decisions.md` that says what replaced it and why.

## Commands

| Command | What it does |
| --- | --- |
| `npm ci` | install exactly the lock file (`npm install` only when changing dependencies) |
| `npm run typecheck` | `tsc --noEmit` over `src/`, `test/` and `bench/` |
| `npm run lint` | ESLint with `eslint.config.js`: the architecture rules alone, no style rule (D5, D117); `npm test` runs it too, in `test/architecture.test.ts`, and its mutation test |
| `npm run format` / `npm run format:check` | Prettier 3.8.1 with `.prettierrc.json` (gba-kit's settings: width 120, single quotes, trailing commas, imports sorted packages first), over the code and its hand-written config; `.prettierignore` leaves out Markdown and every file romlift writes or compares byte for byte (D119). CI runs the check |
| `npm test` | `test/*.test.ts` and `test/{unit,golden,mutation}/**`; needs no ROM |
| `npm run test:local` | `test/local/**`; needs `ROMLIFT_BENCH_ROOT` and `ROMLIFT_POC` (below): the PoC decoder differential, `epoch-reuse` against `epoch` on the tuning ROMs, and the committed PoC-parity evidence (`poc-parity`, `poc-lockstep`); from phase 3 `emission-real` (both printers' trees of the six tuning ROMs pass the self-checks and link to their SHA-1s), `poc-raw-printer` (needs the dumps of `export-poc --mode raw`; roadmap 3.B's gate, D65 l, accepted by the owner, D68 d), `large-rom-bin` (the bin's commands on the 32 MiB synthetic ROM under its 1,024 MiB cap, D70 b, D71 e, D72; about fifteen minutes), `objdiff` (needs objdiff-cli, `ROMLIFT_OBJDIFF` below) and `config-mutations` (klonoa's config with a mode-flipped listed function, whose tree must link, and with module names the model refuses); from phase 4 `listed-invalid` (init's config without signature files, as `init --no-signatures` builds it, then the confirm run raises no `W_LISTED_INVALID` on the six tuning ROMs; the signature path is phase 6's `listed-invalid-signatures`), `padding-orphans` (no padding-only orphan file precedes a function; the zero pads kept at a `c` module's end after a function are exactly the counts the owner kept, Q8 of phase-4.md, D79 a) `c-stub-agbcc` (every C stub of two fixtures and klonoa compiled with agbcc and old_agbcc equals the stub assembly the checks read) and, from fix round 3, `decompiled-c` (on klonoa, a renamed NONMATCHING block and a `c` module split behind a decompiled function, through `generate`, `setup.sh` and `make` with agbcc, to the SHA-1; D78 a, b; from fix round 5 also the `#ifndef NONMATCHING do { … } while (0);` idiom, then a fresh clone through `./setup.sh`, and a `c` module renamed with its source moved by hand, D81 a; from fix round 6 a split at a decompiled function whose C is pasted alone into the new module's file, and a Git clone that pulls a TOML edit, whose `make` stops until `./setup.sh` or `romlift generate` regenerates, D82 a, b; from fix round 7 three `INCLUDE_ASM` lines moved into an `#include`d `src/part.c`, kept by `generate`, a TOML rename of one refused naming the fragment until it is fixed there, and a `decomp.yaml` naming another config refused while `make` still builds, D83 a, b; from fix round 8 a `c` module split at the first function of a fragment its file still `#include`s, refused with `E_C_MODULE_INCLUDED` until the `#include` is removed, then `make` to the SHA-1, D84 a; from fix round 9 that step again with the fragment starting with an `#include` of its own, D85 a; from fix round 10 a `c` module renamed with `git mv` whose `include/global.h` defines `INCLUDE_ASM` and includes `macros.inc` itself, given no second header, D86 a; from fix round 11 that `global.h` reached through a `src/*.c` fragment, an angle include and a `src/*.h`, each renamed with `git mv` and given no second header, D87 a, b; from fix round 12 the defining header behind a symbolic link, a linked `include/gba` and then a linked `include/`, each renamed with `git mv` and given no second header, D88 a) and `c-scan-corpus` (fix round 6: the C scanner over every `src/**/*.c` of the six tuning checkouts, 1,729 files, splits all but sa2's two `ASM_FUNC` shapes, D81 a, D82 c); from phase 6 `signatures-poc` (the matcher on the PoC's own signature files reaches the PoC's counts on its five ROMs), `signatures-rebuild` (g6.signatures-rebuild's real half: every spec built twice gives one text, and m4a, libagbsyscall and libgcc equal the PoC's converted files), `ram-code` (a hand-written `runs_at` override on the RAM-copy fixture and klonoa, through `update`, `generate`, `./setup.sh` and `make` to the SHA-1), `objdiff-json` (objdiff-cli over objdiff.json and `make expected`: every unit of the c-data fixture at 100%, and on an untouched sa1 (`$ROMLIFT_BENCH_ROOT/sa1.gba`) and klonoa project every function at 100%, the owner's answer to phase-6.md Q12, D101 a) `pointer-flood` (phase 2: the analysis's memory stays bounded by its candidate budget on a 32 MiB image of self-pointers and on klonoa with 8 MiB of them appended, under a V8 heap limit; about ten seconds and over a gigabyte each) and `listed-invalid-signatures` (init with the built signature files, then the confirm run raises no `W_LISTED_INVALID` on the six tuning ROMs, phase 4's premise on the signature path since the confirm run validates a listed extent per inner label's mode and takes a fall-through into the next listed function as an exit, phase-6.md Q10, D100; 17 before; needs `signatures/*.json`, D95) |
| `npm run bench -- <command>` | the benchmark harness (architecture §8.5), from phase 1 |
| `npm run bench -- gates --require <n> --tier ci\|real` | runs the gate tests of phase ≤ n and prints every verdict with its time (D29); `--tier real` keeps each gate's time (`ms`) in `bench/results.json`'s gate record, and the gates that read one command's output (`bench run --json`, `bench speed --json`) share a single run of it per invocation (`ROMLIFT_GATE_SHARED`, D127) |
| `npm run bench -- doctor-real\|run\|dataset-check\|provenance\|stale-check` | the real-tier inputs; scoring into `bench/results.json` (`run [--only <rom>] [--json] [--disable <rule>...] [--cpu-prof]`; a sealed dataset prints counts only; build the signature files first (the real-tier prerequisites row): without them `run` writing the artifact is refused while the committed one carries the signatures family, and with `--json` it says the family does not run; tmc's PoC reference, `poc.source` `dump`, is the PoC row committed in `bench/baseline/poc-dump-rows.json`, D127); datasets against ELFs; the artifact's provenance; whether it is current. `bench poc-check` (rescoring the PoC's dumps against its baseline) was retired with `g1.bench-harness` by D127 |
| real-tier prerequisites | before any real-tier command in a fresh clone: the benchmark checkouts under `ROMLIFT_BENCH_ROOT` (docs/benchmark-roms.md); the pinned objdiff-cli, built into this checkout (`cargo build --release --manifest-path "$ROMLIFT_BENCH_ROOT/objdiff/Cargo.toml" -p objdiff-cli --target-dir "$PWD/bench/.local/objdiff-target"`, run from the romlift checkout, docs/benchmark-roms.md; or `ROMLIFT_OBJDIFF`), without which `bench doctor-real` fails and `npm test` skips one test; and the signature files, `for s in signatures/specs/*.json; do npm run signatures -- build "$s" \|\| exit 1; done` (D108), without which `bench run` drops the signatures family (final-review clean-clone-3, -4); and, for `test:local`'s `poc-raw-printer` only, the PoC's raw dumps, `npm run export-poc -- --mode raw` (the PoC at `ROMLIFT_POC`). No gate and no `bench run` reads a PoC dump since D127: tmc's PoC row is committed (final-review clean-clone-r1-1 asked for the dumps until then) |
| `npm run bench -- run --scaffold [--write-readability-floor]` | from phase 3: each tuning ROM's tree emitted with both printers (readable and raw), linked to its SHA-1, with the readability shares and the objdiff family (architecture §8.4); from phase 4 also each ROM built as a user builds it, in a fresh directory holding only the ROM: `init`, `./setup.sh` (agbcc from the checkout's `tools/agbcc`, built once per pin, D120) and `make`, to the ROM's SHA-1 (the row's `scaffold.init`); `--write-readability-floor` writes `bench/baseline/readability.json`, the first committed readability shares that `g3.readability` keeps as floors, and only the phase lead passes it (D62 a) |
| `npm run bench -- speed [--only <rom>] [--json] [--write-baseline]` | serial median CPU time of the analysis per tuning ROM (nine runs since D76 b; the calibration and the emission timings five) against `bench/baseline/speed.json`, calibrated (`g2.speed`); from phase 3 also `generateCpuMs` (generate over a config built beforehand, then the write of its tree into a fresh temporary directory) and `initCpuMs` (discover, `configFromDiscover`, generate and the write) per tuning ROM, which `g3.speed-budget` holds to 10 s and 15 s on pokeemerald (calibrated); a run whose check pass fails writes nothing and gets no time; only the phase lead writes the baseline (analysis only) |
| `node --conditions=source bench/tools/objdiff-classes.ts [--only <rom>] [--json] [--write-ceiling]` | the objdiff family of `run --scaffold` on each tuning ROM, every difference sorted into the classes of phase-3.md Q1 (`bench/src/objdiff-classes.ts`), with the differences D34 as the owner amended it gates (`g6.objdiff`, D92, D102: not the same-word classes, not the uncompared functions `missing-symbol` and `tool`, not `unnamed-target`), the uncompared and same-word counts, and what D34 gated before D102; every word as romlift's printer spells it (the bench rewrites none, D102 b); writes nothing but, with `--write-ceiling`, `bench/baseline/objdiff-ceiling.json`, each ROM's ceiling lowered to its gated count and never raised, and a ROM without a ceiling refused (raising or adding one is the owner's; `g6.objdiff` pins his values, D104 b) |
| `npm run bench -- large-rom [--json] [--rom <path>]` | `g3.large-rom`: the deterministic 32 MiB synthetic ROM (or the ROM `--rom` names, how the tuning ROMs are measured), then `init` and `generate` each in its own child process under the `romlift` bin's heap cap (`--max-old-space-size=1024`, D68 b, D72); prints `{schema: 'romlift/bench-large-rom@1', romBytes, sha1, runs: [{command, exitCode, maxRssMiB, maxOldSpaceSizeMiB, peakLiveHeapMiB, treeDigest?}]}` last (the gate requires exit 0 under the cap and `maxRssMiB` < 1,536 for both, D72 b; `peakLiveHeapMiB`, the live heap after a full GC, is recorded, D70 d). The command spawns `node --conditions=source bench/src/large-rom.ts [--json]`, which also runs on its own |
| `npm run bench -- large-rom --bin [--json] [--rom <path>]` | the `romlift` bin's own commands on the same ROM (`explain`, `explain --json` with `--rom`, then `init --json` in a directory holding only the ROM as `baserom.gba`, and `generate --json` and `update --json` in the project init wrote), each its own process from source with the Node options of `src/cli/main.ts`'s launcher line, with its exit code, peak RSS, peak live heap (`bench/src/rss-probe.ts`) and summary (`romlift/bench-large-rom-bin@1`); exit 0 when every run completes; `test/local/large-rom-bin.test.ts` requires it on the synthetic ROM (D70 b, D71 e, D108), no gate does |
| `npm run bench -- ablate <rule> [--tier synthetic\|real]` | re-runs with one rule disabled and prints where it was decisive and what moves |
| `npm run bench -- explain <rom> <addr>` | what the discover run decided about one address of a tuning ROM or a fixture |
| `npm run bench -- adopt <rom>` | seeds a new tuning dataset's lists as `unreviewed` placeholders to classify (refuses a sealed dataset) |
| `npm run corpus` | generates the `as` round-trip corpus into `bench/.local/corpus/` and assembles it with the system `arm-none-eabi-as` (romlift's `runCorpus`); run it to check another binutils than the CI's; exits 0 only at 100% round-trip; `--reuse` prints the cached summary while its inputs digest (the corpus's import closure, D55) is current |
| `bench/tools/replay-regression.sh <from> <to> <out>` | replays the per-commit bench evidence of `<from>` and the range: per commit, in its own worktree with its own code, a fresh `bench run` and `bench regression --base` the previous commit plus its fresh artifact (trailers and base datasets checked), with a summary table |
| `npm run agbcc` | builds the `tools/agbcc` submodule in place (its `build.sh` and `install.sh`) when it is not yet built at `templates/agbcc.json`'s commit, and prints its directory (D120) |
| `npm run fixtures -- rebuild\|check [--only <name>]` | builds the synthetic fixtures with agbcc and binutils; `check` compares them with the committed builds (D28) |
| `npm run export-poc -- --mode scored\|parity\|queries\|raw [--pin]` | runs the read-only PoC from `ROMLIFT_POC` and dumps into `bench/.local/poc/<rom>/`: `scored.json` (its scored run and scaffold verdict; every tuning ROM, tmc from romlift's dataset, whose digest the dump records; a dump on romlift's dataset is checked against `bench/baseline/poc-dump-rows.json`, which `--pin` rewrites with the dump's row, the PoC reference `bench run` reads for tmc, D127), `parity.json` (its parity view, and the digests into `bench/baseline/poc-digests.json`), `queries.ndjson` and `readings.ndjson` (the lockstep log, archived and re-read by its validating reader; nothing replays it since D59) (architecture §4.5); from phase 3, `--mode raw` dumps the PoC's raw-printer output (its `rawLines`) of every committed fixture, which romlift's raw printer reproduces (roadmap 3.B) |
| `node --conditions=source src/cli/main.ts <command>` | runs the `romlift` CLI from source; its five commands are `init`, `generate`, `update`, `rename` and `explain` (D108), beside `help [command]` and `--version` (`-V`, `-v`). [docs/cli.md](docs/cli.md) is the user's reference of every option, the `--json` lines and the exit codes: change it with the command |
| `node --conditions=source src/cli/main.ts explain <addr> [--rom <rom>] [--json]` | what romlift decided about one address: claim, owner, provenance, rejections, verdicts, rules, and its chunk and item; with `--rom` the discover analysis of a bare ROM, else the project's ROM and TOML (confirm mode) |
| `node --conditions=source src/cli/main.ts init <rom> [dir] [--name <name>] [--module-size <bytes>] [--no-signatures] [--no-lock] [--json]` | from phase 4: creates a project in an empty directory (default the current one): `romlift.toml`, `decomp.yaml`, the scaffold (`Makefile`, `setup.sh`, `AGENTS.md`, …), `src/<module>.c` stubs and the generated tree; the ROM is copied to `baserom.gba`; then `./setup.sh && make` builds `<name>.gba` to the ROM's SHA-1 (`ROMLIFT_CLI` makes `setup.sh` run that command instead of `npx romlift`, `AGBCC_URL` fetches the pinned agbcc from a mirror); `--no-lock` skips writing `package-lock.json`, which asks the npm registry; a `.gitignore` already there is extended, not replaced |
| `node --conditions=source src/cli/main.ts generate [--rom <rom>] [--dry-run] [--out <dir>] [--json]` | from phase 4, inside a project: regenerates `asm/`, `data/`, `expected/`, `ldscript.txt`, `symbols.ld`, `objdiff.json`, `modules.mk` (which records `romlift.toml`'s SHA-1, so the scaffold's `make` stops on a tree older than the TOML, D82 a, and is written last, D83 d; the config is always `romlift.toml`, D83 b) and missing `src/*.c` from the project's ROM and `romlift.toml`; never writes the TOML; a model error (`E_MODULE_BORDER`, …) writes nothing and exits 1 |
| `node --conditions=source src/cli/main.ts update [--write] [--json]` | inside a project: what discover finds that `romlift.toml` lacks, as a patch that keeps the file's comments (`--write` saves it) |
| `npm run signatures -- build <spec> [--out <dir>] [--json]` | builds `signatures/<library>.json` (local, gitignored, D40; `--out` another directory) from a spec in `signatures/specs/` and its reference datasets, which need their decomp checkouts (ROM, ELF, map) under `ROMLIFT_BENCH_ROOT`; neither the specs nor built files are in the npm package (final-review clean-clone-2, D106 b). A maintainer's tool (`bench/tools/signatures.ts`), not a command of the CLI (D108) |
| `npm run toolchain -- build [--only <name>]` | builds the toolchain references of `bench/dataset/toolchain/` (an image linking a whole library archive of the pinned compiler, such as `libc-agbcc`) into `bench/.local/toolchain/`; `npm run signatures -- build` runs it for the references its spec names (D123) |
| `node --conditions=source src/cli/main.ts rename <old> <new> [--json]` | from phase 6 (moved from phase 5, D92), inside a project: renames a function or symbol, a one-line TOML patch (its `from` dropped) and identifier tokens only in `src/` and `include/`; exits 1 when `<new>` is a name of the TOML or of the project's model (a default chunk, symbol or label name, or a `runs_at` module's `__load_<module>`, D96 c), `<old>` is unknown, or a file it cannot edit (a link, not UTF-8, binary) names `<old>`; warns `W_RENAME_SKIPPED` for each other such file (D95 c) |
| `node --conditions=source src/cli/main.ts init <rom> --no-signatures` | from phase 6: `init` without the signature layer (D93) |
| `npm run bench -- signatures [--only <rom>] [--loo] [--json]` | from phase 6: the signatures family after a seedless discover run on each tuning ROM (`g6.signatures-judged`), sealed ROMs by counts only (`g6.signatures-heldout`), and with `--loo` leave-one-reference-out (`g6.signatures-loo`; a member that leaving its reference out renames counts as its counterpart, D94 d) |
| `npm run build` | removes `dist/` and emits it again (`npm run clean`, then `tsc -p tsconfig.build.json`, which emits nothing on a type error): the published code, and how romlift runs from a checkout (`ROMLIFT_CLI="node <checkout>/dist/cli/bin.js"`, README "Running from a source checkout"); development never builds. `npm pack` and `npm publish` run it through `prepack`, which also takes the `source` export conditions out of the packed `package.json` (`bench/tools/pack-manifest.ts strip`); `postpack` puts them back (after an interrupted pack: `node bench/tools/pack-manifest.ts restore`) |
| `node --conditions=source src/cli/main.ts --version` | the package version (final-review end-to-end-user-12) |

Node runs the TypeScript sources directly (type stripping, `--conditions=source`); `engines.node` is
`>=24.7`, and CI runs the newest Node 24 and 24.7.0, the floor, on Linux (D2, D30, D108, D115). `package.json` `os` is
`darwin` and `linux`: Windows runs romlift through WSL only. The installed `romlift` bin is `dist/cli/bin.js`
(`src/cli/bin.ts`, a plain `#!/usr/bin/env node` file that calls `src/shell/launcher.ts`): it refuses a Node older
than the floor with one line and exit 1, then runs `main.js` in a child Node with V8's old space capped at 1,024 MiB
(the owner's answers to Q2, Q6 and Q7 of phase-3.md, D68 b, D69, D72; Q7's 1,024 replaces Q6's 384, which replaced
Q2's 256), or at `ROMLIFT_MAX_OLD_SPACE_MIB`, and says how to raise the cap when the command is aborted. Both files
keep to syntax an old Node parses, since the refusal must reach it. The first line of `src/cli/main.ts` is still
`#!/usr/bin/env -S node --max-old-space-size=1024`, which `tsc` keeps, for a `main.js` executed directly;
`node --conditions=source src/cli/main.ts` does not apply the cap, so pass `--max-old-space-size=1024` to measure
memory as a user's run holds it (`bench large-rom --bin` does, D70).

The workflows under `.github/workflows/` pin each action to a commit SHA with its version in a comment, grant
`contents: read` only and check out without persisted credentials; the scaffold's `templates/build.yml` does the
same. Update a pin by resolving the new tag's commit, never by a bare tag.

### Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `ROMLIFT_BENCH_ROOT` | the parent directory of the repository root | where the benchmark checkouts live (docs/benchmark-roms.md) |
| `ROMLIFT_POC` | `$ROMLIFT_BENCH_ROOT/romlift-poc` | the read-only proof-of-concept checkout |
| `ROMLIFT_REQUIRE_LOCAL` | unset | `1` makes `test/local/**` tests fail instead of skipping as `unavailable` when an input is missing |
| `ROMLIFT_GATE_TIER` | `ci` | the tier the gate tests run (`ci` or `real`); `bench gates --tier` passes it to them |
| `ROMLIFT_GATE_REPORT` | unset | a file each gate test appends its verdict to, one NDJSON line per gate with its time (`test/gates/gate.ts`) |
| `ROMLIFT_GATE_SHARED` | unset | a directory where gate tests keep the output of a command several of them read (`cx.npmShared`: `bench run --json`, `bench speed --json`), keyed by the command and the gate's input digests; `bench gates` sets it to a fresh directory per invocation; unset, each gate runs the command itself (D127) |
| `ROMLIFT_CLI` | unset | in a generated project, the romlift command `setup.sh` and the `Makefile` run instead of `npx romlift`: a source checkout's build (`node <checkout>/dist/cli/bin.js`) or any other romlift (D76 d); `setup.sh` then installs nothing with npm, and init skips the npm lock step while it is set |
| `ROMLIFT_MAX_OLD_SPACE_MIB` | `1024` | the heap cap of the `romlift` bin's child Node, a whole number of MiB from 64 (`src/shell/launcher.ts`); a user's remedy for a command aborted at the cap |
| `ROMLIFT_SIGNATURES` | unset | a directory of built signature files that `init`, `update` and `explain --rom` read instead of the package's `signatures/` (`W_SIGNATURES_ABSENT` names it); `npm run signatures -- build` writes to `signatures/` or `--out` |
| `ROMLIFT_OBJDIFF` | unset | the objdiff-cli executable of the objdiff family (measured from phase 3, gated by `g6.objdiff` in phase 6, D92); without it the bench looks for the repository's `bench/.local/objdiff-target` build (then the main checkout's, from a worktree), then on `PATH`, then at `$ROMLIFT_BENCH_ROOT/objdiff/target/release/objdiff-cli`, and requires the version pinned in `bench/tools/objdiff.version` (D34, D62 j) |

Prettier formats the code (`npm run format`; CI runs `npm run format:check`, D119), and ESLint checks the
architecture only, no style rule (D117). Strictness comes from `tsconfig.json`, and the
layer rules, globals allowlist, `Map` iteration rule, barrel shape and dynamic-import rule are ESLint rules in
`eslint.config.js`: the import edges are eslint-plugin-boundaries policies in `lint/edges.ts` (architecture §2 written
as data), and the rules no plugin has are in `lint/plugin.ts`. An editor with the ESLint extension shows a violation
as you type; `npm run lint` and `npm test` fail on one. An `eslint-disable` comment has no effect and fails the lint
itself: an exception is a change to `eslint.config.js` or `lint/`, made in the open. `.editorconfig` holds the
whitespace rules Prettier does not (Markdown, the templates and the other files `.prettierignore` leaves out).

## What a user reads

- **[README.md](README.md)** is the page npmjs.com shows. It describes romlift as the published package (`npx
  romlift`, `npm install romlift`), and `ROMLIFT_CLI` only as the way to run a source checkout. Every `sh` block in it
  must work as written in bash and in zsh (zsh does not split `$VAR` into words, so a command is never run through a
  variable).
- **[docs/cli.md](docs/cli.md)**, **[docs/romlift-toml.md](docs/romlift-toml.md)** and
  **[docs/diagnostics.md](docs/diagnostics.md)** are the user's references, linked from the README and not in the
  tarball (`files` is `dist/` and `templates/`). A new option, TOML key or diagnostic code lands with its line there;
  `test/unit/diagnostics/reference.test.ts` fails on a code without a row or with another severity.
- **[CHANGELOG.md](CHANGELOG.md)** gets a line under "Unreleased" for every change a user can see.
- **No internal reference in what a user reads**: no decision number, no phase or review name, no document that is
  not shipped, in a diagnostic message, the help, a generated file or a template
  (`test/unit/diagnostics/user-facing-text.test.ts` scans `src/`, `test/unit/scaffold/render.test.ts` the scaffold).
  The README and the three references above follow the same rule; this file, `docs/architecture.md`,
  `docs/decisions.md` and the `index.md` files are for contributors and cite decisions freely.
- Text about another published package (`@gba-kit/*`, `@match-kit/*`, asmlift, objdiff) says what that package does
  in its own terms, never as a part of romlift.

## Code rules

- **Layers** (architecture §2): `foundation` imports only `foundation` (no npm package, no `node:*`);
  `core` is pure (plain data in, plain data out, allowlisted globals only, never hashes, never throws
  for content); `shell` is the only code that touches files, processes, hashing or the environment and
  decides nothing; `cli` calls the shell and the workflows. The edge table in architecture §2 is
  authoritative.
- **Bench and gates** import romlift only as `romlift`, `romlift/node` and `romlift/internal` (D37), and the
  instruction set as `@match-kit/isa/armv4t` (D121).
- **Erasable TypeScript only**: no `enum`, `namespace` or constructor parameter properties; closed sets
  are `as const` objects or string-literal unions; relative imports carry the `.ts` extension; type-only
  imports use `import type` (D2).
- **Public types are plain data**, deeply `readonly`, with no methods or closures (D19).
- **Determinism**: sort with an explicit comparator by code unit, never `localeCompare` or a bare
  `.sort()`; iterate `Map`/`Set` through `sortedKeys`/`sortedEntries` where §2 requires it.
- **One rule per file**, with its metadata in the file; orders and constants live in the compiler
  profile, never in code (D7, D12).
- **Nothing ships before its phase**: a command, TOML key or writer appears in the phase that gates it;
  nothing is stubbed early.
- **Diagnostics**: each module that raises codes owns its `codes.ts`; a code lands with its first raiser
  (D45).

## Naming

Use the community's terms. **Signatures**, never "packs", for the byte patterns that recognise known
code. **Library**, never "engine", for m4a, libgcc, the serial libraries and the BIOS call stubs.
**Provenance** is what a rule decided and why; **evidence** is an external fact (since the owner dropped the trace
and the ELF, map and legacy importers, D91, D92, only library signatures' proposals); **accept** names the acceptance rules (D6). Functions, modules, pools, tables, labels and
`INCLUDE_ASM` keep their usual decomp meaning.

## ROMs, benchmarks and the held-out rule

- **ROMs are never committed.** No ROM, ELF, map, object file, save or anything derived from ROM bytes;
  only SHA-1s, ELF digests, exception lists and the results artifact (docs/benchmark-roms.md).
  `.gitignore` excludes them and `test/repository.test.ts` fails if one is tracked. The only exceptions
  are the self-authored synthetic fixtures under `bench/dataset/synthetic/*/build/` and `test/fixtures/`.
- **Benchmark checkouts** live under `ROMLIFT_BENCH_ROOT`, by default the directory that holds this
  repository, so the checkouts sit beside it. Set it when they are elsewhere. Tuning set:
  `kleod/` (klonoa), `sa2/`, `sa3/`, `FireEmblem7J/` (fe7j), `pokeemerald/`, and `tmc/` (revealed by the
  owner's decision of 17 October 2026, D60; the pinned PoC's results never covered it, and `export-poc
  --mode scored` runs the pinned PoC on it), each with its ROM, ELF and map
  (table in docs/benchmark-roms.md).
- **agbcc** is the `tools/agbcc` submodule (macabeus/agbcc at `templates/agbcc.json`'s commit, D120): `git submodule
  update --init tools/agbcc` after cloning, then `npm run agbcc` builds it in place, once per commit. The fixtures,
  `bench run --scaffold` and `test/local` use that build; a project romlift scaffolds registers the same repository
  and commit as its own `tools/agbcc`.
- **The proof of concept** is at `ROMLIFT_POC`, by default `romlift-poc/` under `ROMLIFT_BENCH_ROOT`. It
  is read-only: never modify it. Its numbers are the acceptance bar, pinned by content (D50).
- **Held-out ROMs** (`pokefirered`, `pokeruby`, and any admitted from the reserve pool; `tmc` until its
  reveal, D60) are never
  used to tune rules: do not inspect their misses, addresses or names, and never make them signature
  references. They run sealed and report counts and verdicts only. A reveal goes through
  `bench run --reveal <rom> --reason <text>`, is recorded in Git, and the ROM stops counting (D25, D53).
  A held-out failure is fixed by a rule justified by its `restsOn` and validated on the tuning set alone.

## Phases and Git

- Six phases, each closed by one gate: a phase lands when `npm run bench -- gates --require <n>` passes
  on both tiers (`ci` and `real`) for every gate of that phase and all earlier ones (D29, D39). Phase 5 was skipped by
  the owner and has no gate; `test/gates/phase.json` goes from 4 to 6 (D92). A gate the phase lead writes or restates is
  run against the committed fixtures before it is frozen (phase-6 fix round 1, delivery-2).
- Work happens on the phase branch `phase-<n>`; parallel components on `phase-<n>-<component>`, each in
  its own `git worktree`, owning only the files roadmap.md lists for it (D43, D55 j).
- A phase closes with the full exit-command list of its record (`docs/phase-<n>.md`, "The closing
  gate"), run in that order with the real tier before the ci tier, and its record is updated with the
  measured output.
- `test/gates/phase.json` is raised on the phase branch before the closing real-tier run, because it is
  part of the source digest that run records (D55 j). Merge to `main` and push only when the phase gate
  passes and the CI workflows (`ci.yml`, `printer.yml`, `provenance.yml`, `fixtures.yml`, `packed.yml`) have run on the
  phase's pull request (a job GitHub refuses to start is not a pass; for phase 6 alone the owner let the checks those jobs run be run locally instead, D103); the merge carries the raised marker. Only the phase lead regenerates `bench/results.json`
  and `bench/baseline/speed.json`.
