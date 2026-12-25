# AGENTS.md

How to work in the romlift repository.

romlift turns a GBA ROM into a matching-decompilation project. Its design is fixed by
[docs/architecture.md](docs/architecture.md) (definitive) and [docs/decisions.md](docs/decisions.md) (every
contestable choice, cited as `D<n>`). Follow them; a decision changes only through a commit to
`decisions.md` that says what replaced it and why. The plan, the roadmap and the phase records in `docs/` are
history ([docs/history.md](docs/history.md) lists them); source comments cite them as `roadmap 6.A` or `phase-3.md Q5`.

## Commands

| Command | What it does |
| --- | --- |
| `npm ci` | install exactly the lock file (`npm install` only when changing dependencies) |
| `npm run typecheck` | `tsc --noEmit` over `src/`, `test/` and `bench/` |
| `npm run lint` | ESLint with `eslint.config.js`: the architecture rules alone, no style rule (D5, D117); `npm test` runs it too, in `test/architecture.test.ts` |
| `npm run format` / `npm run format:check` | Prettier with `.prettierrc.json`, over the code and its hand-written config; `.prettierignore` leaves out Markdown and every file romlift writes or compares byte for byte (D119). CI runs the check |
| `npm test` | `test/*.test.ts` and `test/{unit,golden,mutation}/**`; needs no ROM |
| `npm run test:local` | `test/local/**`: the checks on real ROMs, the proof of concept and real tools; [test/index.md](test/index.md) lists each test and what it needs |
| `node --conditions=source src/cli/main.ts <command>` | runs the `romlift` CLI from source. [docs/cli.md](docs/cli.md) is the reference of its commands and options: change it with the command |
| `npm run build` | removes `dist/` and emits it again (nothing on a type error): the published code, and how romlift runs from a checkout (`ROMLIFT_CLI="node <checkout>/dist/cli/bin.js"`, README "Running from a source checkout"). Development never builds. `npm pack` and `npm publish` run it through `prepack`, which also takes the `source` export conditions out of the packed `package.json`; `postpack` puts them back (after an interrupted pack: `node bench/tools/pack-manifest.ts restore`) |
| `npm run agbcc` | builds the `tools/agbcc` submodule in place when it is not yet built at `templates/agbcc.json`'s commit, and prints its directory (D120) |
| `npm run fixtures -- rebuild\|check [--only <name>]` | builds the synthetic fixtures with agbcc and binutils; `check` compares them with the committed builds (D28) |
| `npm run corpus` | generates the `as` round-trip corpus into `bench/.local/corpus/` and assembles it with the system `arm-none-eabi-as`; run it to check another binutils than the CI's. Exits 0 only at 100% round-trip; `--reuse` prints the cached summary while its inputs digest is current (D55) |
| `npm run signatures -- build <spec>` | builds a library's signature file from its spec and the reference checkouts ([signatures/index.md](signatures/index.md), with `npm run toolchain`) |
| `npm run bench -- <command>` | the benchmark harness; [architecture §8.5](docs/architecture.md#85-commands) describes every command, and [bench/index.md](bench/index.md) what they measure and the tools beside them |

The bench commands of everyday work:

| Command | What it does |
| --- | --- |
| `npm run bench -- gates --require 6 --tier ci\|real` | runs the gate tests and prints every verdict with its time (D29); `--tier real` writes the gate record into `bench/results.json` |
| `npm run bench -- doctor-real` | checks the real tier's inputs before a run |
| `npm run bench -- run [--only <rom>] [--json] [--scaffold]` | scores romlift's discover run of the datasets, a sealed one by counts only; without `--json` it writes `bench/results.json` (never from a sealed dataset alone) |
| `npm run bench -- regression` | compares the artifact with the merge-base's |
| `npm run bench -- provenance` / `stale-check` | the committed artifact matches the sources and its gate record / whether it is current |
| `npm run bench -- speed` | the analysis's CPU time against the baseline; needs a quiet machine |
| `npm run bench -- explain <rom> <addr>`, `ablate <rule>` | what the discover run decided about one address; what one rule changes |

**Before any real-tier command** in a fresh clone, have:

- the benchmark checkouts under `ROMLIFT_BENCH_ROOT`, the proof of concept included, and the pinned objdiff-cli built
  into this checkout ([docs/benchmark-roms.md](docs/benchmark-roms.md)): without either `bench doctor-real` fails, and
  without objdiff-cli `npm test` skips one test;
- `tools/agbcc` built (`npm run agbcc`);
- the signature files, built as [signatures/index.md](signatures/index.md) says: without them `bench run` refuses to
  write the artifact.

Node runs the TypeScript sources directly (type stripping, `--conditions=source`); `engines.node` is
`>=24.7`, and CI runs the newest Node 24 and 24.7.0, the floor, on Linux (D108, D115). `package.json` `os` is
`darwin` and `linux`: Windows runs romlift through WSL only. The installed `romlift` bin is `dist/cli/bin.js`
(`src/cli/bin.ts`, which calls `src/shell/launcher.ts`): it refuses a Node older than the floor, then runs `main.js` in
a child Node under the heap cap (architecture §9.4, D128 a). Both files keep to syntax an old Node parses, since the
refusal must reach it. `node --conditions=source src/cli/main.ts` does not apply the cap, so pass
`--max-old-space-size=1024` to measure memory as a user's run holds it (`bench large-rom --bin` does, D70). The first
line of `src/cli/main.ts` holds the same cap for a `main.js` executed directly.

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
| `ROMLIFT_OBJDIFF` | unset | the objdiff-cli executable of the objdiff family; docs/benchmark-roms.md has the search order without it and the pinned version |

The variables a user can set (`ROMLIFT_CLI`, `ROMLIFT_MAX_OLD_SPACE_MIB`, `ROMLIFT_SIGNATURES`, `AGBCC_URL`, `PREFIX`,
`HOSTCC`) are in [docs/cli.md](docs/cli.md#environment-variables).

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

- **Layers** (architecture §2): `foundation` imports only `foundation` and the instruction set `@match-kit/isa`
  (D121; no other npm package, no `node:*`);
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
- **Nothing is stubbed early**: a command, TOML key or writer lands with the gate or test that holds it.
- **Diagnostics**: each module that raises codes owns its `codes.ts`; a code lands with its first raiser
  (D45).

## Naming

Use the community's terms. **Signatures**, never "packs", for the byte patterns that recognise known
code. **Library**, never "engine", for m4a, libgcc, the serial libraries and the BIOS call stubs.
**Provenance** is what a rule decided and why; **evidence** is an external fact, today only
a library signature's proposal (D91, D92); **accept** names the acceptance rules (D6). Functions, modules, pools,
tables, labels and `INCLUDE_ASM` keep their usual decomp meaning.

## ROMs, benchmarks and the held-out rule

- **ROMs are never committed.** No ROM, ELF, map, object file, save or anything derived from ROM bytes;
  only SHA-1s, ELF digests, exception lists and the results artifact (docs/benchmark-roms.md).
  `.gitignore` excludes them and `test/repository.test.ts` fails if one is tracked. The only exceptions
  are the self-authored synthetic fixtures under `bench/dataset/synthetic/*/build/` and `test/fixtures/`.
- **Benchmark checkouts** live under `ROMLIFT_BENCH_ROOT`, by default the directory that holds this
  repository, so the checkouts sit beside it. docs/benchmark-roms.md lists the tuning set (fe7j, klonoa, pokeemerald,
  sa2, sa3 and tmc) and the held-out set, with paths and commits.
- **agbcc** is the `tools/agbcc` submodule (macabeus/agbcc at `templates/agbcc.json`'s commit, D120): `git submodule
  update --init tools/agbcc` after cloning, then `npm run agbcc` builds it in place, once per commit. The fixtures,
  `bench run --scaffold` and `test/local` use that build; a project romlift scaffolds registers the same repository
  and commit as its own `tools/agbcc`.
- **The proof of concept** is at `ROMLIFT_POC`, by default `romlift-poc/` under `ROMLIFT_BENCH_ROOT`. It
  is read-only: never modify it. Its numbers are the acceptance bar, pinned by content (D50).
- **Held-out ROMs** (`pokefirered`, `pokeruby`, and any admitted from the reserve pool) are never
  used to tune rules: do not inspect their misses, addresses or names, and never make them signature
  references. They run sealed and report counts and verdicts only. A reveal goes through
  `bench run --reveal <rom> --reason <text>`, is recorded in Git, and the ROM stops counting (D25, D53).
  A held-out failure is fixed by a rule justified by its `restsOn` and validated on the tuning set alone.

## Phases and Git

romlift was built in six phases, all closed (phase 5 was skipped, D92; [docs/history.md](docs/history.md)). A gate id
still names its phase, and `test/gates/phase.json` stays at 6, the last landed phase.

- Work happens on a topic branch, merged to `main` through a pull request once its workflows (`ci.yml`, `printer.yml`,
  `provenance.yml`, `fixtures.yml`, `packed.yml`) pass. A job GitHub refuses to start is not a pass.
- A change that settles a contestable choice lands with its record in `docs/decisions.md`.
- A change under the source digest (architecture §8.6: `src/`, `templates/`, `signatures/specs/`, most of `bench/`,
  `test/gates/`, `test/corpus/`, `package.json`, `package-lock.json` and `tsconfig*.json`) makes the committed
  artifact stale, and `provenance.yml` fails until it is regenerated:
  `npm run corpus`, `bench run --scaffold`, the gates of the real tier, then the ci tier, whose `g1.provenance` reads
  what the real tier recorded.
- Only the lead of a change regenerates `bench/results.json` and the files of `bench/baseline/`; work done in parallel
  on component branches leaves them alone (D43).
- Run a new or restated gate against the committed fixtures before relying on it.
