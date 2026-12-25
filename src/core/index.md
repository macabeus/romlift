# src/core

The pure core. Every decision romlift makes lives here: provenance, compiler profiles, analysis and its
rules (one file per rule), proposals, layout, signatures, config, the model, reconciliation, emission,
verification, the write plan, the scaffold and the workflows.

- Bytes and plain data in, plain data out. No files, processes, clocks, hashing or environment: the
  shell injects digests and reads inputs (D3, D44).
- Only the globals of the allowlist in architecture §2; no `Map`/`Set` iteration except through
  `sortedKeys`/`sortedEntries` where the architecture requires it (D5).
- Content errors are returned as diagnostics, never thrown; each module that raises codes owns a
  `codes.ts` (D45), and `diagnostic-codes.ts` is their union.
- `workflow/` composes the other modules; nothing in core imports it (D36).

## Analysis: `provenance/`, `profile/`, `analysis/`

| Path | Responsibility |
| --- | --- |
| `provenance/` | rule ids and metadata (`rule-id.ts`), provenance and rejections (`provenance.ts`), the trail (`trail.ts`), the miss-reason and origin vocabularies (`vocabulary.ts`) |
| `profile/` | the compiler profile type (`types.ts`), agbcc's numbers, idioms and slot orders (`agbcc.ts`), the registry (`registry.ts`) |
| `analysis/types.ts` | the analysis result and options, the internal `Reading`, the view, one contract per rule kind with the per-rule assignments (D56) |
| `analysis/{address-map,pointers,limits,codes,reading,insn-lookup,codec,explain}.ts` | load/run addresses, the pointer index, safety bounds (settle and fixpoint rounds, the candidate budget, the zero-run and walk limits), diagnostic codes, the reading builder, the instruction lookup a built reading keeps, the `romlift/analysis@1` codec of the result, the analysis part of `explain` for one address |
| `analysis/walk/` | the Thumb and ARM walks (`thumb.ts`, `arm.ts`), the cursor and walk environment (`cursor.ts`), the record a walk fills (`record.ts`), the reading queries rules share (`predicates.ts`) and the paged instruction index (`insn-index.ts`) |
| `analysis/driver/` | the control flow (D48): `run`, `grow`, `fill-gaps`, `accept`, `settle`, `validity`, `epoch`, `worklist`, `confirm`, `diagnose`, `reuse`; the check of the listed seeds (`seeds.ts`), the validity of a listed extent (`listed-extent.ts`, D100) and the canonical pass (`canonical.ts`, D114); the state (`state.ts`), its derived facts (`facts.ts`), the trail and rejections (`trail.ts`), the view (`view.ts`); and `rules.ts`, the only importer of `rules/index.ts` |
| `analysis/rules/` | `define-rule.ts`, `index.ts` and one directory per family, one file per rule (architecture §4.1) |

## Project config: `config/`, `proposals/`, `layout/`

| Path | Responsibility |
| --- | --- |
| `config/schema.ts`, `config/compilers.ts` | the in-memory project config and its zod schema, with the `[functions]`, `[entry_points]` (D116) and `[symbols]` address tables; the build compilers (D47) |
| `config/{keys,parse,serialize}.ts` | the TOML outline and its address-key checks, the parser, the canonical serializer |
| `config/{patch,rename-patch}.ts` | the comment-keeping patch planner `update` writes through; the one-line patch of `rename` |
| `config/{decomp-yaml,rom-sha1,codes}.ts` | the decomp.yaml renderer and reader, the check of a project's ROM against `[rom] sha1`, the diagnostic codes |
| `proposals/types.ts` | the one proposal shape, its sources (signature, analysis, layout, build; D91 e, D126) and `sourceKey` |
| `layout/` | module inference (`infer-modules.ts`, D20, D109; its options in `types.ts`) over the legal borders, with why a start is refused (`borders.ts`), the references that bound them (`refs.ts`), the assembly-only ranges (`asm-only.ts`), the listed entries and their extents (`entries.ts`), the tiling (`tiling.ts`) and the border alignment (`align.ts`) |
| `layout/module-proposals.ts` | the runs_at borders and library modules a project lacks (`planRunsAtBorders`, `planLibraryModules`, `regionsWithoutModule`), with infer-modules.ts's `freeModuleName` the one naming rule (D95 b) |

## Model and emission: `model/`, `emit/`, `verify/`, `write-plan/`

| Path | Responsibility |
| --- | --- |
| `model/` | the frozen model (`types.ts`), `buildModel` (`model.ts`) with its parts and codes (D62 b), the struct-of-arrays item table and `itemAt` (`item-table.ts`), labels per module (`resolver.ts`), the paths writers and checks share and the chunk-file readers of a tree on disk (`paths.ts`), the NDJSON codec (`codec.ts`) |
| `model/c-unit.ts`, `model/c-data-assert.ts` | the C units (stub chunks, compile settings, the stub assembly) and the C-data ASSERT lines |
| `model/extents.ts` | the least extents of the unsized work-RAM symbols, from the accesses Thumb code makes through their addresses, and `W_POOL_WORD_PAST_SYMBOL` (D110) |
| `model/symbols.ts`, `model/labels.ts` | the default `gUnk_<ADDR>` symbols of the work-RAM pool words nothing names, and function labels global unless their name repeats (D111) |
| `emit/` | the emission stream's data and writer contract (`tree.ts`), `emitTree` (`emit-tree.ts`), the text the chunk-file and unit-file writers share (`unit-text.ts`), the printer (`print/`) and one file per writer (`writers/`, registry in `writers/index.ts`) |
| `verify/` | the self-checks (tiling, re-encode, module size, text layout, paths), the verdicts of the link and assemble checks (`toolchain.ts`) and their report (`report.ts`) |
| `write-plan/` | the write policy, with the one staleness rule of an edit (`plan-writes.ts`: `staleEdit`, read by the shell at write time too), its types and owned roots (`types.ts`), the manifest and journal codecs, and the write plan of a project or an empty directory (`project-plan.ts`) |

## The user's sources: `reconcile/`, `scaffold/`

| Path | Responsibility |
| --- | --- |
| `reconcile/` | the C tokenizer (`c-tokens.ts`), the file-scope scanner, `compiledDefinitions` and the include resolution (`c-scan.ts`), the INCLUDE_ASM planner (`include-asm.ts`), text edits (`text-edit.ts`) and their codes |
| `reconcile/rename-tokens.ts`, `reconcile/rename-asm.ts` | identifier-only renames, in C and in a module's hand-written assembly source (D109) |
| `scaffold/` | the scaffold's variables and placeholders (`vars.ts`) and its rendering (`render.ts`) |

## Library signatures: `signatures/`

| Path | Responsibility |
| --- | --- |
| `signatures/{schema,spec}.ts` | the schema-3 signature file, the placement and the rule ids; the committed spec and `isLibraryName`; their zod validators (`parseSignatureFile`, `parseSignatureSpec`, D95 d) |
| `signatures/{zod-helpers,issues,sealing}.ts` | the zod building blocks both validators share, the refusal text of their first issue, and `isSealedDataset` (the one sealing rule, D32) |
| `signatures/extract.ts` | the builder's pure part |
| `signatures/{match,resolve,policy,propose}.ts` | the matcher, overlap resolution, their numbers and rule order, and the proposals |
| `signatures/rules/` | the five placement rules, one file each, with their registry (`SIGNATURE_RULES`, the metadata; `PLACEMENT_RULES`, the rules match.ts runs) and the state they share (`state.ts`) |
| `signatures/library-ids.ts` | the ID strings of Nintendo's save-memory libraries, which name a library and its version without a signature file (D126) |
| `signatures/codes.ts` | the builder's and the matcher's diagnostic codes |

## Workflows: `workflow/`

| Path | Responsibility |
| --- | --- |
| `types.ts`, `codes.ts` | the project inputs and plans, the `CheckProposals` contract; the diagnostic codes |
| `discover.ts`, `config-from-discover.ts` | the analysis of a bare ROM and the in-memory config of that run (D62 c) |
| `init.ts`, `init-config.ts` | `init`'s plan and directory verdict; the config it writes |
| `build-flags.ts` | the compiler and flags each C module was built with, inferred from the ROM for `init` and `update` (D126) |
| `generate.ts`, `c-stubs.ts` | `generate` and `generateProject`; the C stubs reconciled with the model |
| `update.ts` | `update`'s proposals and the patch of romlift.toml |
| `rename.ts` | `planRename` and `renameModelNames` (D95 c) |
| `explain.ts` | the report on one address: analysis, item and chunk, name, signature |
| `proposals.ts`, `signature-layer.ts` | the proposal screen (`checkProposals`); the signature layer of `init`, `update` and `explain` (`signaturesOver`, `signatureLayer`, `foldSignatures`, `updateProposals`, the library-module notes, `signatureNotes`; D95 b) |
| `verify.ts` | the toolchain plan and the report of the tree checks the gates run (D108) |
