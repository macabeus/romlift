# src

The romlift package: four layers, each allowed to import only the layers below it (architecture §2).

| Directory | Responsibility |
| --- | --- |
| `foundation/` | Code with no project knowledge (one recorded exception, `util/project-files.ts`): ROM bytes, romlift's reading of the instruction set, the assembler dialect, file-format parsers, the `as` round-trip corpus, the diagnostic mechanism, utilities. Imports nothing outside `foundation/` but the package `@match-kit/isa`; no other npm package, no `node:*`. |
| `core/` | The pure core: provenance, profiles, analysis, layout, model, emission, verification, config, signatures, proposals, reconcile, scaffold, write planning and the workflows that compose them. Plain data in, plain data out; only allowlisted globals. |
| `shell/` | The only code that touches files, processes, hashing or the environment, the bin's launcher included. It reads inputs, calls one workflow and applies the plan the core returned; it decides nothing. |
| `cli/` | The package's bin, argument parsing, the command registry, one file per command (`init`, `generate`, `update`, `rename`, `explain`), and the text and NDJSON reporters. |
| `api/` | The barrels the entry points are made of: one file per component, only re-exports (D43). |

The entry points contain only `export * from './api/<component>.ts'` lines, and each barrel belongs to exactly one of
them (`npm run lint` checks both).

## `index.ts` (`romlift`): the pure library, browser-safe

| `api/` barrel | Exports |
| --- | --- |
| `rom.ts`, `isa.ts`, `formats.ts` | spans, the ROM value and its header, the memory map, diagnostics, hex and sorting helpers; romlift's reading of the instruction set; the ELF, GNU map and canonical JSON code |
| `vocabulary.ts`, `profile.ts` | the closed vocabularies; the compiler profiles, rule ids, provenance and its trail |
| `analysis.ts`, `analysis-codec.ts` | `analyze`, its result types and the address map; the analysis' JSON form |
| `workflow-discover.ts` | `discover`, and `explain` over a bare ROM |
| `config-types.ts`, `config.ts` | the config, proposal and layout option types, `validateConfig` and the build compilers; parsing, serialising and patching `romlift.toml`, and `decomp.yaml` |
| `layout.ts`, `model.ts` | module borders, module inference and `configFromDiscover`; `buildModel`, the model's types and readers, the project's paths |
| `emit.ts`, `verify.ts`, `write-plan.ts` | `emitTree`, the emission stream's types and the dialect; the self-checks, their report and the assembly text they lay out; `planWrites`, the manifest and the journal |
| `workflow-generate.ts` | `generate` over a ROM and a config, `initModel` and `generateFromRom` over a bare ROM, `freshTreePlanInputs` |
| `one-shot-types.ts`, `workflow-one-shot.ts` | the inputs and plans of the project workflows; `init`, `generateProject`, `updateProject`, `explainProject` and the helpers their commands share |
| `scaffold.ts`, `reconcile.ts` | the scaffold renderer; the C tokenizer and scanner, the `INCLUDE_ASM` planner and the C stubs |
| `signatures-types.ts`, `signatures-build.ts`, `signatures-match.ts` | the signature file and spec with their validators; `extractSignatures`; `matchSignatures`, `resolvePlacements` and `proposeFromSignatures` |
| `proposals.ts` | `checkProposals` (the proposal screen), the signature layer of `init`, `update` and `explain --rom`, and the planning of library modules and `runs_at` borders |
| `build-flags.ts` | build-flag inference: the compiler and flags a C module's code shows, and the save-memory libraries' ID strings (D126) |
| `rename.ts` | `planRename` and its parts |

## `node.ts` (`romlift/node`): the file-backed part

| `api/` barrel | Exports |
| --- | --- |
| `files.ts`, `toolchain.ts` | file reads, the atomic write, hashing, `readRom`; finding and running `as` and `ld` |
| `project.ts` | `applyWrites`, the disk state, the project lock, `writeFreshTree`, and `runToolchainChecks`, which assembles and links a tree to check it (the gates' tree checks, D106 a, D108) |
| `config-files.ts`, `scaffold-files.ts`, `one-shot-files.ts` | `loadConfig`, `saveConfig` and `locateProject`; the package's templates; reading a project's inputs and writing what `init` and `generate` plan |
| `signatures-files.ts`, `rename-files.ts` | `buildSignatures` and locating the built signature files; `rename` on a project |

## `internal.ts` (`romlift/internal`): outside semver

Only the bench and the tests import it.

| `api/` barrel | Exports |
| --- | --- |
| `corpus.ts` | the `as` round-trip corpus: its run, threshold, summary and inputs digest |
| `internal-analysis.ts`, `analysis-explain.ts` | the tuned analysis, the rule registry, `defineRule`, `diagnoseMisses`, `makeReading`; the analysis part of `explain` |
| `internal-emit.ts`, `internal-signatures.ts` | the raw printer and `defaultSpellingAddress`; the signature placement rules, the matcher's policy and the sealing rule |
