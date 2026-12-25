# test

Tests run with `node --test` on the TypeScript sources (`--conditions=source`); there is no test
framework dependency (D2). Layout (architecture §10):

| Path | Contents | Needs a ROM | Run by |
| --- | --- | --- | --- |
| `repository.test.ts` | repository invariants: Node floor, required compiler options, no ROM-derived file tracked | no | `npm test` |
| `architecture.test.ts` | tsc, and ESLint (`eslint.config.js`: layer edges, globals allowlist, `Map` iteration, rule-file isolation, barrels) with no problem (D5, D117) | no | `npm test` |
| `gates-index.test.ts` | the gate tables of architecture §1 and §13 against the files of `gates/` | no | `npm test` |
| `unit/` | one directory per `src/` module; `*.prop.test.ts` are seeded property tests | no | `npm test` |
| `golden/` | printer, writers, TOML serializer and patcher, reconciler, explain; `UPDATE_GOLDEN=1` rewrites | no | `npm test` |
| `mutation/` | fault injection proving every checker fails with the right code | no | `npm test` |
| `gates/` | one file per phase gate `gN.<name>.test.ts`, plus `gate.ts`, `phase.json` and the helpers several gates share | per gate | `npm run bench -- gates` |
| `local/` | checks on real ROMs, the proof of concept or real tools (below) | most | `npm run test:local` |
| `corpus/`, `fixtures/`, `helpers/` | the `as` round-trip corpus generator, tiny self-authored parser fixtures, shared helpers | no | the tests above |

`gates/`, `local/` and the bench import romlift only through its package entry points (D37).

## `local/`

`npm run test:local` runs them all, and no CI workflow does. A test whose input is missing is skipped as `unavailable`,
or fails with `ROMLIFT_REQUIRE_LOCAL=1`. "Tuning ROMs" are the six of
[docs/benchmark-roms.md](../docs/benchmark-roms.md), under `ROMLIFT_BENCH_ROOT`; "PoC" is the checkout `ROMLIFT_POC`
names. Each file's header says exactly what it holds and why.

| File (`.test.ts`) | Checks | Needs |
| --- | --- | --- |
| `canonical` | the selective canonical pass gives the analysis the full re-read gives (D114) | tuning ROMs |
| `epoch-reuse` | the `epoch-reuse` cache gives the `epoch` cache's analysis (architecture §4.2) | tuning ROMs |
| `pointer-flood` | the analysis's memory stays within its candidate budget on a 32 MiB image of self-pointers and on klonoa with 8 MiB of them appended (about ten seconds and over a gigabyte each) | klonoa for the second |
| `listed-invalid` | after `init --no-signatures`, the confirm run raises no `W_LISTED_INVALID` | tuning ROMs |
| `listed-invalid-signatures` | the same after `init` with the built signature files (D100) | tuning ROMs, `signatures/*.json` |
| `emission-real` | both printers' trees pass the self-checks and link to the ROM's SHA-1 | tuning ROMs, binutils |
| `padding-orphans` | no padding-only orphan file is left but the zero pads that end a `c` module after a function (D79 a) | tuning ROMs |
| `config-mutations` | the check pass and the linker agree on a mode-flipped function and on illegal module names | klonoa, binutils |
| `c-stub-agbcc` | every C stub compiled with agbcc and old_agbcc equals the stub assembly the checks read | agbcc, binutils, klonoa |
| `c-scan-corpus` | the C scanner splits every `src/**/*.c` of the tuning checkouts but two known shapes (D81 a, D82 c) | tuning checkouts |
| `decompiled-c` | edits of decompiled C (renames, module splits and moves, fragments, header variants, fresh and pulled clones) through `generate`, `setup.sh` and `make` to the SHA-1 (D78, D81 to D88) | klonoa, agbcc, binutils |
| `ram-code` | a hand-written `runs_at` override through `update`, `generate`, `setup.sh` and `make` to the SHA-1 | binutils; klonoa for its case |
| `objdiff` | the objdiff family gates a misnamed pool word | objdiff-cli, binutils |
| `objdiff-json` | objdiff-cli reads `objdiff.json` and `make expected`, with every function of an untouched project at 100% (D101 a) | objdiff-cli, agbcc, binutils; `sa1.gba` and klonoa for their cases |
| `large-rom-bin` | the bin's own commands complete on the 32 MiB synthetic ROM under its heap cap (about fifteen minutes) | binutils |
| `signatures-poc` | the matcher on the PoC's signature files reaches the PoC's counts | the five ROMs the PoC judged, PoC |
| `signatures-rebuild` | every spec built twice gives one text, and m4a, libagbsyscall and libgcc equal the PoC's converted files | the specs' reference ROMs, ELFs and maps, PoC |
| `poc-decoder-differential` | the decoder's flow classes and targets equal the PoC's but for listed differences | PoC |
| `poc-raw-printer` | the raw printer reproduces the PoC's raw output on every fixture | the PoC's dumps (`npm run export-poc -- --mode raw`) |
| `poc-parity`, `poc-lockstep` | the committed PoC-parity and lockstep evidence of `bench/results.json` | nothing local |
