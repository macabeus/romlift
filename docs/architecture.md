# romlift architecture

How romlift is built, as the code is today. The reasons, and the alternatives rejected, are in
[decisions.md](decisions.md), cited here as `D<n>`: where a later decision and this document disagree, the decision
wins. What a user types and edits is in [cli.md](cli.md), [romlift-toml.md](romlift-toml.md) and
[diagnostics.md](diagnostics.md). The records of how it got here are historical: [plan.md](plan.md),
[proof-of-concept.md](proof-of-concept.md) (the "PoC" below), [architecture-review.md](architecture-review.md),
[roadmap.md](roadmap.md) and the phase records [history.md](history.md) lists. Source comments cite this document's
sections by number, so a section keeps its number.

Three principles drive it:

- **Every gate is an executable test.** A gate reports one of four verdicts: `pass`, `fail`, `pending` (its exports
  are not public yet) and `unavailable` (a local input such as a ROM or an ELF is missing; the input is named). A
  phase lands when every gate of that phase and of all earlier phases is `pass` on both tiers (D29, D50).
- **The core is pure.** Bytes and plain data in, plain data out. Files, processes, clocks, hashing and
  the environment exist only in the shell (D3, D44).
- **The shell decides nothing.** It reads inputs, calls one workflow, and applies the plan the core
  returned. Every policy (what to write, delete or refuse) is a pure function (D36, D17).

---

## 1. Goals and non-goals

**Goal.** `npx romlift init baserom.gba && ./setup.sh && make`, run in the directory that holds the
ROM, ends at the ROM's SHA-1 with no file edited by hand, and the split it produces meets the entry,
extent and code-end gates of §8. The requirements are R1–R9 of the plan:

| # | Requirement | Where this architecture meets it |
| --- | --- | --- |
| R1 | One shot, split into functions | `init` (§2.1); gates `g4.e2e-fixtures`, `g4.e2e-real` (every tuning ROM), `g4.packed-e2e` (the packed tarball) |
| R2 | Node and TypeScript only | Node ≥ 24.7 type stripping, four runtime dependencies (D2, D38, D121); `g1.runtime-deps` |
| R3 | One TOML; `generate` never writes it | `generate` runs in confirm mode and takes every name, extent and border from the TOML (D8, D9); `g4.no-toml-write` |
| R4 | Generated `.s` regenerated and gitignored; two runs identical | one emission stream, one write plan, a manifest (§6.3, §6.4); `g3.tree-determinism` with a varied environment (D30); the scaffold's `.gitignore` ignores every generated root and a fresh clone or worktree gets the tree from `setup.sh` (D79 b; `g4.worktree`) |
| R5 | Byte-exact, self-checked, proven by the build | self-checks before any write, including the text-layout check that re-reads every emitted file (§6.4, D49); the link of `g3.link`; the SHA-1 after `make` |
| R6 | No ROM-specific constant in code | every analysis constant is a named `CompilerProfile` field and the rule order is profile data (D12); per-ROM facts live in the TOML; a second profile runs on every fixture (`test/unit/fixtures/analysis.test.ts`) |
| R7 | Pure core, small modules, typed boundaries | four layers, one file per rule, ESLint with `eslint.config.js` and `lint/` (D3, D5, D7, D117); `g1.architecture` |
| R8 | Agent-friendly | no prompts, NDJSON diagnostics, `explain`; `g4.cli-contract`, `g4.worktree` |
| R9 | `generate` touches C only on `INCLUDE_ASM` lines | `reconciled` file ownership: `TextEdit`s only (§6.3), `g6.reconciler` |

**The six phases and their gates.** Each gate is a test id under `test/gates/` (§10, §13). A gate id carries the
number of the phase it belongs to (§11).

| Phase | Delivers | Gate test ids |
| --- | --- | --- |
| 1 Decoder | ISA table, decoder, encoder, formatter, parser, raw fallback, the shared assembler dialect, bench harness, all gate files | `g1.architecture`, `g1.runtime-deps`, `g1.corpus`, `g1.provenance` |
| 2 Analysis | Rules, the driver, the profile, `explain` (analysis part), fixtures, held-out runs | `g2.baseline-rows`, `g2.entries`, `g2.extents`, `g2.confirm-equals-discover`, `g2.determinism`, `g2.rule-registry`, `g2.rule-coverage`, `g2.vocabulary-emitted`, `g2.held-out`, `g2.speed`, `g2.regression` |
| 3 Emission | Model, module inference without libraries, printer-driven writers, write plan, the model's NDJSON | `g3.raw-link`, `g3.link`, `g3.readability`, `g3.tree-determinism`, `g3.golden-writers`, `g3.speed-budget`, `g3.large-rom` |
| 4 One shot | Config on disk, scaffold, C stubs, per-module compilers, `init`, `generate`, `update` | `g4.e2e-fixtures`, `g4.e2e-real`, `g4.packed-e2e`, `g4.generate-idempotent`, `g4.toml-mutations`, `g4.no-toml-write`, `g4.worktree`, `g4.toml-canonical`, `g4.c-data-fails-loud`, `g4.multi-compiler`, `g4.cli-contract` |
| 5 Migration | Skipped by the owner (D92): legacy import and the Klonoa switch-over are dropped, and the rest moved to phase 6 | none (skipped, D92) |
| 6 Evidence | Signatures (build, match, propose), the proposal screen, code run from RAM through hand-written `runs_at` overrides (D91), full `explain`, the reconciler and `rename`, `expected/`, `objdiff.json`, C data ranges, inferred build flags (D126) | `g6.signatures-judged`, `g6.signatures-rebuild`, `g6.signatures-heldout`, `g6.signatures-loo`, `g6.no-heldout-references`, `g6.ram-code-mapped`, `g6.evidence-conflict`, `g6.explain-coverage`, `g6.reconciler`, `g6.rename`, `g6.expected-bytes`, `g6.objdiff`, `g6.c-data-ranges`, `g6.build-flags` |

**Non-goals for release 1**: C decompilation, typed assets, analysis profiles other than agbcc
(the profile registry exists and a dummy second profile is tested; only `agbcc` ships), shiftable
builds, other consoles, a GUI, and C-defined `.rodata`/`.data`/`.bss` outside a module's data range (§6.6, D92). Build
compilers are a separate matter: `agbcc` and `old_agbcc` ship as per-module build compilers (D47).
Also out of scope by decision: a stage cache in user projects, replay of stages from dumped
artifacts, a structural `diff` command (D18), and importing evidence from a trace, an ELF, a map or another project's
files (D91, D92).

## 2. Package layout

**One package, `romlift`, with three entry points** (D1, D37, D121): `romlift` (the pure library API:
analysis, model, emission, explain, formats; browser-safe), `romlift/node` (the file-backed API:
locate and load a project, apply a write plan, run the toolchain) and `romlift/internal` (analysis tuning, the rule
registry, `defineRule` and ablation; outside semver, documented as such, imported only by the bench,
the gate tests and `test/local`). The instruction set is the package `@match-kit/isa`
(`@match-kit/isa/armv4t`), which romlift and gba-kit both depend on (D121). Templates ship inside the package. Neither
signature specs nor built signature files ship: a spec names bench datasets that are not published and so cannot be
built from an installed package, and whether built files ship is the owner's decision (D40, D106 b, and D128's list of
owner decisions). The bench, fixtures and tests are not published.

Node 24 runs `.ts` directly through type stripping (D2). Each of the three exports has two conditions,
`"source": "./src/<entry>.ts"` and `"default": "./dist/<entry>.js"`; every npm script runs Node with
`--conditions=source`, so development and the bench read the sources while an installed package reads
`dist/`, which `g4.packed-e2e` proves (`prepack` strips `source` from the packed manifest). `tsconfig.json` sets
`strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `rewriteRelativeImportExtensions`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes` and `noEmit`; `tsconfig.build.json` emits `dist/` for publishing only.
Consequences: no `enum`, no `namespace`, no constructor parameter properties; closed sets are `as const`
objects or string-literal unions.

The tree, by folder. What each file does is in its header comment and in the folder's `index.md`.

```
romlift/
  package.json                      bin romlift (dist/cli/bin.js); exports ".", "./node", "./internal" and
                                    "./package.json"; engines node >=24.7; os darwin, linux; files: dist/, templates/
  tsconfig.json, tsconfig.build.json
  eslint.config.js                  the architecture rules of §2 and nothing else (D117); no inline disable comment works
  lint/                             edges.ts (the edge table below, as eslint-plugin-boundaries elements and policies),
                                    plugin.ts (romlift's own rules: globals, map-iteration, barrel, dynamic-import)
  .prettierrc.json                  Prettier's settings, gba-kit's (D119); .prettierignore leaves out Markdown and what romlift
                                    writes or compares byte for byte
  .gitignore                        *.gba *.elf *.map *.o (fixture builds re-included), dist/, bench/.local/,
                                    bench/timings.json, signatures/*.json (built files, D40)
  .github/workflows/                ci.yml, printer.yml, fixtures.yml, provenance.yml, packed.yml (§8.6)
  tools/agbcc/                      the agbcc submodule (macabeus/agbcc, shallow, ignore = dirty; D120) at
                                    templates/agbcc.json's commit, built in place by `npm run agbcc`; the fixtures,
                                    `bench run --scaffold` and test/local build with it
  templates/                        MANIFEST.json (every scaffold file and its project path, D74 d), Makefile, setup.sh,
                                    AGENTS.md, build.yml, gitignore, README.md, compilers/<id>.mk, agbcc.json (the pinned
                                    agbcc URL and commit, equal to tools/agbcc's, D120), include/global.h and
                                    include/gba/{types,io_reg}.h (the starter headers, D106 d); include_asm.h and
                                    macros.inc are rendered from the dialect, not templates
  signatures/
    specs/<library>.json            committed: references, object globs, reviewed names; no bytes
    <library>.json                  built locally by `npm run signatures -- build`; gitignored (D40)
  src/
    index.ts, node.ts, internal.ts  barrels: only `export * from './api/<component>.ts'` lines
    api/                            one barrel per component (D43)
    foundation/                     no project knowledge, with one recorded exception (below)
      isa.ts                        romlift's reading of the instruction set (§3.2, D121 i)
      rom/                          span.ts, rom.ts, header.ts, memory-map.ts, bios.ts, codes.ts
      corpus/                       the `as` round-trip corpus: cases, layout, comparison and its threshold, counts
                                    only (D54 c, D55)
      asm/                          dialect.ts (preamble, macros.inc, C-stub texts), statements.ts (parser of the
                                    directive subset romlift emits), layout.ts (lays statements out to bytes),
                                    relocation.ts (abs32Word, R_ARM_ABS32's (S + A) | T: the one rule the
                                    layout, core's linkedWordOf and the bench's classifier read, D104 e)
      formats/                      types.ts, elf.ts, gnu-map.ts, canonical-json.ts
      diagnostics/                  diagnostic.ts (the mechanism; no codes)
      util/                         small shared helpers: hex, bytes, arrays, sorted, intervals, prng, line diff,
                                    project-path.ts (isProjectPath: what every emitted, journalled and written path
                                    must be) and project-files.ts (the exception)
    core/                           pure; only allowlisted globals (D5)
      diagnostic-codes.ts           the union of every module's codes.ts
      provenance/                   rule-id.ts, provenance.ts, trail.ts, vocabulary.ts (§3.1)
      profile/                      types.ts, registry.ts, agbcc.ts (§4.3)
      analysis/                     types.ts, address-map.ts, pointers.ts, limits.ts, reading.ts, insn-lookup.ts,
                                    codec.ts, explain.ts, codes.ts
        driver/                     run.ts and the stages it calls (§4.2)
        walk/                       cursor.ts, record.ts, predicates.ts, insn-index.ts, thumb.ts, arm.ts
        rules/                      define-rule.ts, index.ts (concatenates the family registries)
          seed/ walk/ bl/ valid/ accept/ gap/ claim/ region/     index.ts + one file per rule (§4.1)
      proposals/                    types.ts (§3.4)
      layout/                       borders.ts (its one entry for core/model; it re-exports the rest), infer-modules.ts,
                                    module-proposals.ts (the runs_at borders and library modules a project lacks,
                                    D95 b), align.ts, asm-only.ts, entries.ts, refs.ts, tiling.ts, types.ts
      signatures/                   schema.ts, spec.ts, zod-helpers.ts, issues.ts (their refusal text), sealing.ts
                                    (isSealedDataset, D32), extract.ts, match.ts, resolve.ts, policy.ts, propose.ts,
                                    library-ids.ts (the save-memory libraries' ID strings, D126), codes.ts
        rules/                      index.ts, state.ts + one file per sig.* placement rule
      config/                       schema.ts, keys.ts, parse.ts, serialize.ts, patch.ts, rename-patch.ts (rename's
                                    TOML patch), compilers.ts, decomp-yaml.ts, rom-sha1.ts, codes.ts
      model/                        types.ts, model.ts (buildModel) and what it calls: modules.ts, chunks.ts, items.ts,
                                    item-table.ts, extents.ts (inferred data sizes, D110), labels.ts, names.ts,
                                    symbols.ts; what readers share: resolver.ts, paths.ts, segments.ts, c-unit.ts,
                                    c-data-assert.ts, printing-cache.ts; codec.ts, codes.ts
      reconcile/                    c-tokens.ts, c-scan.ts (the file-scope scanner and include resolution),
                                    include-asm.ts (the INCLUDE_ASM planner), rename-tokens.ts (identifiers in C),
                                    rename-asm.ts (symbols in hand-written assembly, D109), text-edit.ts, codes.ts
      emit/                         tree.ts, emit-tree.ts, unit-text.ts (what the chunk-file and unit-file writers share)
        print/                      insn.ts, pool.ts, table.ts, data.ts, raw.ts, chunk.ts
        writers/                    one file per WriterId but `scaffold` (§6.3)
      verify/                       one file per self-check (§6.4), report.ts, codes.ts
      write-plan/                   types.ts, plan-writes.ts, manifest.ts, journal.ts, project-plan.ts, codes.ts
      scaffold/                     render.ts, vars.ts
      workflow/                     types.ts; one file per command (init.ts, generate.ts, update.ts, rename.ts,
                                    explain.ts); discover.ts, config-from-discover.ts, init-config.ts (initConfigOf, the
                                    one path to init's config), c-stubs.ts (a project's C files reconciled with the
                                    model), proposals.ts (the proposal screen, §7.4), signature-layer.ts (§7.3),
                                    build-flags.ts (§6.5, D126), verify.ts (the plan and report of the tree checks the
                                    gates run, D108), codes.ts
    shell/                          the only code that touches files, processes, hashing or the environment
      fs.ts                         listDir (sorted by code unit), reads, the atomic write, and isAbsentError, the
                                    shell's one reading of absence (ENOENT, ENOTDIR and ELOOP read as absent, any
                                    other failure E_IO_READ)
      hash.ts, rom.ts, temp-dir.ts, codes.ts
      launcher.ts                   the bin's launcher: refuses a Node below the engines floor, then runs cli/main in a
                                    child Node under the heap cap (§9.4, D128 a)
      project/                      locating and reading a project, applying writes, the lock and the journal,
                                    templates, case-only renames (spelling.ts), rename's reads and writes, the
                                    toolchain runner of the gates' tree checks (verify-run.ts)
      config/                       load.ts, save.ts
      toolchain/                    binutils.ts, link-check.ts, npm.ts, corpus.ts, corpus-inputs.ts
      signatures/                   build-from-references.ts, locate.ts
    cli/
      bin.ts                        the package's bin: calls shell/launcher.ts and nothing else
      main.ts, args.ts, registry.ts, exit-codes.ts, codes.ts (E_USAGE, E_INTERNAL)
      commands/                     index.ts (the five commands, D108), one file per command, command-common.ts (what
                                    they share; no command imports another's)
      reporters/                    text.ts, ndjson.ts
  bench/                            dev only (bench/index.md); imports only romlift, romlift/node, romlift/internal,
                                    @match-kit/isa
    src/                            cli.ts, one file per command and per scored family
    tools/                          the scripts behind npm run export-poc, agbcc, fixtures, signatures, toolchain and
                                    pack; seal-dataset.ts, ci-digests.ts, objdiff.version (the pinned objdiff-cli)
    dataset/real/<rom>.json         tuning and held-out datasets (§8.2)
    dataset/synthetic/<name>/       fixture sources, build.mk, expect.json, build/ (committed)
    dataset/toolchain/              sources romlift builds into signature references (D123)
    baseline/                       the PoC's rows and digests (§4.5), accepted-diffs.json, and the floors and ceilings:
                                    speed.json, readability.json, objdiff-ceiling.json (D102)
    overrides/                      klonoa.json: the hand-written [[overrides]] of a tuning ROM's RAM code, which
                                    g6.ram-code-mapped appends after init (D91 c)
    web/                            the results page `bench web` serves
    results.json                    the committed artifact; refreshed only by a phase lead (D43)
  test/                             test/index.md
    architecture.test.ts            tsc, and ESLint over the repository: no problem (D117)
    gates-index.test.ts, repository.test.ts     this document's gate tables; the repository's invariants
    unit/                           mirrors src/, lint/, bench/ and test/gates/
    golden/                         printer, writers, config serializer and patcher, reconciler, explain
    corpus/                         generate.ts (the as round-trip corpus driver over runCorpus; output never
                                    committed)
    mutation/                       fault injection into every checker (§10); inventory.test.ts, the files each phase
                                    must keep (D127)
    gates/                          g1.*.test.ts … g6.*.test.ts, gate.ts, phase.json, and the pure helpers the
                                    gates call and test/unit/gates tests
    local/                          tests that need local ROMs, the PoC or objdiff-cli; `unavailable` when absent
    fixtures/                       tiny self-authored files for parser tests
    helpers/                        byte builders, model and signature builders, the fixture loader, the dummy profile,
                                    synthetic large ROMs, e2e.ts
```

The recorded exception of `foundation/` is `util/project-files.ts` (D76 h, D83 c): the file names, default names and
C-stub paths that several layers spell, each defined there only ([src/foundation/index.md](../src/foundation/index.md)
lists them).

**Dependency rules.** ESLint checks every import and re-export of `src/`, `bench/src/`, `bench/tools/`, `test/gates/`,
`test/local/` and `test/corpus/` with eslint-plugin-boundaries (D5, D117): `lint/edges.ts` is the table below as
elements (folders) and policies, and a dependency no policy allows fails. A type-only import, a type-only re-export and
`import('…')` in a type are edges like any other, which only the rows that allow types accept; every type-only import
and export says so at the top (`no-import-type-side-effects`, `consistent-type-exports`), where boundaries reads the
kind. A dynamic import names its module with a string literal (`romlift/dynamic-import`), so it is an edge too. An
import of a file that does not exist is the typechecker's (`TS2307`). `npm run lint` runs ESLint,
`test/architecture.test.ts` runs it and the typechecker in `npm test`, and an editor with the ESLint extension shows a
violation as it is typed. An element may import its own files, and every row that lists `foundation` may also import
`@match-kit/isa`, which has no dependency and no `node:*` import (D121). ESLint fails on any other edge not allowed
here:

| From | May import |
| --- | --- |
| `foundation/*` | other `foundation/*` modules and `@match-kit/isa` (the instruction set, which has no dependency and no `node:*` import, D121); no other npm package, no `node:*` |
| `core/provenance` | `foundation` |
| `core/profile` | `foundation`, `core/provenance` |
| `core/analysis` (all but rule files) | `foundation`, `core/provenance`, `core/profile` |
| `core/analysis/rules/<family>/<rule>.ts` | `foundation`, `core/provenance`, `core/profile/types.ts`, `core/analysis/{types,walk,pointers,address-map,limits}`, `rules/define-rule.ts`; **never another rule file, `core/profile/agbcc.ts` or `core/profile/registry.ts`**; only a family's `index.ts` imports its rule files, only `rules/index.ts` imports family indexes, only `driver/` imports `rules/index.ts` |
| `core/proposals` | `foundation`, `core/provenance` |
| `core/layout` | `foundation`, `core/profile/types.ts`, `core/analysis/types.ts`, `core/proposals` |
| `core/signatures` | `foundation`, `core/provenance`, `core/analysis/types.ts`, `core/proposals`, `zod` (the signature file and spec schemas, D95 d) |
| `core/config` | `foundation`, `core/proposals`, `smol-toml`, `zod`, `@match-kit/decomp-yaml` (its pure validators) |
| `core/model` | `foundation`, `core/provenance`, `core/profile/types.ts`, `core/analysis/types.ts`, `core/config` (types and `compilers.ts`), `core/layout/borders.ts` |
| `core/reconcile`, `core/scaffold` | `foundation` |
| `core/emit` | `foundation`, `core/model`, `core/reconcile` (stub planning for the `c-stub` writer) |
| `core/verify` | `foundation`, `core/model`, `core/emit/tree.ts`, `core/reconcile` and `core/config/compilers.ts` (a C unit's stub, read with the one C tokenizer, and its compiler; D74 g) |
| `core/write-plan` | `foundation`, `core/emit/tree.ts` |
| `core/diagnostic-codes.ts` | the `codes.ts` file of every module, `foundation/rom/codes.ts` and `foundation/diagnostics` |
| `core/workflow` | every core module above; **nothing in core imports `core/workflow`** but `core/diagnostic-codes.ts`, which takes its `codes.ts` (codes only) like every other module's |
| `shell/*` | `core`, `foundation`, `node:*`, runtime npm dependencies |
| `cli/*` | `shell`, `core/workflow`, `core/diagnostic-codes.ts`, `foundation/diagnostics`, and of `src/api/*` the values of `analysis`, `config`, `config-types`, `files`, `formats`, `model`, `rom`, `toolchain` and `workflow-one-shot` (reading, formatting, codecs) with types from any, and `@match-kit/isa` |
| `src/api/*`, `src/{index,node,internal}.ts` | the modules they re-export |
| `bench/src/*`, `test/gates/*`, `test/local/*` | `romlift`, `romlift/node`, `romlift/internal` (package self-reference), `@match-kit/isa`, `node:*` |
| `bench/tools/*` | the same, plus `bench/src/*` |
| `test/corpus/*` | the same as `bench/src/*`, plus `bench/src/args.ts` (D55) |

**Globals allowlist** (D5). Under `src/foundation` and `src/core` an identifier that resolves to a
global must be one of: `Math` (but not `Math.random`), `Number`, `String`, `Boolean`, `BigInt`,
`Symbol`, `Array`, the typed arrays, `ArrayBuffer`, `DataView`, `Map`, `Set`, `WeakMap`, `Object`,
`JSON`, `Error` and its subclasses, `TextEncoder`, `TextDecoder`, `Infinity`, `NaN`, `undefined`.
Everything else (`process`, `Date`, `performance`, `crypto`, `Intl`, `globalThis`, `setTimeout`,
`import.meta`, …) fails, as do the members `localeCompare` and `toLocaleString` and an argument-less
`.sort()` (`@typescript-eslint/require-array-sort-compare`; the rest is `romlift/globals` and ESLint's
`no-restricted-properties` and `no-restricted-syntax`). `romlift/map-iteration` is §4.4's. In the shell, only
`shell/fs.ts` may call `readdir`, and `listDir` returns names sorted by code unit. No file can switch one of these rules
off: `noInlineConfig` ignores every `eslint-disable` comment, and the warning it gives for one fails `npm run lint`
(`--max-warnings 0`).

**Barrels.** `src/index.ts`, `node.ts` and `internal.ts` contain only `export * from
'./api/<component>.ts'` lines, one per component, so parallel work never edits a shared barrel (D43).

Runtime dependencies (D38, D121): `smol-toml`, `zod`, `@match-kit/decomp-yaml`, `@match-kit/isa`; no optional peer
dependency. `g1.runtime-deps` asserts that `dependencies` is exactly these four, and that no package of
`npm ls --all --omit=dev` has an install script, a `.node` file or a `binding.gyp`.

### 2.1 Commands end to end

Each command is a `CommandSpec` (`cli/registry.ts`): its name, summary, usage, positionals, options and `run`. The
registry lists the commands that are implemented; phase gating lives in `test/gates`, never in the shipped CLI (D29).
Their options, exit codes and output are in [cli.md](cli.md); this section is what each one guarantees.

The exit codes are five (`cli/exit-codes.ts`): `ok` 0, `errors` 1, `usage` 2, `verifyFailed` 3, `internal` 70.
`errors` covers error-level diagnostics, including a refused write (`E_PATH_NOT_OWNED`) and a locked
project (`E_PROJECT_LOCKED`); `verifyFailed` covers a failed self-check or SHA-1; `internal` is an
invariant violation (a bug). No command reads stdin or prompts; `g4.cli-contract` runs every command
with stdin closed and parses `--json` output line by line.

| Command | Reads | Writes | Must end with |
| --- | --- | --- | --- |
| `explain` | a ROM (`--rom`, with the signature files), or a project via `decomp.yaml` | stdout only | owner, claim, provenance, rejections, `bl` verdicts, rule meta, item and chunk, name and its source, the signature placement (§9.2) |
| `init` | ROM, templates, signature files | TOML, `decomp.yaml`, scaffold, `src/*.c`, generated tree | the directory defaults to the working directory; accepted when empty, when it holds only the given ROM plus `.git` and dot-files, or when it is a romlift project; refused otherwise (`E_DIR_NOT_EMPTY`) |
| `generate` | `decomp.yaml` → TOML, ROM, `src/*.c` and the headers they include | generated tree; `INCLUDE_ASM` edits (D75 b) | self-checks pass before any write; never writes the TOML; `--dry-run --json` prints the write plan |
| `update` | project, signature files | prints a TOML patch; `--write` applies it | the patch keeps comments and re-parses |
| `rename` | TOML, ROM, `src/`, `include/`, the modules' hand-written `source` files | a one-line TOML patch; identifier tokens | refuses when the new name is a name of the TOML or of the project's model (a `runs_at` module's `__load_<module>` included, D96 c), the old one is unknown, or a file it cannot edit names the old one; warns of each file it leaves out (D95 c) |

These five are the CLI's only commands, the ones a project's user runs (D108). What a maintainer runs lives in the
repository, not the package's bin: `npm run corpus` (the `as` round-trip corpus through the system `as`), `npm run
signatures -- build <spec>` (a signature file from its reference checkouts) and the bench; the gates run the tree
checks (the self-checks, `as` per module, the link against the SHA-1) through `romlift/node`.

Each command is one function in `core/workflow/` that takes in-memory inputs and returns a plan (an emission stream
with its checks, a TOML patch, an edit list or a report). The shell reads the inputs, calls the workflow, then calls the
pure `planWrites` and applies its operations. So every workflow and every write policy is testable
without a file system (D36, D17).

## 3. Core model

All exported types are deeply `readonly` and built by functions, never mutated after return. Every
public type is plain data: no methods, no closures, nothing a JSON codec would have to drop (D19). The type
declarations carry their own field comments; this section says where each lives and what the design rests on.

`foundation/rom` holds `Addr` (a GBA bus address; the ROM starts at 0x08000000), `Mode` (`thumb` or `arm`), `Span`
(half-open) and `Rom`: base, bytes, end, sha1 and the parsed cartridge header. A `Rom` is the one public value never
serialised, since it holds the bytes; `romFromBytes(bytes, sha1)` takes the digest from the shell, which computes it.

`foundation/diagnostics/diagnostic.ts` is the diagnostics mechanism only (D45): a `Diagnostic` has a code, a severity
(`error`, `warning`, `info`), a message, and optionally an address, a span, a path, the addresses the decision read
(`cites`) and the rule that raised it. Each module that raises diagnostics owns a `codes.ts`
(`export const ConfigCodes = defineCodes({...})`), and `core/diagnostic-codes.ts` unions them into `ALL_CODES` and the
type `DiagnosticCode`. A code lands in the same commit as its first raiser, so the unit test that fails on an unused
or undocumented code never sees a code whose module has not landed (§9.1).

### 3.1 Provenance (rule records)

External evidence (library signatures, its only source: D91, D92) comes in as proposals (§7.4). What a
rule decided, and why, is *provenance* (D6). The rule metadata lives in each rule file (§4.1); `core/provenance` holds
only the types and the two vocabularies the rules emit:

- `rule-id.ts`: a `RuleId` is `<family>.<name>`, of the families `seed`, `walk`, `bl`, `valid`, `accept`, `gap`,
  `claim`, `region` and `sig`. `RuleMeta` is what every rule states of itself: a one-line summary (`explain` prints
  it), the compiler or hand-written behaviour it rests on, what it prevents or recovers, the facts it reads and adds,
  and, for seed and gap rules, the origin of what they propose.
- `vocabulary.ts`: `MISS_REASONS` and `ORIGINS`, the ids rules emit (the bench's third list is bench-only, §8.3).
- `provenance.ts`: a `Provenance` (rule, round, at most four addresses the decision read, an optional note) and a
  `Rejection`, the last one per address and mode, with a count and whether it is intrinsic (§4.2).
- `trail.ts`: the decision trail `explain` streams (§9.2).

An `Origin` is never chosen by hand: it is the `origin` of the seed or gap rule that proposed the
function (`seed.call` → `call`, `gap.arm-scan` → `arm-gap-scan`, `seed.listed` → `listed`). A unit
test fails when a seed or gap rule has no `origin`, and `g2.vocabulary-emitted` fails when a miss
reason or an origin is emitted by no rule.

### 3.2 Instructions

The instruction types are `@match-kit/isa/armv4t`'s (D121): a table row (`InsnSpec`: mask and match, fields, GNU syntax,
flow, `as` priority, stack effect, and the encodings `as` will not reproduce), a decoded `Insn` that names its row by id
and carries its word, fields and `Flow`, and `SymbolResolver`, which gives the printer labels and maps a label back for
`parse()`. An `Insn` is plain data, and the printer never invents a name.

`src/foundation/isa.ts` is what romlift reads into it (D121 i): a lone half of a `bl` has the flow `invalid` and prints
raw; a call clobbers r0–r3 and r12 besides `lr` (`swi`: r0–r3), as the procedure call standard allows; and a Thumb
write to `pc` through `add` or `mov` has no register effect, only its flow.

`decode(mode, word, addr)` computes `Flow` targets from `addr`; the analysis passes the **run**
address, which equals the load address everywhere except in a `runs_at` range (§3.3, §6.7).

### 3.3 Addresses and the analysis result

**Load and run addresses** (D46). A byte has a load address (where it sits in the ROM) and a run
address (where the CPU executes it). They differ only inside an `[[overrides]]` range with `runs_at`.
`core/analysis/address-map.ts` maps between them (`toRun`, `toLoad`) and is the identity when no override sets it.

The walk cursor reads bytes at load addresses and computes branch, pool and `adr` targets in run
space, then maps a target back with `toLoad`; a target with no load address is a RAM reference, never
a function candidate. Every address stored below is a load address unless named `runAt`.

The `Reading` (the walk of one entry under the current claims) is internal to `core/analysis`, and immutable: an
absorption (`gap.adr-block-absorb`) produces a new fact with a combined reading. What leaves the analysis is
`AnalysisResult` (`core/analysis/types.ts`, schema `romlift/analysis@1`; `codec.ts` is its canonical JSON), whose parts
are:

- **`FunctionFact`**, span-level and serialisable (D19): entry, mode, extent (code plus adjacent pools and tables),
  code end, the code, dead, hole and absorbed spans, pools, far pools (claimed, outside the extent), jump tables, call
  sites, `bl` verdicts with the rule that gave each, exits, branch targets, `adr` targets and veneers, its origin, the
  rule that accepted it and later proposals of the same entry. Instructions are re-decoded by the model from the
  `code` spans.
- **The claims**: runs of `free`, `code`, `pool`, `table`, `dead`, `padding` or `data` bytes with their owner.
- The startup region, the code end, the rejections, the diagnostics, the profile, the ROM's sha1 and the public
  options (tuning is never recorded).
- In confirm mode also `unlisted` (what discover would add) and `listedInvalid` (a listed entry the validity rules
  refuse).

`functions` is sorted by entry and `rejections` by address and mode; neither ever comes from `Map` iteration.

The public options are the mode (`discover` or `confirm`), the seeds, the overrides, and the trail with its filter span.
A confirm run's seeds are the TOML's `[functions]` (`seed.listed`) and `[entry_points]` (marked as labels), and its
overrides' entries (`seed.override`); a discover run has no listed seed, since no evidence source seeds the analysis
(D91). `analyzeTuned` and `AnalysisTuning` (the cache mode, disabled rules, a full canonical sweep) are exported from
`romlift/internal` only (D37), for `bench run --disable`, `bench ablate` and `test/local`.

### 3.4 Config, proposals, model and emission stream

**Config** (`core/config/schema.ts`; the file is §6.5). `RomliftConfig` is `romlift.toml` parsed: the ROM, the build
name and default compiler, the signature settings, the modules, and maps by address of functions, entry points and
symbols, then the overrides. An entry point is a typed global label inside the function that contains it, not a chunk
start; `listedEntries` gives functions and entry points as one list.

**Build compilers** (`core/config/compilers.ts`, D47) are an open registry; `agbcc` and `old_agbcc` ship. Each has its
cc1 path, default flags and rule file (`templates/compilers/<id>.mk`). A module's flags are the compiler's, then its
`cflags`: cc1 takes the last `-O`, on both compilers alike (measured, D126), so `cflags = ["-O1"]` replaces the default
`-O2` without removing it.

**Proposals** (`core/proposals/types.ts`, D9) are the one shape every proposer returns: a function (or entry point), a
symbol, a module, an override, or a module's build flags (D126), each with its source: a signature, the analysis,
module inference (`layout`) or build-flag inference (`build`). `sourceKey` spells what the TOML persists as `from`
(`sig:m4a@2001`); only a signature has one.

**Model** (`core/model/types.ts`, schema `romlift/model@1`). `buildModel(rom, analysis, config)` reads the config
directly, with name resolution in `core/model/names.ts`, and writers read everything they need from the `Model` (D9,
D19). It holds:

- **modules** in ROM order, each a run of **chunks** (`header`, `startup`, `function`, `orphan` or `data`), each a run of
  **items**: an instruction, a raw instruction with its reason, a pool word, a table entry, padding, or data. The item
  table is a struct of arrays that tiles the ROM in address order; `itemAt(model.items, i, rom, runOffset?)` decodes
  one on demand, `runOffset` being `chunk.runAt - chunk.span.start` in a `runs_at` range.
- **labels**, sorted by address, then name. A label is `global` when another module references it, else visible in its
  module only; its address is the run address. `resolverFor(model, module)` gives what a module sees, and
  `wordValueOf(label)` its value as a word (`addr | 1` for a Thumb function).
- **functions** with their name and extent and where each came from, **symbols** (a data symbol the config gives no size
  may have an inferred one, D110; one whose name is a default is marked, D111), the unlisted findings and the
  diagnostics.
- A chunk's `entry` is where its label and start macro go when that is not its first byte: a function chunk whose span
  opens with a folded pad (§6.2, D75 d).

`core/model/codec.ts` is the model's public form, for tools such as asmlift and Mizuchi: `encodeModel` gives NDJSON lines
(`romlift/model-json@1`), a header line with everything but the chunks, then one line per chunk.

**Emission** (`core/emit/tree.ts`, D17). The tree is a stream of `FileEntry`, each with its path and ownership:

- `generated`: text romlift owns, with the id of its writer;
- `scaffold`: written when absent, then the user's;
- `reconciled`: a C file of the user's, as `TextEdit`s over the sha1 it was read with.

`emitTree(rom, model, cx)` gives per generated module, in ROM order, its module writers' entries sorted by path, then
the global writers' entries sorted by path; it is re-callable and deterministic. Its `EmitContext` holds what the C
sources define (`DecompState`), the TOML's SHA-1 for `modules.mk`, and the printer (`readable` by default, `raw` for the
bisection baseline of §5). `printChunk` prints one chunk and its `PrintStats`, the readability family's inputs.

**Write plan** (`core/write-plan/types.ts`, D17). `planWrites` is the write policy, pure: from the entries, the
manifest, an interrupted run's journal, the state of every path it may touch on disk, the texts of the reconciled files,
the path prefixes it leaves alone (`generated = false` modules) and a hash function (injected, D44), it returns the
operations (`write`, `mode`, `edit`, `delete`, `keep`), the new manifest and the diagnostics (§6.4).

The word "overlay" is not used anywhere in romlift; code that runs from RAM is called `runs_at` (§6.7).

## 4. The analysis

### 4.1 Rules as named units

Every rule is one file `core/analysis/rules/<family>/<name>.ts` that exports one value
built by `defineRule`, which carries the rule's metadata next to its code (D7):

```ts
// core/analysis/rules/valid/dense.ts
export default defineRule({
  meta: { id: 'valid.dense', summary: 'holes inside the extent stay within max(minHoles, extent >> holeShift)',
          restsOn: 'a compiled function is one contiguous run', recovers: 'data decoded as code',
          reads: ['readings', 'rom'], adds: [] },
  kind: 'valid', reason: 'not-dense', intrinsic: true,
  check(r, v) { /* … */ },
});
```

Each family directory has an `index.ts` that exports its rules as an unordered record keyed by id;
`rules/index.ts` concatenates the eight family records into `RULES`. Order lives only in the profile's
pipeline (§4.3). A rule file never imports another rule file; shared logic lives in `walk/`,
`pointers.ts` or `types.ts`. Each rule has a unit test built from hand-assembled bytes
(`test/helpers/thumb.ts`), and `bench ablate <rule>` measures its contribution.

**Contracts** (`core/analysis/types.ts`). The rules are predicates and proposers over an `AnalysisView`: what a rule may
read; the driver owns all state. A proposer returns the entry, its mode and the addresses it read; the driver stamps the
id of the slot it called (D59), so no rule spells its own id, and accept rules judge a candidate by its origin, never by
another rule's id. The driver calls each contract at the exact place the PoC evaluated the same condition (D48):

| Contract | What it answers |
| --- | --- |
| `SeedRule` | round 0: the entries to start from, sorted |
| `HarvestRule` | per `grow` round, from one snapshot: candidate addresses |
| `QueueRule` | when a function is accepted (and for an absorbed block): the entries it leads to |
| `WalkPolicy` | at an instruction the walk reached: end the path, take a pool or a table, switch mode, continue, or no answer |
| `BlVerdictRule` | what a `bl` is: `call`, `far` or `noreturn`, or `defer`, or no answer |
| `ValidityRule` | the detail of a failure, with the rule's miss reason and whether it is intrinsic |
| `AcceptRule` | whether a valid candidate is anchored well enough to be a function, with a note and its cites |
| `AcceptVeto` | whether a candidate an accept rule took is refused after all; the veto's decision is a rejection under its id |
| `ClaimRule`, `RegionRule` | the claims a function, or a region outside every function, writes |
| `GapAbsorb`, `GapHead`, `GapProposer`, `GapPrefer`, `GapSkip` | one per decision of the gap scan: a block to absorb, the function at the gap's head, a candidate at the cursor, Thumb or ARM there, the next cursor |

The rules, with the call site of the PoC's `analysis.ts` each one is ported from:

| Family | Rule ids (contract) | Ported from, and notes |
| --- | --- | --- |
| seed | `seed.rom-entry`, `seed.startup-pointer`, `seed.listed`, `seed.override` (SeedRule); `seed.pool-pointer`, `seed.data-pointer` (HarvestRule); `seed.call`, `seed.veneer`, `seed.adr`, `seed.ram-copy` (QueueRule; `seed.ram-copy` has no PoC counterpart, D60 e) | `run()`; `pointerCandidates()` (one snapshot per `grow` round, data list filtered by the pool set and `neverValid`); the `accept()` worklist; `seed.ram-copy` maps the IWRAM pointers accepted code jumps through to the load image of a block accepted code copies to IWRAM (a BIOS CpuSet/CpuFastSet, or a callee whose loads and stores name the source and the destination), and `seed.adr` proposes only past the function's extent (D60 g) |
| walk | `walk.pc-load-is-pool`, `walk.table-by-register`, `walk.mov-lr-pc-bx-is-call`, `walk.noreturn-call-before-noncode`, `walk.swi-before-noncode`, `walk.mov-pc-without-table`, `walk.branch-into-function`, `walk.bx-pc-veneer`, `walk.trailing-zero-padding`; `walk.inline-arm-switch` (no PoC counterpart, D59) | `analyzeThumb`, `analyzeArm`; `walk.table-by-register` follows the register that reaches `mov pc`/`add pc` back through moves and adds to its pool load (D12); `walk.inline-arm-switch` answers a Thumb `bx rN` after `add rN, pc, #0` (the walk of the ARM code after it gives the extent, `Reading.armTails`) |
| bl | `bl.self-or-accepted`, `bl.target-before-entry`, `bl.near-is-call`, `bl.target-inside-caller`, `bl.target-has-prologue`, `bl.target-beyond-callee` (no PoC counterpart, D59), `bl.target-pops-unpushed-frame`, `bl.noreturn-before-noncode` | `settle()`; `bl.target-beyond-callee` sits before the frame check: a far `bl` past the entry of another function the caller calls is a call |
| valid | `valid.in-rom-unclaimed`, `valid.decodes`, `valid.balanced-stack`, `valid.returns-or-prologue`, `valid.no-claimed-code`, `valid.pool-not-code`, `valid.not-pointer-table`, `valid.dense`, `valid.calls-code` | `whyInvalid()` in this order; `dense()`, `looksLikePointerTable()`, `couldBeCode()` |
| accept | `accept.tiles-after-accepted`, `accept.prologue-and-loaded`, `accept.prologue-and-end-anchored`, `accept.pointer-table-run`, `accept.prologue-and-calls-accepted` (no PoC counterpart, D60 h), `accept.tiny-anchored-at-start` (AcceptVeto) | `acceptable()`, `inPointerTable()`, `thumbCandidate()`; `accept.prologue-and-calls-accepted` takes a data-named candidate with a prologue, a return and calls only to accepted functions |
| gap | `gap.adr-block-absorb` (GapAbsorb), `gap.tiled-hole` (GapHead), `gap.tiled-hole-inner`, `gap.forward-chain`, `gap.arm-scan`, `gap.end-anchor`, `gap.backward-prologue-chain` (GapProposer), `gap.arm-over-prologueless-thumb` (GapPrefer), `gap.skip-padding-and-pointers` (GapSkip) | `fillGaps()`: `absorbRun`, `holeHead`, `tryTiledHole` and the head acceptance (both through the proposers after the pair, `gap.tiled-hole-inner`, D59), `thumbCandidate`, `armAhead`, the comparison at the same cursor, the end-anchor loop, the backward prologue chain, the padding and pointer-word step; `gap.end-anchor` also takes a veneer-array element and a `push {.., lr}` on 2 mod 4, and `gap.forward-chain` declines a word holding an accepted function's address (D60) |
| claim | `claim.adjacent-pools`, `claim.far-pools`, `claim.dead-code-in-extent` | `claim()`, `Func.end`; `claim.dead-code-in-extent` leaves an unreached copy of the reading's own `movs rX, #k; b T` entry stub free (D60 d) |
| region | `region.startup`, `region.padding`, `region.data-after-code` | `startup` getter, classification |
| sig (§7) | `sig.unique-fit`, `sig.link-order-run`, `sig.neighbour-spacing`, `sig.pinned-both-sides`, `sig.short-member-window` | `core/signatures/match.ts` runs them in the order of `policy.ts`'s stages, and `resolve.ts` settles the overlaps between versions; their own registry in `core/signatures/rules/` |

The registry test (`g2.rule-registry`) fails on a rule without complete metadata (`summary`, `restsOn`,
`recovers`, `reads`, `adds`, and `origin` for seed and gap rules), on a rule that is in no pipeline slot
or in more than one, on a pipeline id with no implementation, and on a rule without a unit test file.
The signature registry is merged with `RULES` only for `explain`.

### 4.2 Driver

`core/analysis/driver/` keeps the PoC's control flow (D48): `run.ts` (the passes),
`grow.ts` (its own until-stable loop and one snapshot of pointer candidates per round),
`fill-gaps.ts` (the scan of the unclaimed gaps: the gap head computed once per gap, absorb at
the gap start and at every forward-chain position, the Thumb/ARM choice at the same cursor, the
backward end-anchor loop that shrinks the end, the late head acceptance, and the patient pass skipping a
whole gap; positions are bus addresses, the hole head is accepted under the head rule wherever a
proposer after the pair takes it, and the count it returns is what `accept()` reports, absorbed blocks'
calls included, so a confirm run whose candidates are unlisted reaches its fixpoint; after a reading the scan
resumes on the halfword where it ends when `alignment.thumbFunction` allows a Thumb function there and that
halfword is not padding, else on the next `alignment.cFunction` boundary, D60 a), `accept.ts` (acceptance and claims),
`settle.ts` (the per-function `bl` fixpoint), `validity.ts` (the optimistic memo set before the check, intrinsic
failures kept in `neverValid`, which also filters harvests), `canonical.ts` (below), `epoch.ts` and `worklist.ts`;
`state.ts` (the state and `createDriver`), `facts.ts` (`FunctionFact`, the extent end, the owner), `trail.ts` (events,
rejections) and `view.ts` (the view). The rule slots are called in the order the profile's
pipeline gives, and every decision is a slot's: the driver repeats no rule's predicate and names no
rule id (D59). `grow` asks the validity slot about every harvest target that is not yet a function,
claimed ones included (`valid.in-rom-unclaimed` rejects those before any reading). What the gap scan does without a
slot is traversal and format, not a decision: it steps over bytes a claim rule already claimed, and it never stands in
the cartridge header (D59 l). Stage control is code; only the slot orders are data, so a reorder is a diff of the
profile.

**Epochs** (D13). An epoch begins at every `grow` round and every gap scan. Within an epoch a reading or a validity
verdict, once computed, is reused even after later acceptances in the same epoch. At an epoch boundary the
readings of non-accepted entries and the validity memo are dropped; intrinsic failures and accepted
readings stay. This is the semantics, not an optimisation: `cache: 'epoch'` is the only production
mode. `cache: 'epoch-reuse'` (internal tuning, `driver/reuse.ts`) may carry
a reading across a boundary when every fact it read is unchanged, and `test/local/epoch-reuse.test.ts` requires its
digests to equal `'epoch'`'s. One bound evicts by capacity, and only on pathological input:
the readings an epoch holds for entries not accepted are limited to `epochReadingBytes` (below), past
which they are dropped (their verdicts stay memoised) and re-walked when asked for.

**Two modes, one driver** (D8):

- `discover` (used by `init`, `update`, `explain --rom` and the bench) accepts what the rules accept.
- `confirm` (used by `generate`, `rename`, `update` and `explain` inside a project) seeds exactly the
  TOML's `[functions]` and `[entry_points]` (`listedSeedsOf`, the one path), and `isFunction(a)` is true for every
  listed entry from round 0. Harvest and gap rules still run, but their acceptances become `UnlistedFinding`s and
  `W_UNLISTED_FUNCTION` diagnostics, and claim nothing. A `bl` to an unlisted target is decided by the
  same `bl.*` rules but never creates a function. So a tool upgrade cannot add or drop a split; it can
  only report.

A listed entry's extent is its TOML `size` when given; otherwise its reading under the fixed function set, cut at the
next `[functions]` entry, an `[entry_points]` entry never cutting it (D116; `ModelFunction.source.extent` says which).
Only a listed entry with `from` (another source's proposal, §6.5) is validated (`Seed.validate`; D68 e, D76 a), over its
listed extent (`driver/listed-extent.ts`, D100): the entry by its Thumb reading, with the bytes its extent's ARM entry
points read counted as covered; each such ARM label that is not yet a function by the `valid.*` rules over its own
reading; and a reading whose last instruction falls through into the next listed function, starting exactly at the
extent's end, taking that fall-through as its exit. One that fails is honoured (`W_LISTED_INVALID`, recorded in
`listedInvalid`). An entry without `from` is taken without the `valid.*` rules and never warns.

**The canonical pass** (`core/analysis/driver/canonical.ts`, D114). A reading is taken once, under the function set
and the claims of that moment: a walk stops when it falls into an accepted function, and a branch to one, or into
code another function claimed, is a tail exit. Discover accepts functions one at a time, while confirm lists every entry
from round 0, so code several entries share would depend on the order. After the passes, in both
modes, the pass makes every reading the one the final function set gives:

- An *inner label* is an entry strictly inside another function's extent (in confirm mode the `[entry_points]`
  entries, which `init` writes from exactly that); every other entry is a *boundary*. In discover mode the labels
  grow to a fixpoint, an entry a re-read extent now covers becoming a label too.
- The canonical walk (`AnalysisView.isBoundary`, `boundaryBetween`): a boundary function's walk stops when it falls
  into a boundary entry and passes through inner labels; a forward branch is a tail exit when its target lies past
  another boundary entry, that is in another function's code as the source lays it out, whatever the claims say,
  and a backward one as before (ARM: always; Thumb: at a boundary entry or into claimed code), the claims being
  those of the lower entries' final readings (`walk.branch-into-function`). An inner label's own walk is bounded by
  every entry. Such a reading depends on the ROM, the entries, the labels and the lower entries' readings.
- A function is read again only when its reading may differ under that walk (it is an inner label; a boundary or a label
  lies inside its code; it has a backward branch; a followed branch would now leave; a tail exit would now be followed
  or would now name a function; a far `bl` targets an entry); `canonicalSweep: 'full'` (an internal tuning) re-reads
  every function and is the reference the selection is tested against on every fixture and tuning ROM. A reading of the
  same shape is kept with its verdicts' provenance. Claims are rebuilt from nothing in ascending entry order as the
  functions are read. The pass emits no trail event.

`g2.confirm-equals-discover` runs discover, builds the listed set from it (entries, modes, entry points for the entries
inside another found extent, no sizes), runs confirm, and requires the parity view (functions,
extents, far verdicts, claims) to be equal on every tuning ROM: any differing function or claim run fails
(`test/gates/confirm-differences.ts`). `g4.generate-idempotent` proves the same on the files.

**Limits** (`core/analysis/limits.ts`, whose comments hold the tuning ROMs' measured maxima; every ROM stays below every
limit). Reaching one keeps what was computed and, but for `zeroRun`, raises a warning; it never throws:

- `settleRounds` (600) keeps the last reading: `W_SETTLE_LIMIT`. `fixpointRounds` returns what was accepted:
  `W_FIXPOINT_LIMIT`.
- `candidateBudget` (262,144): grow judges at most that many distinct harvest targets in a whole run. Past it a fresh
  target is never judged (a target judged before still is): `W_CANDIDATE_BUDGET`, once.
- `epochReadingBytes` (256 MiB by estimate): the candidate readings one epoch holds, dropped past it together with
  their 'epoch-reuse' facts: `W_READING_BUDGET`, once.
- `zeroRun` (64): a path that runs over more consecutive all-zero instructions stops with a 'zero-run' error and no
  diagnostic. `walkInsns` (65,536): a walk that records that many instructions stops with a 'walk-limit' error:
  `W_WALK_LIMIT` (D42, D59).

The budgets bound the memory a flood of pointers takes, whatever the number of grow rounds, while its time still grows
with the rounds, because each round's harvest enumerates the flood. Seeds are checked before round 0: one whose entry is
not an address, whose mode is unknown or whose size does not fit the ROM is left out with `W_SEED_MALFORMED`.
`RomliftInvariantError` (exit 70) is reserved for broken internal invariants, such as a claim overlap or a tiling gap,
never for the shape of a ROM.

### 4.3 Profile

The profile is the seam for compiler knowledge (D12). Its type lives in `core/profile/types.ts`, below
the analysis, so the model and the layout can read alignment from it without importing analysis code. A
`CompilerProfile` holds:

- **the pipeline**: for each rule slot, the rule ids in the order they run: seeds in round 0, harvest per `grow` round,
  queue at each acceptance, the walk and `bl` slots (first answer wins), validity (the first failure is the rejection),
  acceptance (the first that holds), claims, the gap scan's slots by position, regions, and the passes (`patient`,
  `impatient`), each of which runs grow and the gap scan until stable;
- **the numbers** every rule reads: far-jump and table-jump bounds, density, pointer-word and tiny-function thresholds,
  the gap scan's windows, the RAM-copy look-back (D60 e) and the alignments;
- **the idioms**: what a prologue, padding, a table jump and a far jump look like;
- **how optimisation levels show in the code** (`buildLevels`, `setsFramePointer`, `levelIdiomAt`; D126), read by
  `core/workflow/build-flags.ts` to infer a C module's build flags and never by the analysis, so they move no function
  boundary.

`agbcc.ts` is the one shipped profile; `registry.ts` maps ids to profiles. Rules read the profile only through
`v.profile`; the lint (`lint/edges.ts`) forbids a rule file to import `agbcc.ts` or `registry.ts`.
`test/unit/fixtures/analysis.test.ts` builds a dummy profile (`test/helpers/dummy-profile.ts`, and one
derived from agbcc through the entry points) with different numbers and a reordered `validity` slot, and requires it to
run on every fixture; `tsc` over the repository (`test/architecture.test.ts`) typechecks it.

### 4.4 Determinism

- Output collections are sorted arrays with numeric comparators. A `Map` or `Set` only indexes: `romlift/map-iteration`,
  using the type checker, fails when `core/analysis`, `core/model`, `core/emit`, `core/layout` or `core/signatures`
  (`MAP_ITERATION` in `eslint.config.js`) iterates one (`for…of`, spread, `Array.from`, `forEach`, `keys`, `values`,
  `entries`) except through `sortedKeys` or `sortedEntries` from `foundation/util/sorted.ts`. Elsewhere (the config,
  the workflows, the shell) a `Map` or `Set` is iterated only after its input was sorted or filled in sorted order, a
  convention the lint does not check (D106 f).
- The worklist is always ascending and its key is total (D10): it pops the minimum of `(addr, modeRank, ruleRank, seq)`,
  where `modeRank` is 0 for Thumb and 1 for ARM, `ruleRank` is the proposing rule's index in its
  pipeline slot, and `seq` is the proposal counter.
- No clock, environment, locale, `os` or path value reaches core. Text is LF only, paths are POSIX, and
  numbers print through `foundation/util/hex.ts` (`hex`, `hexAddr`, `hexSize`); the lint refuses a
  `.toString(16)` anywhere else in `src/` but the corpus. Generated files never contain the project's absolute
  path.
- Names are scoped (§6.2) and the tree check `E_PATH_CASE_COLLISION` rejects two paths that differ only
  by case, so APFS and ext4 write the same tree.
- `g2.determinism` and `g3.tree-determinism` run the analysis or the emission twice in two processes,
  the second with a different working directory and project path, `TZ=Pacific/Kiritimati` and
  `LANG=tr_TR.UTF-8`, and compare the sha256 of the canonical outputs (D30).

### 4.5 Port strategy and milestones

The rules' semantics are ported from the proof of concept (D10, D11). The port ran in milestones, from parity with the
PoC to the ascending worklist, table jumps by register tracking and the canonical pass; [phase-2.md](phase-2.md) and
D10, D12, D13, D48, D59, D114 and D127 record them. What still matters is how the PoC serves as a baseline.

**Pinning the PoC.** The PoC is never copied into the repository, and its checkout is never modified. It has no commits,
so `bench/baseline/poc-source.json` records the sha256 of every file under its `src/`, `signatures/`, `bench/dataset/`
and its `package-lock.json`, plus one digest over the sorted list. `bench/tools/export-poc.ts` refuses to run when the
checkout differs (D50).

**What export-poc writes** (all to the gitignored `bench/.local/poc/<rom>/`, run with the PoC's own `tsx`):

- `scored.json`: the bench's `ScoredRun` (entries, modes, extents, origins, miss diagnoses, code end), the PoC's
  scaffold built with `make` and its SHA-1 verdict, and a second run's digest for determinism. `--pin` commits the
  scored row of a ROM revealed after the baseline (tmc) into `bench/baseline/poc-dump-rows.json`, which is what
  `bench run` compares tmc's row with (D127 e); nothing reads the dump itself;
- `parity.json`: the parity view, the canonical JSON of the fields both implementations produce: per function the entry,
  mode, extent, code end, code spans, pools, tables, far jumps, never-returning sites and origin; the claim runs; the
  startup region; the code end. Its sha256 per ROM is committed in `bench/baseline/poc-digests.json`;
- `queries.ndjson`: the log of the PoC's decisions the port was compared with, query by query. It is still written and
  read back through its validating reader (`bench/src/poc-log.ts`); nothing replays it.

The parity evidence itself is frozen in `results.json` (`romlift-bench/parity-evidence@1`):
`test/local/poc-parity.test.ts` and `poc-lockstep.test.ts` check its digests, rows, lockstep sets and commit (an
ancestor of HEAD) on every `npm run test:local` (D127).

**What a row change may be** (D10). Every rule change must pass `bench regression --base <the commit before it>` with no
exemption. `bench/baseline/accepted-diffs.json` may record only improvements against the PoC baseline: a row removed
from the misses or the false entries, or an extent that now agrees, each with the commit and a reason. A regression is
fixed in the rules, never accepted as a diff. A listed improvement that no longer differs from the PoC baseline fails as
stale. `g2.baseline-rows` holds the rest: the bench rows equal the baseline except the improvements listed in
`accepted-diffs.json`.

One ROM is a benchmark row instead (`BENCHMARK_ROWS` in `test/gates/baseline-rows-verdict.ts`): tmc, revealed after the
baseline was pinned, by the owner's answer (D61 d), "Keep tmc as 99.94%. It's a benchmark row that we can improve
later". Its reference is the pinned PoC's own run of it; a row that differs from that run and is not a listed
improvement passes only when the dataset lists it with a category (a `labels` or `untyped` row), and is printed; an
extent change, an unlisted or uncategorised row and a stale accepted diff still fail; and its tp 8,631 of 8,636 (recall
99.94%) is a floor. That scoping is bound (D61 f, `test/gates/dataset-binding.ts`): it holds tmc by name, ROM SHA-1 and
ELF SHA-256 as the owner's answer was given on (`TMC_AT_D61`, pinned to `bench/dataset/real/tmc.json` by
`test/unit/gates/dataset-binding.test.ts`), as `g2.held-out`'s waiver holds the sealed pair. A dataset of
that name with another ROM or ELF ends the scoping, which fails as stale, and tmc is judged as without it; so does a
record whose ROM is not a tuning dataset, and a benchmark row whose ROM's PoC reference is not the pinned PoC's own run
of it (`staleBenchmarkRows`).

## 5. The printer

**One table per instruction set** (`tables/thumb.ts` and `tables/arm.ts` of `@match-kit/isa/armv4t`, D121) drives
decoding, encoding, text and the analysis flow classes. A row:

```ts
thumb('ldr_literal', { mask: 0xf800, match: 0x4800, fields: [reg('rd', 8), pcRel('imm', 0, 8, 4)],
  syntax: 'ldr {rd}, {target}', flow: 'pool-load', /* … */ })
```

- `decode(mode, word, addr)` uses a 65,536-entry `Uint16Array` from Thumb halfword to row index, and for ARM buckets
  keyed on bits 27..20 and 7..4; each index is built on the first decode of its mode. `bl` pairs combine two halfwords.
- `encode(spec, fields)` packs fields back.
- `format(insn, resolver)` fills the template in GNU `as` unified syntax. Every address operand goes
  through `SymbolResolver.labelFor`, so the printer never invents names.
- `parse(text, mode, addr, resolver)` reads exactly the grammar `format` writes, back to a spec
  candidate list and fields.
- `assemble(parsed, addr)` picks the encoding GNU `as` picks for that text at that address, by
  `asPriority` and the row's constraints (ARM immediate rotation, `add` against `adds`, hi-register
  forms, `Align(PC, 4)` for PC-relative Thumb forms).
- `roundTrips(insn, resolver) = assemble(parse(format(insn)), insn.addr) === insn.word`.

**The assembler dialect** (`foundation/asm/dialect.ts`) is the one definition of the text every generated unit file
(`rom_header.s`, `crt0.s`, `<module>.s`, `data/<module>.s`) starts with (`.syntax unified`, the `include/macros.inc`
include, `.thumb`/`.arm`) and of `macros.inc` itself; a chunk file a unit includes starts with `.thumb` or `.arm` alone,
because `as` refuses `macros.inc` twice (D63). The corpus, the writers, the `macros.inc` template and the text-layout
check (§6.4) all take it from there, so the corpus tests the dialect the writers emit (D49).

**Printing rule** (D14): an instruction is printed as a mnemonic only when `roundTrips` holds in
process. Otherwise it is a `raw-insn` item printed `.inst.n 0xXXXX @ <decoding>` (Thumb; `.inst.w` for four bytes) or
`.inst 0xXXXXXXXX @ <decoding>` (ARM), and its reason is counted for the printer and readability
families. In-process round-tripping proves the text matches our model of `as`; the corpus proves our
model of `as` matches the real one.

**Round-trip corpus** (`test/corpus/generate.ts`, workflow `printer.yml`). Every corpus file opens with
the dialect preamble. For each case, labels are defined at the computed targets in the same file:

- all 65,536 Thumb halfwords, each PC-relative or branch form at both a 0-mod-4 and a 2-mod-4 address;
- `b`, `bcc`, Thumb `ldr rd, [pc, #imm]` and `add rd, pc, #imm` at the offset extremes (minimum,
  maximum, and maximum + 1, which must fall back to raw);
- `bl` pairs: every prefix with boundary suffixes, offsets at ±4 MiB, and a seeded sample of 65,536;
- ARM: every row with each field class swept exhaustively at its boundaries, all 16 conditions per row,
  PC-relative `ldr`, `b` and `bl` at their offset extremes, plus a seeded sample of 2^20 words
  (fixed-seed xorshift in `foundation/util/prng.ts`). `results.json` lists, per row, the field classes
  covered exhaustively and the ones covered only by sampling.

The corpus is assembled with `arm-none-eabi-as` and compared byte for byte. Assertions: every printed mnemonic assembles
to its original bytes, `assemble` agrees with `as` on every printed text, and every address-dependent form agrees at
both alignments and every extreme (`g1.corpus`). The corpus text is never committed; the summary (round-trip share, raw
count per `RawReason`, coverage classes) goes to the printer family of `bench/results.json`. CI runs it on Ubuntu's apt
binutils (D108). The same check on whole writer output (a Thumb function at 2-mod-4, ARM after `bx pc`, a pool after
`.align 2, 0`) runs as part of `g3.link`.

**Printing beyond one instruction** (`core/emit/print/`):

- **Literal pools.** `ldr r0, _08001A3C @ =gFoo` with `_08001A3C: .4byte gFoo`. A value prints as a name only when the
  linker would produce the same word: a Thumb function name stands for its address plus one, so an odd word equal to
  that prints as `.4byte Func`, and an even word equal to a Thumb function's address stays numeric (Emerald has 125 such
  words). A word inside a named, sized entry (a `[symbols]` entry with `size`, an unsized work-RAM entry with the least
  size its accesses prove, D110, a function whose extent is the TOML's `size`) prints `name + offset`, as the compiler
  relocates `&sym.field` and `&array[i]`, unless a named entry links to exactly the word, and only when `.4byte name +
  offset` links to it: R_ARM_ABS32 writes (S + A) | T, so an even word inside a Thumb function is never spelled from
  that function (D102). A work-RAM word that nothing names gets a default `gUnk_<ADDR>` symbol, which symbols.ld defines
  and `rename` accepts (D111), except in the BIOS's top 0x100 bytes of IWRAM, which C spells as constants (`INTR_CHECK`,
  D113). The rule is one function, `core/model/resolver.ts wordNameOf`, which the printer and the label scopes read: the
  entry's label is global when such a word lies in another module, a local label is never named by a word, and a word an
  entry holds makes no `gUnk_` label of its own. Far pools are printed where they sit, always in the module of the load
  that names them: `as` cannot assemble a PC-relative load of a symbol in another object, so no legal border separates
  the two (D63).
- **Jump tables.** One `table-entry` item per word, printed `.4byte _0800ABCD` (with `+ 1` when the
  stored value carries the Thumb bit) to a `local` label, or to another label at the target, the preferred one some
  addend of which links to the stored value under R_ARM_ABS32's (S + A) | T (`resolver.ts addendTo`, the rule the label
  scopes read too): a Thumb function names an odd entry (`.4byte Func`) and never an even one, whose target keeps its
  local label beside the function, as an `adr` target does (D105 a); a target with no such label
  prints the stored value.
- **Mode switches.** `bx pc` is followed by whatever bytes are there (`.align 2, 0` when they are zero,
  or the `mov r8, r8` printed as an instruction), then `.arm`. Every chunk opens with `.thumb` or
  `.arm`, so no file depends on state from an earlier include. ARM functions open with
  `arm_func_start`; a Thumb entry at a 2-mod-4 address uses `non_word_aligned_thumb_func_start`; a
  function whose label is module-scoped (§6.2: only a name another module defines too) uses the `_local` variant of
  its macro.
- **Branches and calls.** `b`, `bcc` and `bl` print to labels; a `bl` judged far prints as `bl` to a `local` label.
  **Every branch prints symbolically when its target is in the same module** (plan: "no branch or load is left as raw
  data"). `init` never draws a module border across a short branch, because `core/layout/borders.ts` makes that border
  illegal (§6.2). Only a border the user moves by hand can split one (D15); that branch then prints raw with the target
  in the comment (`'cross-module-short-branch'`, `W_CROSS_MODULE_SHORT_BRANCH`) and is counted in the readability
  family. A `b` or `bl` that would name a function label of the other state (a `[functions]` entry listed `arm` that
  Thumb code calls, or the reverse) prints raw too (`'interworking-branch'`, `W_INTERWORKING_BRANCH`, D67 b): GNU ld
  would put an interworking veneer into the image for it, which moves every later byte and which no text-layout check
  sees.
- **Padding** (D16). Zero bytes up to a word boundary print as `.align 2, 0`, as the plan requires, so
  pools stay aligned when a neighbouring C function changes size.
- **Data in code.** Dead or unreached bytes inside an extent are `data` items printed as
  `.2byte`/`.4byte`/`.byte` with a comment naming their note (`@ dead`, `@ mixer hole`, `@ unreached`),
  inside the owning function's file.
- **Raw printer.** `EmitContext.printer: 'raw'` emits all data (`printRawRange` in `core/emit/print/raw.ts`, the
  PoC's emission), a bisection baseline for the gates and the bench; no command exposes it. A raw build must always
  match, and `g3.raw-link` proves it on every tuning ROM.

## 6. Emission and project model

### 6.1 Ladder

A project climbs in rungs. Each adds writers; no rung changes what an earlier writer emits.

1. **Readable assembly**: writers `header`, `crt0`, `function`, `orphan`, `module`, `data`,
   `ldscript`, `symbols`.
2. **C stubs**: game modules become `kind = "c"`; writers `c-stub` (scaffold ownership) and
   `modules-mk`. The first build is all `INCLUDE_ASM`.
3. **objdiff targets and matchings**: writers `expected` and `objdiff`, the
   `matchings/`/`nonmatchings/` split from `DecompState`, the reconciler and `rename`.
4. **Code run from RAM**: `runs_at` ranges link at their run address (§6.7).

### 6.2 Tiling, chunks, modules, borders and names

`buildModel(rom, analysis, config)` in `core/model/`:

1. **Items** (`items.ts`): instructions re-decoded from `FunctionFact.code`, pools and tables from
   claims, padding from region rules, the rest `data` (with its note) or `raw-insn`. Invariant: every ROM
   byte is in exactly one item.
2. **Chunks** (`chunks.ts`): one chunk per listed function. In confirm mode every `[functions]` entry starts a chunk,
   and an `[entry_points]` entry becomes an inner label of the chunk that contains it (a second entry, or an entry a
   signature folded into its parent; D116); an entry point that only the cartridge entry's extent covers still starts a
   chunk, because the header chunk clips that extent (D64 a): the startup code. Bytes between functions in a code module
   become an `orphan` chunk named `unk_XXXXXXXX`, with its own file and stub line, never glued to a neighbour, with one
   exception: a pad, 1 to 3 zero bytes up to a word-aligned address with no listed entry or `[symbols]` entry inside
   (D68 e, D75 d). A pad before a word-aligned entry of a function of its module belongs to that function's chunk, whose
   start macro's `.align 2, 0` emits it: the chunk's span opens with the pad and `Chunk.entry` is the entry its label
   and macro go at. A pad at its module's end (a border or the data start follows) is the last item of the chunk before
   it, printed `.align 2, 0`, when that chunk stays assembly: any chunk of an `asm` module, an orphan of a `c` module.
   After a function of a `c` module it stays its own orphan, since gas ends a decompiled function's C object with a
   0x46C0 nop where the ROM has zeros (D78 b; 11 on the tuning ROMs). A 0x46C0 nop pad stays an orphan: no start macro
   emits it, and the function before it does not hold it once decompiled (on the tuning ROMs they lie in libgcc's
   `_call_via_rX` and in hand-written thunks).
3. **Modules** (`modules.ts`): taken from the config. Each module carries its build compiler and flags
   (`compiler` defaults to `build.compiler`). A `start` that is not a legal border (below) is
   `E_MODULE_BORDER`, naming the nearest legal borders. The header and startup chunks lie in `asm` modules: a `c`
   module that holds one is `E_MODULE_KIND_INVALID` (D128 d).
4. **Labels and names** (`labels.ts`, `names.ts`): a name comes from the TOML, else the default `sub_`, `unk_`, `_` or
   `gUnk_` plus eight upper-case hex digits; `NameSource` records which, and the TOML's `from` key when present. A
   `local` label is made only where an item can start: never at an odd code address, the second halfword of a `bl`, the
   inside of an ARM word or of a pool or table word (an ARM `adr r0, X + 1` before a `bx r0` into Thumb names one), so
   the instruction naming such an address fails the printing rule and prints raw (D63). A label referenced from another
   module has `scope: 'global'`, and so does a function whose name no other module defines (D111: a call inside its
   module then keeps its relocation, as a call to a function compiled from C does, so objdiff's targets agree with the C
   objects); every other label `scope: 'module'`. Names are unique within a module (`E_NAME_COLLISION`). A name may
   repeat in different modules only when no other module references it, as static functions do in real decomps (Emerald
   has 117 duplicated static `FUNC` names); such labels print with the `_local` macros. Two file names in one directory
   that differ only by case (Emerald's `VBlankCB` and `VblankCB`, `InitBgs` and `InitBGs`) are both written as
   `<Name>_<ADDR>.s` (every member of a case-folded group, never only the second); the self-check
   `E_PATH_CASE_COLLISION` guards the invariant (§6.4).

**Legal borders** (`core/layout/borders.ts`). A module border is legal when it is a word-aligned chunk start (`ld`
word-aligns every object), when no short Thumb branch (`b`, `bcc`) crosses it, when no PC-relative load or `adr` (Thumb
`ldr rd, [pc, #]` and `add rd, pc, #`, ARM `ldr rd, [pc, #]` and `adr`) crosses it, since `as` has no relocation for one
that names a symbol in another object (D63). A start inside an assembly-only range (below) is legal too: those ranges
shape module inference, not legality (D109). A start that is no legal border is refused with its reason
(`BorderRule.why`, in `E_MODULE_BORDER`'s message): not word-aligned, no chunk start, or the first short branch or
PC-relative load that crosses it. The data start is the code end rounded up to a word, moved past every word the code
loads PC-relative beyond it (D63). At or past the data start every word-aligned address is a legal module start too,
since no instruction lies there (D75 a): a `data` module the TOML starts above the confirm run's data start (after the
last listed function is deleted) keeps its start, and the bytes between are an orphan chunk of the module before. The
borders come from the ROM's bytes and no compiler profile (the model has none, D63). `isLegalStart` is the whole rule,
and every reader of a module start asks it: module inference, the model (`E_MODULE_BORDER`) and `update`, which checks
its patched config with a confirm run and refuses a patch that leaves a start illegal (`E_MODULE_BORDER`,
`E_OVERRIDE_INVALID`).

**Module inference** (`core/layout/infer-modules.ts`, D20) returns `Proposal`s of kind `module` and
follows the plan's rule:

- `rom_header` (0x08000000–0x080000C0), `crt0` (the startup region), and `data` from the derived end of
  code.
- One `asm` module per `LibraryRegion` it is given (the signature regions, §7.3), cut on legal borders.
- Every range that agbcc cannot have produced becomes an `asm`-only module: ARM code, an entry at a
  2-mod-4 address, a shared tail (a `walk.branch-into-function` exit into another function), a tiled
  hole, a Thumb `bx pc` mode switch (an interworking veneer's stub, which agbcc never emits; D106 g). Adjacent such
  ranges merge, across the orphan chunks between them.
- The remaining agbcc-shaped code is cut into `c` modules at legal borders, each closed at the first
  legal border past `--module-size` bytes (default `0x10000`). The default is measured: across the five
  tuning maps, 90% of C translation units have at most 0xFF70 bytes of `.text` (kleod p90 0xFF70, Emerald
  0x3D40, sa3 0x20AC, sa2 0x1840, FE7J 0x1228), so a default module never needs to be split to fit a real
  unit's typical size, and `start` stays easy to move.

`core/workflow/config-from-discover.ts` turns a discover result and the inferred modules into an in-memory
`RomliftConfig`: every found entry listed; entries inside another found extent in `[entry_points]`, the
startup code inside the cartridge entry's included, so the confirm run reads every extent as discover did
(D64 a). It lives in `core/workflow` because the edge table forbids `core/layout` to import `core/config` (D62 c). Two
paths use it:

- `core/workflow/init-config.ts` `initConfigOf` is the one path to init's config: the build name, the
  discover run, configFromDiscover (with the agbcc-shaped modules as `c` and `--module-size`), the signature proposals,
  the build flags, the serialised TOML and that text parsed back. So `init`, the gates' tree checks (`generateFromRom`),
  the bench's emission timings and its init build (`run --scaffold`) run on what the TOML on disk will say.
- `discoverModel` is the discover result under the config configFromDiscover builds from it, neither serialised nor
  confirmed: `explain --rom` (which explains the discover run it traced, D35) and the
  bench's printer trees, readability and objdiff models.

**Shared by writers and checks** (`core/model/resolver.ts`, `paths.ts`, D62 b). A label lies in the module
whose run range (a `runs_at` module first), else load span, contains its address; in a module it is visible
when it is global or lies there, and several labels at one address print in the order func, table, pool,
local, data, then name. `chunkPaths` names every function and orphan file, applying the case-fold rule above
to every member of a collision group; `buildUnits` lists one source and object per module in ROM order
(`asm/rom_header.s`, `asm/crt0.s`, `asm/<module>.s`, `data/<module>.s`).

### 6.3 Writers and the emission stream

Each writer is a `Writer` (§3.4): `emit(rom, model, cx, module)` yields one module's files of its kind (module scope,
called per generated module) or the global files (`ldscript.txt`, `symbols.ld`, `modules.mk`, `objdiff.json`, called
once with `null`), under an `EmitContext` (§3.4, D62 d). Everything else a writer needs (build name, module compiler and
flags, library, labels) is on the `Model`, so a writer has one source of names and modules. `DecompState` is derived by
the workflow from the C texts the shell passes in, with the reconciler's tokenizer, and it decides one thing:
`matchings` against `nonmatchings`. `emitTree` runs the writers module by module in ROM order, so no whole tree is ever
held in memory (§9.4).

| Writer | Path | Ownership |
| --- | --- | --- |
| `header` | `asm/rom_header.s` | generated |
| `crt0` | `asm/crt0.s` (the startup region, one file) | generated |
| `function` | `asm/nonmatchings/<module>/<Name>.s`; `asm/matchings/…` when `src/<module>.c` defines `Name` outside every conditional (`compiledDefinitions`, D80 b) | generated |
| `orphan` | `asm/nonmatchings/<module>/unk_XXXXXXXX.s` | generated |
| `module` | `asm/<module>.s` (for `asm` modules: the includes in ROM order) | generated |
| `data` | `data/<module>.s` (labels, `.incbin` slices, pointer tables as `.4byte Name`) | generated |
| `ldscript` | `ldscript.txt` | generated |
| `symbols` | `symbols.ld` (RAM and absolute symbols) | generated |
| `modules-mk` | `modules.mk` (below) | generated |
| `c-stub` | `src/<module>.c` (the reconciler's stub planner run on an empty file plus the template header) | scaffold when absent, reconciled after |
| `scaffold` | the files of `templates/MANIFEST.json` | scaffold |
| `expected` | `expected/<module>.s` (the module as its unit assembles it), §6.8 | generated |
| `objdiff` | `objdiff.json`, §6.8 | generated |

`romlift.toml` and `decomp.yaml` are not tree entries: `init` creates them through `shell/config`, and
only `update --write` and `rename` patch the TOML.

**The scaffold.** `templates/MANIFEST.json` lists every scaffold file with its project path (D74 d). A template or a
target spells a `ScaffoldVars` value as `@@<placeholder>@@`; `<name>.sha1`, `package.json`, `.gitmodules`,
`include/macros.inc` and `include/include_asm.h` are rendered by romlift (the last two from the dialect), not from a
template.

- **`package.json`** pins the exact romlift version. `init` then runs `npm install --package-lock-only
  --ignore-scripts` (`shell/toolchain/npm.ts`) to write `package-lock.json`; when the registry cannot be
  reached it raises `W_LOCKFILE_DEFERRED`, and `setup.sh` writes the lock on its first run that installs romlift with
  npm. `--no-lock` skips init's step. With `ROMLIFT_CLI` set, init runs no npm and setup.sh installs nothing, so no lock
  is written (D106 j).
- **`include/global.h`, `include/gba/types.h` and `include/gba/io_reg.h`** (written once, the user's) are the
  fixed-width types and the I/O registers decompiled C includes (D106 d).
- **`.gitignore`** ignores the ROM and every tool-owned root (R4, D79 b), so the generated tree is not in Git. When the
  directory has one already, `init` appends the patterns it lacks, the one scaffold file it adds to
  (`I_GITIGNORE_EXTENDED`, D128 e).
- **`tools/agbcc`** is a submodule at the commit pinned in `templates/agbcc.json`, the repository and commit of
  romlift's own `tools/agbcc` (D120). `init` writes `.gitmodules` (`ignore = dirty`, `shallow = true`); `setup.sh`
  registers and checks out the submodule when the project directory is the top of its Git repository, and otherwise
  clones it, changing nothing of a repository around it.
- **`setup.sh`** has five duties, in order: check the toolchain, copy and check the ROM, build agbcc, install romlift,
  generate the tree. Its header ([templates/setup.sh](../templates/setup.sh)) says what each does. The ROM comes before
  the slow agbcc build, so a missing or wrong ROM is the first thing a user hears of. `ROMLIFT_CLI`, when set, is the
  romlift command it runs instead of `npx romlift`, and the install duty is then skipped: the way to drive a romlift
  that is not the pinned npm version. The gates set it; `g4.packed-e2e` runs one fixture without it, its package.json
  pointed at the packed tarball, so the install and generate duties run as a user's (D75 o). `g4.worktree` requires that
  none of the tree is committed and that a worktree's `setup.sh` generated it.
- **The staleness stamp** (D82 a). Since the tree is not in Git, a pull or a checkout that changes `romlift.toml` leaves
  it stale. `modules.mk` records the SHA-1 of the `romlift.toml` bytes it was generated from (`ROMLIFT_TOML_SHA1`, the
  shell's hash passed in as `EmitContext.configSha1`; absent outside a project). `setup.sh` generates again when it
  differs, and the `Makefile` stops before any build (`make clean` excepted), naming `$(ROMLIFT_CLI) generate` when that
  is set, else `npx romlift generate`; it stops with a message too while `baserom.gba` is missing (D106 j). A C
  object's recorded SHA-1 leaves that line out.
- **Compiling.** The compiler fragments land at `mk/<id>.mk`. A C module `src/<m>.c` is preprocessed by the host C
  compiler (`-E -x c -nostdinc -undef -I include -I tools/agbcc/include`: the project's headers first, then agbcc's
  system headers, which `setup.sh` installs and the CI caches with `tools/agbcc/bin`, D125), compiled by
  `tools/agbcc/bin/<compiler>` with its flags and the module's `cflags` into `build/src/<m>.s` and assembled to
  `build/src/<m>.o`; asm and data units build to `build/<m>.o`. An explicit rule the user adds for one object takes
  precedence over the pattern rule, which is how a project keeps hand-written compile steps (D47).

**`modules.mk`** holds, besides the stamp:

- `OBJS` (every unit object in link order), `C_OBJS`, and per C object `build/src/<m>.o: CC1 := …` and
  `build/src/<m>.o: CFLAGS := …`;
- `EXPECTED_OBJS`, the objdiff target `build/expected/<m>.o` of each generated module (§6.8);
- per module with a hand-written `source` (D109) `SOURCE_build/<m>.o := <source>`
  and the rule that assembles `build/<m>.o` from it, with `asm/<m>.s: ;` for the generated source an older build's
  dependency list still names;
- with C units, a `$(warning)` for each `INCLUDE_ASM` line naming an `asm/nonmatchings/` file that is gone while its
  `asm/matchings/` twin exists, a stub put back by hand over a decompiled function, with the command that writes the
  file back (D111);
- with C units, the `debug` target (D124): each C unit compiled again with `-g` into `build/debug/src/<m>.o` and linked,
  with the build's other objects, into `build/debug/$(NAME).elf`, whose bytes the recipe compares with the ROM's.

A generated `src/<m>.c` is `#include "include_asm.h"` and one `INCLUDE_ASM("asm/nonmatchings/<m>", <Name>);` per chunk
file in ROM order (`foundation/asm/dialect.ts`); the macro wraps each include in `.pushsection .text` and
`.popsection`, so a stub after a `const` definition, where agbcc is still in `.rodata`, assembles into `.text` (D112).

### 6.4 Writing safely

A command that writes runs four steps; only the last touches files (D17, D49):

1. **Plan** (`core/workflow/*`): build the model and the emission stream.
2. **Self-check**, before any write (`core/verify`). Any failure writes nothing and exits 3:
   - tiling (`core/verify/tiling.ts`): every byte in exactly one item;
   - re-encode (`reencode.ts`): every mnemonic `roundTrips`;
   - module size (`module-size.ts`): each module's items add up to its span;
   - **text layout** (`text-layout.ts`): every `FileEntry` the stream produces is parsed back with
     `foundation/asm/statements.ts` (labels, `.2byte`/`.4byte` with symbol plus addend, `.align`, `.incbin`,
     `.inst`/`.inst.n`, the `macros.inc` macros, `.thumb`/`.arm`, `.global`), its symbols are resolved from
     `Model.labels` and the model's symbols, each module is laid out from its start by `foundation/asm/layout.ts`, and
     the bytes must equal the ROM range; every `.align` must emit exactly its padding item's length. A mismatch is
     `E_SELF_CHECK_TEXT` with the file, line and address. Each build unit must also start and end on a multiple of its
     section's alignment, which GNU as pads a section's end to and ld places it on (D65 a). This makes every run on
     every ROM a link-equivalent check without a toolchain; the link of `g3.link` and the SHA-1 remain the final proof;
   - paths (`paths.ts`), in the same pass: no duplicate and no case-folded collision (`E_PATH_CASE_COLLISION`).

   The check pass streams the emission once and keeps only paths and digests; the write pass re-runs
   the deterministic emission. Nothing is written unless the check pass completed.
3. **Plan the writes** (`core/write-plan/plan-writes.ts`, pure). The shell snapshots the sha1 of every
   path under the generated roots and every tree path, the manifest (`.romlift/manifest.json`,
   gitignored) and the text of each reconciled file, and calls `planWrites`, which owns every policy:
   - **generated**: `write` only when the content differs (so `make` stays incremental), `keep`
     otherwise; a path in the manifest and absent from the tree is `delete`d. A path absent from the
     manifest that exists on disk with different content is overwritten only under the generated roots
     (`asm/`, `data/`, `expected/`, `ldscript.txt`, `symbols.ld`, `modules.mk`, `objdiff.json`), which
     the project's `AGENTS.md` and `.gitignore` declare tool-owned; elsewhere it is `E_PATH_NOT_OWNED`. In a
     directory `--out` names where romlift has written nothing yet (no manifest, no journal) it is `E_PATH_NOT_OWNED`
     under a generated root too, so `--out` never replaces another checkout's tree (D128 e). A temporary file
     (`.<name>.<12 hex>.tmp`) a killed run left under a generated root is deleted. Without a
     manifest nothing is deleted and an unknown file under a generated root is `W_UNOWNED_FILE`. Files of
     a `generated = false` module are never written and never deleted (`WritePlanInputs.retained`, D62 d).
     A tree path that only the case separates from a path the manifest or the journal lists (a module or
     function renamed by case) is one file on a case-insensitive file system: it is always `write`n, and the
     old spelling's `delete` comes before every other op, so it cannot remove the new file (D65 b).
   - **scaffold**: `write` only when absent. An executable entry (setup.sh) is written with its mode on the temporary
     file before the rename, and one whose file lacks the executable bits gets a `mode` op, journalled like the others
     (D75 e).
   - **reconciled**: `edit` only if the file's sha1 still equals `baseSha1`, else `E_STALE_EDIT`. The rule is one
     function, `staleEdit` (`core/write-plan/plan-writes.ts`), which step 4 asks again (D81 b).
4. **Apply** (`shell/project/apply-writes.ts`), mechanically, deciding nothing itself:
   - take `.romlift/lock` with `O_EXCL` (it holds the pid and host); a second run fails with
     `E_PROJECT_LOCKED`; a lock whose pid is gone on the same host is taken over with `W_STALE_LOCK`;
   - write `.romlift/journal.json` (`core/write-plan/journal.ts` defines it: every op with its path,
     `baseSha1` and result sha1) before the first op;
   - hash an `edit`'s file again right before its write and pass its state to core's `staleEdit` (its sha1, or
     absent: a closed union, D82 d; read through the disk snapshot's own `digestOf`, so ENOENT and ENOTDIR are
     absent in both, D83 d): a save or a removal that landed since the plan stops the run with `E_STALE_EDIT`, the
     journal left (D80 b, D81 b);
   - apply each op through a temporary file and a rename; the journal, the manifest, edits, scaffold files and C stubs
     are flushed (`fsync`) before their rename, generated files are not, and a generated file whose path does not exist
     yet is created in place with `O_EXCL`: the next run's snapshot rewrites any generated file a crash left short (D64
     d, D68 c);
   - apply the write of `modules.mk` after every other op (the plan orders it last, D83 d): it holds the staleness stamp
     (§6.3), so a run that stops part-way leaves the old stamp and `make` still asks for `romlift generate`;
   - write the new manifest last, through a temporary file and a rename, then delete the journal.

   A run that finds a journal first finishes the interrupted one: generated paths listed in the journal
   count as owned; an `edit` whose file already has its result sha1 is done, one whose file still has its
   base sha1 is re-applied, any other is `E_STALE_EDIT`. A unit test injects a failure after the k-th op
   for every k and checks that the next run converges to the same tree and manifest.

`--dry-run --json` prints the ops instead of step 4; `--out <dir>` applies them to another directory,
which is how the bench compares trees without touching a project.

### 6.5 `romlift.toml` (schema 1) and `decomp.yaml`

What each key means, with an example, is in [romlift-toml.md](romlift-toml.md). How the config layer works:

- `core/config/keys.ts` rejects any address key that is not `0x` plus eight upper-case hex digits
  (`E_TOML_KEY_SPELLING`), any address listed twice (`E_DUPLICATE_ADDRESS`), and, once the schema has given each
  entry its mode, a `[functions]` or `[entry_points]` key that is no instruction address of its mode, such as a Thumb
  pointer value pasted as the entry, or an odd `size` (`E_FUNCTION_MISALIGNED`, naming the key and its line). The config
  raises it, so every command that loads `romlift.toml` refuses it before any analysis, through the predicate
  `insnAligned` of `foundation/rom/span.ts`, which the assembler layout reads too (D82 d); the analysis keeps its own
  bit tests (D83 e).
- `[[overrides]]` with `runs_at` place a RAM-run range (§6.7). The analysis applies the others
  (`core/analysis/driver/seeds.ts`, D104 a, d):
  - a `data` override's span, clipped to the ROM, is claimed as data before round 0, a claim no walk enters, and every
    extent ends at the first data override after its entry (`driver/facts.ts extentEndOf`), in discover and confirm
    runs alike; so a data override over a listed function's trailing pool words ends its extent there and makes them a
    chunk of their own (what `g4.toml-mutations`' add-override edit relies on, D104 a);
  - a `code` override seeds `seed.override` at its start in its mode. A discover run takes the seed like any other. A
    confirm run (every `generate`) takes only the listed functions, so the seed of an unlisted start is only reported
    (`W_UNLISTED_FUNCTION`) and changes nothing, and a listed start is the listed seed's already. The one effect left
    in a confirm run is the extent `placeEntries` gives a listed entry the analysis did not take inside the override,
    which it records on that entry. A `code` override without `runs_at` therefore changes no confirm model on its own
    (measured on every fixture, D104 a), and no gate exercises one.

  Every override without `runs_at` that nothing applied is `W_OVERRIDE_IGNORED`, a warning derived from what the
  analysis (`core/layout/entries.ts appliedOverrides`: a data override whose span holds a data claim, a code override
  whose start the run took from its seed) and `placeEntries` report they used, each applied override matched to one
  entry of its kind, span and mode (so a data override or a second code override on the span of an applied one is
  still ignored, D83 e), never from the override's kind; it is not raised for a range wholly outside the ROM, which is
  `W_OVERRIDE_OUTSIDE_ROM`'s (D81 c, D82 d). For a code override it names the one reason that applies: its start is
  listed (the override is redundant and can be removed), a confirm run only reported its start unlisted (list it,
  `romlift update` proposes it, after which the override is redundant; D104 d), another rule already starts a
  function there, or its seed added no function and it gave no listed entry its extent.
- `data_start` and `source` are read as syntax only (an address, a path); whether they are legal for their module is
  the model's question (`E_DATA_RANGE_INVALID`, §6.6; `E_MODULE_SOURCE_INVALID`). For a module with a `source` (D109)
  `generate` deletes the files it wrote before, `modules.mk` holds its build rule, and `rename` renames its symbols too.
- `from` records where a proposed entry came from, as a `sourceKey`: `sig:<library>@<version>`, the only persisted
  source (D91, D92). It is data, not a comment: `explain` reads it, and `rename` removes it
  because the name is then the user's (D9). An entry without `from` was written by the analysis or by
  hand.
- `serialize.ts` writes the canonical layout `init` produces. `patch.ts` is the only `planPatch(text,
  config, proposals)`: it plans line-level edits of single-line entries against that layout, keeps
  comments, re-parses the result and compares it with the intended config; if a table was restructured by
  hand it returns `E_TOML_PATCH_REFUSED` with the entries to paste instead of guessing (D23). It also
  inserts a new `[[modules]]` block in canonical lines (before the next module's block and its comment lines, or after
  the last one), which the borders of a `runs_at` range need; changing, moving or dropping a listed module is
  refused. It adds `compiler` and `cflags` lines to a listed module that
  has neither (a `build` proposal, D126), after the block's last key and with its indentation; nothing else of a listed
  module changes.
- **Build flags (D126).** `core/workflow/build-flags.ts` infers, for each `c` module, the compiler and flags its code
  shows; romlift-toml.md gives the three rules as a user reads them. The library rule needs every function of the module
  to lie in the region of one library version whose spec gives its `build`, or the module to name the `library`. The
  save libraries' ID strings (`core/signatures/library-ids.ts`) check the version: one no local build shows gets
  the family's `-O1`, compiler unknown. An ID string alone gives no flags (`I_LIBRARY_BUILD_UNLOCATED`, with the keys to
  set). The level idioms are `movs t, #k; bics x, t` and `movs t, #k; cmn x, t` for `-O1`, and `movs t, #k; negs t, t;
  ands x, t` (or `ands t, x`: -O2 writes either order) and `movs t, #k; negs t, t; cmp x, t` for `-O2` (`t` the same
  register throughout and never `x`); the thresholds are the profile's (`buildLevels`, §4.3). Votes for two levels, or a
  library's code beside other code, are reported (`I_BUILD_FLAGS_MIXED`), never proposed. `init` writes the keys that
  differ from the module's default build and says why (`I_BUILD_FLAGS_INFERRED`); `update` proposes them. A module whose
  config sets `compiler` or `cflags` is never changed, and evidence that disagrees is `W_BUILD_FLAGS_DISAGREE`. `init`
  makes a placed library an `asm` module (§7.3), so the library rule reaches a module that is C. Both commands note that
  a module given `-O0` or `-O1` needs `data_start` once its C loads an address (`I_BUILD_FLAGS_DATA_RANGE`), and `update`
  warns of one whose C file already defines functions (`W_BUILD_FLAGS_DECOMPILED`; D129).
- There is no `[analysis]` table: rules cannot be disabled per project (D22).
- `decomp.yaml` carries `tools.romlift: { config: romlift.toml }` (a strict object) and `tools.asmlift` (its `elf` is the
  one `make debug` builds, which has the project's types; D130),
  rendered by `core/config/decomp-yaml.ts` and validated through `@match-kit/decomp-yaml` before `init`
  writes it; `shell/project/locate.ts` finds it from any directory of the project, a worktree included. `config` is always
  `romlift.toml` (`readDecompYaml` refuses any other value with `E_DECOMP_YAML_INVALID`, D83 b), as the ROM is always
  `baserom.gba` (D74 c): the scaffold's `Makefile` and `setup.sh` hash the file by that name against `modules.mk`'s
  stamp (D82 a). `loadConfig` returns the SHA-1 of the exact bytes it decoded (`ProjectConfig.sha1`), which
  `modules.mk` records (D83 d).

### 6.6 C stubs, reconciler, rename and data in C

`core/reconcile/c-tokens.ts` tokenizes C (comments, strings, character literals, preprocessor lines,
identifiers, punctuation); no regex ever runs over code. `c-scan.ts` splits a file into file-scope items, reading its
conditionals as the preprocessor would, and resolves its includes. `include-asm.ts` plans the `TextEdit`s that bring a
file's `INCLUDE_ASM("asm/nonmatchings/<m>", Name);` statements in line with its module. The headers of these files and
of `core/workflow/c-stubs.ts` hold the rules in full; [diagnostics.md](diagnostics.md) says what a user does about each
code. The design:

- **Who runs it.** The `c-stub` writer calls the planner on an empty file plus the template header (the `core/emit` →
  `core/reconcile` edge). `generate` runs it over every existing `src/<module>.c` and writes its edits as a `reconciled`
  entry (`c-stubs.ts`, D75 b), so a legal TOML edit of a `c` module leaves a project `make` builds. An edit
  is written only while its file still has its planned sha1, checked again right before the write (`E_STALE_EDIT`, D80 b,
  D81 b). `generate --out <dir>` writes the C files as generated files of that tree, so a second run into it rewrites
  them (D77 d).
- **What it edits.** It adds a missing stub at its ROM-order position and removes a stub whose function left the module,
  a move being both. It never reorders (`W_C_ORDER` when C order differs from ROM order), and every insertion takes the
  file's line terminator. Each wanted chunk is a pair, its symbol and its stub name (the chunk file's base name,
  `<Name>_<ADDR>` for a case-folded group member): a definition holds its chunk by symbol, a stub by stub name (D78 a).
  A stub of another `asm/nonmatchings/<m>` directory whose file the new tree does not write (outside a
  `generated = false` module's directory) is unwanted like one of the module's own (D81 a).
- **Conditionals.** Nothing inside an `#if`/`#ifdef`/`#ifndef` … `#endif` region is edited, and no stub goes there (the
  planner anchors on the region's outer edge). A stub inside one holds its chunk; a definition inside one does not,
  unless every branch of a conditional with an `#else` defines it (pret's `#ifdef NONMATCHING <C> #else NAKED <asm>
  #endif`). An unwanted stub inside a region is `E_C_CONDITIONAL_STUB`.
- **What the C defines** is one predicate, `compiledDefinitions`, which the planner, the C files of no module, the
  fragments a module's file includes and the project's `DecompState` all read (D80 b, D81 a, D82 b).
- **What it refuses**, so `generate` writes nothing (D77 to D85): a file the scanner cannot split that needs an edit
  (`E_C_UNSCANNABLE`; one that needs none is the warning `W_C_UNSCANNABLE`, so a committed project that builds also
  builds from a clone); no safe place for a stub (`E_C_STUB_UNPLACED`); the C of a function the TOML renamed or deleted
  (`E_C_STALE_DEFINITION`), judged against the tree romlift last generated, read from the chunk files on disk; and a
  definition of a function the TOML now gives another module (`E_C_DEFINITION_MOVED`), read in every `src/*.c`, a file
  of no module included, so a merged module's decompiled C never leaves the build unseen. `asm/` is gitignored, so the
  first `generate` of a fresh clone has no last tree: then a definition the module no longer has is stale wherever a
  missing stub goes (D79 b). `W_C_FILE_UNUSED` warns of a `src/*.c` that is the source of no module.
- **Fragments.** A `src/*.c` that a module's source `#include`s at file scope, and those it includes in turn, is part of
  that module: its definitions and stubs hold their chunks at the `#include` line (D82 b, D83 a). romlift never edits
  one: an edit it would need is `E_C_FRAGMENT_STUB` or `E_C_STUB_UNPLACED`, naming the fragment and its include chain. An
  include of another module's source is `E_C_MODULE_INCLUDED`, edit or not, since `make` compiles that source on its own
  too (D84 a, D85 b). Only a `src/*.c` directly under `src/` is read (`readCTexts`).
- **The macro's header.** A file that gains a stub gains `#include "include_asm.h"` (`C_STUB_HEADER`) too, above its
  first line of code, unless it gets the macro from its own lines, a fragment or a header it includes: a second
  definition would include `macros.inc` twice, which the assembler refuses (D86 a, D87). The planner follows the includes
  transitively as the scaffold's `cpp -nostdinc -I include -I tools/agbcc/include` resolves them (D125), a quoted one
  from the including file's real directory, behind symbolic links too. The shell reads the texts (`readHeaderTexts`):
  every file under `include/` and every `.h` under `src/`, through links but not one to the project directory, to a
  directory the walk is inside or to one above the project; and any other file, agbcc's headers included, only when an
  `#include` names it. An `#if` around an `#include`, an `#include` spelled with a macro and an include directory added
  to `CPPFLAGS` are not evaluated; the scaffold's `AGENTS.md` names the remedy, deleting the added line.

**Data defined in C fails loudly outside a data range** (D21, D92). `ldscript.txt` places only `.text` from
`src/*.o`, collects every other section of each C object into a `NOLOAD` check section, and asserts that
it is empty (`core/model/c-data-assert.ts`):

```
.c_data_<module> (NOLOAD) : { *src/<module>.o(.rodata* .data* .bss* COMMON) }
ASSERT(SIZEOF(.c_data_<module>) == 0, "src/<module>.c defines data; see AGENTS.md (only read-only data is placed, in a data range: data_start)")
```

The leading `*` matches the object ld is given, `build/src/<module>.o` (D74 f).

`g4.c-data-fails-loud` builds a fixture whose C file defines a `const` array and expects that message. A `c` module that
declares a range (`[[modules]] data_start`, §6.5) has a data range instead of the assertion: the module's bytes from
`data_start` to its end are its C object's `.rodata`, so a C array replaces its slice of the ROM and the build still
matches (`g6.c-data-ranges`, on the c-data fixture); data the C file puts in RAM still fails the link. The range's
semantic checks are the model's (`core/model/modules.ts`, `E_DATA_RANGE_INVALID`): `data_start` must be word-aligned, at
or past the data start (only data lies there), inside the ROM and past its module's start, outside every `runs_at`
range, and two ranges must not overlap. The range runs from `data_start` to the next module start or the ROM end
(`W_DATA_RANGE_TO_ROM_END`, D112): when `data_start` lies at or past its module's text end, the range takes the `data`
modules after it, clipped or dropped (a `data` module starting at `data_start` lies wholly inside the range), so its C
object must define every byte of that range for `make` to link. The gates' link check (`runToolchainChecks`) does not
judge a data range's C: it links the range's ROM bytes as a stand-in `.rodata` (`cDataStandIn`), so a C that leaves part
of the range undefined passes it and fails `make`.

**`rename <old> <new>`** (D92). `core/workflow/rename.ts` (`planRename`) plans a one-line patch of the TOML entry
named `old` (the new name, its `from` removed: the name is now the user's, D9), or a new `[symbols]` entry when `old` is
the default name of a data symbol the TOML does not list (`gUnk_<ADDR>`, D111 b). With it go edits, as `reconciled`
entries, of the identifier tokens equal to `old` in `src/` and `include/` (`rename-tokens.ts`: never a comment, string or
character literal) and of the symbols equal to it in the modules' hand-written `source` files (`rename-asm.ts`, D109).
The `c` stubs then follow from `generate`.

It refuses, changing no file (`g6.rename`), when `new` is not a C identifier or no assembler name (`E_RENAME_INVALID`),
when `old` names nothing (`E_RENAME_UNKNOWN`), and when `new` is already a name of the project (`E_RENAME_EXISTS`): one
the TOML lists (a function, symbol, alias or module) or one the project's model emits (a default chunk or symbol name, a
local label `_0800…`, or the linker script's `__load_<module>` of a `runs_at` module; `renameModelNames`), which
`generate` would refuse as `E_NAME_COLLISION` (D95 c, D96 c). A file under `src/` or `include/` rename cannot edit (a
symbolic link, file or directory, since an edit written through a temporary file would replace the link; a file that is
not UTF-8 or holds a NUL) is never skipped silently: `W_RENAME_SKIPPED` when it does not name `old`, and the refusal
`E_RENAME_SKIPPED_FILE` when its bytes hold `old` as an identifier. A link whose target exists but cannot be read is
`E_IO_READ`, never a link to nothing.

### 6.7 Code that runs from RAM (`runs_at`)

An `[[overrides]]` entry with `runs_at`, written by hand (D91), makes `AddressMap` non-identity for its range (D46). The
analysis walks those bytes with run-space targets; `FunctionFact.runAt`, `Chunk.runAt` and `Module.runAt` record it;
labels inside it carry run addresses. The range is its own `asm` module: `update` proposes the borders it lacks (a
module `ram_<RUNADDR>`, and after it `<module>_<ENDADDR>`, resuming the module that held the range), and a `runs_at`
range whose start and end are not module borders is `E_OVERRIDE_INVALID`, as is one whose run range `[runs_at, runs_at +
size)` overlaps the ROM's own load space (but for the identity, `runs_at` equal to its start) or the run range of
another `runs_at` range (`ld` would refuse the overlapping sections), one whose run range ends past `0xFFFFFFFF` (`ld`
refuses a section that wraps around), or one whose `runs_at` is not its start plus a multiple of 4 (the range's own
`.align 2` would lay out other bytes at the run address). No name of the config may be a `runs_at` module's
`__load_<module>` (`E_NAME_COLLISION`, and `rename` refuses it): `ld` lets the script's assignment override the label.
Nor may a `runs_at` module's own section `.<module>` be another section the script emits: the ROM's `.text`, a `c`
module's `.c_data_<m>` or a data range's `.rodata_<m>` (`E_NAME_COLLISION`, `core/model/names.ts` sectionNameCollisions:
`ld` merges two output sections of one name, so a module named `text` linked to other bytes and one named `c_data_<m>`
broke the script). The `ldscript` writer emits the module as `.<module> <runAt> : AT(<load>) { asm/<module>.o(.text) }`
and defines `__load_<module> = LOADADDR(.<module>)`, so ROM code that copies the bytes names their source and code that
calls them names their run address: a pool word or a data word holding a load address of the module (its end included)
prints `__load_<module>` plus its offset (`resolver.ts` loadOperandIn; on Klonoa, m4aSoundInit's `.4byte
__load_ram_03000388 + 1`), which the text-layout check resolves. Branches inside the range assemble to the same bytes
either way, and the text-layout check lays the module out at its load address with run-space symbols.
`g6.ram-code-mapped` proves it on the RAM-copy fixture (its `expect.json`'s `ramCopy`) and on Klonoa, whose `0x0804F318
→ 0x03000388` range the bench config `bench/overrides/klonoa.json` gives as an `[[overrides]]` entry the gate appends
after `init` (D91 c): one module spans exactly the range with that `runAt`, and the build reaches the SHA-1.

### 6.8 `expected/` and `objdiff.json` (phase 6, D92)

The `expected` writer emits one file for each generated module with chunks: `expected/<module>.s`, the module as its
build unit assembles it while every function is `INCLUDE_ASM` (for a `c` module agbcc's output of the stub-only C,
`core/model/c-unit.ts` stubAssemblyText, over its chunk files in ROM order, each at its `asm/matchings` twin once the C
defines the function; an asm or data module's own source included). `make expected` assembles it without agbcc, as it
is, into `build/expected/<module>.o`, objdiff's target: the base object's symbols, mapping symbols, relocations and
bytes while nothing is decompiled, whatever has been decompiled since (D101 a). A module with `generated = false` or a
hand-written `source` has no target. The objects live under `build/`, never under the generated root `expected/`, so
`generate` finds no file there it did not write (D101 c). The `objdiff` writer emits `objdiff.json` (objdiff-cli 3.7.2),
one unit per `c` module with its target and base objects (`build/src/<module>.o`, D74 f), its `scratch` (the compiler
and flags the module builds with, which asmlift's command in `decomp.yaml` takes as `{{cc}}` and `{{flags}}`, D122) and
`options.functionRelocDiffs = "none"`, as `objdiff-cli report` scores. An untouched project scores every function at
100% (measured on sa1 and klonoa, `test/local/objdiff-json`). `expected/` and `objdiff.json` are generated files under
the generated roots (§6.4).

`g6.expected-bytes` judges `expected/<module>.s` by the ROM, never by another project's own `expected/`: in a project
`init` wrote, every `c` module has an `expected/<module>.s`; `make expected` assembles each, and the gate links every
target at its module's address (a `runs_at` module at its run address, loaded at its load address, with its
`__load_<module>`; the project's `symbols.ld` for the RAM symbols). Each linked target must equal its module's ROM range
byte for byte, the symbols covering a first difference named, and every symbol it defines that the model places must sit
at the model's address (for a `runs_at` module the run address: the model address minus the chunk's `runAt` is its
offset), so two chunk files swapped in `expected/<module>.s` fail it (D101 b). It runs on every fixture, and on each
fixture whose `expect.json` has `ramCopy` again with that range as a hand-written `runs_at` override (ci), and on every
tuning ROM (real).

## 7. Library signatures

### 7.1 Format: schema 3 and specs

**The built file** (`core/signatures/schema.ts`, `SignatureFile`, schema 3). A library has versions. A version has an id
(the earliest known release that ships these bytes, or for `libc` and `libgcc` the compiler, D123) with a note on what
the id rests on, its references, their link order, and its members. A function member carries its bytes and a mask, its
mode and size; a table member also the members its pointers name, per aligned word. A link-order member carries its
address in that reference, which fixes the spacing the placement rules read (D93). A `MemberId` is
`<symbol>@<object>.o`, unique across objects (D31); the display `name` is the reviewed name when the spec has one, else
the reference's symbol. Two optional fields serve the build flags (D126): `idString`, the ID string the version embeds,
which every reference ROM must hold (`E_SIGNATURE_ID_STRING_ABSENT`), and `build`, how the library is built when its
module is C, whose compiler is left out when no local build shows it.

**The spec** (`core/signatures/spec.ts`, `SignatureSpec`; `signatures/specs/<library>.json`, committed, no bytes) names
per version the references (a bench dataset or a toolchain reference, §7.2), their object globs and tables, `idString`
and `build`, and the reviewed names with their reasons. `g6.no-heldout-references` fails when a spec names a dataset
whose `heldout` is true and whose `revealed` is empty, so held-out ROMs never become signature references (D32).

Both validators (`parseSignatureFile`, `parseSignatureSpec`) are zod schemas decoded with `safeParse`, as the config is
(D95 d); they refuse unknown keys and never throw, and the first issue is the refusal (`core/signatures/issues.ts`).

**Where the files live** (D40). Built signature files contain masked bytes read from commercial ROMs, so
they are not committed and not published (§12, item 1): `npm run signatures -- build
signatures/specs/<library>.json` writes them to `signatures/<library>.json`, which `.gitignore`
covers, and `shell/signatures/locate.ts` reads them from there or from `ROMLIFT_SIGNATURES` (`loadSignatureFiles`, the
one call of `init`, `update` and `explain --rom`, D95 b). A file it cannot use (unreadable, not schema 3, a name that is
no assembler symbol, a library two files hold) is skipped with `W_SIGNATURE_FILE_SKIPPED`. When none is found, a run
that uses signatures reports `W_SIGNATURES_ABSENT` and proceeds without them. Explain goldens for `sig.*`
rules come from a self-authored library fixture (§8.1) whose signature file is built from the fixture's
own ELF; no golden ever contains bytes from a real ROM.

The committed specs, each version from the references its spec names (a library with a single reference has one version
from it): `m4a` (2001, 2004), `libagbsyscall` (the BIOS call stubs), `libgcc`, `libc` (D123), the serial and clock
libraries `librfu` and `siirtc`, and the save libraries `agb_flash`, `agb_eeprom` and `agb_sram` (D126).
[signatures/index.md](../signatures/index.md) says how to build them.

### 7.2 Builder and matcher

- **Builder**: `shell/signatures/build-from-references.ts` reads a spec and each reference's ELF, map and
  ROM (from the bench datasets), parses them with `foundation/formats`, and calls the pure
  `core/signatures/extract.ts` (mask `bl` targets, branches leaving the function, and every aligned word
  outside instructions that looks like a RAM or ROM address; merge references by member id; apply the
  reviewed names).
- **Toolchain references** (D123): a reference may also be an image that links a whole library archive of a
  compiler's own installation, so every member of the library has a signature, including those no benchmark game
  links. Its recipe is `bench/dataset/toolchain/<name>/build.mk` (the shared `rules.mk` names no compiler; the
  recipe's `TOOLCHAIN` names an installation of `bench/src/toolchain-refs.ts`, which gives its library directory and
  commit). `npm run toolchain -- build` builds the image into `bench/.local/toolchain/<name>/` with a record
  (toolchain, commit, SHA-1, recipe digest); nothing built is committed, and `npm run signatures -- build` builds the
  references its spec names first. Such a reference gives a version its members but no link order: an archive's
  member order is no program's link order.
- **Twins**: two members of a version with the same kind, mode, size, mask and unmasked bytes (wrappers that differ
  only in a masked call, as libc's `sprintf` and `siprintf`) cannot be told apart by bytes. `sig.unique-fit` and
  `sig.short-member-window` never place one; only the rules that read a reference's link order do, under the name
  that reference linked (D123).
- **Matcher**: `core/signatures/match.ts` takes the `Rom` and a discover-mode `AnalysisResult` and returns
  `SignaturePlacement[]`, each with its `sig.*` rule id from the signature registry (`core/signatures/rules/`, one file
  per placement rule with its `RuleMeta`, in `SIGNATURE_RULES`; exported from `romlift/internal` like `RULES`),
  strongest first: `sig.unique-fit` (≥ `policy.minUnmaskedBytes` = 12 and one fit), `sig.link-order-run`,
  `sig.neighbour-spacing` (spacing, adjacency, or the only fit within `policy.window` = 64 bytes, same reference only),
  `sig.pinned-both-sides` (at most `policy.maxDiffWords` = 2 differing words, reported as game constants,
  `W_SIGNATURE_CONSTANT`), `sig.short-member-window`. Pointer tables are accepted only when every word naming a matched
  function points at it. Within one version no member is placed over the bytes of another placed member, and a member
  whose every byte is masked is placed by its neighbours only where one of its words names a placed function and holds
  its address. `sig.link-order-run` weighs the runs of every reference's chain together, skips a link only when its
  object is neither the object before nor the one after the gap (an object is linked whole), and lets the next object
  start at the next word.
- **Overlaps**: `resolve.ts` gives versions the ROM in order of how many members they placed (ties by `library@version` in
  code-unit order) and drops a placement over bytes an earlier version took. Placements of one library and kind within
  `policy.moduleNear` = 256 bytes of each other form a region, named by the version that placed most there; of two
  regions that interleave, the one with fewer placements yields. Each drop is `W_SIGNATURE_DROPPED`.

### 7.3 Signatures propose; the TOML decides (D9)

`propose.ts` turns placements into `Proposal`s with source `{kind: 'signature', library, version,
rule}`; it does not know the config. `init` folds them into the config it serialises, and `update`
passes them to `planPatch`:

- every placed function becomes its `[functions]` entry with the signature's name, `from =
  "sig:<library>@<version>"` and, where the signature restores an extent the analysis split, `size`;
  entries the fold puts inside that extent become `[entry_points]` entries;
- tables become `[symbols]` entries with `size`, `type` and `from`;
- `infer-modules` receives the placements' `LibraryRegion`s and proposes the library `[[modules]]`
  with `library` and `version`, cut on legal borders;
- `update --write` renames only entries that still carry a default name;
- its build flags, for a library in a C module: §6.5.

Before `init` folds them or `update` patches them, the proposals pass the screen of §7.4. `generate` never
loads signatures, so labels cannot drift from the TOML and a tool upgrade cannot rename anything. `--no-signatures` on
`init` and `[signatures] enabled = false` skip the layer. A project lists the libraries it uses in
`[signatures] libraries`; `update` reports a library whose signatures place code in the ROM while the list leaves it
out (`W_SIGNATURE_LIBRARY_UNLISTED`), so a project written before a library existed learns of it (D123).

### 7.4 Proposals and conflicts

Library signatures are the one external source of proposals (the plan's evidence importers are not built: D91, D92),
and they can contradict what the analysis found or what the config says, so every one passes a screen,
`checkProposals` in `core/workflow/proposals.ts` (its contract is in `core/workflow/types.ts`, D93). It drops a proposal
that contradicts

- the discover analysis: a function where it found one of the other mode or claims the bytes as a pool, a table or data;
  a table over found code;
- the config: a listed function in the other mode, a function under a `data` override, a table under a `code` override, a
  module border inside a `runs_at` range, or a name another address has;
- an earlier kept proposal's name.

Each is reported as `W_EVIDENCE_CONFLICT` at its address, naming both sides; the kept proposals are exactly those kept
without it, in their input order. A contradiction is never resolved silently (`g6.evidence-conflict`).

## 8. Benchmark and CI

### 8.1 Tiers and fixtures

| Tier | Inputs | Truth | Runs |
| --- | --- | --- | --- |
| Synthetic | `bench/dataset/synthetic/<name>/`: one phenomenon each, built from our C and asm with agbcc, binutils and a shared tiny `crt0.s` | `expect.json` (entries, extents, code end, and for negative fixtures zero extra entries) plus the fixture's ELF | every CI run, from the committed builds (D28) |
| Real, tuning | the six pairs of [benchmark-roms.md](benchmark-roms.md) under `ROMLIFT_BENCH_ROOT` (default `..`): the PoC's five and tmc, revealed by the owner's decision (D60) | ELF `FUNC` symbols counted from the end of the startup region, minus `labels`, plus `untyped` | locally; CI checks the artifact's provenance and its gate record |
| Real, held-out | pokefirered and pokeruby; new ones come from the reserve pool of benchmark-roms.md | the same ELF symbols, judged by classifiers only (§8.4) | locally, sealed |

**Fixtures.** Each directory holds the sources, `build.mk`, `expect.json` and `build/<name>.gba`,
`build/<name>.elf` (a few KiB, self-authored, committed; `.gitignore` re-includes exactly
`bench/dataset/synthetic/*/build/`). `build.mk` records the agbcc commit and the `as --version` string
it was built with.

- **Positive**: far jump, table jump with hoisted instructions, leaf-handler
  pointer table, never-returning call then the next function, `bx lr` stub chain, ARM with pools in
  front, `bx pc` veneer, code copied to RAM, `swi` reset, shared tail, data table between functions,
  hand-written function at a 2-mod-4 address, and an unreferenced leaf. Rules that none of them makes
  decisive get their own fixture (a local subroutine for `bl.near-is-call`, a callee that pops an
  unpushed frame, `mov lr, pc; bx rN`, an `adr`-named handler block, dead code inside an extent, a
  prologue-less Thumb reading over ARM, a mixer-style tiled hole).
- **Negative**, each expecting zero extra entries: data that decodes as Thumb with
  push and pop, a run of Thumb pointers that decodes as code, a pool word that decodes as `push {lr}`, a
  pool padded with `0x46C0`, code-end data that decodes, a 2-byte false stub.
- **Composite**: several objects linked into one ROM and scaffolded with `--module-size 0x200`, so it has several
  modules, a cross-module `bl`, a pool word naming a function of another module (its label printed global; a PC-relative
  load never crosses a border, D63), a short branch that `init` must not cut, and a TOML with an illegal border that
  must fail with `E_MODULE_BORDER`.
- **Multi-compiler**: two C modules, one built with `agbcc` and one with `old_agbcc` and extra
  flags (`g4.multi-compiler`).
- **C data**: a C file that defines a `const` array, without a data range (`g4.c-data-fails-loud`) and with one
  (`g6.c-data-ranges`, with `expect-ranges.json` and the decompiled C under `overlay/`).
- **RAM copy**: code copied to IWRAM; its `expect.json` gives the range as `ramCopy`
  (`start`, `size`, `runAt`, `mode`?), which `g6.ram-code-mapped` writes as a hand-written override (D91 c).
- **Library**: a small self-authored library linked into two fixture ROMs in different orders,
  the source of the `sig.*` explain goldens and of the signature builder's CI test.

[Their index](../bench/dataset/synthetic/index.md) lists every fixture with the rule it makes load-bearing. Unit and
golden tests read the committed builds and need no toolchain. `fixtures.yml` (§8.6) rebuilds every fixture and compares
the `.gba` bytes and the sorted `(name, value, size, type)` list of the ELF symbol table, not the raw ELF, whose
metadata legitimately differs between binutils builds; it also checks the `build.mk` toolchain record (D28).

### 8.2 Datasets and artifact

**A dataset** is `bench/dataset/real/<rom>.json` (`Dataset` in `bench/src/dataset.ts`): the paths of the ROM, ELF, map
and reference objects under the benchmark root; their digests, which `bench run` checks (it refuses an ELF with
another); the project family (D55); a note on the local changes needed to rebuild the reference; `heldout`, set when the
dataset is created and never edited; `revealed`, append-only, whose first entry makes the dataset tuning data; and the
two authored exception lists, `labels` and `untyped` (§8.3), empty while sealed.

**The artifact** `bench/results.json` (`bench/src/artifact.ts`), refreshed only by the lead of a change (D43):

- `meta`: `commit`, `dirty`, `sourceDigest` (§8.6), the Node major, `romliftVersion`, `inputs` (per ROM the ROM sha1, ELF
  sha256 and objects digest; the PoC source digest and the built signature files' digest), `toolchain` (`as`, `ld`,
  `objcopy` and objdiff-cli versions), `profile`, and `families` (per ROM, the metric families that ran);
- `gates`: the verdict of every real-tier gate, written by `bench gates --tier real` (§8.6);
- `printer` and `memory`: the corpus summary and the memory family;
- per tuning ROM: the summary, the analysis and tree digests, every exception row (misses with reason,
  false entries with origin, extent mismatches, the code end), and the scaffold, readability, objdiff and signatures
  summaries;
- per held-out ROM (`sealed`): **counts and verdicts only**;
- `parity`: the frozen parity evidence (§4.5).

Volatile values (wall and CPU times, RSS, `generatedAt`, the machine) go to `bench/timings.json`, which
is gitignored, so the artifact changes only when a result changes. The speed ratchet reads
`bench/baseline/speed.json` (§8.4). The PR diff of `results.json` is the review of a change's effect.

### 8.3 Vocabularies and the exception debt

Three closed lists. Miss reasons and origins are emitted by rules and live in
`core/provenance/vocabulary.ts`; exception categories describe how a reference ELF types its symbols, a
dataset concern, and live in `bench/src/vocabulary.ts`. A unit test fails on an id with no definition;
`g2.vocabulary-emitted` fails on a miss reason or origin that no rule emits; a bench test fails on an
exception category that no dataset row and no classifier carries. A listed row the run no longer needs
fails as `stale-exception`, so lists stay exact.

**Dataset against ELF** (`bench/src/dataset-check.ts`, a precondition `g2.entries` runs): every `labels` address must be
a `FUNC` symbol inside a function the run found, and every `untyped` address must not be a `FUNC` symbol.

The categories and their definitions are `EXCEPTION_CATEGORIES` in `bench/src/vocabulary.ts` (D26, D60). `unreviewed` is
not one: it is the placeholder `bench adopt` writes for a row nobody has classified yet, which
`test/unit/bench/vocabulary.test.ts` refuses in any committed dataset. A row's category is confirmed with `bench explain`
before the commit, whose message states the reason.

### 8.4 Gates per family

| Family | Gate | Phase |
| --- | --- | --- |
| Printer | 100% round-trip; raw share never rises; both alignments and every offset extreme agree | 1 |
| Entries (tuning) | dataset-against-ELF check passes; every miss in `labels`, every false entry in `untyped`; raw precision ≥ 99.7% on every ROM; raw true-positive count never drops; lists only shrink; zero `unreviewed` | 2 |
| Extents | no agreeing function stops agreeing; ≥ 99.9% of sized functions agree | 2 |
| Code end | within 16 bytes of the ELF's code end (`bench/src/truth.ts` `elfCodeEnd`): the largest end of its functions, a sized function at addr + size and an unsized one (hand-written asm without `.size`) at the `$d` mapping symbol or typed symbol that closes its last code run before the next typed symbol (an inline pool followed by more of its code does not end it), one convention for every ROM, tuning and sealed (D61 a). The PoC's pinned rows keep the PoC's own convention (`pocCodeEnd`, addr + size). `g2.regression` holds the 16 bytes on every tuning ROM | 2 |
| Held-out | per sealed ROM: raw precision ≥ 99.7%, raw recall ≥ 99.46%, zero `glued` misses, label candidates ≤ 11, extents ≥ 99.9%, code end within 16 bytes; at least two sealed ROMs pass, from at least two codebase families, one of them absent from the tuning set (both family conditions waived for the present sealed pair, below) | 2 |
| Determinism | two processes with a varied environment, identical analysis and tree digests | 2, 3 |
| Speed | median CPU time of the analysis, over nine serial runs, ≤ 1.5 × `bench/baseline/speed.json` per ROM (`g2.speed`, D76 b); ≤ 3 s CPU analysis per tuning ROM (the median of the first five of those runs, D77 f), `generate` ≤ 10 s and `init` ≤ 15 s on Emerald (`g3.speed-budget`); both scaled by the calibration ratio on another machine | 2, 3 |
| Scaffold | on every fixture and all six tuning ROMs: the raw printer links to the SHA-1 (`g3.raw-link`), the readable one after the model and text-layout self-checks pass (`g3.link`), and `init`, `setup.sh`, `make` end at it (`g4.e2e-*`); build time recorded per ROM in `timings.json` | 3, 4 |
| Readability | per-ROM shares of mnemonics, symbolic branches and symbolic pool loads only increase, on every tuning ROM (`g3.readability`); objdiff's gated differences at or below each tuning ROM's ceiling (`g6.objdiff`, below) | 3, 6 |
| Memory | `init` and `generate` on the deterministic 32 MiB synthetic ROM complete under the `romlift` bin's heap cap with peak RSS below the budget (`g3.large-rom`, §9.4) | 3 |
| Signatures | every placement at an ELF `FUNC` or a listed untyped address; every table an `OBJECT` of that size or a label; every proposed `size` equals the ELF size (4-byte padding allowance), or is `unjudged` (no ELF size, a zero ELF size, or a FUNC spanning another FUNC: nothing to compare with, reported per ROM, D98 b); on a reference ROM every placed member's symbol (its `MemberId` before '@') equals that reference's own symbol, a reviewed display name being reported, not gated (D98 b); the PoC's placements as a floor on its five ROMs, and on tmc the owner's floor, libagbsyscall 13 functions, m4a 55 functions and 10 tables, 68 placements with 0 wrong (D98 c); leave-one-reference-out adds or moves no placement, a member that leaving its reference out renames counting as its counterpart (D94 d, D98 b); sealed held-out counts | 6 |
| Build flags | every reference object built otherwise than agbcc -O2 that the gate names is given its level and compiler, and no other is given flags (`g6.build-flags`, D126) | 6 |

The bench always scores a **seedless discover run** (no TOML, signature or evidence seeds) and judges
signatures afterwards, so library knowledge never flatters the library-agnostic numbers (D24). Every
dataset, tuning and held-out alike, counts entries and ELF functions from the end of the startup
region, because each project types its startup labels by its own convention.

**objdiff** (`g6.objdiff`, D34, D102). The oracle is objdiff-cli at the version pinned in `bench/tools/objdiff.version`,
which is part of the source digest. For each tuning ROM whose readable build links, the target of each unit is the
reference project's own relocatable object from its build directory (`objectsDir`, digest recorded), and the base is the
emitted function `.s`, assembled, with its function and data labels renamed to the reference ELF's names by address and
every word as romlift's printer spells it (§5: `name + offset` inside a named, sized entry; the bench gives the model
the ELF's names and sizes and rewrites no word). Only functions whose entry and extent agree with the ELF are scored;
the others are already rows of the entries and extents families. Each difference is sorted into a class
(`bench/src/objdiff-classes.ts`); a class that says both sides link to the same word is given only when the word each
side links to is checked. The same-word classes (`resolved-call`, `static-callee`, `value-named`, `alias`,
`symbol-addend`, `value-for-symbol`; `default-name`, D111), the functions objdiff did not compare (`missing-symbol`, and
`tool`, a reference object objdiff-cli refuses) and `unnamed-target` (a relocation whose reference side targets a
section symbol) are reported, not gated; every other difference is gated, and each tuning ROM's gated count must not
exceed its ceiling in `bench/baseline/objdiff-ceiling.json`. A ceiling may be lowered, never raised without the owner:
`g6.objdiff` pins the most each may be, so a raised or added ceiling fails the gate, and `--write-ceiling` refuses a ROM
without one (D104 b). A tuning ROM whose readable build does not link fails the gate (it cannot be judged). A fixture
test misnames one pool word and requires a gated difference (D104 c).

**Held-out runs** (`bench/src/seal.ts` and `classify.ts` for the sealed counts of one ROM,
`test/gates/held-out-verdict.ts` for the verdict across the sealed ROMs and the D60 waiver, D25, D53). A dataset with
`heldout: true` and an empty `revealed` runs sealed: `bench run` stores and prints only counts and gate verdicts, never
an address or a name. Its exceptions are judged by ELF-checkable classifiers, not lists. A miss M (an ELF `FUNC` the run
did not report) is:

- `label-candidate` when it lies strictly inside the extent of a found function F whose entry is itself
  an ELF `FUNC`, M does not open with the profile's prologue, and one of these holds: (a) M follows a
  `bl` or `swi` site of F that the run judged never-returning; (b) M is the target of a `b` or `bcc`
  inside F (never of a `bl`, since a misjudged far `bl` is how a real function gets glued); (c) M lies in
  one of F's `holes` (a tiled hole or ARM mixer code);
- `glued` otherwise. A single `glued` miss fails the ROM.

The label-candidate count is gated at 11 per ROM (the tuning set's maximum, FE7J), and raw recall at
99.46% (Klonoa's 556 of 559, the tuning floor). A false entry is classified `startup`, `veneer` (origin
`veneer`), `adr-callback` (origin `adr`) or `inside-elf-function` (inside another ELF `FUNC`'s
`[value, value + size)`), and counted per class; startup entries are excluded as on the tuning set, the
others stay in raw precision. A synthetic test suppresses a split with the tuning's `disabled` rules and requires the miss
to classify as `glued`.

`bench run --reveal <rom> --reason <text>` prints rows to stdout only, never into `results.json`, and
appends `{at, commit, reason}` to the dataset's `revealed`; from then on the dataset is tuning data and
never counts toward `g2.held-out` again. The provenance check fails if `results.json` holds rows for a
held-out dataset.

A failure of `g2.held-out` is fixed by a rule change justified by its `restsOn` and validated on the tuning set alone,
and a fresh sealed pair from the reserve pool is needed before any claim of generality (D53). By the owner's answers
(D60, D61 b, "Waive both"), `test/gates/held-out-verdict.ts` waives both family conditions, since the sealed pair is one
family (`pret-gen3`) that the tuning set holds too: for the sealed pokefirered and pokeruby only, bound by name, ROM
SHA-1 and ELF SHA-256, and for the tuning families of D60, printing the waiver with its grounds. Any change to either
needs a new decision; the per-ROM thresholds and "at least two sealed ROMs pass" still decide.

### 8.5 Commands

`npm run bench -- <command>`:

| Command | Does |
| --- | --- |
| `run [--only <rom>] [--json] [--scaffold] [--write-readability-floor] [--disable <rule>...] [--cpu-prof] [--reveal <rom> --reason <text>]` | scores each dataset and its readability; `--scaffold` builds and links both printers' trees and runs objdiff; writes `results.json` (lead only, without `--json`) and `timings.json`; `--cpu-prof` writes the top self-time functions per ROM; `--reveal`: §8.4 |
| `speed [--only <rom>] [--json] [--write-baseline]` | serial, one ROM at a time: a warm-up run, then the median of 9 CPU times of the analysis (`process.cpuUsage`; the calibration and the emission timings take 5), wall time for information; compares with `baseline/speed.json` and the calibration ratio. The `--json` line names its run counts (`runs`, `analysisRuns` per ROM: the samples measured, D77 g, D78 e) and each ROM's `budgetAnalysisCpuMs`, the median of the first five analysis runs, which `g3.speed-budget` reads (D77 f) |
| `regression [--base <ref\|file>] [--fresh <file>] [--json]` | compares two artifacts and their datasets; default base `git merge-base origin/main HEAD`, never HEAD; fails on fewer true positives, a new extent mismatch, a higher raw share, a lower readability share, or a `labels`/`untyped` row added without a `Bench-Exception: <rom> <addr> <reason>` commit trailer |
| `diff [--base <ref\|file>] [--fresh <file>]` | prints the rows that moved, newly missed and newly false first |
| `stale-check` | fails when the source digest differs from the artifact's |
| `baseline <rom> [--base <ref\|file>]` | prints what the committed artifact says |
| `adopt <rom>` | seeds a new tuning dataset's lists (refuses a sealed dataset) |
| `explain <rom> <addr> [--json]` | the public `explain`, on a tuning ROM or a fixture |
| `ablate <rule> [--only <name>] [--tier synthetic\|real] [--json]` | re-runs with one rule disabled and prints where it was decisive and what moves |
| `dataset-check [--json]` | the dataset-against-ELF check (§8.3) |
| `doctor-real [--json]` | checks every ROM, ELF, object directory, the PoC checkout and the toolchain against their recorded digests, before a run |
| `web [--port 4173] [--base <ref\|file>]` | serves the report |
| `provenance [--json]` | the committed artifact matches the sources, its gate record, families and dataset rows (§8.6) |
| `large-rom [--json] [--rom <path>] [--bin]` | the memory family: `init` and `generate` on the 32 MiB synthetic ROM (or `--rom`), each in a child process under the bin's heap cap (`g3.large-rom`, §9.4); `--bin` runs the bin's own commands |
| `gates [--require <phase>] [--tier ci\|real] [--dir <dir>]` | runs the gate tests and prints every gate with its verdict, its wall time and its input digests; `--tier real` writes the gate record, each gate's time (`ms`) included, into `results.json`; gates that read one command's output (`bench run --json`, `bench speed --json`) share a single run of it per invocation, through the directory it passes as `ROMLIFT_GATE_SHARED` (D127) |
| `signatures [--only <rom>] [--loo] [--json]` | the signatures family (§8.4) after a seedless discover run, per tuning ROM (`romlift/bench-signatures@1`), sealed ROMs by counts only; `--loo` rebuilds each multi-reference version without each reference (`romlift/bench-signatures-loo@1`); `g6.signatures-judged`, `-heldout`, `-loo` read it |
| `build-flags [--only <rom>] [--json]` | the build flags inferred on each tuning ROM after a seedless discover run, per object of the reference map (each made one `c` module) and per `init` module (`romlift/bench-build-flags@1`); sealed datasets are never read; `g6.build-flags` reads it (D126) |

npm scripts: `typecheck` (`tsc --noEmit`), `lint` (ESLint with `eslint.config.js`, D117), `format` and `format:check`
(Prettier with `.prettierrc.json`, D119), `test` (unit, golden, architecture, property and mutation tests, `node
--conditions=source --test`), `corpus` (generate and assemble the corpus), `fixtures` (`rebuild` and `check`), `bench`,
`export-poc` (`--mode scored|parity|queries|raw`; runs `bench/tools/export-poc.ts`, which spawns the PoC's own `tsx`
from `ROMLIFT_POC`), `test:local` (needs ROMs and the PoC), `agbcc` (builds the `tools/agbcc` submodule in place, D120),
`signatures` (`build <spec> [--out <dir>] [--json]`, the signature builder, D108), `toolchain` (`build`, the toolchain
references a spec names, D123), `clean` and `build` (`dist/`, removed first and emitted only when the types check), and
`prepack` and `postpack`, which npm runs around `npm pack` and `npm publish`: the build, then
`bench/tools/pack-manifest.ts strip` and `restore` (D128).

### 8.6 Provenance and CI

**Provenance by content** (D27). `meta.sourceDigest` is the sha256 over the sorted contents of `src/**`,
`signatures/specs/**`, `templates/**`, `bench/src/**`, `bench/tools/**`, `bench/dataset/**`, `bench/baseline/**`,
`test/gates/**`, `test/corpus/**` (D55), `package.json`, `package-lock.json` and `tsconfig*.json`, plus the Node major
version. `provenance.yml` recomputes it at the PR head and fails with "re-run the real tier" when it differs from the
committed artifact. It also fails when a real-tier gate of a phase ≤ `phase.json.landed` is not `pass` in the artifact's
gate record or has no time (`ms`, D127), when a family gated at the current phase is absent from `meta.families` for a
tuning ROM, when a dataset row has no matching row in the artifact, or when the artifact holds rows of a held-out
dataset. `commit` and `dirty` are kept as information.

**Workflows** (`.github/workflows/`). Every job runs on Linux (`ubuntu-latest`) only (D108), on Node 24; `ci.yml` and the
installs of `packed.yml` also on 24.7.0, the engines floor (D115, D128). Every action is pinned to a commit SHA, with
`permissions: contents: read` and no persisted checkout credentials (D128).

- `ci.yml`: `npm run format:check`; `npm test` (whose `test/architecture.test.ts` typechecks and lints the repository);
  `npm run bench -- gates --require <landed> --tier ci`; `npm run bench -- regression` against the merge-base; and the
  synthetic tier's analysis and tree digests (`bench/tools/ci-digests.ts`), equal in two runs, the second with a varied
  environment and working directory.
- `printer.yml`: the corpus on Ubuntu's apt binutils.
- `fixtures.yml`: builds the `tools/agbcc` submodule (D120), rebuilds every fixture and compares as in §8.1, then
  `init`, `setup.sh` and `make`, from the source CLI, on every fixture but `c-data`, whose C must fail the link.
- `packed.yml`: `npm pack`; the tarball must list `templates/**` and `dist/**` (with `dist/cli/bin.js` and
  `dist/cli/main.js`) and no ROM, ELF, map, object, save or built signature file; it is installed into an empty directory
  with `--ignore-scripts`, and every fixture but `c-data` goes through `npx romlift init <fixture>.gba`, `./setup.sh` and
  `make` to its SHA-1. Last, the installed bin must refuse Node 20 with a message and a non-zero exit.
- `provenance.yml`: the checks above.

## 9. Errors, logging, explain, performance, memory

### 9.1 Diagnostics and errors

Each module's `codes.ts` lists its codes with a one-line meaning; `core/diagnostic-codes.ts` unions them
(D45). A unit test fails on a code that is defined but never raised in its module, or raised but not
defined, and on a table below whose codes differ from the codes the `codes.ts` files define. What each means to a user
is in [diagnostics.md](diagnostics.md). The codes:

| Code | Module |
| --- | --- |
| `E_ROM_NOT_GBA` | `foundation/rom` |
| `E_TOML_PARSE`, `E_TOML_SCHEMA`, `E_TOML_KEY_SPELLING`, `E_DUPLICATE_ADDRESS`, `E_FUNCTION_MISALIGNED`, `E_TOML_PATCH_REFUSED`, `E_UNKNOWN_COMPILER`, `E_DECOMP_YAML_INVALID`, `E_ROM_SHA1_MISMATCH`, `W_BUILD_NAME_IGNORED` | `core/config` (`W_BUILD_NAME_IGNORED`: `[build] name` edited after `init`, which alone reads it) |
| `E_MODULE_BORDER`, `E_MODULE_KIND_INVALID`, `E_MODULE_ORDER`, `E_MODULE_NAME_DUPLICATE`, `E_NAME_COLLISION`, `E_NAME_INVALID`, `E_OVERRIDE_INVALID`, `E_DATA_RANGE_INVALID`, `E_MODULE_SOURCE_INVALID`, `E_ENTRY_POINT_OUTSIDE`, `W_CROSS_MODULE_SHORT_BRANCH`, `W_INTERWORKING_BRANCH`, `W_FUNCTION_OUTSIDE_ROM`, `W_OVERRIDE_OUTSIDE_ROM`, `W_OVERRIDE_IGNORED`, `W_SYMBOL_UNPLACED`, `W_POOL_WORD_PAST_SYMBOL`, `W_DATA_RANGE_TO_ROM_END` | `core/model` (`E_DATA_RANGE_INVALID`: a C data range, D92; `E_MODULE_SOURCE_INVALID`: a hand-written source, D109; `W_POOL_WORD_PAST_SYMBOL`: words past an unsized RAM symbol, D110; `W_DATA_RANGE_TO_ROM_END`: a data range nothing ends, D112) |
| `W_UNLISTED_FUNCTION`, `W_LISTED_INVALID`, `W_SEED_MALFORMED`, `W_SETTLE_LIMIT`, `W_FIXPOINT_LIMIT`, `W_CANDIDATE_BUDGET`, `W_WALK_LIMIT`, `W_READING_BUDGET`, `E_ANALYSIS_JSON` | `core/analysis` (`E_ANALYSIS_JSON`: the analysis codec's refusal; `W_PROFILE_MISFIT` and `W_UNDECODED_GAP` are not defined: each lands with its first raiser, D59 g) |
| `E_SELF_CHECK_TILING`, `E_SELF_CHECK_REENCODE`, `E_MODULE_SIZE`, `E_SELF_CHECK_TEXT`, `E_PATH_CASE_COLLISION`, `E_PATH_INVALID`, `E_PATH_TOO_LONG` | `core/verify` |
| `E_PATH_NOT_OWNED`, `E_STALE_EDIT`, `W_UNOWNED_FILE` | `core/write-plan` (`E_STALE_EDIT` through `staleEdit`, which the shell's `applyWrites` also calls at write time, D81 b) |
| `W_C_ORDER`, `E_C_STUB_UNPLACED`, `E_C_STALE_DEFINITION`, `E_C_CONDITIONAL_STUB`, `E_C_FRAGMENT_STUB`, `E_C_MODULE_INCLUDED`, `E_C_UNSCANNABLE`, `W_C_UNSCANNABLE` | `core/reconcile` (`W_C_UNSCANNABLE` also through `unscannableWarning`, which `core/workflow/c-stubs.ts` calls for a C file of no module, D81 a; `E_C_FRAGMENT_STUB`: D83 a) |
| `E_DIR_NOT_EMPTY`, `E_STALE_CONFIG`, `E_C_DEFINITION_MOVED`, `W_C_FILE_UNUSED` | `core/workflow` (`init`'s verdict on its directory, D75 j, checked under the project lock, D77 j; `update --write` over a changed config, D75 m; the reconciliation of a project's C files, D77 a) |
| `E_RENAME_UNKNOWN`, `E_RENAME_EXISTS`, `E_RENAME_INVALID`, `E_RENAME_SKIPPED_FILE`, `W_RENAME_SKIPPED`, `E_RENAME_INTERRUPTED` | `core/workflow` (`rename`, D92, D95 c, D96 c) |
| `W_EVIDENCE_CONFLICT`, `W_LIBRARY_MODULE_DROPPED`, `W_SIGNATURE_LIBRARY_UNLISTED` | `core/workflow` (the proposal screen, `checkProposals`, §7.4, a library region `update` gives no module, and a library the ROM holds that `[signatures] libraries` leaves out, D123) |
| `I_BUILD_FLAGS_INFERRED`, `I_BUILD_FLAGS_MIXED`, `W_BUILD_FLAGS_DISAGREE`, `I_LIBRARY_BUILD_UNLOCATED`, `I_BUILD_FLAGS_DATA_RANGE`, `W_BUILD_FLAGS_DECOMPILED` | `core/workflow` (build-flag inference, `build-flags.ts`, D126, D129: the flags `init` wrote, a module whose code shows two levels, evidence that disagrees with a module's configured build, a save library's ID string no module can be tied to, and what -O0 or -O1 asks of a module without a data range) |
| `E_SIGNATURE_REFERENCES_MISMATCH`, `E_SIGNATURE_OBJECTS_UNMATCHED`, `E_SIGNATURE_MEMBER_ID_INVALID`, `E_SIGNATURE_MEMBER_DUPLICATE`, `E_SIGNATURE_MEMBER_OUTSIDE_ROM`, `E_SIGNATURE_TABLE_UNPLACED`, `E_SIGNATURE_NAME_DUPLICATE`, `W_SIGNATURE_TABLE_MISSING`, `W_SIGNATURE_TABLE_UNSIZED`, `W_SIGNATURE_MEMBER_DIFFERS`, `W_SIGNATURE_REVIEWED_UNUSED`, `E_SIGNATURE_ID_STRING_ABSENT` | `core/signatures` (the builder, `extract.ts`, §7.2; a version's ID string its reference ROM does not hold, D126) |
| `W_SIGNATURE_CONSTANT`, `W_SIGNATURE_POINTERS`, `W_SIGNATURE_AMBIGUOUS`, `W_SIGNATURE_DROPPED` | `core/signatures` (the matcher and its resolver, §7.2; `W_SIGNATURE_AMBIGUOUS` is one line per version, and a version wholly superseded by another version of its library is not reported) |
| `E_IO_READ`, `E_IO_WRITE`, `E_TOOLCHAIN_MISSING`, `E_TOOLCHAIN_FAILED`, `E_PROJECT_NOT_FOUND`, `E_PROJECT_LOCKED`, `W_STALE_LOCK`, `W_LOCKFILE_DEFERRED`, `I_GITIGNORE_EXTENDED`, `W_PROJECT_CONFIG_IGNORED`, `W_PROJECT_ROM_ABSENT` | `shell` (its own `codes.ts`, outside the core union) |
| `E_USAGE`, `E_INTERNAL` | `cli` (its own `codes.ts`, outside the core union): the diagnostic line a `--json` run prints before its summary when the command line is not usable (exit 2) or a bug stopped the command (exit 70) |
| `E_SIGNATURE_SPEC_INVALID`, `E_SIGNATURE_DATASET_UNKNOWN`, `E_SIGNATURE_TOOLCHAIN_UNBUILT`, `E_SIGNATURE_DATASET_SEALED`, `E_SIGNATURE_DATASET_INVALID`, `E_SIGNATURE_REFERENCE_SHA1`, `E_SIGNATURE_REFERENCE_INVALID`, `E_SIGNATURE_FILE_INVALID`, `W_SIGNATURE_FILE_SKIPPED`, `W_SIGNATURES_ABSENT` | `shell` (`signatures/`: reading specs, references and built files, D95 b) |

Core never throws for content: it returns diagnostics, and a config error returns all errors at once.
It throws only `RomliftInvariantError` on a broken internal invariant (exit 70). The shell wraps I/O
failures into `E_IO_*`. The CLI prints text or, with `--json`, NDJSON (one diagnostic per line, then a
summary object). Nothing prompts.

### 9.2 Logging and explain

Core has no logger. It accepts an optional `TrailSink` and a trail level, `off` by default, so a normal run stores only
rejections. Only `explain` turns the trail on; it prints the events as part of its report (with `--json`, one `explain`
line).

`explain(addr)` re-runs the analysis the user's command would run: confirm mode inside a project, so it
explains what `generate` emitted; discover mode on a bare ROM (D35). It runs once with `trail: 'full'`, keeping the events
that touch 64 KiB on each side of the address's 256-byte bucket, then keeps those that touch the bucket and the extents
that cover the address; only when such an extent leaves the window is there a second run. So the memory stays bounded,
and the usual cost is one analysis. The report (`ExplainReport`, `core/workflow/explain.ts`) is composed by layer:

- the analysis part (`core/analysis/explain.ts`): the claim, the owner with its origin and provenance, the trail events,
  and the metadata of every rule they name;
- the item and the chunk, from the model;
- the name, and whether it is the TOML's or a default;
- the signature behind the address, with its library and version. Inside a project it is read from the TOML's `from` key,
  and the matcher never runs. With `--rom` it is the settled placement that holds the address, with its `sig.*` rule, from
  matching the built files on the same discover result.

`g6.explain-coverage` asserts the composed report over goldens built only from fixtures.

### 9.3 Performance

Budget: analysis ≤ 3 s CPU per tuning ROM, `generate` ≤ 10 s and `init` ≤ 15 s on Emerald (`g3.speed-budget`). `bench
run --cpu-prof` and `bench speed` back every performance claim; [phase-2.md](phase-2.md) records the PoC's profile and
what each step gained. What keeps the analysis inside it (D13):

1. **Computed-once facts.** A `Reading` is immutable, so its `codeEnd`, `end` and extent are computed
   when it is built; reading them in a loop never iterates the instructions again.
2. **Indexed lookups.** `owner()` uses a nesting-aware interval index (`foundation/util/interval-index.ts`) and returns
   the innermost extent covering an address. The pointer index is CSR (sorted target `Uint32Array` plus offsets,
   `foundation/util/csr.ts`).
3. **One reading per epoch** (§4.2). `cache: 'epoch-reuse'` stays an internal tuning, held to the same digests.

There is no LRU, and no eviction but §4.2's one bound on candidate readings, whose verdicts stay memoised: a cache that
evicted and recomputed under newer claims would make results depend on its capacity. The analysis, the CLI and the bench
use no worker threads.

### 9.4 Memory and size

For a 32 MiB ROM: ROM 32 MiB, claim kinds 32 MiB (`Uint8Array`), two decode caches (Thumb, one byte
per halfword, 16 MiB; ARM, one byte per word, 8 MiB; 255 meaning not yet decoded), because the gap scan
decodes the same address in both modes; the pointer index under 8 MiB typical (64 MiB worst case);
readings retained for accepted functions plus the current epoch's candidates; provenance with `cites`
capped at four; rejections kept as the last one per `(addr, mode)` with a count. The model's items are
a struct of arrays (`ItemTable`, about 17 bytes per item) decoded lazily, not one object per
instruction. Canonical JSON is produced as a stream of string chunks (`foundation/formats/canonical-json.ts`)
and hashed incrementally by the shell, so no artifact is ever one string; the model's public form (encodeModel) is
NDJSON per chunk; writers produce one module's files at a time, and the check and write passes keep only paths and
digests (§6.4).

The bin's launcher (`src/shell/launcher.ts`) runs the command line in a child Node with `--max-old-space-size=1024`;
`ROMLIFT_MAX_OLD_SPACE_MIB` replaces the cap (a whole number of MiB, at least 64; D72, D128 a). `g3.large-rom` builds a
deterministic synthetic 32 MiB ROM by tiling fixture code with seeded data and runs `init` and `generate` each in its
own process under that cap, so it measures what those workflows hold under the bin's cap rather than how far V8 lets its
heap grow. It requires both to complete and their peak RSS to stay below 1,536 MiB: the largest peak recorded under the
cap when the budget was set (1,210.1 MiB, `generate`) plus 25%, rounded up to a multiple of 64 MiB (D72 b). `maxRssMiB`
is recorded, and `peakLiveHeapMiB`, the heap live after a full GC, which is what meets the cap first, is recorded only.
The bin's own commands (`explain --rom`, and `init`, `generate` and `update` in a project) take other paths than those
workflows; `bench large-rom --bin` runs each of them under the cap, recording each one's peak RSS and live heap, and
`test/local/large-rom-bin.test.ts` requires all to complete on the synthetic ROM (D70 b, D108): the discover analysis is
dropped before the confirm analysis runs, and output is streamed, waiting for stdout to drain. They also complete on the
six tuning ROMs and on a 32 MiB ROM of real code density, pokeemerald twice over, whose live heap reached 922.7 MiB when
the cap was set (D72 c, d): that ROM is measured by `bench large-rom --bin --rom`, not gated.

## 10. Testing strategy

| Kind | Where | ROM needed | CI |
| --- | --- | --- | --- |
| Unit, per module and per rule (rules on hand-assembled bytes) | `test/unit/**` | no | yes |
| Architecture: layer edges, globals allowlist, Map iteration, rule-file isolation, barrels | `test/architecture.test.ts` | no | yes |
| Golden: printer text, every writer, TOML serializer and patcher, reconciler (C in, C out), setup.sh duties, explain | `test/golden/**`; `UPDATE_GOLDEN=1` rewrites, the diff is the review | committed fixtures | yes |
| Property (seeded, no dependency): `decode∘encode` identity per row; `roundTrips` or raw for every decoded word; seed and TOML order permutation gives the same analysis digest; random legal TOML edits keep the self-checks and the link green (`g4.toml-mutations`) | `test/unit/**/*.prop.test.ts`, gates | no | yes |
| Mutation: each checker is shown to fail on an injected fault (tiling overlap, a flipped byte in a `FileEntry`, a dataset row the run no longer needs, a held-out row in `results.json`, `bench adopt` on a sealed dataset, a reconciled file whose sha1 changed, a stale digest, an illegal import) with the exact code and exit code | `test/mutation/**`, whose `inventory.test.ts` requires each phase's files | no | yes |
| Round-trip corpus against `as` | `printer.yml` | no | yes |
| Synthetic analysis and end to end | `fixtures.yml`, `packed.yml`, `test/unit/fixtures/analysis.test.ts`, `g4.e2e-fixtures` | committed fixtures | yes |
| Local: what needs real ROMs, the PoC or objdiff-cli ([test/index.md](../test/index.md) lists each file) | `test/local/**` | mostly | no |
| Real tier and real gates | `bench run`, `bench gates --tier real` | local ROMs | provenance and gate record only |

**Gates as tests.** Each `test/gates/gN.<name>.test.ts` calls `gate()` from `test/gates/gate.ts`:

```ts
export interface GateSpec {
  readonly id: `g${1 | 2 | 3 | 4 | 6}.${string}`;
  readonly phase: 1 | 2 | 3 | 4 | 6;
  readonly tier: 'ci' | 'real' | 'both';  // both: "ci and real" in §13
  readonly needs: readonly string[];      // public exports the gate calls, e.g. ['analyze', 'explain']
  readonly inputs?: readonly ('roms' | 'elfs' | 'objects' | 'poc' | 'toolchain')[];
  readonly realInputs?: GateSpec['inputs'];  // needed on the real tier only
  run(cx: GateContext): Promise<void>;    // throws on failure
}
export type Verdict = 'pass' | 'fail' | 'pending' | 'unavailable';
```

`gate()` reports `pending` when a name in `needs` is not exported yet, and `unavailable` (with the
missing input named) when an input is absent or its digest differs from the dataset's (D50). `bench gates
--require N --tier T` fails when any gate of phase ≤ N and tier T is `pending`, `fail` or `unavailable`;
its output lists every gate with its verdict, wall time and input digests. `test/gates/phase.json` holds
`{ "landed": N }`; raising it is the act that closes a phase, so a later phase can never regress an
earlier gate. Capability is detected inside the test, so the product API carries nothing for tests
(D29).

## 11. Phase-by-phase delivery

romlift was built in the phases of §1. All are closed: 1 to 4 and 6 landed, and 5 was skipped (D92), so
`test/gates/phase.json` holds 6 and every gate of every landed phase must stay green. A gate id still names its phase.
The rules for new work (branches, pull requests, who regenerates the artifact) are in [AGENTS.md](../AGENTS.md), "Phases
and Git". How each phase was split into components, which files each owned and its exit commands are history:
[roadmap.md](roadmap.md), the phase records and D39, D43.

## 12. Risks and open questions

| Risk | Effect | Mitigation |
| --- | --- | --- |
| The rules overfit the tuning ROMs | wrong splits on a new game | sealed held-out runs with ELF-checkable classifiers that cannot hide a glued function (§8.4), of which at least two ROMs must pass; the present pair is one family the tuning set holds too, so generality is not claimed before a fresh pair passes (D53, D60); `bench ablate` and `g2.rule-coverage` per rule; every rule carries `restsOn` |
| A constant or an order kept from the PoC rests on an accident of the tuning ROMs | wrong splits | every constant is a named profile field and every order profile data (D10, D12) |
| Confirm mode diverges from discover mode | `generate` splits differently from `init` | the canonical pass (§4.2); `g2.confirm-equals-discover`; `g4.generate-idempotent` on the files |
| GNU `as` versions disagree on an encoding | mismatch at first build | corpus on the CI's binutils at both alignments (`npm run corpus` on any other), raw fallback, the text-layout self-check |
| A held-out ROM gets revealed during diagnosis, or fails | it stops counting, or blocks a claim of generality | the reveal is recorded in Git; a reserve pool is named in benchmark-roms.md; accepting a failure needs an owner decision (D53) |
| No signature file is found | a new project has no library modules | still byte-exact: unrecognised library code stays in game modules as `INCLUDE_ASM` stubs, and its hand-written parts land in `asm`-only modules by the rule of §6.2 |
| Node type stripping | no enums or parameter properties; Node ≥ 24.7 | enforced by `erasableSyntaxOnly`; CI runs Node 24 |

**Decisions that need the owner.** Each open one is built with the safe default until answered; a settled one keeps its
number and names its decision, since the code and the decision log cite the numbers.

1. **Open past the first release** (D40, and D128's list, item 3). Built signature files carry masked bytes of m4a,
   libgcc and the other libraries, taken from commercial ROMs, and benchmark-roms.md forbids committing anything derived
   from ROM bytes. Default: not committed, not published, built locally. Alternative: hashed windows plus short anchors.
2. **Moot** (D92): how a migrated repository would adopt the recovered boundaries. Legacy import is not built.
3. **Open.** A border the user moves across a short Thumb branch prints that branch raw (D15). The plan says no
   branch is left raw; `init` never produces such a border. Approve the exception, or make such a border
   an error?
4. **Settled** (D60, D61): a failing `g2.held-out`. tmc was revealed and is tuned on, and the sealed pair's family
   conditions are waived (§8.4). A claim of generality still needs a fresh sealed pair of a new family (D53).
5. **Open.** Whether `[functions]` moves into an included `romlift.functions.toml` above some size (Emerald is
   about 16,000 lines). Built default: one `romlift.toml`, `[functions]` inline.
6. **Settled** (D121): the instruction set is its own package, `@match-kit/isa`.
7. **Open.** Windows: the tool only, or the scaffolded build too. Built default: neither; macOS and Linux only (D30),
   with CI on Linux only (D108).
8. **Open.** The Transmuter block in `decomp.yaml`. Built default: none is written (D106 e).
9. **Open.** Which compiler built the other Klonoa GBA games, which decides whether a second analysis profile
   belongs in release 1. Built default: the agbcc profile only (a dummy second profile keeps the seam, §4.3).
10. **Settled** (D68, D69, D72, D73): the phase-3 questions, from the objdiff gate's phase to the heap cap.
11. The decisions before the first npm release are the list "Open owner decisions before the release" of D128, which
    says which are answered. `package.json` is at 0.1.0 and no longer `private`; nothing is published yet.

## 13. Gate index

Every gate of §1, with its tier and what it asserts. "ci" gates need no local input; "real" gates need
the local ROMs and, as each declares, their ELFs, the reference objects, the PoC or the toolchain, and report
`unavailable` when one is missing. What each asserted before D127 regrouped them is in that decision.

| Gate | Tier | Asserts |
| --- | --- | --- |
| `g1.architecture` | ci | import edges of §2 (type-only imports included), globals allowlist, Map/Set iteration, rule-file isolation, barrel shape; `tsc --noEmit` passes |
| `g1.runtime-deps` | ci | `dependencies` is exactly smol-toml, zod, @match-kit/decomp-yaml and @match-kit/isa (D121); no install script, `.node` or `binding.gyp` in the production tree |
| `g1.corpus` | ci | the `as` round-trip corpus: every printed Thumb mnemonic, `bl` pair and ARM mnemonic assembles to its bytes, with per-row ARM coverage classes recorded; `assemble` equals `as` on every printed text; every PC-relative and branch form agrees with `as` at both alignments and at its offset extremes, under the shared dialect preamble |
| `g1.provenance` | ci | the source digest, gate record, family and held-out checks of §8.6 run and agree with the committed artifact |
| `g2.baseline-rows` | real | rows equal the baseline except the improvements in `accepted-diffs.json`; no stale improvement; tmc a benchmark row (rows listed with a category accepted, tp 8,631 a floor; D61 d) |
| `g2.entries` | real | the entries family of §8.4, the dataset-against-ELF check (§8.3) and the six tuning datasets by name included |
| `g2.extents` | real | the extents family |
| `g2.confirm-equals-discover` | real | §4.2: on every tuning ROM a confirm run seeded with discover's functions and entry points gives the same functions, extents, far `bl` verdicts and claims; any difference fails (D114) |
| `g2.determinism` | ci and real | two processes with a varied environment give one analysis digest |
| `g2.rule-registry` | ci | §4.1 registry checks |
| `g2.rule-coverage` | ci | every analysis rule is cited as decisive in at least one fixture trail, and `bench ablate <rule> --tier synthetic` changes at least one fixture outcome, or a decision record names why the rule stays |
| `g2.vocabulary-emitted` | ci | every miss reason and origin is emitted by some rule |
| `g2.held-out` | real (sealed) | the held-out family of §8.4 |
| `g2.speed` | real | `bench speed` within 1.5 × `baseline/speed.json` (calibrated), each ROM's analysis the median of nine serial runs, nine samples measured per ROM (D76 b, D77 g) |
| `g2.regression` | ci | `bench regression` against the merge-base passes on the committed artifacts and datasets |
| `g3.raw-link` | ci and real | the raw printer links to the SHA-1 on every fixture and every tuning ROM |
| `g3.link` | ci and real | the tiling, re-encode, module-size, text-layout and paths checks pass and the readable printer links to the SHA-1 on every fixture and on all six tuning ROMs |
| `g3.readability` | real | readability shares only increase, on every tuning ROM |
| `g3.tree-determinism` | ci and real | two processes with a varied environment give one tree digest; no generated file contains the project path |
| `g3.golden-writers` | ci | every writer's output on every fixture equals its golden |
| `g3.speed-budget` | real | the budgets of §9.3 (calibrated); the analysis budget reads the median of the first five of `g2.speed`'s nine runs (D77 f) |
| `g3.large-rom` | ci | §9.4: under the `romlift` bin's heap cap, 1,024 MiB (D68 b, D72) |
| `g4.e2e-fixtures` | ci | in a directory holding only the fixture ROM, `npx romlift init <rom> && ./setup.sh && make` ends at the SHA-1; the composite fixture's illegal border fails with `E_MODULE_BORDER`; the composite's assembly-only module builds from the fixture's own `hand.s` through `[[modules]] source`, renamed with `romlift rename`, to the SHA-1 (D109) |
| `g4.e2e-real` | real | the same command on every tuning ROM, from the source tree and from the installed tarball (the sealed ROMs' counts are `bench run --scaffold`'s, D127) |
| `g4.packed-e2e` | ci | the same command from the packed and installed tarball (`packed.yml`) |
| `g4.generate-idempotent` | ci and real | `generate` right after `init` gives an identical tree on every fixture and every tuning ROM |
| `g4.toml-mutations` | ci and real | seeded random legal TOML edits (move a module start to another legal border, rename, delete a listed function, add an override that changes the model: a `data` override over a listed function's trailing pool words, D98 d, D104 a; split a module; split an `asm` module inside it, D109) keep the self-checks and the link green; each illegal edit (unaligned start, duplicate key, bad key spelling, an odd Thumb `[functions]` key) gives its documented code and writes nothing |
| `g4.no-toml-write` | ci | `generate` never opens the TOML for writing |
| `g4.worktree` | ci and real | in a fresh `git worktree` of an initialised project, `./setup.sh` copies the ROM from the main checkout and `make` ends at the SHA-1 |
| `g4.toml-canonical` | ci | `serialize∘parse` is the identity on canonical files; patches keep comments and re-parse |
| `g4.c-data-fails-loud` | ci | §6.6 |
| `g4.multi-compiler` | ci | the multi-compiler fixture builds with two compilers from `modules.mk`; `make debug` then builds the ELF with debug information, whose bytes are the ROM's (D124); both C modules include agbcc's `<stddef.h>`, `<stdint.h>` and `<string.h>` through a project header, and `decomp.yaml`'s preprocessor line reads them too (D125) |
| `g4.cli-contract` | ci | every command runs with stdin closed; `--json` output parses line by line; exit codes follow §2.1 |
| `g6.signatures-judged` | real | the signatures family of §8.4, with the PoC's table as floor on its five ROMs (Klonoa 94/6/20/10 and so on, `bench/baseline/poc-2026-10-16.json`); on tmc the owner's floor (§8.4, D98 c) |
| `g6.signatures-rebuild` | ci and real | building twice from the specs gives identical files; the local build equals the PoC's files converted to schema 3; the library fixture's file equals its golden |
| `g6.signatures-heldout` | real (sealed) | on every sealed ROM, every placement is at an ELF `FUNC` or classified untyped, every table an `OBJECT` or a label; counts only |
| `g6.signatures-loo` | real | for each multi-reference version, rebuilding without reference R and applying it to R's ROM adds and moves no placement, and places every member another reference also has |
| `g6.no-heldout-references` | ci | no spec names a sealed dataset |
| `g6.build-flags` | real | on every tuning ROM, every object of the reference map that its Makefile builds otherwise than agbcc -O2 and that the gate requires (Klonoa's EEPROM library, old_agbcc -O1; tmc's, -O1; FE7J's five -O0 files and its SRAM library; Emerald's flash library and siirtc; sa2's and sa3's `agb_flash.o`) is given its level and compiler, no other C object is given flags, and no `init` module given flags overlaps an object built otherwise (D126) |
| `g6.ram-code-mapped` | ci and real | §6.7, with no trace (D91): a hand-written `runs_at` override, from a fixture's `ramCopy` (ci) and from `bench/overrides/klonoa.json` on Klonoa (real, `0x0804F318 → 0x03000388`), is one module spanning exactly the range at its run address, placed with `AT(...)` and `__load_<module>`, and the build reaches the SHA-1 |
| `g6.evidence-conflict` | ci | a signature proposal that contradicts the analysis or the config gives `W_EVIDENCE_CONFLICT` from `checkProposals` and changes nothing: the kept proposals are those kept without it (§7.4, D91 d) |
| `g6.explain-coverage` | ci | every analysis and `sig.*` rule id appears in at least one explain golden, all built from fixtures; `SIGNATURE_RULES` holds exactly the five `SignatureRuleId`s |
| `g6.reconciler` | ci | C in, C out goldens: add, remove, move stubs; comments and strings untouched |
| `g6.rename` | ci | identifier-only renames; refusals |
| `g6.expected-bytes` | ci and real | §6.8: every `expected/<module>.s` assembles to a target that, linked at its module's address (a `runs_at` module at its run address), equals the module's ROM range byte for byte, with every symbol where the model places it; the RAM-copy fixture runs again with its hand-written `runs_at` override (Q12 option (b), Q16 option (a), D101 b) |
| `g6.objdiff` | real | §8.4 objdiff, on every tuning ROM, each of whose readable build must link: the gated differences (D34 as the owner amended it, D102) at or below the ROM's ceiling in `bench/baseline/objdiff-ceiling.json`, itself at or below the values the gate pins (D104 b) |
| `g6.c-data-ranges` | ci | §6.6: with `data_start`, a C array replaces its slice of the ROM and the build still matches |
