# Architecture review: dispositions

> **Historical record, 17 October 2026.** The answers to the reviews of the design, before the code; how romlift works now is in [architecture.md](architecture.md),
> and later changes are in [decisions.md](decisions.md).

Four adversarial reviewers (clean architecture, plan fidelity, feasibility and performance, testing and
verification) raised 60 findings against revision 1 of [architecture.md](architecture.md) on 17 October
2026. Each is answered below; revision 2 of the architecture and the revised decisions in
[decisions.md](decisions.md) carry the changes. "Accepted, modified" means the defect is fixed, but not
exactly as the reviewer proposed; the reason for the difference is given. No finding was rejected.

| Severity | Findings | Accepted | Accepted, modified | Rejected |
| --- | --- | --- | --- | --- |
| blocker | 4 | 3 | 1 | 0 |
| major | 42 | 35 | 7 | 0 |
| minor | 14 | 13 | 1 | 0 |
| total | 60 | 51 | 9 | 0 |

| Id | Severity | Section | Disposition | Change made, or reason |
| --- | --- | --- | --- | --- |
| clean-architecture-1 | blocker | §2 dependency table, §3 diagnostics, `RawReason`, §6.6 c-stub | Accepted | `Diagnostic<C>` carries `cites` and `rule` instead of `Provenance`; codes move to a `codes.ts` per module, unioned in `core/diagnostic-codes.ts`; `RawReason` keeps encoding reasons only, the model adds `'cross-module-short-branch'` and unreached bytes become `data` items with a note; edge `core/emit → core/reconcile` added for the `c-stub` writer; type-only imports count as edges and `g1.architecture` runs the typechecker (§2, §3, §6.6, D45). |
| clean-architecture-2 | major | §9.2 ExplainReport | Accepted | `core/analysis/explain.ts` returns `AnalysisExplanation`; `core/workflow/explain.ts` composes `ExplainReport`, adding item and chunk (phase 3), name (phase 4) and signature (phase 6); `g6.explain-coverage` asserts the composed type (§9.2, D35). |
| clean-architecture-3 | major | §3.4 ModuleConfig, §6.3 modules-mk, phase 5 | Accepted, modified | `[[modules]] compiler` and `cflags`, defaulting to `[build] compiler`; an open build-compiler registry with `agbcc` and `old_agbcc` and a Makefile rule each; `modules.mk` sets per-object variables; `g4.multi-compiler` fixture (§3.4, §6.3, §6.5, D47). Not taken: `import-legacy` parsing the legacy Makefile. That parsing would be fragile, and it is not needed: Klonoa's explicit rules for m4a, eeprom and its `.include`d per-function units stay in its own Makefile, a user-owned scaffold file, and take precedence over the pattern rule. The build compiler is kept separate from the analysis profile. |
| clean-architecture-4 | major | §4.3 CompilerProfile, §4.2 PIPELINE | Accepted | Profile type moved to `core/profile/types.ts` with `number`/`boolean` fields, idioms as functions with context (`isPadding(rom, addr, next)`, `matchTableJump`, `matchFarJump`, `isPrologue`), a string-keyed registry, and the `Pipeline` of every rule order on the profile; rule files may not import `agbcc.ts` or `registry.ts`; `g2.second-profile` runs a dummy profile (§4.3, D12). |
| clean-architecture-5 | major | §7.4 evidence, §6.6 import-legacy, `analyze --evidence`, Seed | Accepted | `entry` and `symbol` fact kinds; every importer (legacy, ELF, map, trace) produces an `EvidenceSource` and `mergeEvidence` is the only route, returning seeds and `Proposal`s (`g5.evidence-merge`); `Seed` has `name`; `analyze --evidence` moved to phase 5 with `core/evidence`; all pure parsers in `foundation/formats` (§2.1, §6.6, §7.4, D3, D4). |
| clean-architecture-6 | major | §3.2 Insn, §3.3 overrides, §4.1 view, §6.2 labels, §6.3 ldscript | Accepted | `AddressMap` lands in phase 2 as the identity; the cursor reads at load addresses and computes targets in run space; `runAt` on `FunctionFact`, `Chunk` and `Module`; labels hold run addresses; the `ldscript` writer links a `runs_at` module at its run address with `AT(<load>)` and defines `__load_<module>` (§3.3, §6.7, D46). |
| clean-architecture-7 | major | §7.3 propose, §7.4 merge, init-modules, NameSource | Accepted | One `Proposal` union in `core/proposals` with a `ProposalSource`; signatures, evidence, legacy and module inference return it; `core/config/patch.ts` is the only `planPatch`; the source persists as the `from` key, read by `NameSource` and `explain`; renaming policy stays "default names only", and `rename` clears `from` (§3.4, §6.5, §7.3, D9). |
| clean-architecture-8 | major | §6.4 write-tree, DecompState | Accepted | Workflows return plans with their checks; pure `core/write-plan/plan-writes.ts` owns the roots allowlist and every ownership policy; the shell snapshots digests, calls `planWrites`, applies ops; `DecompState` is derived by the workflow from C texts the shell passes in; the hash function is injected (§3.4, §6.4, D17, D36, D44). |
| clean-architecture-9 | major | §3.3 AnalysisOptions, CommandSpec.phase | Accepted | `AnalysisOptions` (mode, seeds, overrides, trail) split from `AnalysisTuning` (worklist, cache, disabled, oracle), exported only from `romlift/internal`, outside semver; `AnalysisResult.options` records the public part only; `phase` removed from `CommandSpec`, the registry lists implemented commands (§2, §2.1, §3.3, D29, D37). |
| clean-architecture-10 | major | §4.1 WalkPolicy order, §4.2 validity order | Accepted | Every ordered list (seed, harvest, queue, walk, bl, validity, accept, claim, gap slots, region) is in the profile's `Pipeline`; registries are unordered records; `g2.rule-registry` requires each rule in exactly one slot (§4.1, §4.3, D7). |
| clean-architecture-11 | major | §3.4 Overlay, EmitContext | Accepted | `core/overlay` deleted; `buildModel(rom, analysis, config)` with names in `core/model/names.ts`; the model carries build name, module compiler and library; `EmitContext = { decomp }`; the word "overlay" is not used, RAM code is `runs_at` (§3.4, §6.3, D3). |
| clean-architecture-12 | major | §6.2 init-modules | Accepted | Module inference moved to `core/layout/infer-modules.ts`, returning module proposals, with library regions as plain input; the model → signatures edge is gone (§2, §6.2, D20). |
| clean-architecture-13 | minor | §4.1 registry, sig rules | Accepted | `defineRule({ meta, … })` in each rule file, `RULES` derived from family indexes; `core/provenance` keeps only `RuleId`, `Provenance` and trail types; signatures have their own registry in `core/signatures/rules/`, merged only for `explain` (§4.1, §7.2, D7). |
| clean-architecture-14 | minor | §3.4 Model, InsnSpec, AnalysisResult | Accepted | `Model.rom` is `{sha1, end}`; `Insn` names its row by `specId`; items in a struct-of-arrays `ItemTable`; `ModelJsonHeader`/`ModelJsonChunk` exported as the contract; `AnalysisResult` discriminated on `mode` (§3.2–§3.4, D19). |
| clean-architecture-15 | minor | §3.1 vocabulary, origins | Accepted | `EXCEPTION_CATEGORIES` moved to `bench/src/vocabulary.ts` with its test; an origin is the `origin` field of the proposing seed or gap rule's meta; `Seed.source` replaced by `Seed.rule` (§3.1, §3.3, §8.3). |
| plan-fidelity-1 | blocker | §8.4 held-out, D25 | Accepted, modified | A miss is a `label-candidate` only inside a found function whose entry is an ELF `FUNC`, when it does not open with a prologue and follows a never-returning `bl`/`swi`, or is a `b`/`bcc` target (never a `bl` target), or lies in a tiled hole or mixer range; otherwise `glued`, which fails the ROM; raw recall floor 99.46%; label candidates gated at ≤ 11 (§8.4, D25). The proposed "ELF-sized prefix agrees" condition was replaced by "F's entry is an ELF `FUNC`": the ELF size of a hand-written parent such as kleod's `SoundMainRAM` ends at the very labels being judged, so a size condition would reject the plan's own example of a label. |
| plan-fidelity-2 | major | §4.1 walk rules, §4.3 tableJump | Accepted | The parity rule is named `walk.table-nearest-pool-load`; milestone M3 replaces it with `walk.table-by-register` (register tracking back to the pool load) in its own commit with its bench diff, and deletes `lookBehindInsns` (§4.1, §4.3, §4.5, D12). |
| plan-fidelity-3 | major | §11 phase 5, g5.klonoa-switch | Accepted | The switch-over pull request is a phase-5 deliverable (roadmap 5.I); `g5.klonoa-switch` checks the pinned `switch` commit of the Klonoa repository, without the four legacy tools, building to `klonoa-eod.gba: OK`; `klonoa.sh` is the rehearsal, `g5.klonoa-rehearsal` (§6.8, D52). |
| plan-fidelity-4 | major | §6.6 import-legacy, g5.import-legacy, §12 | Accepted | Keep mode is the default (every legacy entry listed, nothing added, all categories reported); `--adopt-boundaries` applies the recovered boundaries; the adoption question is §12 item 2; the gate states counts the tool can see at commit `693ccb7` (282 inside, 1 failing validation, 183 unlisted ELF functions) in `bench/migration/klonoa-import.json`; every listed entry starts a chunk in confirm mode (§6.2, §6.6, §6.8, D51). |
| plan-fidelity-5 | major | D40, §7.4, phase 6 | Accepted | Default reversed: built signature files are gitignored, built locally by `signatures build`, not published; specs (no bytes) committed; `sig.*` explain goldens come from a self-authored library fixture; no golden contains real-ROM bytes; `npm pack --dry-run` is checked (§7.1, §8.1, §8.6, D1, D31, D40). |
| plan-fidelity-6 | major | §8.6 provenance, D27 | Accepted | The source digest covers `bench/src`, `bench/tools`, `bench/dataset`, `bench/baseline`, `test/gates`, the package and tsconfig files and the Node major version, besides `src`, specs and templates (§8.6, D27). |
| plan-fidelity-7 | major | §4.5 milestone 3, accepted-diffs | Accepted | `accepted-diffs.json` may hold only improvements; every milestone after parity must pass `bench regression --base <previous milestone>` with no exemption; stale improvements fail (§4.5, D10). |
| plan-fidelity-8 | major | §8.4 scaffold and readability, phase 3 exit, g4.e2e-real | Accepted | Phase-1 harness builds the PoC's scaffold on all five; `g3.raw-link` requires the raw printer to link on all five from the first model; readability shares computed on all five; `g4.e2e-real` covers all five tuning ROMs, sealed ROMs as counts; the readable printer keeps the plan's "three ROMs" phase-3 floor (§5, §8.4, §13). |
| plan-fidelity-9 | major | §6.3 scaffold writer | Accepted | `package.json` plus `package-lock.json` (written by `npm install --package-lock-only`, or by `setup.sh` when offline), `.gitmodules` and the `tools/agbcc` submodule at a pinned commit; `setup.sh`'s duties specified with golden tests; `g4.worktree` runs `./setup.sh` in a fresh `git worktree` that copies the ROM from the main checkout (§6.3, §13). |
| plan-fidelity-10 | major | §2.1 init | Accepted | `[dir]` defaults to the working directory, accepted when it holds only the given ROM plus `.git` and dot-files; `g4.e2e-*` run the plan's command verbatim (§2.1, §13). |
| plan-fidelity-11 | minor | §7.4 signature sets | Accepted | Serial-library signatures come from tuning references only (Emerald); `g6.no-heldout-references` refuses a spec naming a sealed dataset (§7.1, §7.4, D32). |
| plan-fidelity-12 | minor | §8.4 held-out false-entry classes | Accepted | The startup-region exclusion applies to every dataset, held-out included; per-class counts are information (§8.1, §8.4, D24, D25). |
| plan-fidelity-13 | minor | §8.2/§8.3 dataset tests | Accepted | `bench dataset-check` and `g1.dataset-elf`: `labels` rows are `FUNC` symbols inside found functions, `untyped` rows are not `FUNC`; a precondition of `g2.entries` (§8.3, §8.4). |
| plan-fidelity-14 | minor | §7, g6.signatures-rebuild | Accepted | Specs carry `reviewedNames` (member id to name, with a reason) applied by the builder; reviewing names across references is a phase-6 work item (§7.1, D31, D32). |
| plan-fidelity-15 | minor | §4.1, §5, phase 6, §8.1, D15, D24 | Accepted | (a) `reads`/`adds` in `RuleMeta`, checked by the registry test; (b) D15 re-based on the plan's printing rule, a border across a short branch is illegal for `init`, the hand-edit exception is §12 item 3; (c) the gba-kit trace API pull request is a phase-6 item (roadmap 6.C); (d) the unreferenced-leaf fixture added; (e) build time per ROM recorded in `timings.json`; (f) "library-agnostic" (§4.1, §5, §8.1, §8.4, D7, D15, D24). |
| feasibility-and-performance-1 | major | §9.3, §4.5 milestone 2, D13 | Accepted | D13's context and §9.3 now quote the measured profile; M2 is profile-driven: computed-once `codeEnd`/`end` first (keeps parity), re-measure, then `epoch-reuse` only if needed; `bench run --cpu-prof` added (§4.5, §8.5, §9.3, D13). |
| feasibility-and-performance-2 | blocker | §4.1 contracts, §4.2 PIPELINE, phase 2 package 0 | Accepted | The driver ports the PoC's control flow (`run`, `grow` with its snapshot, `fillGaps` with cursor, head, shrinking end and absorb steps, `accept`, `settle`, `valid` with its optimistic memo and intrinsic set) as code; rule contracts are predicates and proposers called at the PoC's call sites; absorption is a gap step; the view exposes the driver's validity service; only slot orders are data. Per-package isolation through lockstep against a query log that export-poc records by wrapping the PoC's methods at run time (§4.1, §4.2, §4.5, D48). |
| feasibility-and-performance-3 | blocker | §4.5 milestone 2, §9.3, D13 | Accepted | Option A: epochs (each `grow` round and `fillGaps` call) are the semantics; readings reused within an epoch as the PoC does; `epoch-reuse` across epochs only with unchanged read facts and digest equality; no capacity-bound cache (§4.2, §9.3, D13). |
| feasibility-and-performance-4 | major | §11 packages, D43 | Accepted | Per-component barrels (`src/api/<component>.ts`, `cli/commands/lists/<component>.ts`), per-family registries, per-module `codes.ts`; only the phase lead regenerates `results.json` and `speed.json`; readability scoring in its own file; roadmap.md lists disjoint file ownership per component (§2, §11, D43, roadmap). |
| feasibility-and-performance-5 | major | §8.3, §9.1 meta-tests | Accepted | Codes land with their module, so the unused-code unit test never sees a code without its raiser; the "emitted by a rule" check is the gate `g2.vocabulary-emitted` with `needs`, `pending` until phase 2 (§8.3, §9.1, D29, D45). |
| feasibility-and-performance-6 | major | §8.6, §10 gates, D27, D29 | Accepted | `bench gates --tier real` writes the gate record into `results.json`, and `provenance.yml` fails unless every real gate of a landed phase is `pass` or `historical`; digest widened; verdict `unavailable` fails `--require`; volatile fields moved to the gitignored `timings.json` (§8.2, §8.6, §10, D27, D29). |
| feasibility-and-performance-7 | major | §8.4 speed, D41 | Accepted, modified | `bench speed`: serial, warm-up, median of 5, CPU time gated, wall time informational; ratchet against `bench/baseline/speed.json`, raised only by the lead with a decision; calibration ratio for other machines. The 3 s budget is made a phase-3 gate (`g3.speed-budget`) unconditionally rather than "phase 2 if reachable, else phase 3", so the gate list does not depend on a measurement outcome (§8.4, §8.5, D41). |
| feasibility-and-performance-8 | major | phase 3/4 packages, §8.4 readability, §9.2 | Accepted, modified | Module inference without libraries and `configFromDiscover` land in phase 3 (`core/layout`); explain composed by phase (clean-architecture-2). For objdiff, the gate stays in phase 3 with a defined oracle: targets are the reference projects' own relocatable objects from their build directories (present locally for all five tuning ROMs), the base is the emitted function renamed to ELF names by address, only functions agreeing in entry and extent are scored (§6.2, §8.4, §9.2, D20, D34). |
| feasibility-and-performance-9 | major | §4.2 two modes, D8 | Accepted | Confirm mode defined: `isFunction` true for every listed entry from round 0, extent from `size` or the reading under the fixed set; `g2.confirm-equals-discover` on all five tuning ROMs in phase 2, with a `resettle` stage as the remedy if needed (§4.2, D8). |
| feasibility-and-performance-10 | major | §3.3 rejections, §3.4 Model, §6.3, §9.4 | Accepted | Streamed canonical JSON hashed incrementally; NDJSON `model --json`; struct-of-arrays items decoded lazily; last rejection per `(addr, mode)` with a count; module-at-a-time emission and two-pass checking keeping only paths and digests; `g3.large-rom` gates peak RSS < 512 MiB on a deterministic 32 MiB synthetic ROM (§3.3, §3.4, §6.4, §9.4, D19, D42). |
| feasibility-and-performance-11 | major | §4.4 determinism, banned APIs, labels, paths | Accepted | Total heap key `(addr, modeRank, ruleRank, seq)`; globals allowlist; type-checked Map/Set iteration rule; `E_PATH_CASE_COLLISION` in the self-checks; name scoping (unique per module, repeatable across modules when not referenced elsewhere, printed with `_local` macros; case-colliding file names get an address suffix) (§2, §4.4, §6.2, D5, D10). |
| feasibility-and-performance-12 | major | §8.4 held-out, §12, D25 | Accepted, modified | Datasets record a codebase `family`; two passing sealed ROMs must come from two families, one absent from the tuning set; a reserve pool is named in benchmark-roms.md. The proposed automatic `fail-accepted` landing is made an owner decision instead (§12 item 4): landing phase 2 on a failed plan gate would reinterpret the plan without the owner (§8.4, §12, D53). |
| feasibility-and-performance-13 | minor | §9.4 decode cache, owner(), limits | Accepted | Two decode caches (Thumb per halfword, ARM per word); `owner()` over a nesting-aware interval index returning the innermost extent, compared with the PoC's first-match choice on the lockstep log; settle cap is `W_SETTLE_LIMIT` keeping the last reading; `W_FIXPOINT_LIMIT` and `W_CANDIDATE_BUDGET`; invariant errors only for broken internal invariants (§4.2, §9.3, §9.4, D12). |
| feasibility-and-performance-14 | minor | §6.4 writing | Accepted | Exclusive `.romlift/lock` (`E_PROJECT_LOCKED`, stale-lock takeover), a journal written before the first op, the manifest written last; the next run finishes an interrupted one; a test injects a failure after every k-th op (§6.4, D17). |
| feasibility-and-performance-15 | minor | §2 package layout, §8.1 fixtures | Accepted | `"source"` export condition with `--conditions=source` in every npm script; fixtures compared by `.gba` bytes and the sorted ELF symbol table, with the agbcc commit and `as --version` recorded in `build.mk` (§2, §8.1, D2, D28). |
| testing-and-verification-1 | major | §6.4 self-checks | Accepted | Fourth self-check `core/verify/text-layout.ts`: every emitted file parsed back with the directive subset, laid out from its module start, compared with the ROM; `.align` padding checked; `E_SELF_CHECK_TEXT`, exit 3; `g3.text-layout` on fixtures and all five tuning ROMs (§6.4, D49). |
| testing-and-verification-2 | major | §8.4 held-out, D25 | Accepted, modified | Merged with plan-fidelity-1: the `glued` class fails the ROM; the label-candidate conditions are the plan's three meanings plus "no prologue" (the reviewer's condition (b)); cap 11 per ROM; the suppressed-split fixture must classify as `glued`. The reviewer's condition (a), "inside another ELF function's sized range", is not used: it is true for every glued function inside a found extent whose ELF neighbour is sized, so it would not separate labels from glue (§8.4, D25). |
| testing-and-verification-3 | major | §8.4 only-increase gates, §8.5 regression | Accepted | `bench regression` defaults to the merge-base, never HEAD; runs in `ci.yml` as `g2.regression` on the committed artifacts and datasets; fails on fewer true positives, a new extent mismatch, a higher raw share, a lower readability share, or a list row added without a `Bench-Exception:` trailer; stale accepted improvements fail (§4.5, §8.5, §8.6). |
| testing-and-verification-4 | major | §8.6 provenance, D27 | Accepted | Digest widened (with plan-fidelity-6); `meta.toolchain`, `meta.inputs` and `meta.families`; `provenance.yml` fails on a gated family absent for a tuning ROM and on a dataset row the artifact never judged (§8.2, §8.6, D27). |
| testing-and-verification-5 | major | §10 gates, D11, D29 | Accepted | Verdicts `unavailable` (fails `--require`) and `historical`; `gates` prints verdicts with input digests; the PoC pinned by a content digest in `bench/baseline/poc-source.json`, checked by export-poc; PoC gates become historical after phase 2; datasets carry `elfSha256` and a build note; `bench doctor-real` (§4.5, §8.2, §8.5, §10, D29, D50). |
| testing-and-verification-6 | major | §2 package layout, D2, D37 | Accepted | `g4.packed-e2e` and `packed.yml`: `npm pack`, install into an empty directory with `--ignore-scripts`, run the plan's command, expect the SHA-1, run `doctor` from the tarball; assert that `files` covers templates and that the pack lists no ROM-derived file (§8.6, §13, D2). |
| testing-and-verification-7 | major | §8.1 synthetic tier, registry test | Accepted | Negative fixtures (six), extra positive fixtures for rules no plan fixture makes decisive, a composite multi-module fixture with an illegal border; `g2.rule-coverage` requires every rule to be decisive in a fixture trail and to change a fixture outcome when ablated, or a decision record (§8.1, §13). |
| testing-and-verification-8 | major | §5 corpus, D14 | Accepted | Every PC-relative and branch form at both alignments and at its offset extremes (maximum + 1 must fall back to raw), labels in the same file, the writers' dialect preamble from `foundation/asm/dialect.ts`, per-row coverage classes recorded; `g1.context-corpus`; whole-writer context checked by `g3.text-layout` and `g3.link` (§5, D49). |
| testing-and-verification-9 | major | §8.4 signatures, D24, D31 | Accepted, modified | `g6.signatures-heldout` (sealed counts), extents gated (every proposed `size` equals the ELF size), names gated on reference ROMs. Leave-one-reference-out is restated: rebuilding without reference R and applying to R's ROM must add or move no placement and must place every member another reference also has; "the same placements" cannot hold for members only R links (§8.4, §13). |
| testing-and-verification-10 | major | §8.4 readability, D34 | Accepted, modified | The oracle is defined (pinned objdiff-cli version in the digest; targets from the reference build's objects; base renamed by address; score 0 = 100.0% and zero relocation differences; section-symbol relocations counted `unnamed-target`; a misnamed-pool-word test must fail). The gate stays in phase 3 instead of moving to phase 5, because its targets come from the reference build, not from romlift's `expected/` writer (§8.4, D34). |
| testing-and-verification-11 | major | phase 5 g5.expected-bytes, klonoa.sh | Accepted | `g5.expected-bytes` judged by the ROM (every symbol's bytes equal the ROM), Klonoa's `expected/` only a diff report excluding `.tainted` symbols; Klonoa pinned in `bench/migration/klonoa.json` and checked out with `git worktree add`, never copied (§6.8, D52). |
| testing-and-verification-12 | major | §4.2, §6.2, §6.5, phase 4 | Accepted | `g4.toml-mutations`: seeded legal edits (move a start to another legal border, rename, delete, add an override, split a module) keep the self-checks and the link green; illegal edits give their code and write nothing (§10, §13). |
| testing-and-verification-13 | minor | §4.4 determinism, D30 | Accepted, modified | Second process with another cwd and project path, `TZ=Pacific/Kiritimati`, `LANG=tr_TR.UTF-8`; no generated file contains the project path; the 32 MiB synthetic ROM in the cross-OS digest comparison; CI on Node 22.18 and 24. Not taken: shuffling directory listings under a runtime test flag, which would put test machinery in the product (D29); instead `shell/fs.ts listDir` sorts and the architecture test forbids `readdir` elsewhere (§2, §4.4, D5, D30). |
| testing-and-verification-14 | minor | §6.4, §8.3, §8.6, §10 | Accepted | `test/mutation/**` injects a fault into each checker and asserts the code and exit code; gates `g1.checks-fail` to `g4.checks-fail` (§10, §13). |
| testing-and-verification-15 | minor | R2, R8, precision floor, raw printer, D41, D28 | Accepted | `g1.runtime-deps`; the 99.7% raw-precision floor in `g2.entries`; `g3.raw-link`; `g4.cli-contract`; speed calibrated across machines; fixture builds record the agbcc commit and `as --version` (§2, §8.1, §8.4, §13, D28, D41). |

## Effects on the plan that need the owner

Four changes touch the owner's decisions and are listed in architecture §12 with their safe defaults:
signature bytes not committed (D40); `import-legacy` keeps legacy entries (D51); a hand-moved border
across a short branch prints that branch raw (D15); landing phase 2 on a failed held-out gate needs the
owner's decision (D53).

## Weaknesses of the three architecture proposals

The architecture was written from three proposals of 17 October 2026 (layered core; pipeline and artifacts; user workflows
and phase gates first), which are not in the repository, with [plan.md](plan.md) revision 26 and the proof of concept. An
earlier design review raised these weaknesses in them; each row names the decision that answered or rejected it then.

| Proposal | Weakness | Answer |
| --- | --- | --- |
| layered core | `core/project` grab-bag of seven concerns | D3 |
| layered core | `core/evidence` used for rule evidence, colliding with the plan's importers | D6 |
| layered core | `node/elf.ts`, `node/map.ts` put parsing in the shell | D4 |
| layered core | foundation folded under `core/`, shell named `node/` | D3 |
| layered core | name precedence "TOML unless default, then signature" drifts under R3 | D9 |
| layered core | no report-only discovery in `generate`; signature entries accepted as given | D8, D9 |
| layered core | `const enum`, no runtime or test strategy, mixed readonly | D2; architecture §3 (all exported types deeply readonly) |
| layered core | PoC copied into `test/oracle/`; `[analysis] disable` in the TOML | D11, D22 |
| layered core | held-out gate drops extents and code end | D25 |
| layered core | no plan for the six unreviewed rows or the misnamed category | D26 |
| layered core | readability drops objdiff score 0 | D34 |
| layered core | module inference copies `main`/`main_2`, no asm-only rule | D20 |
| layered core | `.inst.n` for cross-module branches is an unapproved reinterpretation, unmeasured | D15 (kept, counted, with a measured replacement path) |
| layered core | config, scaffold, reconcile in core against the plan's diagram | D3 |
| layered core | no C data fail-loud rule; cross-OS determinism by hand | D21, D30 |
| layered core | gates are prose | D29 |
| layered core | MinHeap worklists contradict PoC LIFO parity | D10 |
| layered core | no split of work among parallel agents | D43 |
| layered core | CI builds agbcc for every run | D28 |
| layered core | 3 s budget without a measurement plan | D41 |
| pipeline | replayable stages, `romlift diff`, stage cache (scope creep) | D18 (rejected) |
| pipeline | untyped `StageContext.options`; `render()` closures | D17; architecture §3 (`AnalysisOptions` fully typed) |
| pipeline | `core/pipeline` hub importing every module | D36 |
| pipeline | rule interfaces without `rests_on`; one file per family; no terminator interface | D7 |
| pipeline | `settle` resumes the fixpoint and changes acceptance order | D8, D10 |
| pipeline | `Evidence` rule interface against `EvidenceBundle` | D6 |
| pipeline | C-derived state inside layout | D17 (`DecompState` at emit only) |
| pipeline | thin printer section; reopens shipping signature bytes | architecture §5, D14, D15, D16; D40 (kept open because of a real conflict between two owner rules) |
| pipeline | `.align` only where proven, reversing the plan | D16 |
| pipeline | `bench adopt` refuses held-out, entries gate unpassable | D25 |
| pipeline | parity baselines in a gitignored cache | D11 |
| pipeline | phase-5 gate without a mechanism; readability without a measure | architecture §11 phase 5 (`bench/migration/klonoa.sh`); D34 |
| pipeline | signatures rebuilt, not copied | D31 |
| pipeline | missing: unreviewed debt, init chunking, `.rodata` rule, serial libraries, worktree gate | D26, D20, D21, D32, `g4.worktree` (D29) |
| pipeline | ELF parser in foundation against the plan's shell placement | D4 (kept: parsing is pure; file reading is in the shell) |
| pipeline | `explain` replays discover, not what generate emitted; ~7 s per query | D35 |
| pipeline | proposer cannot express waiting for an anchor | D7 (`GapRule` returns `{wait}`) |
| pipeline | no per-instruction data; 1 GB memory budget | D19 (span-level facts, re-decoded), D42 |
| pipeline | ascending candidates against PoC parity | D10 |
| user and phase first | config schema in the shell, core overlay depends on it | D3 |
| user and phase first | legacy parsers and scaffold rendering in the shell | D3, D4 |
| user and phase first | signatures/overlay import arrows contradict the data flow | D3 (explicit dependency table), D9 |
| user and phase first | rule families in single files | D7 |
| user and phase first | `capabilities` exported from `src/index.ts` | D29 |
| user and phase first | no text parser; `select.ts` re-implements `as` | D14 |
| user and phase first | bench may import shell; missing manifest rebuilt from owned roots | D37, D17 |
| user and phase first | 64 KiB default unmotivated | D20 (kept, now measured) |
| user and phase first | sealed held-out gate unpassable | D25 |
| user and phase first | unreviewed rows copied verbatim with no work item | D26 |
| user and phase first | objdiff gate moved to phase 5 | D34 |
| user and phase first | cross-object Thumb `b` not covered | D15 |
| user and phase first | commit-based provenance, dirty failure | D27 |
| user and phase first | serial-library and BIOS-stub signatures missing | D32 |
| user and phase first | ascending worklists contradict LIFO parity | D10 |
| user and phase first | 4 KiB page epochs too coarse; trail without memory budget | D13, D35, D42 |
| user and phase first | phase 1 front-loaded, no split among agents | D43 |
| user and phase first | signature schema 2 with ad hoc suffixes | D31 |
