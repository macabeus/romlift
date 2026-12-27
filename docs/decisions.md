# romlift decisions

Architecture decision records for [architecture.md](architecture.md), which describes how romlift works now. A record
states the context, the decision, its consequences and the alternatives rejected, as they stood when it was made.
Records are not rewritten: a later record wins over an earlier one, and a superseded record carries a short pointer to
what replaced it. A new decision is a new record at the end of this file.

To find a record, search for its number or for the headings (`grep '^## D' docs/decisions.md`):

| Records | About |
| --- | --- |
| D1 to D53 | the design of 17 October 2026, before the code. Their **Revision** paragraphs cite the findings of that day's adversarial reviews, which [architecture-review.md](architecture-review.md) lists |
| D54, D55 | phase 1, the decoder |
| D56 to D61 | phase 2, the analysis |
| D62 to D73 | phase 3, the emission |
| D74 to D90 | phase 4, the one-shot scaffold |
| D91, D92 | the gba-kit trace dropped; phase 5 (legacy import, the Klonoa migration) skipped |
| D93 to D105 | phase 6: signatures, code run from RAM, `rename`, objdiff |
| D106, D107 | the final review |
| D108 onward | changes after the six phases, one subject per record |

Names that changed after a record was written are not corrected in it. Records before D108 name commands that it removed
(`analyze`, `verify`, `model`, `doctor`, `signatures`) or renamed (`analyze --update` is `update`; `signatures build` is
`npm run signatures -- build`). Records before D92 give work to a phase 5 that never ran, and records before D127 name
gates it removed or folded; architecture §13 lists the gates that exist.

---

## D1. One npm package with four entry points

**Amended by D121 c** (the instruction set is the package `@match-kit/isa`; `romlift/isa` is gone and three entry points remain) and
**D106 b** (the package ships no signature spec).

**Context.** The plan asks for one package. gba-kit may share the decoder. asmlift and Mizuchi need the
model without parsing `.s` files, and a scaffolded project pins one version. The bench needs tuning knobs
that must not become public API.

**Decision.** One package `romlift` with exports `romlift` (pure API), `romlift/node` (file-backed API),
`romlift/isa` (instruction set) and `romlift/internal` (analysis tuning and the lockstep oracle, outside
semver, D37). Templates and signature specs ship in the package; built signature files ship only if the
owner approves (D40).

**Consequences.** One version pin fixes analysis, printer, signature specs and templates together.
`foundation/isa` imports nothing outside `foundation`, so extracting it later is mechanical.

**Revision (17 October 2026, findings clean-architecture-9, plan-fidelity-5).** Added `romlift/internal`
and stopped shipping built signature files by default.

**Rejected.** Separate packages now (two pins that drift; frozen APIs between layers that change together
through phase 4). A single `"."` export that mixes pure and file code (breaks browser use and hides the
layer boundary).

## D2. Node 24 type stripping, `node --test`, no build step in development

**Amended by D115** (the engines floor is Node 24.7) and **D128 b** (CI runs the newest Node 24 and 24.7.0).

**Context.** Node 24 runs TypeScript by stripping types. The PoC uses `tsx` and constructor parameter
properties. One proposal used `const enum`, another vitest and fast-check. Node refuses to strip types
under `node_modules`, so an installed package must run built JavaScript.

**Decision.** `erasableSyntaxOnly`, `verbatimModuleSyntax`, `rewriteRelativeImportExtensions`; tests
run with `node --test`; `tsc` typechecks and builds `dist/` for publishing. Every export has a
`"source"` condition pointing at `src/*.ts` and a `"default"` condition pointing at `dist/*.js`, and every
npm script and CI job runs Node with `--conditions=source`. No `enum`, `namespace` or parameter
properties: closed sets are `as const` objects or literal unions. Seeded property tests use an in-repo
PRNG. `engines.node` is `>=22.18`, and CI runs Node 22.18 and 24.

**Consequences.** Zero runtime or test framework dependency beyond TypeScript itself; the PoC's classes
are rewritten, not copied. Development and the bench never need a build, while an installed package runs
`dist/`, which `g4.packed-e2e` proves from the tarball.

**Revision (17 October 2026, findings feasibility-and-performance-15, testing-and-verification-6,
testing-and-verification-13).** The first version said "no build step" without saying how the package
self-reference used by the bench resolves, and tested only one Node version. Added the `source`
condition, the packed end-to-end gate and the Node matrix.

**Rejected.** `tsx` (an extra loader for what Node does natively), vitest and fast-check (dependencies
for features `node:test` and a 20-line PRNG cover), `const enum` (not erasable). Exports pointing at
`src/*.ts` (break every consumer, since Node will not strip types under `node_modules`). A package.json
`imports` alias for the bench only (the gates would still not test what users install).

## D3. Four layers named as in the plan; each plan module split into a pure part and an I/O part

**Amended by D91 and D92**: `core/evidence`, `core/legacy`, `shell/evidence` and the Luvdis cfg, ldscript, thumb-alias and
trace parsers are not built.

**Context.** The plan's diagram puts `config`, `scaffold`, `reconcile` and `evidence` in the shell
layer, and states "files are touched only in the shell layer; the core is pure". Those modules contain
mostly pure logic (schema validation, template rendering, tokenizing, parsing). One proposal put all of
it in one `core/project` grab-bag; another left parsers and the config schema in the shell, so the core
would import a shell type.

**Decision.** Layers `foundation`, `core`, `shell`, `cli`. Each plan module is split by purity:
`core/config` with `shell/config`; `core/scaffold` with `templates/` and `shell/project/templates.ts`;
`core/reconcile` with the `edit` operations of `core/write-plan`, applied by `shell/project`; every pure
file-format parser in `foundation/formats` (ELF, GNU map, canonical JSON, Luvdis cfg, ldscript symbols,
thumb aliases, trace JSON) with `shell/evidence` reading the files; `core/legacy` mapping legacy files to
evidence facts; `core/evidence` (facts and merge). Small single-concern core modules hold what several
consumers share: `core/proposals` (the proposal union), `core/layout` (legal borders, module inference,
the config built from a discover run), `core/profile` (the compiler profile type and registry) and
`core/write-plan` (the write policy). There is no overlay module. The dependency table of architecture §2
fixes every allowed edge.

**Consequences.** The plan's rule holds exactly: logic is testable on in-memory strings and bytes, and
the shell only moves bytes. `RomliftConfig` lives in `core/config`, below every module that needs it.
Format parsers have one home. The diagram's placement is deviated from in letter, not in intent.

**Revision (17 October 2026, findings clean-architecture-5, -8, -11, -12).** Parsers had three homes
(`foundation/formats`, `core/legacy`, `core/evidence/trace-json.ts`); they now have one. Write policy
moved out of the shell into `core/write-plan`. `core/overlay` was a single-caller pass-through and its
name collided with the community's term for RAM-loaded code; it is deleted. Module inference moved out
of `core/model` into `core/layout`, removing the model's edge to signatures.

**Rejected.** A `core/project` module holding seven concerns (low cohesion). Parsers and the config
schema in the shell (logic in the I/O layer). Folding `foundation` under `src/core/` and calling the
shell `node/` (vocabulary drift from the plan). Keeping `core/overlay` (two sources for names and
modules in every writer).

## D4. ELF, map and canonical JSON parsers are pure foundation code

**Amended by D91 and D92**: only the `elf`, `gnu-map` and `canonical-json` parsers exist; there is no `shell/evidence`.

**Context.** The bench, the signature builder and evidence import all parse ELF and GNU ld map files.

**Decision.** Every pure parser of a file format lives in `foundation/formats/` (`elf`, `gnu-map`,
`canonical-json`, from phase 5 `luvdis-cfg`, `ldscript-symbols` and `thumb-aliases`, from phase 6
`trace-json`); each takes `Uint8Array` or `string`;
`shell/evidence/read-*.ts` only read files and call them.

**Consequences.** Parsers are unit-tested on committed fixture ELFs; the plan's `evidence` module
becomes "read files (shell) + parse (foundation) + facts (core)".

**Rejected.** `node/elf.ts` in the shell (pure logic leaking into I/O). Parsers in `core/evidence`
(the bench and signature builder would import an evidence module for a file format).

## D5. Layer rules enforced by a test using the TypeScript compiler API, with a globals allowlist

**Context.** R7 demands lint-enforced layer rules. Options: dependency-cruiser, ESLint, or a test. A
denylist of banned identifiers misses `crypto`, `Intl`, `globalThis`, timers and argument-less sorts,
and iteration order of a `Map` silently becomes output order.

**Decision.** `test/architecture.test.ts` parses every import of `src/`, `bench/src/` and `test/gates/`
with the TypeScript compiler API and checks each edge, type-only imports included, against the table of
architecture §2; it also runs the typechecker. Under `foundation` and `core`, every identifier that
resolves to a global must be on the allowlist of architecture §2, and `localeCompare`,
`toLocaleString` and an argument-less `.sort()` fail. A type-checker pass fails when `core/analysis`,
`core/model`, `core/emit`, `core/layout` or `core/signatures` iterates a `Map` or `Set` except through
`sortedKeys`/`sortedEntries`. In the shell, only `shell/fs.ts` may call `readdir`, and it sorts. A rule
file importing another rule file, `core/profile/agbcc.ts` or `core/profile/registry.ts` fails.

**Consequences.** No extra dependency or config format; the rules are TypeScript data next to the
test; a violation fails `npm test` and CI.

**Revision (17 October 2026, findings feasibility-and-performance-11, clean-architecture-1,
clean-architecture-4, testing-and-verification-13).** Replaced the denylist with an allowlist; added the
Map iteration check, the sorted directory listing, and the rule-to-profile restriction; stated that
type-only imports are edges. The review's proposal to shuffle directory listings under a runtime test
flag was not taken: a test flag in the product is what D29 rejects, and a single sorted `listDir`
removes the variable instead of testing it.

**Rejected.** dependency-cruiser (an extra dependency and a `.cjs` config, and it cannot ban globals).
ESLint `no-restricted-imports` (per-directory config sprawl). A denylist (incomplete by construction).

**Revision (15 November 2026, D117).** The rules are ESLint rules now: the edges eslint-plugin-boundaries policies in
`lint/edges.ts`, the globals allowlist and Map rule romlift's own ESLint rules in `lint/plugin.ts`, the members
built-in rules, all in `eslint.config.js`; `test/architecture.test.ts` runs ESLint and the typechecker. The rules
themselves are unchanged.

## D6. "Provenance" for rule records, "evidence" for external facts, "accept" for the acceptance rules

**Amended by D91 e**: `core/evidence` and its types are not built. The naming rule stands.

**Context.** The plan uses "evidence" for the importers of traces, ELFs, maps and cfgs, and also for
one row of its rule table ("Evidence: a valid candidate starts where accepted bytes end…"). Two
proposals named a rule registry `core/evidence` or a rule interface `Evidence`, then needed another
word for the importers.

**Decision.** `core/evidence` and `EvidenceFact`/`EvidenceSource` mean external facts only. A rule's
record of a decision is a `Provenance`, kept in `core/provenance` with the rule registry, rejections
and the trail. The plan's "Evidence" rule family is the `accept.*` family (`AcceptRule`).

**Consequences.** Each word has one meaning across layers. `explain` prints "accepted by
`accept.prologue-and-loaded`", never "evidence" for a rule.

**Rejected.** Keeping "evidence" for both (two meanings in one codebase). `core/trail` for the
registry (the registry is more than the trail).

## D7. One file per rule, metadata in the rule file, and every order in the profile

**Context.** The PoC's `Analyzer` mixes walking, judging, scheduling and bookkeeping in `if` chains
switched by environment variables. The first version kept rule metadata in `core/provenance/rules.ts`,
implementations in rule files, registration in `rules/index.ts` and only part of the order in a
`PIPELINE` constant, so the order of walk policies, validity checks and accept rules came from registry
import order.

**Decision.** Every rule is one file `core/analysis/rules/<family>/<name>.ts` exporting a value built by
`defineRule({ meta, kind, … })`. `RuleMeta` carries `id`, `summary`, `restsOn`, `recovers`, `reads`,
`adds` (the plan: "each pass declares what it reads from the model and what it adds") and, for seed and
gap rules, `origin`. Each family's `index.ts` exports an unordered record; `rules/index.ts` concatenates
them. Every ordered list lives in the profile's `Pipeline`: `seed`, `harvest`, `queue`, `walk`, `bl`,
`validity`, `accept`, `claim`, the gap slots and `region`. A registry test requires every rule to sit in
exactly one slot. Signature placement rules have their own registry in `core/signatures/rules/`, merged
with the analysis registry only for `explain`. A rule file never imports another rule file.
`bench ablate <rule>` re-runs without one rule.

**Consequences.** About 60 small files with one unit test each. Adding a rule touches its file, its
family index and one profile slot. Reordering is a diff of profile data, and nothing depends on import
order. `core/provenance` keeps only the `RuleId`, `Provenance` and trail types.

**Revision (17 October 2026, findings clean-architecture-10, -13, plan-fidelity-15a).** Moved metadata
into the rule file, made every order explicit profile data, added `reads`/`adds`, and gave signatures
their own registry.

**Rejected.** One file per family (the most complex PoC logic stays in one growing file). Untyped
proposer interfaces. Rules with no rationale field. Order by registry position (hidden, changes bench
rows on an import reorder).

## D8. One driver, two modes: `discover` and `confirm`

**Context.** The plan: "every function entry is listed" in the TOML, and "discovery still runs on every
`generate`, but only to report". Treating TOML entries as just another seed lets a tool upgrade add or
drop a split silently. In the PoC a reading stops at an accepted function and a `bl` is a call when its
target is accepted, so both depend on what has been accepted when the reading is taken.

**Decision.** `discover` (analyze, init, analyze --update, bench) accepts what the rules accept.
`confirm` (generate, model, verify, explain in a project) seeds exactly the TOML's `[functions]`, and
`isFunction(a)` is true for every listed entry from round 0. A listed entry's extent is its TOML `size`
when given, else its reading under that fixed set, cut at the next listed entry that is not a label.
A listed entry that fails validity is honoured (`W_LISTED_INVALID`); harvest and gap rules run and their
acceptances become `UnlistedFinding`s and `W_UNLISTED_FUNCTION` without claiming anything.
`g2.confirm-equals-discover` compares the two on all five tuning ROMs in phase 2; if they differ, a final
`resettle` stage in discover, run in both modes, is the remedy.

**Consequences.** The split of a project changes only through a TOML edit, and the equivalence of the
two modes is proven in the phase that builds the driver, not two phases later.

**Revision (17 October 2026, finding feasibility-and-performance-9).** The first version left
`isFunction` undefined in confirm mode and tested confirm only at phase 4 through
`g4.generate-idempotent`. Added the definition and the phase-2 gate.

**Rejected.** Config entries as ordinary seeds in one mode (silent split changes). A `settle` stage that
resumes discovery with seeds (reorders acceptance inside the phase-2 port).

**Revision (18 October 2026, the owner's answer to Q3, D61 e).** The `resettle` stage was built and measured
(`f287b0d`); it changes rows on every other tuning ROM and on the sealed pair, so it was reverted
(`af0f75c`) and tmc's six differences of Q3 are a known phase-2 limitation the gate prints.

**Revision (15 November 2026, D114).** The canonical pass replaces `resettle`: in both modes every reading is taken
again under the final function set, with inner labels passing through and branches judged by where the boundary
entries lie, so confirm equals discover on every tuning ROM and the known limitation is gone.

## D9. One proposal shape; the TOML decides and records the source

**Amended by D91 and D92** (no evidence or legacy source: a persisted `from` names a signature) and **D126** (a `build` source,
never persisted).

**Context.** The PoC applies signatures at every `generate` and rewrites the TOML. The first version of
this architecture had three proposal shapes (a TOML patch from signatures, seeds and overrides from
evidence, module configs from inference) and kept the source only as a TOML comment, so `explain` could
not say where a name came from without re-running the matcher.

**Decision.** Signatures, evidence, legacy import and module inference all return `Proposal[]`
(`core/proposals`), each with a `ProposalSource`. `core/config/patch.ts` is the only `planPatch(text,
config, proposals)`; `init` folds proposals into the config it serialises. A persisted source is a
`from` key (`from = "sig:m4a@2001"`, `"evidence:trace"`, `"legacy"`), data rather than a comment.
`NameSource` carries it, and `explain` reads it. `analyze --update --write` renames only entries that
still carry a default name; `rename` removes `from` because the name is then the user's. `generate`
never loads signatures or evidence.

**Consequences.** The TOML is the single source of decisions and of their provenance; labels cannot
drift; a rename survives every run; signatures no longer import the config module.

**Revision (17 October 2026, finding clean-architecture-7).** Replaced the comment `# m4a 2001` with the
`from` key and unified the proposal shapes.

**Rejected.** Precedence "TOML unless default, then signature" at generate time (drift, R3 conflict).
Applying signatures at generate and writing the TOML (R3 violation). Renaming by recorded source
(a hand rename that kept `from` would be overwritten).

## D10. Port semantics first under the PoC's LIFO order, then switch order in one commit that may only improve

**Context.** The PoC's worklists use `work.pop()` (LIFO). Proposals said both "worklists are ascending"
and "parity with the PoC", which cannot hold at once.

**Decision.** `AnalysisTuning.worklist` is `'poc-lifo' | 'ascending'` (internal API). Phase 2 reaches
parity under `'poc-lifo'`; milestone M4 switches the default to `'ascending'`, a min-heap whose key is the
total order `(addr, modeRank, ruleRank, seq)`, and enables the property test that permutes seed and
TOML order. M3 (register-tracked table jumps), M4 and every later rule change must pass `bench regression
--base <previous milestone>` with no exemption; `bench/baseline/accepted-diffs.json` may record only
improvements against the PoC baseline (a row removed, an extent that now agrees), each with commit and
reason, and an improvement that no longer differs from the baseline fails as stale. `'poc-lifo'` is
deleted before phase 2 lands.

**Consequences.** "The refactor broke something" and "the order changed something" are separate,
reviewable events, and neither can trade a regression for an improvement. Ties are ordered, so the heap
implementation cannot choose an origin.

**Revision (17 October 2026, findings plan-fidelity-7, feasibility-and-performance-11).** The first
version accepted every moved row with a reason, a third exception channel the plan does not have, and
left heap ties unordered.

**Rejected.** Ascending from the start (parity unprovable). Keeping LIFO forever (results depend on seed
insertion order). Accepting any moved row with a reason (contradicts "raw numbers only improve").

## D11. A frozen results baseline and local PoC dumps, not a copy of the PoC in the repository

**Amended by D127 e**: tmc's PoC row is committed in `bench/baseline/poc-dump-rows.json`, and no gate or `bench run` reads a dump.

**Context.** One proposal copied the PoC sources into `test/oracle/`; another exported baselines to a
gitignored cache nobody else could review.

**Decision.** `bench/baseline/poc-2026-10-16.json` (the PoC's `results.json` rows) is committed.
`bench/tools/export-poc.ts`, run with the PoC's own `tsx` from its read-only checkout, writes the
PoC's runs to the gitignored `bench/.local/poc/`; the sha256 of each parity view is committed in
`bench/baseline/poc-digests.json`. Differential checks against the PoC's decoders run in
`test/local/` when `ROMLIFT_POC` is set.

**Consequences.** No throwaway code in the clean repository; the equivalence bar is reviewable (rows)
and reproducible (digests) by anyone with the ROMs. The dumps stay local because they are derived
from ROMs.

**Rejected.** `test/oracle/` copy (commits throwaway code). Uncommitted baselines (not reviewable).

## D12. Compiler knowledge is a profile: named fields, idioms as functions, order as data

**Amended by D127 b**: the dummy-profile check is in `test/unit/fixtures/analysis.test.ts`, not a gate.

**Context.** The PoC spreads constants through `analysis.ts` (`FAR_MIN = 1536`, a 40-instruction table
look-behind, `0x400`, `2048`, `0x10000`, `extent >> 4` with a floor of 8, a 4,096-byte backward window,
16-word ARM front pools, slack 3, pointer-table run 3, a 600-round settle cap). The first version typed
these fields as literals (`minDistance: 1536`), so no second profile could typecheck, put the profile
type inside the analysis where the model could not read alignment, and kept the PoC's table look-behind
under the plan's name for register tracking.

**Decision.** `core/profile/types.ts` defines `CompilerProfile` with `number` and `boolean` fields
(`farJump`, `tableJump`, `density`, `gapScan`, `pointerTableRun`, `tinyFunctionInsns`, `alignment`,
`misfitThreshold`), the `Pipeline` of every rule order (D7), and idioms as functions over context
(`isPrologue`, `isPadding(rom, addr, next)`, `matchTableJump(insns, cursor, rom)`, `matchFarJump`).
`ProfileId` is a string key of `core/profile/registry.ts`; `agbcc` ships. Rules read the profile only
through the view. The parity rule is named for what it does, `walk.table-nearest-pool-load`; milestone
M3 replaces it with `walk.table-by-register`, which tracks the register that reaches `mov pc`/`add pc`
back to its pool load, and deletes `lookBehindInsns`. Safety bounds that are not compiler knowledge live
in `core/analysis/limits.ts` and raise diagnostics (`W_SETTLE_LIMIT` keeps the last reading, as the PoC
does); invariant errors are reserved for broken internal invariants. Signature matching constants live
in `core/signatures/policy.ts`. `g2.second-profile` runs a dummy profile with other numbers and another
validity order on every fixture.

**Consequences.** A second compiler profile is a new object, not a code search; changing a constant is a
one-line diff with its bench diff; the plan's table-jump rule is actually implemented.

**Revision (17 October 2026, findings clean-architecture-4, plan-fidelity-2,
feasibility-and-performance-13).** Widened the types, moved the type below the analysis, made the
idioms functions, added the registry and the dummy-profile gate, renamed the parity table rule and
scheduled register tracking, and turned the settle cap from a crash into a diagnostic.

**Rejected.** Constants inline in rules (invisible to review). A TOML `[analysis]` table for them
(per-project tuning hides overfitting, see D22). Literal-typed fields (a profile in name only).

## D13. Performance from the measured hotspot first; epoch semantics; no capacity-bound cache

**Context.** The first version assumed the PoC's 19 s on sa3 came from `forgetCandidates()` dropping
readings each round, and planned dependency-tracked readings in 256-byte buckets, anchor subscriptions
and a 50,000-entry LRU, with "the same digests" as the wholesale mode. The review profiled the PoC with
`node --cpu-prof`: on sa3, 17.35 s of 18.6 s is `looksLikePointerTable`, whose loop condition re-runs the
`codeEnd` getter (which iterates every instruction) on each pass; the run makes only 8,542
`analyzeThumb` calls. FE7J (10.6 s) and Emerald (6.0 s) spend 59.5% and 39.6% there. The PoC also
deliberately reuses a reading within a round after later acceptances, and its dependencies are not
local (`bl` verdicts read the whole function set, `couldBeCode` settles callees recursively,
`inPointerTable` reads neighbours' validity), so bucket invalidation or LRU eviction changes results.

**Decision.** Epochs are the semantics: an epoch begins at every `grow` round and every `fillGaps`
call; within it a reading or validity verdict is reused; at its boundary non-accepted readings and the
validity memo are dropped, intrinsic failures and accepted readings kept. Milestone M2 is
profile-driven: (a) compute `codeEnd`, `end` and the extent once per immutable reading, a change that
keeps the digests; (b) re-measure with `bench speed`; (c) only if a ROM still misses the budget, the
internal `epoch-reuse` mode carries a reading across a boundary when every fact it read is unchanged,
with digest equality to `epoch` on all five tuning ROMs. No cache evicts by capacity. `bench run
--cpu-prof` backs every performance claim.

**Consequences.** Digest equality between cache modes is a real invariant. The riskiest machinery is
built only if a measurement asks for it.

**Revision (17 October 2026, findings feasibility-and-performance-1, -3).** Replaced the bucket
invalidation, anchor subscriptions and LRU of the first version, whose "same digests" claim could not
hold, with the measured fix and epoch semantics.

**Rejected.** Dependency buckets and anchor subscriptions as the default (they fix a problem the profile
does not show and change results). An LRU (results depend on its capacity). Declaring incremental
invalidation a semantic change with accepted diffs (would reopen the exception channel D10 closes).

## D14. A text parser and in-process round trip; no separate "select" re-implementation

**Context.** The plan: "a mnemonic is printed only when the built-in encoder turns that text back into
the same bytes". One proposal had no parser and checked operands through a `select.ts` that
re-implements GNU `as`'s encoding choice, so formatter text bugs would surface only in the CI corpus.

**Decision.** `parse.ts` reads exactly the grammar `format.ts` writes; `assemble.ts` chooses the
encoding GNU `as` would choose for the parsed text (row `asPriority` and constraints);
`roundTrips(insn) = assemble(parse(format(insn))) === insn.word` runs in process for every printed
instruction. The corpus proves `assemble` agrees with real `as` on two binutils versions.

**Consequences.** The printed string itself is verified at every run; a formatter bug becomes a raw
fallback, not a wrong build. The GNU `as` choice model lives in one place and is tested against `as`.

**Rejected.** Operand-only checks (miss text bugs). Shelling out to `as` at every run (slow, makes
output depend on the user's binutils).

## D15. A short Thumb branch across a user-moved border prints raw, pending the owner's approval

**Context.** Thumb `b`/`bcc` across objects needs `R_ARM_THM_JUMP11`/`JUMP8` relocations, whose support
and range differ by binutils version. The plan's printing rule says "every branch target, pool word and
table gets a label, so no branch or load is left as raw data". The first version justified printing such
branches raw by citing R4, which is about regeneration and gitignore, not about branches.

**Decision.** `core/layout/borders.ts` makes a border that a short branch crosses illegal, so `init` and
`analyze --update` never create one and every branch they produce is symbolic, as the plan says. Only a
border the user moves by hand can split a short branch; that branch prints as `.inst.n` with the target in
the comment (`'cross-module-short-branch'`, `W_CROSS_MODULE_SHORT_BRANCH`) and is counted in the
readability family. This exception is listed for the owner's approval in architecture §12; the
alternative is to make such a border an error.

**Consequences.** The plan's rule holds for everything romlift generates by itself; the one exception is
caused by a hand edit, visible, counted, and awaiting a decision.

**Revision (17 October 2026, finding plan-fidelity-15b).** Re-based the rationale on the plan's printing
rule, added the border-legality condition, and listed the exception for approval.

**Rejected.** Always symbolic (a link that may fail on some toolchains). Printing depending on the
`doctor` probe (output would depend on the machine). The R4 rationale (cites the wrong requirement).

## D16. Zero padding prints as `.align 2, 0`

**Context.** One proposal printed alignment directives only "where the layout proves they reproduce
the padding". The plan prints zero padding as `.align 2, 0` so pools stay aligned while a neighbouring
C function has the wrong size.

**Decision.** Follow the plan. Zero bytes up to a word boundary print as `.align 2, 0`; any other
padding is data with a comment.

**Consequences.** During decompilation, a C function of the wrong size shifts following code but loads
stay encodable; the final SHA-1 still decides.

**Rejected.** Raw padding unless proven (breaks pool alignment as soon as a C function changes size,
reversing a plan rule).

## D17. One emission stream, a pure write plan, and a mechanical shell with lock and journal

**Context.** Generated files, scaffold files and user C files need three different write policies. The
first version put the policy (manifest diff, generated roots, ownership refusals) and the self-checks in
`shell/project/write-tree.ts`, so the plan could not be tested without a file system, and it did not say
when the manifest is written or what happens when two runs or a crash interleave.

**Decision.** `FileEntry` is a discriminated union over `ownership: 'generated' | 'scaffold' |
'reconciled'`, plain data. `emitTree` produces entries module by module. The pure
`core/write-plan/plan-writes.ts` turns entries, the manifest, a digest snapshot of the disk and the
reconciled files' texts into `WriteOp`s, owning every policy (the generated roots, `E_PATH_NOT_OWNED`,
`W_UNOWNED_FILE`, the no-manifest rule, scaffold write-if-absent, reconciled edits only on an unchanged
base). The shell snapshots, calls it and applies the ops: it takes an exclusive `.romlift/lock`
(`E_PROJECT_LOCKED`), writes a journal before the first op, applies each op through temp and rename,
writes the manifest last, and deletes the journal; a later run finishes an interrupted one from the
journal. `--dry-run --json` prints the ops; `--out <dir>` applies them elsewhere. `DecompState` is
derived by the workflow from C texts the shell passes in.

**Consequences.** Every policy has unit tests without a disk; the shell is mechanical; a crash or a
concurrent run cannot leave the manifest out of step; a test injects a failure after every k-th op.

**Revision (17 October 2026, findings clean-architecture-8, feasibility-and-performance-14).** Moved the
policy and the checks out of the shell, and added the lock and the journal.

**Rejected.** Render closures (not serialisable). Rebuilding the manifest from disk (adopts stale files
as owned). C state in the layout stage. Policy in the shell (untestable without files).

## D18. No stage cache, artifact replay or structural `diff` command

**Context.** One proposal added replayable stages (`--from model.json`), a `romlift diff` command and
a `.romlift/cache/<stage>/<key>.json` cache in user projects, all built in phase 1.

**Decision.** None of the three. Speed comes from the analysis itself (D13); review of changes comes
from `bench diff` over the committed results.

**Consequences.** No codecs, cache keys or stage versions to keep correct; one less source of wrong
output. `generate` on Emerald re-runs the analysis each time (budget ≤ 10 s).

**Rejected.** The stage pipeline (scope the plan does not contain, infrastructure before parity, and
cache-key correctness as a new failure mode).

## D19. Plain-data public types, streamed canonical JSON, and a struct-of-arrays model

**Context.** Phase 3 work should start before phase 2's port is finished, and the plan makes the model a
public API (`model --json`). The first version's `Model` held the `Rom` (methods and the whole byte
array) and items holding `InsnSpec` (functions), so the JSON differed from the exported type; it built
one object per instruction and one JSON string per artifact, which a 32 MiB ROM would push towards V8's
string limit.

**Decision.** `core/analysis/codec.ts` and `core/model/codec.ts` encode `AnalysisResult` and `Model` as
canonical JSON (sorted keys, hex addresses), produced as a stream of string chunks and hashed
incrementally by the shell. Every public type is plain data: `Model.rom` is `{sha1, end}` and the `Rom`
is passed separately; an `Insn` names its row by `specId`; items live in an `ItemTable` (struct of
typed arrays) decoded lazily by `itemAt`; `model --json` is NDJSON (a header, then one line per chunk),
with `ModelJsonHeader` and `ModelJsonChunk` exported as the public contract. `AnalysisResult` is a union
discriminated on `mode`. `FunctionFact` is span-level; instructions are re-decoded by the model. Fixture
analyses are committed as goldens and are the phase-2/3 seam.

**Consequences.** The TypeScript type and the JSON agree; asmlift and Mizuchi read the same contract;
memory stays bounded on large ROMs (`g3.large-rom`).

**Revision (17 October 2026, findings clean-architecture-14, feasibility-and-performance-10).** It replaces the first version, whose shape the context above describes.

**Rejected.** Codecs for every intermediate (D18). One object per instruction (memory). One JSON string
per artifact (string-length limit).

## D20. Module inference in `core/layout`: libraries, assembly-only ranges, then measured C chunks

**Context.** The plan: a module per recognised library, ARM code, unaligned entries and shared tails as
assembly-only modules, the rest "cut into chunks at function boundaries". The first version put
inference in `core/model` (forcing a model-to-signatures edge) and scheduled it in phase 4, while phase 3
already needed modules.

**Decision.** `core/layout/infer-modules.ts` returns module proposals: `rom_header`, `crt0`, one `asm`
module per `LibraryRegion` it is given (signatures pass them from phase 6), an `asm`-only module for
every range of ARM code, 2-mod-4 entries, shared tails or tiled holes, and `c` modules cut at legal
borders, closing a module at the first legal border past `--module-size` (default `0x10000`, measured on
the five tuning maps: the 90th percentile of C translation-unit size is 0xFF70 (kleod), 0x3D40
(Emerald), 0x20AC (sa3), 0x1840 (sa2) and 0x1228 (FE7J); the largest unit is 0x1D284 (sa3)). Legal
borders are word-aligned chunk starts that no short branch crosses (`core/layout/borders.ts`). With
`config-from-discover.ts` it lands in phase 3; phase 4 writes the same config to disk.

**Consequences.** A C module never contains code agbcc cannot produce; module size is an init option,
never an analysis constant; `start` stays easy to move; no circular phase dependency.

**Revision (17 October 2026, findings clean-architecture-12, feasibility-and-performance-8).** It replaces the first version, whose shape the context above describes.

**Rejected.** The PoC's `main`/`main_2` split. An unmeasured default. One C module per contiguous agbcc
run. Inference inside the model.

**Revision (4 November 2026, D109).** The assembly-only ranges no longer bound the legal borders: a start inside one is legal when it is a word-aligned chunk start no short branch or PC-relative load crosses. Inference still proposes one asm module per range.

## D21. C-defined data fails the link until phase 5

**Amended by D92 c**: data ranges came in phase 6 (`[[modules]] data_start`). A module without one still fails the link as
written here.

**Context.** The plan: "the first linker script places only `.text` … and the build fails loudly if a
C file emits `.rodata`, `.data` or `.bss`"; no proposal specified the mechanism.

**Decision.** The phase-4 `ldscript` collects each C object's non-text sections in a `NOLOAD` check
section and `ASSERT`s it is empty, with a message pointing at `AGENTS.md`. Phase 5 replaces it with a
data range per module.

**Consequences.** A decompiler who adds a C array gets a clear link error instead of a moved or
dropped section. `g4.c-data-fails-loud` proves the message.

**Rejected.** `/DISCARD/` (silently drops data). Placing C data anywhere (moves the ROM).

## D22. TOML schema 1: `[symbols]` absorbs `[data]`, `size` on functions, no `[analysis]` table

**Amended by D116**: the entries inside a function's code have their own table, `[entry_points]`.

**Context.** The PoC added a `[data]` table and kept extents in its rewritten TOML; one proposal added
`[analysis] disable = []`.

**Decision.** Schema 1 as in architecture §6.5: `[symbols]` with `size` and `type` replaces `[data]`;
`[functions]` entries accept `size` (written by `init` for signature-restored extents); `[[overrides]]`
carry `kind`; `[signatures] enabled` is read only by `init` and `analyze --update`. Rules can be
disabled only on the command line of `analyze` and `bench`.

**Consequences.** One table per kind of name. No project can quietly switch a rule off to make its own
numbers look right.

**Rejected.** `[analysis] disable` (per-project tuning hides overfitting). Separate `[data]` and
`[symbols]` (two tables for one concept).

## D23. A line-level TOML patch planner that refuses rather than guesses

**Context.** `analyze --update`, `rename` and `import-legacy` must edit the TOML and keep comments;
smol-toml does not preserve comments.

**Decision.** `core/config/patch.ts` plans line edits of single-line entries against the canonical
layout `init` writes, re-parses the result and compares it with the intended config. A hand-restructured
table yields `E_TOML_PATCH_REFUSED` with the entries to paste.

**Consequences.** Comments and hand formatting survive; an unusual layout costs a manual paste, never a
corrupted file.

**Revision (phase 6, p6-ram-code, merged in wave 2).** `analyze --update` proposes the module borders of a hand-written
`runs_at` range (layout reason `runs-at`), so `planPatch` now inserts a new `[[modules]]` block in canonical lines,
before the next module's block (above that block's comment lines) or after the last one. Changing, moving or dropping
a listed module is still refused with `E_TOML_PATCH_REFUSED` ("edits only to insert a new module"); the refusal rule
of this decision is otherwise unchanged.

**Rejected.** Re-serialising the whole file (loses comments). A full comment-preserving TOML library
(none is mature enough to depend on).

## D24. The bench scores a seedless discover run and judges signatures afterwards

**Context.** The PoC README: "the benchmark scores the analysis first and the signatures after, so
library knowledge never flatters the agnostic numbers."

**Decision.** `bench run` scores `discover` with no TOML, signature or evidence seeds; signature
placements are judged in a second step against the same ELFs. Every dataset counts entries and ELF
functions from the end of the startup region.

**Consequences.** Precision and recall measure the library-agnostic rules only.

**Revision (17 October 2026, findings plan-fidelity-15f, plan-fidelity-12).** "Engine-agnostic" replaced
by the owner's term; the startup exclusion is stated for every dataset, held-out included.

**Rejected.** Scoring `init`'s output (signature names and extents would inflate the numbers).

## D25. Held-out ROMs run sealed and are judged by classifiers that cannot hide a glued function

**Context.** The plan's phase-2 gate: "the same gates on at least two ROMs never used to tune the
rules". A sealed ROM has no exception lists, so a sealed run needs classifiers. The first version called
any miss inside a found extent a `label-candidate`, which is exactly the geometry of the failure the plan
fears most: a missed split that glues a real function onto its neighbour.

**Decision.** A dataset has `heldout: true` from creation and an append-only `revealed[]` log; it counts
as held-out only while `revealed` is empty. Sealed runs store counts and verdicts only. A miss M is a
`label-candidate` only when it lies inside the extent of a found function F whose entry is an ELF
`FUNC`, M does not open with the profile's prologue, and (a) M follows a `bl`/`swi` of F judged
never-returning, or (b) M is the target of a `b`/`bcc` (never a `bl`) inside F, or (c) M lies in one of
F's tiled holes or ARM mixer ranges: the plan's three meanings of a label. Every other miss is `glued`
and fails the ROM. Per ROM: raw precision ≥ 99.7%, raw recall ≥ 99.46% (the tuning floor), zero
`glued`, label candidates ≤ 11 (the tuning maximum), extents ≥ 99.9%, code end within 16 bytes, with
startup entries excluded as on the tuning set. False entries are classified (`startup`, `veneer`,
`adr-callback`, `inside-elf-function`). `--reveal` prints rows to stdout only and appends to `revealed`;
the provenance check rejects held-out rows in `results.json`; `bench adopt` refuses a sealed dataset. A
synthetic test suppresses a split and requires the miss to classify as `glued`.

**Consequences.** `g2.held-out` is passable without anyone looking at the ROM's addresses, cannot be
passed by gluing, and tuning on a held-out ROM is visible in Git.

**Revision (17 October 2026, findings plan-fidelity-1, testing-and-verification-2, plan-fidelity-12).**
The plan-fidelity reviewer also asked that "the containing function's ELF-sized prefix agrees"; that is
replaced by "F's entry is an ELF `FUNC`", because the ELF sizes of hand-written parents (kleod's
`SoundMainRAM`) end at the very labels being judged, so a size condition would reject the plan's own
example of a label.

**Rejected.** Sealed runs judged by the tuning lists (unpassable). Precision-only held-out gates. The
first version's inside-extent rule (passes glued functions).

## D26. The six unreviewed rows are classified in phase 2 and a misnamed category is replaced

**Amended by D127 b**: the check is `test/unit/bench/vocabulary.test.ts`, not a gate.

**Context.** The plan requires zero `unreviewed` exceptions. Six rows remain (Klonoa `0x0804F73E`,
five on FE7J); the 16 October review classified them but the lists were not rewritten, and it found
that FE7J's six `continuation-after-noreturn-call` labels follow `bl _call_via_r0`, which returns.

**Decision.** Phase 2 milestone M5 adds categories `second-entry` and `untyped-leaf`, replaces
`continuation-after-noreturn-call` with `split-after-returning-call` ("the truth's own disassembler
split after a `bl` whose callee returns"), and rewrites the rows as architecture §8.3 lists, each
confirmed with `bench explain`. `g2.no-unreviewed` gates it.

**Consequences.** Categories describe what the rows are; the vocabulary test removes a definition no
row carries.

**Rejected.** Copying the rows verbatim and leaving the debt (fails the plan's goal 4). Keeping the
misnamed category (it describes the truth's error as a continuation).

## D27. Provenance by content digest over every input of a verdict, and a committed gate record

**Amended by D127 f**: `historical` is retired; `provenance.yml` accepts only `pass`.

**Context.** The plan's CI check compares `meta.commit` with the PR head and treats any change under the
PoC's `src/` (scorer included) as invalidating. The first version's digest covered `src/**`,
`signatures/**`, `templates/**` and `package-lock.json` only, so editing the scorer, a classifier, an
exception list or a gate left an old artifact "valid", and CI could not tell whether the real-tier gates
had passed at all.

**Decision.** `meta.sourceDigest` = sha256 over the sorted contents of `src/**`, `signatures/specs/**`,
`templates/**`, `bench/src/**`, `bench/tools/**`, `bench/dataset/**`, `bench/baseline/**`,
`test/gates/**`, `package.json`, `package-lock.json`, `tsconfig*.json`, plus the Node major version.
`meta.toolchain` and `meta.inputs` record the agbcc commit, binutils and objdiff-cli versions, ROM sha1s,
ELF and object digests and the PoC source digest; `meta.families` records which families ran per ROM.
`bench gates --tier real` writes every real gate's verdict into the artifact. `provenance.yml` fails on a
digest mismatch, on a real gate of a landed phase that is not `pass` or `historical`, on a gated family
missing for a tuning ROM, on a dataset row the artifact never judged, and on held-out rows. Volatile
values go to the gitignored `bench/timings.json`.

**Consequences.** A rebase that does not change any verdict input keeps the artifact valid; a change to
the scorer or a list forces a re-run; `main` carries a verifiable record that the real gates passed.

**Revision (17 October 2026, findings plan-fidelity-6, feasibility-and-performance-6,
testing-and-verification-4).** It replaces the first version, whose shape the context above describes.

**Rejected.** Commit diff plus dirty failure (brittle across rebases). A digest of the product sources
only (a loosened scorer passes).

## D28. Synthetic fixture builds are committed and re-verified by a CI rebuild of what matters

**Amended by D120**: agbcc is the submodule `tools/agbcc`, which `fixtures.yml` builds.

**Context.** Building agbcc on every CI run slows every job and makes unit tests depend on the toolchain.
ELF bytes include metadata (`.comment`, section and string-table order) that differ between Ubuntu apt
and Homebrew binutils while the `.gba` bytes stay equal.

**Decision.** Each self-authored fixture's `build/<name>.gba` and `.elf` (a few KiB) is committed, and
`build.mk` records the agbcc commit and the `as --version` string. `fixtures.yml` builds agbcc at the
pinned commit, rebuilds every fixture, and compares the `.gba` bytes and the sorted
`(name, value, size, type)` list of the ELF symbol table, and checks the toolchain record.

**Consequences.** Unit and golden tests need no toolchain; the committed bytes are proven reproducible
without false failures from binutils metadata. These are our own sources, so the no-ROM rule does not
apply.

**Revision (17 October 2026, findings feasibility-and-performance-15, testing-and-verification-15).** It replaces the first version, whose shape the context above describes.

**Rejected.** Building on every run (slow). Committing without a rebuild check (drift). Raw ELF
comparison (fails across binutils builds for no reason).

## D29. Gates are executable tests from day one, with five verdicts

**Context.** A gate written as prose leaves "is the phase done?" to judgement. One proposal exported a
`capabilities` list from `src/index.ts`. The first version had no verdict for a missing local input, and
its CLI registry read `test/gates/phase.json`, a test file the published package does not contain.

**Decision.** Each gate is `test/gates/gN.<name>.test.ts` with `{id, phase, tier, needs, inputs,
historicalAfter, run}`. Verdicts: `pass`, `fail`, `pending` (a name in `needs` is not exported),
`unavailable` (an input is absent or its digest differs; the input is named) and `historical`
(PoC-parity gates after phase 2 lands, evidence committed). `bench gates --require N --tier T` fails on
any `pending`, `fail` or `unavailable` gate of phase ≤ N and prints every verdict with its input digests.
`phase.json` holds `landed`; raising it is the merge act of a phase. The CLI registry lists implemented
commands and knows nothing of phases; vocabulary and code checks that depend on later phases are gates
with `needs`, so they report `pending` rather than fail.

**Consequences.** Phase completion is a command's exit code; a clean clone without ROMs cannot pass the
real tier vacuously; the product API and the shipped CLI carry nothing for tests.

**Revision (17 October 2026, findings testing-and-verification-5, clean-architecture-9,
feasibility-and-performance-5, feasibility-and-performance-6).** It replaces the first version, whose shape the context above describes.

**Amended by D127.** `historical` and `historicalAfter` are retired with the one gate that used them
(`g2.poc-parity`): four verdicts remain, and each gate record keeps its wall time (`ms`).

**Rejected.** Prose gates. A `capabilities` export. A `phase` field on `CommandSpec` (the shipped CLI
would depend on a test file). Skipping a gate whose input is absent (passes vacuously).

## D30. CI runs on Linux and macOS, two Node versions, and a varied environment

**Amended by D108 e** (Linux only), **D115 b** (Node 24 only, so the final digest-compare job is gone) and **D128 b** (the newest
Node 24 and 24.7.0).

**Context.** The plan requires byte-identical output on Linux and macOS. Varying only the process misses
leaks through the working directory, time zone, locale and paths.

**Decision.** `ci.yml` runs on `ubuntu-latest` and `macos-latest` with Node 22.18 and 24. The determinism
gates run the second process with another working directory and project path, `TZ=Pacific/Kiritimati`
and `LANG=tr_TR.UTF-8`, and assert that no generated file contains the project's absolute path. Each job
uploads the synthetic-tier analysis and tree digests, including the deterministic 32 MiB synthetic ROM,
and a final job fails when they differ.

**Consequences.** Cross-OS and environment determinism is checked on every PR on inputs large enough to
exercise sorting and caches.

**Revision (17 October 2026, finding testing-and-verification-13).** It replaces the first version, whose shape the context above describes.

**Rejected.** Recording `treeHash` for manual comparison (nobody compares). Shuffling directory listings
under a product test flag (D5).

## D31. Signature schema 3 with object-qualified member ids; the PoC's files converted, then rebuilt to match

**Context.** Statics repeat across libgcc objects (`_fpadd_parts` in `fp-bit.o` and `dp-bit.o`); the PoC
suffixes one ad hoc. One proposal rebuilt signature files from scratch, discarding the PoC's validated
files.

**Decision.** Schema 3: members keyed by `MemberId = name@object.o`, display `name` separate (the
reviewed name from the spec when there is one), `builtWith` recorded. The PoC's files are converted
mechanically to schema 3 into the gitignored `bench/.local/`; `g6.signatures-rebuild` requires `signatures
build` on the specs to reproduce those converted files exactly (apart from reviewed names, which the spec
lists), to be deterministic across two builds, and to reproduce the library fixture's committed golden.

**Consequences.** Validated data is kept and the builder is proven against it without committing bytes
read from commercial ROMs (D40).

**Revision (17 October 2026, findings plan-fidelity-5, plan-fidelity-14).** The comparison target moved
from committed files to local converted files, and reviewed names were added.

**Rejected.** Schema 2 with suffixes (ad hoc, collides again). Rebuilding without a comparison (loses the
PoC's validation).

## D32. Signatures stay in phase 6, with serial libraries and BIOS stubs, from tuning references only

**Context.** The plan places signatures in phase 6 and allows moving m4a earlier. The plan's phase-6 work
items include the serial libraries and the BIOS call stubs. The first version planned serial-library
signatures from FireRed's references "when they become tuning data", which rewards revealing a held-out
ROM.

**Decision.** Phase 6 builds `m4a`, `libagbsyscall`, `libgcc`, and the serial libraries the tuning
references link (`agb_flash`, `siirtc`, `librfu` from Emerald). `g6.no-heldout-references` fails when a
spec names a sealed dataset. Specs carry reviewed names (member id to chosen name, with a reason), applied
by the builder, so `g6.signatures-rebuild` still holds after a review; reviewing names across references
(for example `ply_*` against `MP2K_event_*`) is a phase-6 work item. Moving signatures to phase 2 or 3
touches only `core/signatures`, `propose.ts` and the `LibraryRegion` input of `infer-modules`.

**Consequences.** Phase-4 scaffolds are byte-exact without library modules; library names arrive in
phase 6; no held-out ROM is ever a reference.

**Revision (17 October 2026, findings plan-fidelity-11, plan-fidelity-14).** It replaces the first version, whose shape the context above describes.

**Revision (24 November 2026, D123).** `libc` joins the libraries, and a reference may be a toolchain reference (an image linking a compiler's own archive) beside a tuning dataset.

**Rejected.** Pulling signatures into phase 2 by default. Building from held-out references.

## D33. Closed diagnostic codes with symbolic names; four exit codes

**Context.** Agents read diagnostics as JSON; proposals used either `RLnnnn` numbers or symbolic names
and different exit codes.

**Decision.** Codes are symbolic (`E_…`, `W_…`) from one closed list with documented meanings; exit
codes 0 ok, 1 error diagnostics (including a refused write), 2 usage, 3 verification failure, 70
internal invariant.

**Consequences.** A code reads without a lookup table; scripts can tell "your input is wrong" from
"the tool is wrong".

**Rejected.** Numeric codes (opaque). Exit 2 for refusals (conflates usage and safety).

## D34. The objdiff readability gate stays in phase 3, with a defined oracle

**Context.** The plan puts "objdiff score 0 on every function" in the phase-3 readability family. objdiff
compares relocatable objects symbol by symbol; the first version named neither the target objects nor the
pairing, and romlift's default names would pair with nothing in the reference.

**Decision.** `g3.objdiff` runs objdiff-cli at the version pinned in `bench/tools/objdiff.version` (part of
the source digest). Targets are the reference project's own relocatable objects from its build directory
(the dataset records `objectsDir` and its digest); the base is the emitted function `.s`, assembled, with
labels renamed to the reference ELF's names by address. Only functions that agree in entry and extent are
scored. Score 0 means 100.0% match and zero relocation differences; a relocation whose reference side
targets a section symbol is counted `unnamed-target` and reported; any other difference fails. A fixture
test misnames a pool word and requires a failure. The gate runs on every tuning ROM whose readable build
links; the share metrics run on all five. The text-layout self-check (D49) is the per-function proof on
every run.

**Consequences.** The plan's phase table holds, and the gate means something precise.

**Revision (17 October 2026, findings testing-and-verification-10, feasibility-and-performance-8,
plan-fidelity-8).** One reviewer proposed moving objdiff to phase 5, where `expected/` exists; that is
not needed, because the targets come from the reference build, not from romlift's `expected/` writer.

**Rejected.** Deferring to phase 5 (reinterprets the plan's phase table). Targets built from the linked
ELF without relocations (every relocated word would differ).

**Revision (19 October 2026, the owner's answer to Q1 of phase-3.md, D68 a).** The owner chose "Move gate to
phase 5": the gate is `g5.objdiff`, judged in phase 5, where the `expected/` objects and objdiff targets are built,
and applies there as this decision writes it unless the owner amends it then. Phase 3 records the classified counts
as its measurement, and the committed classifier stays.

**Revision (8 November 2026, D110).** An unsized work-RAM `[symbols]` entry is sized by what the code proves, a lower bound, so the words inside it print `name + offset` too.

**Revision (25 October 2026, the owner's answers to Q6 and Q15 of phase-6.md, D102).** The owner amended this decision:
the base is romlift's own spelling (the printer spells a word inside a named, sized entry `sym + addend`; the bench
renames labels by address and rewrites no word); the differences whose two sides are checked to link to the same word
are reported, not gated (phase-3.md Q1 option (b)); a function objdiff-cli refuses to read (`tool`), like one no
reference object defines (`missing-symbol`), is counted uncompared and reported (Q6 option (c)); and `g6.objdiff` holds
the remaining gated count of each tuning ROM to a ceiling committed in `bench/baseline/objdiff-ceiling.json`, which may
be lowered, never raised without the owner. "Score 0" and "any other difference fails" above are replaced by that
ceiling. The fixture test that misnames one pool word still fails the verdict (two different words are gated).

## D35. `explain` re-runs the analysis the command would run, and is composed by layer

**Context.** Storing a full trail costs memory on Emerald-size ROMs; replaying discover explains the wrong
run when the project is in confirm mode. The first version defined one `ExplainReport` in the analysis
layer with fields from the model, the names and the signatures, which are later layers and phases.

**Decision.** `explain` re-runs confirm mode inside a project (discover on a bare ROM) with
`trail: 'full'` and a `trailFilter` around the address. `core/analysis/explain.ts` returns
`AnalysisExplanation {addr, claim, owner, events, rules}`; `core/workflow/explain.ts` composes
`ExplainReport` by adding `item` and `chunk` (phase 3), `name` (phase 4) and `signature` (phase 6, read from
the TOML's `from` key, never by re-running the matcher in a project).

**Consequences.** It explains exactly what `generate` emitted, with bounded memory, and each part ships in
the phase of the module that produces it.

**Revision (17 October 2026, finding clean-architecture-2).** It replaces the first version, whose shape the context above describes.

**Rejected.** A persistent trail (memory). Replaying discover for a project. One report type in the
analysis layer (breaks the layer rule and "nothing ships before its phase").

## D36. `core/workflow` composes, and nothing in core imports it

**Amended by D92** (no `import-legacy`) and **D108 b** (`analyze-update` is `update.ts`).

**Context.** Commands compose analysis, model, emit, verify and the write plan. One proposal's
`core/pipeline` imported everything and owned every named pipeline, the shape of a future god module.

**Decision.** `core/workflow/` holds one file per command workflow (`init`, `generate`,
`analyze-update`, `rename`, `import-legacy`, `explain`, `discover`), composition only; no core module
imports it. Workflows return plans (an emission stream with its checks, a TOML patch, an edit list, a
report). The shell reads inputs, calls one workflow, calls `planWrites`, and applies the ops; it decides
nothing.

**Consequences.** Every workflow and every write policy is testable in memory; logic cannot accumulate in
a hub because hubs have no importers inside core and each file does one command.

**Revision (17 October 2026, finding clean-architecture-8).** Stated that policy lives in
`core/write-plan`, not in the shell.

**Rejected.** Composition in the CLI (untestable without files). A shared pipeline module with stage
registries (D18).

## D37. The bench and the gate tests use only the public entry points, including `romlift/internal`

**Amended by D59 a** (the lockstep oracle is deleted), **D108 a** (the CLI has no `--disable`; the bench has) and **D121 c**
(`romlift/isa` is gone).

**Context.** One proposal let the bench import shell internals. The first version then forced every bench
need (ablation, PoC-parity modes, trail filters) into the public, semver-covered API.

**Decision.** `bench/src/*`, `test/gates/*` and `test/local/*` import `romlift`, `romlift/node`,
`romlift/isa` and `romlift/internal` by package self-reference, nothing else from `src/`.
`romlift/internal` exports `AnalysisTuning` (worklist, cache mode, disabled rules, the lockstep oracle)
and `analyzeTuned`, documented as outside semver; the CLI uses it only for `--disable`. The public
`AnalysisOptions` carries mode, seeds, overrides and trail only, and `AnalysisResult.options` records only
those.

**Consequences.** The public API is enough for asmlift and Mizuchi and carries no test machinery; the
bench still never reaches into private modules.

**Revision (17 October 2026, finding clean-architecture-9).** It replaces the first version, whose shape the context above describes.

**Rejected.** Shell imports from the bench (private API dependence). Tuning knobs in the public API.

## D38. Runtime dependencies: smol-toml, zod, @match-kit/decomp-yaml

**Amended by D91 a** (no optional peer dependency) and **D121 e** (`@match-kit/isa` is the fourth dependency).

**Context.** The plan: "runtime dependencies stay at a TOML library and little else".

**Decision.** `smol-toml` (parse), `zod` (schema), `@match-kit/decomp-yaml` (the decomp_settings
validator the PoC already uses). `@gba-kit/gba-node` is an optional peer dependency from phase 6. Core
may import these three because they are pure.

**Consequences.** Three small pure dependencies; everything else is in-repo.

**Rejected.** A comment-preserving TOML editor library (D23). Capstone or any native decoder (R2).

## D39. Branch per phase; merge to main only when the phase's gates pass

**Amended by D55 j** (the branches are named `phase-<n>`) and **D75 p** (one attribution line). The six phases are closed.

**Context.** The owner's git policy: work on a branch, merge to main and push only when a phase gate
passes.

**Decision.** `phase/<n>-<name>` branches with work-package branches under them; the merge to `main`
raises `phase.json` and requires `gates --require <n>` on both tiers. Commit messages end with the two
attribution lines in `AGENTS.md`.

**Consequences.** `main` always passes every landed gate.

**Rejected.** Trunk-based commits to `main` (an unfinished phase would be visible as landed).

## D40. Signature files are not committed until the owner decides

**Settled for the first release only** (the owner, 25 December 2026, D128 item 3): it ships no library signature files. The
question stays open for later releases.

**Context.** The plan says signature files ship beside the tool. benchmark-roms.md forbids committing any
file derived from ROM bytes. Signature files contain masked bytes of m4a, libgcc and other libraries read
from commercial ROMs (the same code is public as source in the pret decomps). The first version shipped
them by default while the question was open.

**Decision.** Default to the safe side. Specs (references, object globs, reviewed names; no bytes) are
committed. `romlift signatures build` writes the files locally to the gitignored `signatures/*.json`,
from the reference checkouts named in the bench datasets; the package does not publish them; `init`
proceeds without them (`W_SIGNATURES_ABSENT`). `sig.*` explain goldens come from a self-authored library
fixture; no golden contains bytes from a real ROM. If the owner approves shipping, the files are added to
the package; the fallback the owner may prefer is hashed windows plus short unmasked anchors, which the
matcher can support without changing its placement ladder.

**Consequences.** Phase 6 can land without breaking an owner rule; users get library names only by
building signatures locally until the owner decides.

**Revision (17 October 2026, finding plan-fidelity-5).** Reversed the default from "ship" to "do not
commit".

**Rejected.** Deciding silently to ship (breaks benchmark-roms.md). Dropping signatures (breaks the plan).

## D41. Speed: a serial CPU-time ratchet in phase 2, an absolute budget in phase 3

**Amended by D76 b**: `g2.speed` takes the median of nine analysis runs; the calibration and emission timings stay at five.

**Context.** The plan's speed family is "within 1.5 times the committed time, a gate from phase 2". The
first version added an absolute 3 s per ROM on "the reference machine" to the phase-2 gate, measured wall
time while the bench runs ROMs in parallel threads and agents share the machine, and ratcheted against a
time every `bench run` rewrote.

**Decision.** `bench speed` measures one ROM at a time with no workers: a warm-up, then the median of five
runs, CPU time gated and wall time for information. `g2.speed` requires ≤ 1.5 × `bench/baseline/speed.json`,
which only the phase lead raises, only by a decision. `g3.speed-budget` requires ≤ 3 s CPU analysis per
tuning ROM, `generate` ≤ 10 s and `init` ≤ 15 s on Emerald. `speed.json` records a calibration workload's
CPU time; on another machine the thresholds scale by the ratio, so a reviewer can reproduce them.

**Consequences.** Performance has a measured target, a reproducible measurement, and does not block
phase 2 on a budget the profile-driven fix of D13 has not yet been shown to reach.

**Revision (17 October 2026, findings feasibility-and-performance-7, testing-and-verification-15).** It replaces the first version, whose shape the context above describes.

**Rejected.** A regression-only gate (the PoC's 19 s would become the norm). Wall time under parallel
load. A ratchet against the last run (drifts by 1.5^n).

## D42. Memory: bounded by structure, gated on a 32 MiB synthetic ROM

**Context.** The plan targets ROMs up to 32 MiB; no tuning ROM is larger than 16 MiB. The first version
bounded only the analysis arrays and measured the large ROM for information.

**Decision.** Accepted functions keep their readings; candidate readings live for one epoch (D13);
`cites` are capped at four; rejections keep the last per `(addr, mode)` with a count; two decode caches
(Thumb per halfword, ARM per word); the model's items are a struct of arrays decoded lazily; canonical
JSON is streamed and hashed incrementally; writers produce one module at a time and the write passes
keep only paths and digests. `g3.large-rom` requires peak RSS < 512 MiB for `init` and `generate` on a
deterministic synthetic 32 MiB ROM.

**Consequences.** Memory scales with ROM size plus accepted code, not with candidate churn or text size.

**Revision (17 October 2026, findings feasibility-and-performance-10, -13).** It replaces the first version, whose shape the context above describes.

**Rejected.** 1 GiB budgets (hide leaks). Gzip of in-memory artifacts (D18). An information-only
measurement (nothing would stop a regression).

**Revision (19 October 2026, the owner's answer to Q2 of phase-3.md, D68 b).** The owner chose "Measure under a heap
cap": the `romlift` bin and the gate run Node with `--max-old-space-size=256`, the gate measures peak RSS under that
cap, and its budget is set from that measurement with a stated margin. No run of the synthetic ROM completes under
the cap (phase-3.md Q6), so the budget is still 512 MiB until the owner answers Q6.

**Revision (19 October 2026, the owner's answer to Q6 of phase-3.md, D69).** The owner chose "384 MiB for bin and
gate": the `romlift` bin and `g3.large-rom` run Node with `--max-old-space-size=384`, replacing Q2's 256. The budget
is set from the recorded runs of the synthetic ROM under that cap plus a stated margin: the largest peak, 866.5 MiB,
plus 25%, rounded up to a multiple of 64 MiB, is **1,088 MiB** (D69 b). The 1 GiB budgets rejected above were
uncapped; under the cap V8's old space cannot grow past 384 MiB, so a leak in it ends in an out-of-memory exit,
which the gate fails.

**Revision (19 October 2026, the review of `d744f5d`, D70).** The gate measures the bench's `init` and `generate`
workflow children, not the bin's commands; those are measured by `bench large-rom --bin` and required by
`test/local/large-rom-bin.test.ts` (D70 b). With the runs recorded since, the largest `init` peak is 945.5 MiB, so
1,088 MiB is 15.1% above it (D70 c); the binding limit is the old space, whose live peak is recorded (D70 d).

**Revision (19 October 2026, the owner's answer to Q7 of phase-3.md, D72).** The cap is 1,024 MiB and the budget 1,536 MiB.

## D43. Each phase opens with a frozen-interface component, then parallel components, then an integrator

**Amended by D108 a**: the per-component command lists (`cli/commands/lists/`) are gone.

**Context.** The first version's packages shared `src/index.ts`, `src/node.ts`, the CLI registry, a single
rule registry, a closed codes list and `bench/results.json`, so the "disjoint files" promise did not hold.

**Decision.** Component 0 (the phase lead) commits the phase's types, empty per-component barrels
(`src/api/<component>.ts`, `cli/commands/lists/<component>.ts`), empty family registries and codes files, and
the pending gate files; it must typecheck. Three to five components then own disjoint files, each in its
own `git worktree`, as roadmap.md lists, and each is proven alone (in phase 2 by lockstep against the PoC,
D48). Interface changes go through the phase branch. Only the phase lead, acting as integrator,
regenerates `bench/results.json` and `bench/baseline/speed.json`; no component commits them. Readability
scoring has its own file (`bench/src/readability.ts`).

**Consequences.** Merge conflicts concentrate in component 0 and the integrator; components can start the
day the phase opens.

**Revision (17 October 2026, finding feasibility-and-performance-4).** It replaces the first version, whose shape the context above describes.

**Rejected.** Sequential phases with one agent (slow). Parallel work without frozen types. Shared barrels
and registries edited by every package (constant conflicts).

## D44. Core never hashes; the shell computes and injects digests

**Context.** The ROM SHA-1, manifest hashes and artifact digests are needed; `node:crypto` is a Node
import, and a pure-TypeScript hash adds code to maintain. The write plan must compare new texts with disk
digests.

**Decision.** `shell/hash.ts` uses `node:crypto`, incrementally. `Rom.sha1` is passed in; core works with
digests as strings; where a pure plan needs to hash a text (`planWrites`), the shell injects a `hash`
function, and canonical JSON is a stream of chunks the shell hashes.

**Consequences.** `foundation` and `core` have no `node:*` import at all and stay browser-safe.

**Revision (17 October 2026, findings clean-architecture-8, feasibility-and-performance-10).** Added the
injected hash and streamed hashing.

**Rejected.** `node:crypto` in `foundation/util`. A pure-TypeScript SHA implementation.

## D45. Diagnostics: the mechanism in foundation, the codes in each module

**Context.** The first version froze `Diagnostic` in phase 1 with `provenance?: Provenance[]`, a core type
arriving in phase 2, and a closed `DiagnosticCode` list in foundation naming config, model, legacy and
signature codes, so foundation knew the project and the phase-1 package could not typecheck. A test that
fails on unused codes would have failed until phase 6.

**Decision.** `foundation/diagnostics` defines `Diagnostic<C>` with `cites?: Addr[]` and `rule?: string`,
and `defineCodes`. Each raising module owns `codes.ts`, landing with its first raiser;
`core/diagnostic-codes.ts` unions the core codes; the shell has its own. `RawReason` in the ISA holds
encoding reasons only; the model adds `'cross-module-short-branch'`, and unreached bytes are `data` items
with a note.

**Consequences.** Foundation has no project knowledge; every frozen phase-1 type typechecks; the
unused-code test never sees a code whose module has not landed.

**Rejected.** A generic payload parameter on `Diagnostic` (more type machinery than two plain fields). A
closed list with phase annotations (test data inside the product).

## D46. Load and run addresses from phase 2

**Context.** Code copied to RAM (Klonoa's `SoundMainRAM`, ROM 0x0804F318, runs at 0x03000388) is a phase-6
gate. With one address per instruction, a PC-relative load or a branch in that code resolves to the
wrong address, and retrofitting it would change types frozen in phases 1 to 3.

**Decision.** `AddressMap` (load ranges with their run address) lands in phase 2 as the identity. The walk
reads bytes at load addresses and computes targets in run space; `FunctionFact`, `Chunk` and `Module`
carry an optional `runAt`; a `Label` holds the run address. The `ldscript` writer links such a module at
its run address with `AT(<load>)` and defines `__load_<module>`. Phase 6 only fills the map from
overrides and traces. (Amended by D91: the trace is dropped, so phase 6 fills the map from hand-written overrides only.)

**Consequences.** No frozen type changes when RAM code arrives; `g6.ram-code-mapped` tests behaviour, not
a retrofit.

**Rejected.** Adding run addresses in phase 6 (breaks frozen types). Linking RAM code at its load address
with run-space references printed as numbers (unreadable, and absolute self-references would not
relocate).

## D47. Build compilers per module

**Context.** The Klonoa repository compiles m4a with `old_agbcc`, eeprom with `old_agbcc -O1`, and has
per-function units with `-ftst` and `-fprologue-bugfix`. The first version had one global
`build.compiler = 'agbcc'` literal, so the `modules-mk` writer had nothing to write and the phase-5 switch
could not be expressed.

**Decision.** `[build] compiler` is the default; `[[modules]]` accept `compiler` and `cflags`.
`BuildCompilerId` is a key of an open registry (`core/config/compilers.ts`: `cc1` path, default flags,
Makefile rule template); `agbcc` and `old_agbcc` ship. `modules.mk` sets per-object target-specific
variables. An explicit rule in the user's `Makefile` (a scaffold file, the user's after `init`) takes
precedence over the pattern rule, which is how a legacy project keeps hand-written steps such as
Klonoa's `.include`d per-function units. `g4.multi-compiler` builds a two-compiler fixture. This is
separate from the analysis profile (D12).

**Consequences.** The plan's "per-module compiler choice" exists; Klonoa's switch keeps its special rules
in its own Makefile.

**Rejected.** Having `import-legacy` parse the legacy Makefile for compiler assignments (fragile; the
explicit rules already exist in that Makefile and keep working). Merging build compilers into the
analysis profile (different concerns: how to build against how the code looks).

**Revision (4 December 2026, D126).** `init` writes, and `update` proposes, the `compiler` and `cflags` a C module's
code shows (a library version's own build, -O0's frame pointer, the idioms of -O1), never for a module whose config
sets either. The profile now also says how the levels show in the code (`buildLevels`), read only by that inference.

## D48. The driver ports the PoC's control flow; rules are predicates and proposers at its call sites

**Context.** The first version froze a stage pipeline (`harvest` steps, gap rules returning one
`take` or `wait`, absorption as a claim rule at accept time) that cannot express the PoC: `grow()` is its
own until-stable loop over one candidate snapshot; `fillGaps()` keeps a cursor, a head, a shrinking end and
absorb steps inside the gap; validity has an optimistic memo and an intrinsic set that feeds harvesting.
Parity, the first milestone, depends on all of it.

**Decision.** `core/analysis/driver/` ports `run`, `grow`, `fillGaps`, `accept`, `settle` and `valid` nearly
verbatim. Rule contracts are the predicates and proposers those functions evaluate (§4.1 of the
architecture), each called at the PoC's call site; absorption is a gap step. The view exposes the driver's
validity service with the PoC's memo semantics. Only the slot orders are data (D7); stage control stays
code. export-poc records every rule-level query of the PoC (by wrapping its prototype methods at run time,
without editing a PoC file), and lockstep replays it: a family not yet implemented is answered from the
log, an implemented family is compared, and the first divergence is reported. Each component proves its
family alone on all five ROMs before integration.

**Consequences.** Parity is reachable without reopening frozen interfaces; packages are independent; the
order of stages can change only in a reviewed commit after parity.

**Rejected.** A data-only pipeline before parity (cannot express the PoC). Copying the PoC into the
repository as an oracle (D11). Per-rule replays with captured state snapshots (heavy, and lockstep gives
the same isolation).

## D49. A fourth self-check re-reads every emitted file

**Context.** The first version's three self-checks (tiling, re-encode, module size) run on the model,
before the writers; what writers add around an instruction (labels, `.4byte Func`, table entries,
`.align`, `.incbin` offsets, macro choice, mode directives) was proven only by a link, which CI runs on
tiny fixtures only. Plan R5: "every run self-checks it".

**Decision.** `core/verify/text-layout.ts` parses every `FileEntry` with `foundation/asm/statements.ts`,
resolves symbols from the model, lays each module out with `foundation/asm/layout.ts`, and requires the
bytes to equal the ROM range and each `.align` to emit exactly its padding; failure is
`E_SELF_CHECK_TEXT` and exit 3. Paths are checked for case-folded collisions in the same pass. The corpus,
the writers and the check share one dialect definition (`foundation/asm/dialect.ts`).

**Consequences.** Every `generate` on every ROM is a link-equivalent check without a toolchain; `verify
--link` and the SHA-1 remain the final proof.

**Rejected.** Relying on the link alone (a writer bug would surface first in a user's `make`). Running
`as` at every `generate` (makes output checks depend on the user's toolchain, D14).

## D50. Missing inputs are a verdict, and the PoC is pinned by content

**Context.** The PoC checkout has no commits; the first version had no verdict for a missing ROM or PoC,
so the real tier could pass vacuously from a clean clone or never again once the PoC moved; datasets
recorded no ELF digest although the reference builds carry local changes.

**Decision.** `unavailable` and `historical` verdicts (D29). `bench/baseline/poc-source.json` records the
sha256 of every PoC source file, and export-poc refuses another checkout. Datasets carry `elfSha256`,
`objectsDigest` and a build note; `bench run` refuses a mismatching ELF; `bench doctor-real` checks every
local input before a run. After phase 2 lands, the PoC gates are `historical`. (Amended by D127: the PoC gates
`g1.bench-harness` and `g2.poc-parity` are retired, and `historical` with them; the pinned source still binds
export-poc, doctor-real and tmc's committed PoC row.)

**Consequences.** A review can see exactly what ran and on which inputs; later phases never depend on the
PoC staying put.

**Rejected.** Committing the PoC (D11). Skipping absent inputs silently.

## D51. `import-legacy` keeps every legacy entry by default

**Superseded by D92**: the owner skipped phase 5 and dropped legacy import; nothing below is built.

**Context.** The plan lists, as the owner's decision, whether this repository should adopt the recovered
boundaries (drop the 283 cfg entries that are not ELF functions, add the 183 the list lacks), in one pull
request or module by module. The first version reported legacy entries inside found functions and did not
import them, which decides the question and would drop entries where Klonoa's decompiled C functions sit.

**Decision.** Keep mode is the default: every legacy entry is listed with `from = "legacy"`, nothing is
added, and the report names entries inside found functions, entries failing validation and unlisted
discoveries. In confirm mode every listed entry starts a chunk. `--adopt-boundaries` applies the recovered
boundaries when the owner chooses it. `g5.import-legacy` states its expectation in counts the tool can see
at Klonoa commit `693ccb7` (282 inside, 1 failing validation, 183 unlisted discoveries that are ELF
functions).

**Consequences.** The switch-over cannot break already decompiled functions, and the owner's question stays
open.

**Rejected.** Adopting by default (decides an owner question). Silently dropping or importing entries.

## D52. The Klonoa switch-over pull request is a phase-5 deliverable, pinned by commit

**Superseded by D92**: the owner skipped phase 5 and dropped the Klonoa migration tooling and switch-over; nothing below is
built, and the Klonoa repository is not touched.

**Context.** The plan's phase-5 gate is that this repository builds without `generate_asm.py` and Luvdis,
and its work items include the pull request that switches it over. The first version gated a rehearsal in
a temporary copy of a moving, dirty working tree and called the pull request a separate deliverable.

**Decision.** `bench/migration/klonoa.json` pins `base` (`693ccb7`) and `switch` (the switch-over commit).
Both are checked out with `git worktree add`, never copied. `g5.klonoa-rehearsal` runs import, generate and
make at `base`; `g5.klonoa-switch` requires the `switch` commit to lack the four legacy tools and to build to
`klonoa-eod.gba: OK`. Re-pinning needs a commit that says why.

**Consequences.** Phase 5 cannot land while Klonoa still depends on the legacy tools; the result does not
depend on the day it runs.

**Rejected.** Copying the working tree (dirty, moving). Leaving the pull request outside the phase.

## D53. Held-out failure needs the owner; independence of the sealed ROMs is required

**Context.** `g2.held-out` needs two sealed ROMs to pass. Two of the three (pokefirered, pokeruby) are pret
Gen-3 siblings of a tuning ROM. Diagnosing a failure requires revealing the ROM, which makes it tuning data,
and the first version named no source of fresh pairs.

**Decision.** Every dataset records its codebase `family` (D55 i). At least two sealed ROMs must pass, from at least
two families, one of them absent from the tuning set (tmc, or a reserve-pool ROM listed in
benchmark-roms.md). If the gate fails, phase 2 does not land unless the owner records a decision that
accepts the failure (architecture §12); the failure is fixed by a rule change justified by its `restsOn`
and validated on the tuning set alone, and a fresh sealed pair is needed before release 1 claims
generality.

**Consequences.** Two Emerald siblings alone cannot pass the gate; the failure path is defined instead of
improvised.

**Rejected.** Landing automatically on a recorded failure (weakens the plan's gate without the owner).
Counting siblings of a tuning ROM as independent.

**Revision (17 October 2026, the owner's decision, D60).** The owner answered architecture §12 item 4:
"Tune on tmc, no new ROM". tmc is revealed and tuned on; while no sealed dataset is of a family absent
from the tuning set, `g2.held-out` waives its two family conditions and prints each waiver; every other
condition stands, and a fresh sealed pair is still needed before release 1 claims generality. Fix round 2
of D60 waived only the fresh-family condition (the owner's words); the owner's answer to Q4 on 18 October
2026, "Waive both" (D61 b), waives the two-families condition too.

## D54. Phase-1 component boundaries as executed

**Context.** Roadmap 1.0–1.D splits phase 1 into a lead, four parallel components and an integrator.
Executing it with parallel agents exposed dependencies the split did not allow for: 1.D calls
`parseElf`, `parseGnuMap` and `canonicalJson`, and a parallel component cannot typecheck against
exports that are not merged yet; the corpus is the proof of the encoder, but it sat with the CLI;
`doctor` needs the finished ISA and corpus; the gate files are too many for the lead alone; and a few
files the work needs were in no listing.

**Decision.** Phase 1 runs as nine components in three waves plus the integrator (the table is in
roadmap.md, "As executed"). The deviations from roadmap 1.0–1.D:

- (a) 1.B's files move into wave 0, as component `p1-foundation`, beside the lead's `p1-infra`,
  because 1.D calls `parseElf` and `canonicalJson`, and parallel components cannot typecheck against
  unmerged exports.
- (b) `src/foundation/isa/types.ts` is created and owned by the ISA component (`p1-isa`), not by the
  lead: no other wave-1 component uses it.
- (c) The binutils runner (`src/shell/toolchain/binutils.ts`, `assembleWithBinutils`) and the corpus
  (`test/corpus/generate.ts` plus a new pure `src/foundation/isa/corpus.ts`) belong to the ISA
  component, so the author of the encoder proves it against `as`. The corpus core lives in `src`
  because `doctor` (shell) must re-assemble it and the shell may not import `test/`.
- (d) `doctor` and its command move to wave 2 (`p1-doctor`), once the ISA and corpus have merged.
- (e) The gate files are written by two gate components, `p1-gates-early` (g1–g3, wave 1) and
  `p1-gates-late` (g4–g6, wave 2), on the `test/gates/gate.ts` contract that `p1-infra` freezes.
- (f) New files: `src/api/files.ts` (the `romlift/node` file helpers), `src/foundation/util/prng.ts`
  (the corpus's seeded sample is needed by `doctor` in `src`, so the PRNG cannot live only in
  `test/helpers`), and `test/helpers/architecture.ts` (the checker, reused by the mutation test).
- (g) The CLI's `CommandSpec`, `OptionSpec`, `ParsedArgs`, `CliIo` and `ExitCode` are frozen in wave 0,
  because every phase's command lists depend on them; `p1-cli` adds the parser and helpers in wave 1.
- (h) `GateSpec.tier` accepts `'both'` for the gates architecture §13 marks "ci and real".
- (i) The exit commands run the real tier before the ci tier, because `g1.provenance` (ci) checks the
  real gate record once `phase.json.landed` is 1.
- (j) `npm run lint` runs only the architecture checker (`test/architecture.test.ts` and
  `test/mutation/phase1/architecture.test.ts`), so the phase exit commands can name lint without a
  separate linter (D5 stands: the checker is the lint, and `npm test` still runs it).

The architecture checker reads a dynamic `import()` whose specifier's type is a string literal or a
union of string literals as one edge per literal, so `test/gates/gate.ts` can load the four entry points
without naming files that do not exist yet in a partial tree; any other non-literal specifier fails
outside the PoC loaders.

**Consequences.** Every component typechecks alone against merged code only; the encoder's author
also owns its external proof; the lead's files stay small and frozen early. Roadmap 1.0–1.D remains
the description of what phase 1 delivers; the "As executed" table is who built which part.

**Rejected.** Running 1.D against stubs of 1.B's exports (stubs are what "nothing is stubbed early"
forbids, and they would hide interface drift). Keeping the corpus with the CLI (the CLI author would
prove an encoder they did not write). Putting the PRNG in `test/helpers` only (`doctor` in `src` could
not import it). One gate component for all six phases (too large to finish in one wave).

## D55. Phase-1 review: one corpus run, one verdict, one digest

**Context.** The first review of phase 1 (docs/phase-1.md, "Review") found the doctor and corpus
verdict decided in three layers (foundation hard-coded the phase-1 threshold, the shell set
`report.ok`, the CLI recomputed it from the statuses); the corpus pipeline copied between the shell
doctor and the corpus driver; two incompatible definitions of the summary's `inputsDigest`; a digest
that left out modules the corpus imports, so `npm run corpus -- --reuse` accepted stale summaries;
test-harness files inside `foundation/isa` beyond what D54 (c) admitted, behind an injection seam no
test used; a frozen `ParsedInsn` that could not hold a reading per candidate; a `Flow` that called a
pc load through a base register `mov-pc`; a `CommandSpec` without positional arity; and the term
"engine family", which the naming rule forbids.

**Decision.**

- (a) **The corpus has its own directory**, `src/foundation/corpus/` (`corpus.ts` the entry,
  `types.ts`, `cases.ts`, `layout.ts`, `compare.ts`, `parse-summary.ts`), outside `foundation/isa`, so
  nothing of it ships beside `romlift/isa`. It imports the isa functions directly: the `CorpusIsa`
  seam is removed, because no test injected an isa (the mutation test flips assembled bytes). The
  corpus produces **counts only** (`CorpusCounts`); `corpusSummary(head, counts, ok)` builds the
  persisted `romlift/corpus-summary@1`, whose shape and key order are unchanged, and
  `parseCorpusSummary` reads one back field by field.
- (b) (Superseded by D108 a: `doctor` is removed, and `corpusOk` is in `src/foundation/corpus/threshold.ts`.)
  **The policy is one pure module**, `src/core/workflow/doctor.ts`, live from phase 1:
  `DOCTOR_CHECK_IDS`, `DOCTOR_REQUIRED`, the corpus threshold `corpusOk(counts, options)` (no
  disagreement; at least 0x10000 Thumb and bl cases and the ARM sample; every ARM row covered; both
  alignments; an extreme) and `doctorVerdict(checks)` → `ok | unusable | disagrees`. The shell
  calls them and decides nothing; `DoctorReport.ok` is replaced by `verdict`, and the CLI maps the
  verdict to an exit code (0, 1, 3) without reading the statuses.
- (c) **One corpus run**, `runCorpus` in `src/shell/toolchain/corpus.ts` (bounded concurrency, file
  order kept, an `onFile` hook), used by `doctor` and by `test/corpus/generate.ts`.
- (d) **One inputs digest**, `corpusInputsDigest` in `src/shell/toolchain/corpus-inputs.ts`: sha256 over
  every repository file reached by the relative imports of `src/foundation/corpus/corpus.ts`,
  `src/core/workflow/doctor.ts`, `src/shell/toolchain/corpus.ts`, `corpus-inputs.ts` itself and
  `test/corpus/generate.ts`, plus the `as --version` line and the options. A module the corpus starts
  to import is covered from that commit; a unit test proves the closure equals the one the TypeScript
  compiler resolves. `doctor` never persists a summary and computes no digest. `test/corpus/**`
  joins the source digest (architecture §8.6). The digest, `runCorpus`, `corpusOk`, the summary
  helpers and `runDoctorWith` (the doctor with explicit corpus options, which the tests use) are
  exported through `romlift/internal` (`src/api/corpus.ts`), not `romlift/node`; `DoctorOptions` no
  longer has `armSample`.
- (e) **The corpus driver** imports only the four entry points and the bench's argument parser
  (`bench/src/args.ts`); `test/corpus/**` is scanned by the architecture checker with that edge row.
- (f) **`ParsedInsn.candidates`** is `readonly ParsedCandidate[]`, each `{specId, operands}`: every row
  that accepts a text keeps its own reading, so `assemble` can no longer lose a row with a better
  `asPriority` whose reading conflicted with an earlier one. **`Flow`** gains `via: 'load-pc'` for pc
  loaded through a base register other than sp (ldr/ldm; base 15 is a pc-relative table read), and
  `pool-load` with `rd` 15 is documented as a transfer of control the walker must check (the PoC
  classifies `ldr pc, [pc, #imm]` the same way, so parity is kept). `roundtrip.ts` exports
  `printing(insn, resolver)`, the rule run once with its text and encoding, which `rawReason` and
  the corpus use.
- (g) **`CommandSpec.positionals`** (`readonly {name, optional?}[]`): the parser rejects an extra or a
  missing positional with exit 2. `romlift doctor extra` is a usage error.
- (h) **The `romlift/isa` surface** is the roadmap 1.A list plus `formatRaw`, `rawReason`,
  `RAW_REASONS` and the types `Assembled`, `ParsedInsn`, `ParsedCandidate`, `FieldKind` and
  `Dialect`, which the corpus, the doctor and gba-kit's printer need; they are public from phase 1.
- (i) **Codebase family** replaces "engine family" for `Dataset.family` (architecture §8.2, §8.4,
  §12, docs/benchmark-roms.md); D53's rule is unchanged.
- (j) **Phase branches and the marker as practised.** The phase branch is `phase-<n>`, its components
  `phase-<n>-<component>` (a flat name; `phase/<n>-<name>` with `phase/<n>/<component>` also works, the
  roadmap's names never clashed, and either is acceptable). `test/gates/phase.json` is raised on the
  phase branch before the closing real-tier run, because it is part of the source digest that run
  records; the merge to `main` carries it. AGENTS.md and roadmap "How a phase runs" say so.
- (k) **Smaller rules**: `elfFunctions` takes an order (`address`, or `symbol-table` for the PoC's
  false-entry owners), and the bench's truth is built on it; the bench's toolchain versions come from
  `romlift/node`'s `binutilsVersions`; `bench gates --tier real` keeps the committed gate record when a
  real-tier gate of a landed phase (or of phase ≤ `--require`) is `unavailable`; `bench dataset-check`
  pins the unsealed datasets to the ROMs of the PoC baseline; `bench poc-check` recomputes the stored
  analysis's digest; export-poc strips every nested `seconds`; `g1.runtime-deps` reads the production
  tree from the lock file, cross-checked with `npm ls --json`, never from paths npm prints.

**Consequences.** One function decides each verdict and one defines the digest; the CLI, the doctor
and the driver cannot drift apart. A corpus change anywhere in its import closure regenerates the
summary. The doctor's NDJSON is unchanged. Phase 2 starts from a `ParsedInsn` and a `Flow` that
carry what the walker needs.

**Rejected.** Keeping `ok` decided inside foundation (policy in the layer that knows no project).
Making `inputsDigest` optional for doctor (a frozen field would lose its meaning in one producer).
A fixed directory list for the digest (it already missed `foundation/util`, `foundation/rom`,
`foundation/diagnostics` and the shell runner). Keeping the `CorpusIsa` seam documented (it had no
user). Rewriting the pool-load into an indirect Flow (it would lose the pool address the walker needs
and break PoC parity).


## D56. Phase-2 component boundaries, and the contract members the driver port needs

**Context.** Roadmap 2.0–2.I splits phase 2 into a lead, five parallel components and an integrator. As
in phase 1 (D54), a parallel component cannot typecheck against exports that are not merged: every
rule component needs a running `analyze` to be proven alone, and lockstep needs the driver. Porting the
PoC's control flow onto the frozen contracts of architecture §4.1 also showed places where its logic
does not fit "first answer wins" or where a rule needs a fact the view did not expose.

**Decision.** Phase 2 runs as thirteen components in three waves (roadmap.md, "As executed"):

- (a) The walk skeleton (`walk/{cursor,thumb,arm}.ts`) and the whole driver are in wave 1, in
  `p2-driver` (named `p2-engine` while it ran, D59), with the lead's frozen types, so `analyze` exists
  for wave 2; the rule files stay with the rule components, and `RULES` starts as eight empty family
  records.
- (b) The codec (`core/analysis/codec.ts`) and the parity view go to `p2-lockstep`, which implements
  `RuleOracle` over the log of `p2-poc-export`; `core/analysis/explain.ts` goes to `p2-bench`; the
  `bench run` rewrite, the held-out datasets and the fixture coverage are components of their own.
  `npm run export-poc -- --mode scored` joins the phase-2 exit list, because `bench run` still reads the
  PoC's scaffold family from its dumps until phase 3.
- (c) Contract members added to architecture §4.1, each the minimum the PoC's logic needs:
  - `WalkStep` gains `continue` (an indirect call: `mov lr, pc; bx rN`) and `padding` (a trailing
    zero halfword at a stop). The walk slot is asked for pool loads, branches, returns, indirect jumps
    and mode switches, and, in Thumb, at a stop on non-code with the run's last instruction
    (`WalkCursor.phase` 'stop', `stop` 'invalid' | 'pool'). Without an answer the decoder's Flow
    decides; an exit no rule decided carries `DECODER_FLOW` ('walk.decoder-flow'); an indirect jump
    other than `bx rN` that no rule explains is not code, so `walk.mov-pc-without-table` decides.
  - `BlVerdictRule.refines`: `bl.noreturn-before-noncode` runs after the verdict, for a call or a
    deferred site in the caller's dead ends, as the PoC's settle() does.
  - `ValidityRule.checkEntry`: `valid.in-rom-unclaimed` judges the entry before any reading, so
    whyInvalid() asks settle() exactly where the PoC does.
  - A rule kind `accept-veto` in the accept slot: `accept.tiny-anchored-at-start` is the tiny-candidate
    veto inside thumbCandidate(); the driver applies the vetoes to the forward proposals.
  - `ClaimRule.extentEnd`: the PoC's `Func.end`, computed by `claim.adjacent-pools` when a reading is
    built (the code end when no claim rule has one); `ClaimEdit.when` ('always' | 'start-free' |
    'free-bytes') states how the PoC's claim() writes. `RegionRule.startup` returns the startup region.
  - `AnalysisView` gains `seeds`, `overrides`, `functions()` (acceptance order, for
    `seed.startup-pointer`), `accepted(entry)`, `whyInvalid(entry)` (for `gap.tiled-hole`),
    `inProgress(entry)` (for the 'defer' of `bl.target-pops-unpushed-frame`) and `adrOwner(a)` (for
    `gap.adr-block-absorb`).
  - Gap slots: forward[0] and forward[1] are the pair asked at one cursor (thumbCandidate, armAhead) and
    compared by `prefer`; the proposers after them see `GapCursor.head`, the head rule's reading at the
    cursor (tryTiledHole); the endAnchor proposer sees the gap's head; the end-anchor and backward
    proposers return one candidate per call and the driver shrinks `end`. `GapProposer.reason` lets
    `gap.arm-scan` emit 'arm-unreached'.
  - The `Reading` carries the walk order of pools and tables, the settle verdicts, the exits, the
    branch targets and the PoC's dense() holes, all computed once by `makeReading` (milestone M2 (a)).
  - Shared reading queries live in `walk/cursor.ts` (`isDense`, `popsCallersFrame`, `anchoredAtStart`,
    `anchoredAtEnd`, `fillsTo`), since rule files may import `walk/` but never each other.
- (d) Profile fields added for the PoC's remaining constants: `pointerWords` (4 pointers, a share of
  1/4), `anchorSlack` (3), `extentPoolGap` (8), `gapScan.minInsns` (3), `gapScan.prologueDistance`
  (4,096, the backward chain's window), and the idiom `opensWithPushLr` (the raw `push {.., lr}` test of
  whyInvalid and the backward chain) beside `isPrologue` (`opensWithPrologue`: also word-aligned).
  `ClaimCode`, `BlSite`, `ReadingSummary` and `JumpTableMatch` are defined in `core/profile/types.ts`
  because the profile may not import the analysis; agbcc's `isPadding` ignores `next` for PoC parity.
- (e) Parity details of the port: an ARM reading is a fresh walk at every read, as the PoC's
  analyzeArm() (only Thumb readings are memoised per epoch); the driver peeks at the reading a proposer
  just computed instead of asking for it again; the calls of an absorbed block are accepted one by one as
  `seed.call` proposals; the ARM walk uses the PoC's class for the encodings the decoder classifies
  otherwise on purpose (test/local/poc-decoder-differential.test.ts).
- (f) The oracle protocol (core/analysis/oracle.ts): one typed query per PoC method in its own units;
  the walk family's answers cover `bl`; `claim` and `forgetCandidates` are markers, never answered;
  couldBeCode() and inPointerTable() live inside rules and are never asked, while the settle and valid
  queries those rules make through the view are; an answered tryTiledHole or absorbBlock still has its
  PoC side effects applied. A rule absent because its family is answered gets its origin from
  `ORACLE_ORIGINS`; a registered rule's origin is always its own `meta.origin`.
- (g) `diagnoseMisses` (romlift/internal) runs the analysis and diagnoses each miss at its final state,
  so the bench needs no access to the driver.
- (h) The component branches are flat (`phase-2-p2-rules-gap-region`): Git cannot hold `phase-2/<component>`
  beside the branch `phase-2`.

**Consequences.** Every wave-1 component typechecks and runs end to end against merged code; the
per-rule assignments are written next to each contract in `core/analysis/types.ts`, so the rule
components cannot drift; `analyze` with the shipped profile throws `RomliftInvariantError` until the
wave-1 rules register every pipeline id, and runs on any registry through `runAnalysis`.

**Rejected.** Running the driver against stubbed rules in the product (stubs are what "nothing is
stubbed early" forbids). Wrapping the PoC's composite conditions into single rules (the slot orders
would no longer be the PoC's call order). Caching ARM readings per epoch like Thumb ones (the PoC
re-walks them, and a cached reading would miss acceptances within the epoch).

**Revision (phase-2 review, D59).** (c)'s shared reading queries moved from `walk/cursor.ts` to
`walk/predicates.ts`; (d)'s `ClaimCode` and the unread `next` of `isPadding` are gone; (e)'s PoC
classes of the ARM walk are gone (the walk follows the table); (f)'s oracle protocol and
`ORACLE_ORIGINS` are deleted; the waves of (a) are numbered 1 to 3, as the roadmap's table numbers them.


## D57. Eight rules that no seedless fixture run can make load-bearing

**Amended by D91 e**: `seed.evidence-hint` is deleted, so seven of the eight rules remain.

**Context.** `g2.rule-coverage` requires every analysis rule to be cited as decisive in a fixture trail
and to move a fixture outcome when `bench ablate <rule> --tier synthetic` disables it, or a decision
record that names the rule and says why it stays. The outcome ablation compares is the entries with
their modes, the extents and the code end of the bench's seedless discover run (D24). Measured on the
29 committed fixtures of phase 2 (bench/dataset/synthetic/index.md, wave 3), and again on all 31 after
D58 added two, eight rules move that
outcome on no fixture, and by construction on no ROM:

- `region.startup`, `region.padding`, `region.data-after-code` run after the passes (driver/run.ts,
  runDriver), when no function or extent can change any more, and write only claims or the startup
  region, which the outcome does not contain. Their effect is judged where it is used: the startup
  region by the startup exclusion of every dataset and the held-out classifier's `startupEnd` (§8.4),
  the padding and data claims by the emission of phase 3 (`.align` and data slices).
- `seed.listed`, `seed.override`, `seed.evidence-hint` seed only from `AnalysisOptions` (the TOML's
  listed functions, overrides, evidence hints), which a seedless discover run never has. They are
  proven by their unit tests, by `g2.confirm-equals-discover` (the listed set) and by the phase-4 to
  phase-6 gates that pass options.
- `valid.in-rom-unclaimed` never fails in discover mode: valid() (driver/validity.ts) answers false
  for an entry outside the ROM, odd or claimed before whyInvalid runs, as the PoC's valid() does, and
  the only rule that asks whyInvalid directly, the gap head, asks only at a free cursor. The rule
  decides in confirm mode, where a listed entry inside other code reaches whyInvalid
  (`W_LISTED_INVALID`), and in diagnoseMisses, which gives a miss inside found code the reason
  'inside-code'.
- `bl.noreturn-before-noncode` re-labels as never-returning a call after which the caller's walk
  already stopped on non-code (the walk records that dead end itself), and the walk with or without
  the mark reads the same instructions, so no entry, extent or code end moves. It is decisive in the
  trail of `noreturn-call-then-next` (a 'verdict' event: the `bl` at 0x08000122 in Abort is 'noreturn';
  disabled, it is 'call' by another bl rule, with identical entries and extents). What it changes is
  the verdict record, from which the held-out classifier reads the never-returning sites of label
  clause (a) (bench/src/analysis-run.ts, noReturnSites): without it a label right after such a call is
  classified glued.

**Decision.** These eight rules stay without a fixture that moves an outcome, and this record exempts
them from `g2.rule-coverage`. It exempts no other rule: a rule that moves an outcome on some fixture
but that no trail event cites is a defect of the trail to fix in the driver, never a reason for a
record here. Three fixtures were added for rules the first 26 fixtures did not make load-bearing
(`pointer-table-before-leaf`, `computed-jump-callback`, `large-data-referenced`); the coverage table
of bench/dataset/synthetic/index.md names the fixture of every other rule.

**Consequences.** test/unit/fixtures/coverage.test.ts asserts that disabling each of the eight moves
no fixture outcome, so a change that makes one load-bearing (a region rule moved before a pass, a
bench run with seeds) fails until its exemption is replaced by a fixture.

**Revision (phase-2 review, D59).** `valid()` no longer repeats `valid.in-rom-unclaimed`'s test: the slot
judges outside, odd and claimed entries in discover mode too, and its rejection names the rule. Disabling
it still moves no fixture outcome (the reading rules reject the same entries), so the exemption stands
on the measurement, which test/unit/fixtures/coverage.test.ts repeats.

**Rejected.** Adding the claims and the startup region to the ablation outcome (every claim edit would
then count, which says nothing about the entries the gate protects). Ablating with TOML seeds or
options (the bench scores a seedless run by D24; the seed rules have their own gates). Fixtures that
reach `valid.in-rom-unclaimed` through confirm mode (ablation runs discover only).


## D58. The trail cites every decision a rule makes, walk steps included

**Context.** g2.rule-coverage requires a decision event of the trail (accept, reject, verdict, claim,
absorb) to name each rule that moves a fixture outcome. After wave 3, fifteen load-bearing rules were
named by none: the driver emitted an acceptance under the proposing rule and named the acceptance rule
only in its note; the gap slots prefer and skip emitted nothing; and a walk-slot answer left no trace
but an exit record, with no rule at all for a pool, a table, an indirect call or dropped padding. D57
says such a rule is a defect of the trail to fix in the driver, never a reason for an exemption.

**Decision.**

- (a) In grow, when an acceptance rule takes a harvested candidate, the driver emits a second 'accept'
  event under that rule beside the proposer's (detail: which proposer's candidate it took).
- (b) The prefer slot's Thumb/ARM choice at a cursor and the skip slot's next cursor are 'verdict' events
  (fill-gaps.ts, `preferred`, `skip`).
- (c) `Reading.steps` (frozen type `WalkDecision {at, rule, step}`) lists the walk-slot answers a walk
  applied, in walk order. The walkers record them only when `WalkEnv.trace` is set, which the driver sets
  when a trail sink is given and the level is not 'off', so a normal run walks and allocates exactly as
  before and no digest moves (FunctionFact and the codec do not carry steps). The settle loop keeps the
  answers of every round, deduplicated: an earlier round's noreturn-call or padding answer decides the
  bl verdict that the last walk only applies. The driver emits one 'verdict' event per step when it
  takes or absorbs a reading, so only the readings that became functions are cited.
- (d) 'verdict' now means a rule's decision at one instruction or cursor: a bl site, a walk step, the
  Thumb/ARM choice or a gap skip. `romlift explain` prints them under "verdicts" (it said "bl
  verdicts").
- (e) Two fixtures make the last two uncovered rules load-bearing: inline-arm-switch (m4a's
  umul3232H32 shape) and recursive-far-call (agbcc C: a recursive call 2.4 KiB past the entry after a
  guard that calls a never-returning function, so the only return follows the call).

**Consequences.** Every rule of RULES is either cited and load-bearing on a named fixture or exempted
by D57; the explain goldens grew by the walk and gap verdicts of their 256-byte buckets.

**Rejected.** Renaming the acceptance event to the acceptance rule (the seed and harvest rules would
lose their citation). Emitting walk events from inside every walk (the readings of rejected candidates
and every settle round would flood a 'decisions' trail with answers that changed nothing). Recording
steps unconditionally (it costs the walk an allocation per pool load with no reader when the trail is
off).

## D59. Phase-2 review: the oracle deleted, every decision through its slot, the walk bounded

**Context.** The adversarial review of phase 2 (17 October 2026; every finding's disposition is in
[phase-2.md](phase-2.md), "Review") found that the driver repeated two rules' predicates inline and
hard-coded rule ids and slot counts, that the retired lockstep oracle was still threaded through the
pure driver and brought back the PoC's LIFO order, that the ARM walk and a profile table kept PoC flow
classes and Thumb register effects outside the ISA rows, that a valid cartridge with a large zero
region ran the analysis out of memory, and that two rules and several contract members had shipped
with no decision record.

**Decision.**

- (a) **The lockstep oracle is deleted.** `RuleOracle`, `consult`, `ORACLE_ORIGINS`, `OracleQueries`,
  the oracle branch of `resolveRules`, `bench/src/lockstep.ts` and their tests are gone; the lockstep of
  architecture §4.5 is historical. Its evidence (milestone M1, the `parity` member of `results.json`)
  stays committed and `g2.poc-parity` checks it, now also that the commit it names is an ancestor of
  HEAD; it is never re-run, because the driver no longer runs in the PoC's order (`'poc-lifo'` was
  deleted by `c608a33`). `export-poc --mode queries` still writes the log and re-reads it through
  `bench/src/poc-log.ts`, which stays as that command's validator. This supersedes D56 (f).
  (`g2.poc-parity` is retired by D127 a; `test/local/poc-parity.test.ts` checks the evidence.)
- (b) **Every decision is a slot's.** The driver repeats no rule's predicate and names no rule id: the
  gap's head is accepted only through the proposers after the pair (`gap.tiled-hole-inner`), at the gap
  start and after the end-anchor loop, proposed by the head rule with a second 'accept' event under the
  proposer (D58 a); `valid()` judges outside, odd and claimed entries through the validity slot
  (`valid.in-rom-unclaimed`'s `checkEntry`); `pointerCandidates` returns one list per resolved harvest
  rule; the calls of an absorbed block go through the queue slot; an unanchored candidate is rejected
  under the rule that proposed it. Proposers return a `Proposal` and accept rules an `AcceptHold`; the
  driver stamps the id of the slot it called, so no rule spells its own id, and accept rules judge a
  candidate by its origin (`v.originOf(proposedBy)`), never by another rule's id.
- (c) **The ISA rows are the only source of flow classes and register effects.** The ARM walk and
  `gap.arm-scan` follow the decoder's Flow; the PoC's classes (`add/sub pc, pc, #imm` as adr, the
  ARMv4T-undefined encodings as other or pc_write) are gone. On the five tuning ROMs and the 31 fixtures
  no analysis digest moves; test/local/poc-decoder-differential.test.ts still lists every difference
  from the PoC with its count. `InsnSpec.registers` (`RegisterSpec`: written operands, a written
  register list, fixed clobbers, and the operands a written value is followed to) replaces
  `core/profile/thumb-registers.ts`; `registerEffect` (foundation/isa/registers.ts, `romlift/isa`)
  reads it. This supersedes D56 (e).
- (d) **The walk is bounded.** `LIMITS.zeroRun` (64): a path over more consecutive all-zero
  instructions stops with a 'zero-run' error and no diagnostic (the bytes are not code).
  `LIMITS.walkInsns` (65,536, five times klonoa's largest function): a walk that records that many
  instructions stops with a 'walk-limit' error and raises `W_WALK_LIMIT`. Both are decode errors to
  `valid.decodes`. A unit test analyses a 32 MiB mostly-zero image under a 256 MiB V8 heap. This
  applies D42 to the analysis ahead of phase 3's `g3.large-rom`.
- (e) **The rules and contract members phase 2 added**, now in architecture §4.1:
  `walk.inline-arm-switch` (walk slot, after `walk.bx-pc-veneer`; a Thumb `bx rN` after `add rN, pc, #0`
  enters ARM code right after it, which is this function's tail; restsOn: hand-written code enters ARM
  in place and runs the ARM body as one function; WalkStep `'arm-tail'`, `Reading.armTails`,
  `ReadingShape.armTails`) and `bl.target-beyond-callee` (bl slot, before
  `bl.target-pops-unpushed-frame`; a far `bl` past the entry of another function the caller calls is a
  call; restsOn: a far jump reaches the caller's own tail, and a function never contains the entry of a
  function it calls; it removes the order dependence milestone M4 exposed in `pops-unpushed-frame`);
  `WalkCursor.back`, `InsnLookup` for `Reading.insnAt`; `WalkDecision`, `Reading.steps` and
  `WalkEnv.trace` (D58); `withVerdicts` (reading.ts) builds the settled reading, so only reading.ts
  builds readings; `CLAIM_KINDS` and `claimName` derive from `Claim`, the one claim enumeration;
  `SealedCounts` counts the `other` false entries and splits the glued misses (`gluedWhere`: inside a
  found extent, outside every extent, past the code end), counts only (D25); `shell/rom.ts` `readRom`.
- (f) **Confirm mode's labels** (milestone M6): a listed entry with `label = true` is a walk boundary
  only once it is taken, as discover's walk of the function around it saw it (driver/state.ts
  `isListedBoundary`).
- (g) **Removed until their phase:** the profile's `misfitThreshold` (`W_PROFILE_MISFIT` has no raiser,
  and no rejection rate measured on the tuning ROMs separates a fitting profile: fe7j rejects more
  candidates than it accepts) and `isPadding`'s `next` (never read; "0x46C0 only before a pool" returns
  with the emission that needs it).
- (h) **`defineRule` stays internal** (`romlift/internal`): a rule runs only from the registry of this
  repository, so there is no public extension point to version; roadmap 2.0 lists it there.
- (i) **Names.** The phase-2 component that built the driver is `p2-driver` (it ran as `p2-engine`, a
  term the naming rule forbids); D53 says codebase `family`.

**Consequences.** On the five tuning ROMs and the 31 fixtures functions, extents and claims are
unchanged; rejections change (rule ids, zero-run and walk-limit details) and sa3 raises four
`W_WALK_LIMIT` (tile-map data that decodes as 128 KiB of shifts). Analysis CPU drops on pokeemerald
(4.8 s to 2.9 s) and klonoa (0.70 s to 0.27 s). `g2.checks-fail` has four mutation files (the lockstep
reporter's is gone). `g2.held-out` still fails on tmc ([phase-2.md](phase-2.md)); D53 is unchanged.

**Rejected.** Keeping the oracle behind one driver hook (it would keep the PoC's LIFO order alive in the
product for evidence that is already committed). Keeping the PoC's ARM classes as a table override (no
reading of the tuning set depends on them). An instruction cap alone (klonoa padded with 4 MiB of zeros
still peaked at 2 GB: 294 candidates in the zeros each walked 65,536 instructions). Raising
`W_WALK_LIMIT` for zero runs (every tuning ROM would warn on its data candidates).

**Revision (fix round 2 of the phase-2 review).** The re-review of fix round 1 found that (b) still had
exceptions and that memory was still unbounded in the number of candidates. Added:

- (j) **fillGaps counts what it adds.** Its return value, the fixpoint test of a pass, is the sum of what
  `accept()` reports, the calls an absorbed block adds included (`absorb` returns them). A hole head
  taken mid-gap is accepted under the head rule as at the gap start (the PoC's `tryTiledHole` and
  `fillGaps` both say 'tiled hole'), so its provenance no longer depends on its position. Before, an
  unlisted mid-gap head counted as one function in every round and a confirm run spun to
  `W_FIXPOINT_LIMIT` (10,000 rounds per pass).
- (k) **(b) without exceptions.** `grow` asks the validity slot about every harvest target that is not a
  function, claimed ones included: `valid.in-rom-unclaimed` rejects them before any reading, so
  disabling it changes the verdict; its unanchored rejection names the accept rules that declined,
  not the driver's reading of a prologue. An accept veto's decision is a rejection under the veto's id
  (`AcceptVeto.reason` is read), and `diagnoseMiss` names the veto of a vetoed miss.
- (l) **The gap scan's remaining code is traversal and format.** Stepping over bytes a claim rule
  already claimed, and never standing in the cartridge header (a fact of the GBA format, as `contains`
  is; phase 3 claims the header, correctness-6), are not rule decisions and stay in the driver. The
  absorb retries (a block a claimed halfword or one zero halfword on) moved into `gap.adr-block-absorb`.
  Gap positions are bus addresses. The forward slot is typed `{ thumb, arm, after }` instead of by
  position, with the ranks of the old list (0, 1, 2…), so the worklist order is unchanged.
- (m) **Analysis memory is bounded in the number of candidates.** `LIMITS.candidateBudget` (262,144)
  binds the distinct harvest targets grow judges in a whole run (revised in fix round 3; it bound each
  grow round at first, and since the targets that fail intrinsically leave the next snapshot, every
  later round judged a fresh 262,144, so rejections, time and memory grew with the rounds times the
  budget: fe7j plus a 16 MiB flood left 4.2 M rejections). Past it a fresh target is not judged, a
  target judged before still is, and `W_CANDIDATE_BUDGET` is raised once. The tuning ROMs judge at most
  13,431 distinct targets in a run (pokeemerald; 13,423 on the six at `8fba183`'s successors, measured
  on 18 October 2026, tmc 9,673). `LIMITS.epochReadingBytes` (256 MiB by `readingBytes`' estimate; the
  "about 105 MB at most" first recorded here was wrong: measured on 18 October 2026, pokeemerald holds
  208,344,064 bytes in one epoch, 78% of the budget, and already held 206 MB at `22cbc77`; fe7j 120 MB, tmc
  113 MB): past it the candidate readings an
  epoch holds are dropped, their verdicts staying memoised and their 'epoch-reuse' facts dropped with
  them (`forget` in epoch.ts is the one path out of `settled`), and `W_READING_BUDGET` is raised once;
  a dropped reading asked for again is walked again, so (D13) holds exactly below the budget. A flood's
  rejections and verdicts are bounded by the budget; its time still grows with the grow rounds, because
  each round's harvest enumerates the flood (fe7j plus 16 MiB: 160 s, 1.9 GB peak RSS, 261,475
  rejections). The flood tests are a stress tier in `test:local`.
- (n) **`AnalysisTuning.worklist` is removed**: it had one value and no reader.
- (o) **No hand decoding outside the ISA.** `isConditional` (from the row's `cond` field) and
  `thumbWordAt` (foundation/isa/decode.ts) replace `word >>> 28 !== 0xe` in the ARM walk and
  `gap.arm-scan` and the halfword pairs of the Thumb walk and `accept.tiny-anchored-at-start`.
  `registerEffect` throws `RomliftInvariantError` for an operand name its row lacks, and a table test
  checks every RegisterSpec name of every row.
- (p) **The glued split uses the label classifier's functions**: a glued miss is `insideExtent` only
  inside the extent of a found function that has an ELF entry (`classify.ts` `gluedWhere`).
- (q) **A failing gate keeps its notes.** `failureDetail` (test/gates/gate.ts) appends the notes a gate
  wrote before it failed to its failure message, so the gate record carries the measurements that
  explain a failure (a sealed ROM's counts).
- (r) **Seeds are checked before round 0** (fix round 3). A seed whose entry is not a non-negative safe
  integer, whose mode is neither `thumb` nor `arm`, or whose size is not a positive integer that fits the
  ROM from its entry is left out with `W_SEED_MALFORMED` (new) and is absent from the result's options;
  an entry of NaN ran a confirm run out of heap, a negative size made an extent that misses its entry. An
  entry that is odd, outside the ROM or listed twice is well formed and judged by validity
  (`W_LISTED_INVALID`).
- (s) **`seed.rom-entry` proposes the startup target only when its first ARM word is wholly in the
  ROM** (fix round 3): a truncated image (the header plus a halfword) gave a function with an empty
  extent. The rule cannot raise a diagnostic; the image's single function at 0x08000000 says what was
  found.
- (t) **`bench run` never drops the printer member silently** (fix round 3). It records the local corpus
  summary when it is current; otherwise the previous artifact's member while its inputs digest still
  equals `corpusInputsDigest` (computed from the source tree, no corpus run needed); otherwise it refuses
  to write and says to run `npm run corpus`. The phase-2 exit list runs `npm run corpus` before
  `bench run`.

Consequences: functions, extents, claims and the parity view are unchanged on the five tuning ROMs and
the 31 fixtures; rejections change (claimed harvest targets, veto rejections, the unanchored detail), so
every analysis digest moves in fix round 2; tmc's glued split reads 2 inside an extent, 15 outside, 34
past the code end (its verdict is unchanged). (q) to (t) change no analysis digest of the tuning ROMs:
no tuning run reaches either budget, passes a malformed seed or is truncated.

## D60. The owner's answer to §12 item 4: tune on tmc, with the rules and conventions it needed

**Status (the owner's answers, 18 October 2026).** The owner answered Q1 to Q5 (D61): (j) is restored for
every ROM ("Use $d for every ROM"), the two-families condition is waived ("Waive both"), `g2.poc-parity` is
scoped to the five ROMs of the M1 evidence and tmc is a benchmark row in `g2.baseline-rows` ("Keep tmc as
99.94%. It's a benchmark row that we can improve later"), and D8's `resettle` was built, measured and
reverted, tmc's six differences of Q3 recorded as a known limitation ("Build resettle, else accept"). The
gates D60 left open below are answered there; the rules (a) to (i) are unchanged, but for the
straight-line argument scan of (e) (overfitting-r2-1).

**Status (fix round 2, 17 October 2026).** The adversarial review of `f802822` found one more gate change
the owner had not authorised (the code-end convention of (j), the only reading under which tmc passes
`g2.code-end`) and a waiver applied on an inference (the two-families condition of `g2.held-out`), and
that fix round 1 had claimed generality from preconditions rather than decisions. Fix round 2 withdrew
(j) (owner question Q5), waived only the fresh-family condition (Q4 stays open and the gate fails on the
other), made `g2.poc-parity` check its coverage once historical (retired with that gate by D127), recorded each rule's decisive effect
(on tmc only: every rule is single-instance), widened `seed.ram-copy` to end-pointer copies and pool
boundaries with windows set from the measured distribution, added fixtures for the untested clauses, and
pinned tmc's PoC reference by content. Phase 2 does not land until the owner answers Q1 to Q5.

**Status (fix round 1, 17 October 2026).** The adversarial review of `74ec273` found that the landing at
`808513f` rested on three gate changes the owner had not authorised (a `g2.poc-parity` fail frozen by
raising `phase.json`, the `scaffold` family not asked of tmc, a confirm mode that made
`g2.confirm-equals-discover` pass by construction) and on rules whose generality was asserted, not
measured. The fix round reverted the unauthorised changes ((k), (l), `phase.json` back to 1), measured the
PoC on tmc, made the code-end convention uniform (j), rewrote `seed.ram-copy`'s copy recognition (e),
added one fixture per rule branch and recorded each rule's counter-check below. Phase 2 does not land
until the owner answers the questions of phase-2.md ("Owner questions").

**Context.** Phase 2 did not land because `g2.held-out` failed on tmc (zeldaret-tmc, the only sealed ROM
of a codebase family absent from the tuning set): raw recall 99.37% below 99.46%, 51 `glued` misses (2
inside a found extent, 15 outside every extent, 34 past the code end), 3 label candidates, and a code end
4,130 bytes before the ELF's; pokefirered and pokeruby passed but are both `pret-gen3`, a family of the
tuning set. D53's safe default held. On 17 October 2026 the owner, Bruno Macabeus, answered architecture
§12 item 4: **"Tune on tmc, no new ROM."**

**Decision.**

- **The owner's decision.** tmc is revealed (`bench run --reveal tmc`, `306eaf2`) and is tuning data; its
  misses are fixed with general rules and its remaining rows are classified like those of the other five
  tuning datasets. pokefirered and pokeruby stay sealed and must keep passing. `g2.held-out` is recorded as
  having no held-out ROM of a family absent from the tuning set: that waives its fresh-family condition
  (one passing ROM from a family absent from the tuning set), and the gate prints the waived condition with
  its grounds (`WAIVED: …, by the owner … on 2026-10-17 (D60; the owner's words …)`). The two-families
  condition (the passing ROMs span two codebase families) is not in the owner's words: fix round 1 waived
  it by inference (pokefirered and pokeruby, both `pret-gen3`, must pass and phase 2 then lands), and fix
  round 2 withdrew that (gate-honesty-r1-2, code-quality-r1-2), so the condition still applies and the gate
  fails on it, printing that it waits for owner question Q4 (phase-2.md, "Owner questions"). Once the
  owner confirms, the waiver's `grounds` gain the answer and the condition is waived with it. The waiver is bound to the facts it was decided on: the sealed datasets
  pokefirered and pokeruby by name, ROM SHA-1 and ELF SHA-256, and the tuning families fe-gba, kleod,
  pret-gen3, sat-r and zeldaret-tmc; any change to either ends it and needs a new decision. Every per-ROM
  threshold, the seal and "at least two sealed ROMs pass" still decide. The verdict is one function,
  `heldOutVerdict` in `test/gates/held-out-verdict.ts`, which the gate calls and the unit tests cover. This
  is the only gate change the decision authorises. A sealed pair of a fresh family is still needed before release 1 claims
  generality (D53).
Each rule below names its fixture (each `expect.json` fails with the branch reverted, checked by forcing
the branch's condition off) and its counter-check: where on the six tuning ROMs its condition holds, and,
since fix round 2 (overfitting-r1-1), where it decides an outcome (disabling it moves a row). Fix round 1
claimed generality for (e), (g) and (h) from the count of a precondition on several ROMs; that was wrong:
**the measured effect of the whole D60 rule set is on tmc only.** Each branch disabled at `f802822` moves
only tmc rows (review of `f802822`: the veneer array, the 2-mod-4 halfwords, the stub copies, the
forward-chain pointer test, the resume, the adr tests); with `seed.ram-copy` and
`accept.prologue-and-calls-accepted` both disabled, fe7j, klonoa, pokeemerald, sa2 and sa3 keep their
rows (tp 7,724, 556, 15,856, 2,892, 4,693, the same false entries, extents and code end) and tmc drops to
tp 8,597. So every rule (a) to (h) is single-instance in the sense of D53: its decisive conditions hold
on one ROM, its fixtures are self-authored, and tmc's after-numbers are no evidence of generality until a
sealed ROM of a fresh family passes.

- (a) **The gap scan resumes through the profile** (fill-gaps.ts `resume`): after a reading, at the
  halfword where it ends when `alignment.thumbFunction` allows a Thumb function there and the halfword is
  not padding (`idioms.isPadding` on both bytes), else at the next `alignment.cFunction` boundary. The PoC
  always took the next word, so libgcc's `_call_via_r8` … `_call_via_lr` (2-byte stubs at 2 mod 4) and an
  alternative entry `movs r3, #1; b …` right after a function were never candidates. Traversal, not a rule
  (D59 l): the profile decides where a function may start, the proposers what starts there. Fixture
  `gap-resume-2mod4`. Counter-check: fires once on pokeemerald (0x082DF012, found without it too, so it
  decides nothing there) and 9 times on tmc (8 entries recovered): decisive on tmc only, single-instance.
- (b) **`gap.end-anchor` takes a veneer-array element**: a two-instruction `ldr rN, [pc, #k]; bx rN` whose
  code ends exactly where an accepted stub of the same shape starts counts without `gapScan.minInsns` and
  without filling the hole (its pool lies after the array). Fixture `veneer-array`. Counter-check: 5
  times, all on tmc, in one array: single-instance.
- (c) **`gap.end-anchor` takes the halfword between two words** as a candidate when the profile lets Thumb
  functions sit there and it opens with `push {.., lr}` (`idioms.opensWithPushLr`), ranked as a prologue
  with the word candidates by the end anchor's one rule (fix round 1: it no longer skips the word
  candidate). Fixture `push-lr-2mod4` (both readings valid). Counter-check: once, on tmc (0x08007DCE):
  single-instance.
- (d) **`claim.dead-code-in-extent` leaves an unreached copy of the reading's own entry stub free**: when
  the reading opens with `movs rX, #k; b T`, an unreached `movs rX, #k'; b T` (same register, same target)
  inside its extent is another entry of a stub table that shares one tail, not dead code. Fixture
  `entry-stub-table`. Counter-check: once, on tmc (CreateSwampDrownFx): single-instance.
- (e) **`seed.ram-copy`** (new queue rule, origin `ram-copy`, profile field `ramCopy: { argInsns: 12,
  jumpInsns: 8 }`; copy recognition rewritten in fix round 1, `f39242a`, and widened in fix round 2):
  accepted Thumb code that calls a copy names [S, S + L) as the load image of code that runs at D. The
  copy is recognised by what the callee does, never by a fixed argument order: a BIOS CpuSet or
  CpuFastSet (an inline `swi 0x0B/0x0C`, or a `bl` to a stub that is the swi and a return;
  `foundation/rom/bios.ts`: r0 source, r1 destination, r2 a control word whose count and unit give L,
  CpuFastSet's count rounded up to a multiple of 8 words as the BIOS moves it, a fill copying nothing), or
  a copy loop (forward data flow over the callee tags the argument registers; a load through one
  argument's register makes it the source, a store through another's the destination, and the third is
  the size: in bytes when added to a pointer; the end itself when a copy pointer is compared with it,
  `cmp`, so L = end − that pointer's argument (fix round 2, overfitting-r1-3: `CopyWords(src, dest, end)`
  of the `code-copied-to-ram` fixture was declined before); else the store width over the one amount it
  is decremented by). S, D and L are the argument values in the straight-line run of at most `argInsns`
  instructions before the call (pool literals, `movs`, register copies, `adds`/`subs`, `negs`, `ands`,
  `orrs`, shifts; a call forgets r0..r3, r12 and lr). Since the review of `8fba183` (overfitting-r2-1) the
  run is straight-line in fact: it stops before a join point (a branch, jump-table or far-`bl` target of
  the reading; since fix round 2 of D61, overfitting-correctness-r1-1, also the reading's entry and the
  target of every `bl` of the reading, returning or noreturn) and at an instruction that does not fall
  into the next (an unconditional exit: a return, a register jump, a branch, a `bl` walked as a jump or
  that never returns; with every join in, it lies only right before a join and decides nothing alone);
  before, it walked back by
  layout across both and could read S, D and L from code that never flows into the call. Negative fixture
  `ram-copy-args-straight-line` (arguments loaded before a `pop {pc}`, the call reached only from a `beq`:
  the old scan maps a veneer's IWRAM pointer into a data object and proposes the false ARM entry
  0x08000138), and unit cases for each stop (the join test alone decides the case where the setup falls
  into a call that a `bne` also reaches; in a walked reading an instruction after an exit is always a join
  point, so the exit test is the straight line's definition rather than a separate decision). Measured: no
  row, extent, code end or analysis digest moves on the six tuning ROMs or the sealed pair. D lies in IWRAM and [D, D + L) fits in it (the memory map's 32 KiB). **The windows are
  set from the tuning set's distribution with a stated margin, not derived from codegen** (fix round 2,
  overfitting-r1-2: the "3 × 2 + 2" derivation was contradicted by tmc's own setup, whose size argument
  takes three instructions): the shortest window recovering all three arguments of each of the 15 copy
  calls the rule recognises on the six tuning ROMs is 3 (6 calls), 4 (2), 6 (6, the m4a CpuSet on every
  ROM) or 7 (1, tmc); `argInsns` is the maximum plus five, 12 (7, 8, 12 and 16 give the same rows on all
  six; 6 loses tmc's 4,956-byte block), and fixture `ram-copy-setup-bound` has a setup of exactly 12, so
  11 fails it. The jump after an IWRAM pointer load has its own window, `jumpInsns` 8. Fix round 2 wrote
  "the 39 jumps … take 1 (33), 2 (2), 3 (2) or 5 (1)", which does not add up (38) and counted tmc's load
  sites alone; re-measured after the review of `8fba183` (code-quality-r2-1, overfitting-r2-2,
  gate-honesty-r2-5, code-quality-r2-3), one count per load site (the cartridge entry's extent shares the
  startup's load, two tmc entries share one): the 46 sites the rule finds on the six ROMs (fe7j 1, klonoa
  1, pokeemerald 1, sa2 2, sa3 2, tmc 39) take 1 (40), 2 (2), 3 (3) or 5 (1) instructions, 40 + 2 + 3 + 1
  = 46, and the copy calls of the argument window are 15 per site as above (fe7j 2, klonoa 1, pokeemerald
  1, sa2 3, sa3 5, tmc 3; 6 + 2 + 6 + 1). 8 is the maximum plus three. Only the jumps at 1 decide a
  function on the six (every window from 1 to 16 gives the same functions), so the window rests on the
  distribution and on a unit test that pins it: a jump exactly 8 instructions after its load is found
  with the profile's 8 and missed with 7. An IWRAM pointer P in (D, D + L) that accepted code loads from its pool and jumps through
  (`bx`, `mov pc`, `bl` to a `bx rN` stub of that register, libgcc's `_call_via_rN`) names the entry S +
  (P − D), Thumb when P is odd, when it opens a function: the instruction before it is an unconditional
  exit, or the word before it is a literal pool (claimed as one, or a pool of the reading of another
  entry the accepted jumps name in the block; fix round 2, overfitting-r1-5: a pool word decodes as
  whatever instruction it happens to be, so the exit test alone declined every entry after a pool), and
  no lower entry proposed with it reaches it. A pointer equal to D is not used: the copy names the
  block's start already, and mapping a block from its start is phase 6's `runs_at` (§6.7). Re-measured in
  fix round 2, now that the end-pointer loop is recognised: mapping it changes no bench row on the six
  tuning ROMs (only origins: the analysis digests of fe7j, klonoa, sa2 and sa3 move) and adds the false
  entry 0x0800012C to `code-copied-to-ram`, the load image of a routine the ELF types only at its IWRAM
  address. IWRAM only and jumps only: EWRAM copies and stored pointers gave false entries on pokeemerald
  and fe7j. Stateless: each (copy, jump) pair is proposed when the later of its two functions is accepted;
  a callee is read only for a call whose r0..r2 hold an IWRAM address, a ROM address and a third known
  value. Fixtures: `ram-code-entries` (a source-first copy routine), `ram-copy-memcpy` (agbcc C
  `CopyBytes(dest, src, n)`), `ram-copy-bios` (CpuSet in 32-bit units and CpuFastSet of 10 words),
  `ram-copy-setup-bound` (the argument window), `ram-copy-call-via` (the `bl _call_via_r3` jump; without
  it tmc loses 9 true positives at fix round 2, 24 before the pool boundary; code-quality-r1-1), `ram-copy-entry-boundaries` (the
  end-pointer loop, a declined fall-through entry, an entry after a pool); each fails with its branch
  reverted, and the unit tests cover the CpuFastSet rounding and the clause that declines an entry inside
  a lower proposed entry's code. Counter-check (where the rule's condition holds, and where it decides):
  the copies are recognised on all six ROMs (fe7j 2, klonoa 1, pokeemerald 1, sa2 3, sa3 5: the m4a
  SoundMainRAM CpuSet on all five, plus game copies to IWRAM; tmc 3), but on the five every jump points at
  its block's start, so the rule names 0 entries there and disabling it (`bench run --disable
  seed.ram-copy`) leaves their analysis digests unchanged: **its decisive effect is on tmc only**, where one copy (InitOverlays' MemCopy of the 4,956-byte block) names
  38 entries, 11 accepted. Single-instance in the sense of D53: one block of one ROM. Its own count on tmc:
  of those 11 proposals 2 are labels the ELF does not type (0x080B1AA8, 0x080B1B0C, `pointer-entry`:
  genuine entries reached through veneers); disabled, tmc loses 33 true positives and 6 false entries
  (those two and four that other rules find inside the block it brings into the code). The fix-round-2
  changes leave every bench row of the six ROMs and both sealed ROMs unchanged; on tmc the pool boundary
  moves origins and two unsized extents (analysis digest `d8aac78c…` → `5c747e55…`: arm_CalcCollisionDirection
  and arm_DrawEntities are now taken by this rule, `sub_080B255C`'s extent ends at 0x080B299C instead of
  0x080B280C and `sub_080B2874`'s at 0x080B289C instead of 0x080B299C, both FUNCs of size 0, so no extent
  row moves). (e), (f) and (g) form one chain: (f) and (g) decline words and labels inside the same
  copied block of the same ROM, which only (e) brings into the code.
- (f) **`gap.forward-chain` declines a word holding an accepted Thumb function + 1** (word-aligned, odd,
  the word − 1 a function): a literal pool word, not code; the skip slot steps over it. Fixture
  `pointer-word-in-gap`. Counter-check: declines 6 words, all in one pointer table of tmc's copied block:
  single-instance (part of the (e) chain).
- (g) **`seed.adr` proposes only unclaimed words that read as ARM code**: an adr onto claimed words (code,
  the function's own extent included, since an accepted function's code is claimed when its queue rules
  run: a return address, a table of its own; a pool or a table) names a label or data, and one onto
  undecodable words names data. Fix round 2 (overfitting-r1-6) removed the separate own-extent clause of
  `72e97d8`: deleting it changed no fixture and no row on the eight ROMs, because the claim test already
  declines those targets. Fixture `adr-label-and-data` (negative). Counter-check, per sub-condition: the
  claim test declines the startup code's adr onto the interrupt handler on all six ROMs, a target that is
  already a function (no decision), and 2 targets on tmc inside their own function's extent (0x080B2440,
  0x080B286C, claimed as that function's code); the decode test declines 3 targets on tmc (0x080B1D8C, 0x080B1FEC,
  0x080B1FFC), the only declines that move rows (without it tmc gains 15 false entries, 3 unlisted, review
  of `f802822`). On the five the rule keeps every adr target (fe7j 2, klonoa 1, pokeemerald 2, sa2 1, sa3
  1: the interrupt handlers). Its decisive effect is on tmc only, inside the block (e) brings into the
  code: single-instance.
- (h) **`accept.prologue-and-calls-accepted`** (new accept rule, after `accept.pointer-table-run`): a
  valid data-pointer candidate with a word-aligned prologue, a return and at least one call, every call on
  an accepted function, is taken: three independent signs of a function that bytes of data do not show by
  chance. Fixtures: `data-named-between-data` (positive: disabling the rule loses ScriptCallback) and,
  since fix round 2 (overfitting-r1-4), `data-frame-not-function` (negative: three blocks of data named by
  a command table that decode as a word-aligned `push {lr}` frame; dropping the call clause takes the one
  without a call, `some` instead of `every` takes the one calling the middle of a function, dropping the
  return clause takes the one that spins). Counter-check (where each condition decides, measured by
  disabling it on the six tuning ROMs): the prologue clause decides on the real ROMs (without it fe7j has tp
  7,720 instead of 7,724, pokeemerald 15,855 instead of 15,856, and a sealed ROM fails; review of `f802822`); the call and return clauses decide no bench row
  on any of the six (without both, rows identical, only origins move), so the measured false-acceptance
  rate below (967 candidates on the six ROMs: fe7j 392, klonoa 5, pokeemerald 288, sa2 98, sa3 98, tmc 86,
  346 with exactly one call, every one an ELF function) is a measure of "data-pointer origin plus a
  word-aligned prologue" on real code, and the call and return clauses rest on the negative fixture
  alone. Its side effect on the five: those 881 candidates were functions of the result already, taken
  later by other rules; the rule takes them in an earlier grow round, which moves the origins of their
  callees (fe7j 2,122 functions, pokeemerald 1,234, sa3 202, sa2 149, klonoa 13) and shortens fe7j's grow
  (8.6 s → 1.2 s), with no row change. Its decisive effect on a row is one tmc function
  (CreateDustFromScript): single-instance.
- (i) **Categories.** `unreached-tail` (code after a hand-written function's return that nothing reaches,
  folded into that function by the ELF) and `pointer-entry` (another entry point of hand-written code,
  reached by a jump through its address: a veneer, `bl _call_via_rN` with its address, or a stored
  function pointer, which the ELF only labels; fix round 1) are new, and both are carried by tmc's rows
  only (unreached-tail 2, pointer-entry 4): they are categories of one ROM, shown on no other tuning ROM and
  in no fixture. `second-entry` keeps its M5 definition (bl-reached helpers: fix round 1 reverted the
  widening that covered `seed.ram-copy`'s own false entries), and so, since fix round 2, does
  `untyped-leaf` (a leaf reached by `bl`; gate-honesty-r1-8): its widening to "through `bl _call_via_rN`"
  covered tmc's 0x080B197C, which no `bl` reaches at its ROM address (code reaches its IWRAM address
  through `bl _call_via_r4`), so that row is `pointer-entry`. `split-after-returning-call` keeps its
  widening from "after `bl _call_via_rN`" to any call whose callee returns (a `bl` to a returning helper,
  or `mov lr, pc; bx rN`), recorded here as different from the reverted ones: it names the same split of
  the truth's disassembler by another call instruction, and the rows it covers on tmc (0x080AF900,
  0x080B20AC) are misses the pinned PoC's own run of tmc has too, not entries a D60 rule added. The cost of
  (e) to (g) in false entries is reported, not hidden by the categories (overfitting-r1-8): tmc's false
  entries went from 8 at `d645160` (the PoC's own run: 7) to 12, precision 99.92% to 99.86%; all 12 are
  listed, 6 of them inside or reached from the block (e) brings into the code. (`unsized-last-function`,
  the category of the withdrawn `codeEnd` row, is gone with it.)
- (j) **Restored by the owner's answer to Q5 (18 October 2026, D61 a: "Use $d for every ROM"); the record of its withdrawal follows.** Withdrawn (fix round 2 of D60): the code-end convention stays the one of phase 1. Fix round 1
  replaced the dataset `codeEnd` row of `80762ff` with a scorer convention, `elfCodeEnd` in
  `bench/src/truth.ts`, that ended an unsized function (hand-written asm without `.size`) at the first data
  mapping (`$d`) or typed symbol after it, in the tuning and the sealed scorer. The review of `f802822`
  (gate-honesty-r1-1, a blocker) found that this changed the ruler of `g2.code-end` and of the sealed
  verdict without the owner: romlift's tmc output is the same under every reading (analysis digest
  `d8aac78c…`), and only the `$d` reading lets tmc pass. Measured on tmc (`sub_080B299C`, FUNC size 0 at
  0x080B299C, `$d` at 0x080B2A30, the next typed symbol at 0x080B2A70): +148 under the phase-1 convention
  (fail), −64 under the pool-inclusive one (fail), 0 under the `$d` one (pass); klonoa +4 and fe7j +8
  under the phase-1 convention, 0 under the `$d` one; pokefirered and pokeruby 0 under both. So
  `elfCodeEnd` is again the largest addr + size of the ELF's functions (an unsized function ends where it
  starts), the PoC's convention and that of every scorer since phase 1, and `g2.code-end` and `bench
  regression` fail on tmc at +148. Whether the convention may change for every ROM, tuning and sealed, is
  owner question Q5 (phase-2.md); the rejected reasons of fix round 1 (the pool-inclusive reading puts the
  end 64 bytes past every reading of the shared pool's last user) are facts for that answer, not a choice
  made here.
- (k) **Withdrawn (fix round 1 of D60).** `747293f` made confirm mode take the listed entries after the
  passes, in discover's order, revising D8 without the owner; with the gate's listed set being discover's
  own output, confirm then replayed discover step for step and `g2.confirm-equals-discover` held by
  construction (0 unlisted on every ROM). It is reverted: D8 stands (a listed entry that is not a label is
  a function from round 0). The gate fails on tmc, on six functions of hand-written code with several
  entries (0x08004274, 0x080042B8, 0x080042BA, 0x080043AC, 0x08008790, 0x080B1A8C; one, 0x08004274, already
  at `d645160`), and passes on the five other tuning ROMs. A fresh reading at take time (dropping the
  epoch's candidate reading) removes two of the six (0x08004274, 0x080043AC) and changes epoch semantics
  (§4.2); D8's `resettle` stage, re-reading under the final function set, would make every entry inside
  another found extent a boundary of the function around it (34 such entries on tmc, 7 to 9 on each other
  tuning ROM: the startup piece and the m4a mixer's inner entries). Which remedy, if any, is the owner's
  (phase-2.md, "Owner questions").
- (l) **The pinned PoC measures tmc too** (fix round 1 of D60, replacing the exemption of `72e6049`, under
  which the `scaffold` family was not asked of tmc and its PoC floors were a vacuous 0). The pinned PoC's
  results never covered tmc, but its code runs on it: `export-poc --mode scored` gives the child romlift's
  dataset (name, ROM, ELF, SHA-1 and lists) for a ROM the PoC checkout has no file of, never writing into
  the checkout. Measured at the pinned PoC source: 8,591 functions, tp 8,582, 54 misses, extents 8,388 /
  8,388, deterministic, and its scaffold rebuilds tmc's SHA-1 (scaffold OK). So the `scaffold` family runs
  on tmc like on the five; `bench poc-check` checks tmc's dump (romlift's rescoring equals the PoC's own
  row of it, scaffold, determinism, pinned source; `baselineRow` false, no baseline row to compare); and
  `bench run` takes that row as tmc's PoC reference (`poc.source` `dump`): `g2.entries`' floor (tp 8,582),
  `g2.extents`' `lost` and `g2.baseline-rows`' diffs are measured, not vacuous, and a tuning ROM with no
  reference at all (`poc.source` `none`) fails those gates. Fix round 2 (gate-honesty-r1-5, code-quality-r1-4)
  pins that reference by content, as the baseline pins the five: `bench/baseline/poc-dump-rows.json` holds,
  per revealed ROM, the digest of the dataset romlift handed the PoC and the digest of the PoC's row
  (tmc: tp 8,582); the dump records the dataset digest it was made on; `bench run` and `bench poc-check`
  refuse a dump made on another dataset or whose row's digest is not the pinned one, and `export-poc
  --mode scored` checks a fresh dump against the file, rewriting it only with `--pin` (the Git diff is the
  review). `bench poc-check` now prints tmc's PoC row as equal to the pinned one, not n/a. The parity and queries modes, and
  `g2.poc-parity`, still cover the five: their evidence is the M1 lockstep at a commit that predates tmc's
  reveal, and `g2.poc-parity` fails on tmc at `landed` 1 (phase-2.md, "Owner questions").
- (m) **`bench/baseline/speed.json` holds tmc**, measured in the baseline's calibration.
- (n) **tmc's improvements over the PoC's own run are accepted diffs** (fix round 1): 49 misses removed
  and 2 false entries removed, each with its commit and reason in `bench/baseline/accepted-diffs.json`.
  The other 8 differences (7 false entries the PoC did not have, one miss whose reason changed) are not
  improvements and cannot be accepted, so `g2.baseline-rows` fails on tmc (phase-2.md, "Owner questions").

**Consequences.** tmc at `d645160` (sealed): 8,589 entries for 8,636 ELF functions, tp 8,582, recall
99.37%, 51 glued, 3 label candidates, 8 false entries, code end −4,130. After (a) to (n) and fix round 2:
8,643 entries, tp 8,631, precision 99.86%, recall 99.94%, 5 misses (`labels`), 12 false entries
(`untyped`), extents 8,388/8,388, code end +148 under the convention of phase 1 (romlift's code end is
where the unsized last function's instructions stop, the convention ends it where it starts; Q5). The pinned PoC's own run of tmc: tp 8,582, 54
misses, 7 false entries, extents 8,388/8,388, scaffold OK, pinned by content in
`bench/baseline/poc-dump-rows.json`. On fe7j, klonoa, pokeemerald, sa2 and sa3 every bench row is
unchanged (entries, true positives, misses, false entries with their origins, extents, code end: klonoa
+4, fe7j +8); analysis digests move only through (c) (two rejections on pokeemerald) and (h) (origins).
pokefirered and pokeruby still pass sealed with unchanged counts. 59 rules, 45 fixtures. Known
limitation: tmc's `arm_sub_080B1FE4`, a two-instruction ARM leaf after an ARM function, is read as Thumb
(the ARM gap scan needs three instructions; the bench scores addresses, not modes). Gates the decision
does not cover, each an owner question of phase-2.md: `g2.poc-parity` (no M1 evidence for tmc; Q1),
`g2.baseline-rows` (8 rows tmc has and the PoC's run of it does not; Q2), `g2.confirm-equals-discover`
(6 functions on tmc; Q3), `g2.held-out`'s two-families condition (Q4), `g2.code-end` on tmc (+148; Q5);
phase 2 does not land until the owner answers them. (Answered on 18 October 2026: D61.)

**Rejected.** A per-dataset `codeEnd` row (`80762ff`; a switch only tmc carried, replaced by (j)).
Confirm mode taking the listed entries after the passes (`747293f`; it made the gate hold by
construction, replaced by D8 again, (k)). Not asking the `scaffold` family of tmc, and a vacuous PoC floor
for it (`72e6049`; replaced by the PoC's own run of tmc, (l)). Narrowing the roadmap's PoC thresholds to
the five ROMs (`28b9005`; not authorised; the thresholds apply to all six). Raising `phase.json` while
`g2.poc-parity` fails on tmc at `landed` 1 (`808513f`; it froze a fail). Mapping a pointer equal to the
copy's destination (measured at fix round 2, with `code-copied-to-ram`'s end-pointer copy recognised: it
adds a false entry there, the load image of a routine the ELF types only at its IWRAM address, and moves
no bench row on the tuning ROMs; mapping a block from its start is phase 6's `runs_at`). Trusting every
mapped pointer (the measured trial: second entries accepted before their heads, three Thumb readings
of ARM code at 0x080B19CC..0x080B19D4). Declining a mapped entry whose previous `b` jumps into its own
straight line, or whose straight line falls into code a lower entry holds (measured in fix round 1: the
gap scan then finds 0x080B1AA8 and 0x080B1B0C in Thumb mode, the wrong mode, with the same counts).
Requiring two calls in (h) (its measured false-acceptance rate is 0 of 967). Pre-settling every listed
seed in confirm mode (10 differences on tmc), and deferring the listed seeds while keeping them functions
from round 0 (11 differences).


## D61. The owner's answers of 18 October 2026 to the phase-2 owner questions

**Context.** Fix rounds 1 and 2 of D60 withdrew every gate change the owner had not authorised, and left
five owner questions (phase-2.md, "Owner questions", Q1 to Q5): four gates failed on tmc and `g2.held-out`
on its two-families condition. On 18 October 2026 the owner, Bruno Macabeus, answered them. His words,
verbatim, and the meaning applied:

- **Q1 and Q2** (`g2.poc-parity` and `g2.baseline-rows` on tmc): **"Keep tmc as 99.94%. It's a benchmark
  row that we can improve later"**. Meaning applied: tmc is a benchmark row at its current numbers, not
  held to the PoC-comparison gates. `g2.poc-parity` is scoped to the five ROMs of the M1 evidence and
  prints "tmc: not applicable, no M1 lockstep run"; `g2.baseline-rows` accepts tmc's rows that are listed
  with a category (the PoC never ran tmc when it was pinned), and tmc's current row (tp 8,631, recall
  99.94%) is the baseline later work must not regress. The five original ROMs stay exactly as strict.
- **Q3** (`g2.confirm-equals-discover` on tmc), the option chosen: **"Build resettle, else accept"**. D8's
  `resettle` stage is built as the architecture designs it; if it changes any row, extent or code end on
  the other tuning ROMs or the sealed pair, it is reverted and the 6 tmc differences are recorded as a
  known phase-2 limitation that the gate reports explicitly (not a silent pass), scoped to tmc only.
- **Q4** (`g2.held-out`'s family conditions), the option chosen: **"Waive both"**. Both family conditions
  are waived with these grounds; pokefirered and pokeruby must still pass sealed, and the gate prints the
  waiver.
- **Q5** (the code-end convention), the option chosen: **"Use $d for every ROM"**. Meaning given: the ELF's
  code end ends an unsized function at the next `$d` mapping symbol (or typed symbol), for every ROM,
  tuning and sealed, in every scorer; record the before/after per ROM (tmc +148 → 0, klonoa +4 → 0, fe7j
  +8 → 0, others 0). (Fix round 1 of D61 restored "in every scorer", which this record had dropped,
  gate-honesty-r0-3. It kept one scorer on the PoC's convention and asked the owner about it as Q7 of
  phase-2.md; fix round 2 of D61 withdrew that reading and the question, because the meaning given
  already answers it: "in every scorer" covers the rescoring of the PoC's dumps too, (a).)
- **Q6** (`g2.confirm-equals-discover` on two more tmc functions, asked in fix round 3 of D60 and kept open
  through fix rounds 1 and 2 of D61), answered by the owner on 18 October 2026, the option chosen: **"Yes,
  cover all 8"**. Meaning given: the known limitation of `g2.confirm-equals-discover` on tmc (e) also covers
  0x080B255C and 0x080B2874: pin their discover and confirm records and the three claim runs
  (0x080B2874..0x080B289C, 0x080B2874..0x080B299C, 0x080B289C..0x080B299C) by content in
  `KNOWN_DIFFERENCES.tmc` next to the six, as measured at HEAD, printed like the six. This is the only gate
  change the answer authorises; (g).

These are the only gate changes the answers authorise; no other gate, threshold or check is weakened,
skipped or removed.

**Decision.**

- (a) **Q5, the code end** (`bench/src/truth.ts` `elfCodeEnd`). An unsized function (hand-written asm
  without `.size`) ends at the data mapping symbol (`$d`, `$d.*`) or typed symbol (FUNC with the Thumb bit
  cleared, OBJECT, SECTION) that closes its last code run: the first one after the last code mapping
  symbol (`$t`, `$a`, numbered or not) that precedes the next typed symbol, or after the function's start
  when there is none. A sized one ends at addr + size. One convention for every ROM, tuning and sealed, in
  every scorer: the tuning scorer (`score.ts` `scoreAnalysis`), the sealed scorer (`seal.ts` through
  `analysis-run.ts`) and, since fix round 2 of D61, the rescoring of the PoC's own dumps (`score.ts`
  `scoreRun`: `bench poc-check`, `g1.bench-harness`). Measured (`bench run`, against `8fba183`): tmc +148 →
  0, klonoa +4 → 0, fe7j +8 → 0, pokeemerald, sa2, sa3, pokefirered and pokeruby 0 → 0; no other count and
  no analysis digest moves.

  *Fix round 2 of D61.* (i) Q7 is withdrawn: fix round 1 had kept the PoC-dump rescoring on the PoC's
  convention (`pocCodeEnd`) and called it an interpretation, but the meaning given with the answer says "in
  every scorer", which already decides it (gate-honesty-r1-1, overfitting-correctness-r1-4,
  code-quality-r1-2). Fix round 1's text also said no gate depended on it; that was wrong: the exception is
  what kept `g1.bench-harness` passing without a re-pin. (ii) The PoC's rows (`bench/baseline/
  poc-2026-10-16.json`; the PoC's own row of tmc, pinned by digest in `poc-dump-rows.json`) are the PoC's
  output, pinned by content (D50), and the PoC's fresh run reproduces them, so they are not rewritten.
  `bench poc-check` compares the rescored row, now under `$d`, with each reference as the scorer measures
  it (`poc-check.ts` `asScored`: `codeEnd.elf` the `$d` end, the delta recomputed from the reference's own
  found end, every other field as it is), and checks separately that the reference's `codeEnd.elf` and
  delta are the PoC's convention's on that ELF (`pocCodeEnd`, now read only there), so the harness still
  reproduces the PoC's numbers under the PoC's ruler. The two together are the old field-for-field
  comparison; nothing is excluded. Measured: `bench poc-check` exits 0 on the six; the rescored PoC rows'
  code end fe7j +8 → 0, klonoa +4 → 0, pokeemerald, sa2, sa3 0; tmc's PoC row (found 0x080B197A) −4,130 →
  −4,278. romlift's own rows do not move. (iii) The end is the `$d` that closes the last code run rather
  than the first `$d` (overfitting-correctness-r1-2): hand-written asm often puts an inline pool
  mid-function and resumes code (1,557 of fe7j's 6,265 unsized FUNCs, sa3 193 of 387, tmc 5 of 249,
  klonoa 1 of 77, measured by the reviewer), so the first `$d` is not where the assembler stopped emitting
  the function's instructions. No ROM's maximum moves (fe7j 0x080C0C50, klonoa 0x08051BD4, pokeemerald
  0x082E952E, sa2 0x080979F6, sa3 0x080CE438, tmc 0x080B2A30, pokefirered and pokeruby code end 0). Unit
  cases: `$t, $d, $t, $d`; a code mapping symbol past the next typed symbol; a sized function ending past
  an unsized later one decides (gate-honesty-r1-2, the case `3f7898f` had deleted). The fixture
  `code-end-unsized-last` now has an untyped pool between the unsized function and the OBJECT, so the
  `$d` (0x08000108), the next typed symbol (0x08000110) and addr + size (0x08000100) differ
  (overfitting-correctness-r1-3).
- (b) **Q4, the family conditions of `g2.held-out`** (`test/gates/held-out-verdict.ts` `FAMILY_WAIVER`). The
  waiver's `grounds.twoFamilies` holds the answer ("Waive both"), so both family conditions are waived and
  printed (`WAIVED: …`) with their grounds, each with its own date and decision (fix round 1 of D61,
  gate-honesty-r0-4: the two-families condition prints 2026-10-18 and D61 b, the fresh-family condition
  2026-10-17 and D60; the unused `pending` field is gone); its binding (the sealed pokefirered and pokeruby by name, ROM
  SHA-1 and ELF SHA-256, and the tuning families of D60) is unchanged, and the count of passing sealed ROMs
  (at least two) and every per-ROM threshold still decide. Measured: `g2.held-out` passes, pokefirered and
  pokeruby pass sealed with unchanged counts.
- (c) **Q1, `g2.poc-parity`** (`test/gates/poc-parity-check.ts`). `SCOPED_OUT` holds tmc with the owner's
  words; the gate judges the five ROMs of the M1 evidence exactly as before (parity digest, rows, every
  lockstep set, the commit an ancestor of HEAD, the pinned PoC source) and prints "tmc: not applicable, no
  M1 lockstep run". With the review of `8fba183` (gate-honesty-r2-1) the gate's check once frozen is its own
  check (`parityCheck`), not a coverage test, so once `phase.json` is raised it is `historical` only when
  that check passes on its scope. Since fix round 1 of D61 (code-quality-r0-6) there is no separate
  `historicalCheck`: the harness runs every gate's `run` once frozen and records `historical` when it
  returns, `fail` when it throws (`gate.ts` `gateStep`); `test/unit/gates/gate.test.ts` runs the harness
  at `landed` 2 on a gate whose run throws (`fail`) and one whose run returns (`historical`). A
  scoped-out name that is no tuning dataset fails as stale. (Amended by D127: `g2.poc-parity`, its `SCOPED_OUT`
  and the `historical` verdict are retired; `test/local/poc-parity.test.ts` and `poc-lockstep.test.ts` check the
  five ROMs' evidence and its commit.)
- (d) **Q2, `g2.baseline-rows`** (`test/gates/baseline-rows-verdict.ts`). `BENCHMARK_ROWS` holds tmc with the
  owner's words and its floor, tp 8,631 of 8,636 ELF functions (recall 99.94%). For tmc (its PoC reference
  the pinned PoC's own run, `poc.source` `dump`) an unaccepted row of the kinds a dataset row carries (a
  miss added or changed, a false entry added or changed) passes when the run's row lists it with a category,
  and the gate prints each such row with its category; any other unaccepted row (an extent change, an
  unlisted or uncategorised row) and any stale accepted diff still fail, and tp or recall below the floor
  fails. Every other ROM, and any revealed ROM the owner did not name, is judged exactly as before. Measured:
  tmc's 8 rows (0x08008B2E `unreached-tail`; 0x080B197C, 0x080B1AA8, 0x080B1B0C, 0x080B21B0
  `pointer-entry`; 0x080B20AC `split-after-returning-call`; 0x080B2718, 0x080B27E4 `local-subroutine`) are
  accepted as listed, 51 improvements as before, tp 8,631 at the floor; the five unchanged. The roadmap's
  narrowing of `28b9005` (D60, Rejected) stays rejected for every ROM but tmc.
- (e) *(Superseded by D114, 15 November 2026: the canonical pass removed the limitation.)* **Q3, `g2.confirm-equals-discover`.** D8's `resettle` stage was built (`f287b0d`: after the passes, in
  both modes, every accepted function read again under the final function set, its own claims released
  while it is read, until no reading changes, then every reading claimed again) and measured: it cuts the
  cartridge entry's extent at the startup piece on every ROM (the startup region shrinks to one 4-byte
  piece, the startup pieces become unlisted false entries: fe7j 0x080000C0 and 0x080001F8, pokeemerald
  0x08000204, 0x08000248 and 0x08000374, sa2, sa3 and tmc 0x080000C0), changes the m4a mixer's extents on
  pokeemerald, sa2 and sa3, moves the sealed pair's counts (entries 12,395 → 12,398 and 11,461 → 11,464),
  makes the gate fail on klonoa, pokeemerald, sa2 and sa3, and leaves tmc's 0x080042BA different; `bench
  regression` against the commit before it: 8 failures. By the owner's condition it is reverted
  (`af0f75c`). tmc's six differences of Q3 (0x08004274, 0x080042B8, 0x080042BA, 0x080043AC, 0x08008790,
  0x080B1A8C) are a known phase-2 limitation: `test/gates/confirm-differences.ts` compares the two views in
  full (every differing function and claim run, not the first). Since fix round 1 of D61
  (gate-honesty-r0-1) the limitation is pinned by content: `KNOWN_DIFFERENCES.tmc` holds each of the six
  functions' discover and confirm records (mode, extent, far verdicts) and the one differing claim run
  (0x080087D2..0x08008886, owned by 0x08008790 in discover, unowned in confirm), as measured at `9c8b282`
  (identical at `95b257b^` and `5e18731`), and the gate accepts tmc only when its differences equal those
  records exactly, printing them as `KNOWN LIMITATION: …` every run. A known function whose record changed
  or that vanished from a view fails as a changed limitation; any other differing function or claim run
  fails wherever it lies; a known difference gone, all six included (the gate judges every ROM, equal
  digests or not; gate-honesty-r0-2), and a record whose ROM is not a tuning dataset fail as stale; every
  other ROM must have no difference. Since fix round 2 of D61 (code-quality-r1-5) every failure message
  gives the count and the first four records of each list (uncovered functions, changed functions,
  extra and changed claim runs). **Measured: tmc has eight differing functions at HEAD, not six.** Q3's count was
  taken at `9c8b282`; `95b257b` (fix round 2 of D60, the pool boundary of `seed.ram-copy`) moved two more,
  0x080B255C (discover ends it at 0x080B299C, confirm at 0x080B280C) and 0x080B2874 (0x080B289C against
  0x080B299C), the same class (two ARM entries proposed by one worklist, read in ascending order, the
  lower one's reading running over the higher). The owner's answer names six, so the two are not covered:
  the gate fails on them, printing why (that text for these two addresses only; any other extra function
  is printed as "not covered by D61 e"), and they are owner question Q6 of phase-2.md, answered in (g).
- (f) **The binding of the tmc scopings** (fix round 1 of D61, overfitting-correctness-r0-4). (c), (d) and
  (e) were keyed by the dataset name alone. Each now holds the ROM SHA-1 and ELF SHA-256 the answers were
  given on (`test/gates/dataset-binding.ts` `TMC_AT_D61`: `b4bd50e4…`, `7d27e8d9…`), as (b) holds the
  sealed pair; for a dataset of that name with another ROM or ELF the scoping is stale, fails, and the ROM
  is judged as without it until the owner decides anew. Since fix round 2 of D61 (code-quality-r1-4) the
  three are checked alike for staleness: a `SCOPED_OUT`, `KNOWN_DIFFERENCES` or `BENCHMARK_ROWS` record
  whose ROM is not a tuning dataset fails, and so does a `BENCHMARK_ROWS` record whose ROM's PoC
  reference is not the pinned PoC's own run of it (`staleBenchmarkRows`), which the verdict ignored
  before. One identity type (`DatasetIdentity`) and one order (`test/gates/order.ts` `byCodeUnit`) serve the
  three; `test/unit/gates/dataset-binding.test.ts` pins `TMC_AT_D61` to `bench/dataset/real/tmc.json` and
  tests `bindingMismatch` (code-quality-r1-6, r1-7).
- (g) *(Superseded by D114.)* **Q6, two more tmc functions** (`test/gates/confirm-differences.ts`). By the answer ("Yes, cover all
  8") `KNOWN_DIFFERENCES.tmc` holds, next to the six of Q3 and their claim run, the records of 0x080B255C
  (discover arm 0x080B255C..0x080B299C, confirm arm 0x080B255C..0x080B280C) and 0x080B2874 (discover arm
  0x080B2874..0x080B289C, confirm arm 0x080B2874..0x080B299C), no far verdicts in either, and the three claim
  runs: 0x080B2874..0x080B289C (kind 1, owner 0x080B2874, discover only), 0x080B2874..0x080B299C (kind 1,
  owner 0x080B2874, confirm only) and 0x080B289C..0x080B299C (kind 1, owner 0x080B255C, discover only), as
  measured at `51ea4ee`. The gate prints the eight and four claim runs as `KNOWN LIMITATION` every run, and
  everything (e) and (f) say holds for the two as for the six: exact records, any other difference fails
  wherever it lies, a gone or changed record fails, the binding to `TMC_AT_D61`. The `notCovered` text that
  printed the Q6 reason is gone with the question. `test/unit/gates/confirm-differences.test.ts` pins the
  eight and the four, and a ninth differing function (an ARM entry between the two of Q6) still fails as
  "not covered by D61 e".

**Consequences.** Measured at `8c60bf5` (phase-2.md, "The closing gate"): the six tuning rows keep
`8fba183`'s counts and analysis digests, every code end is 0, pokefirered and pokeruby pass sealed with
unchanged counts, and every g1 and g2 gate passes but `g2.confirm-equals-discover`, which fails on two tmc
functions beyond the six of Q3 (owner question Q6). With `phase.json` raised to 2 (`e1c3f64`) that gate
also fails `g1.provenance` and `bench provenance`, so `phase.json` is back at 1 and phase 2 does not land.
Nothing beyond the five answers is waived. After fix round 1 of D61, measured at `2c96faa`: the same rows,
counts and analysis digests, every closing command exits 0 but the real tier, which fails on that gate alone
(tmc's 0x080B255C and 0x080B2874, Q6), with the six of Q3 matching their pinned records. Fix round 2 of
D61 withdrew Q7 (the meaning given with Q5 answers it, (a)) and applied `$d` to the PoC-dump rescoring.
The owner's answer to Q6 ("Yes, cover all 8", (g)) is the last gate change of phase 2; the closing
measurements and the landing are in phase-2.md, "The closing gate".

## D62. Phase-3 component boundaries as executed, and the contract members emission needs

**Context.** Roadmap 3.0–3.I splits phase 3 into a lead, five parallel components (3.A model and layout,
3.B printer and code writers, 3.C data and linker writers and self-checks, 3.D write plan and commands, 3.E
bench emission families) and an integrator. As in phases 1 and 2 (D54, D56), a parallel component cannot be
proven alone against exports that are not merged, and freezing the phase's types showed places where the
edge table of architecture §2 and the frozen types of §3.4 do not fit together: the re-encode and
text-layout checks (core/verify) need the printer's label resolution, but core/verify may import core/emit
only through tree.ts; `configFromDiscover` returns a `RomliftConfig`, a core/config type, but core/layout
may not import core/config; module inference proposes modules, but `ProposalSource` had no variant for a
proposer that is not an analysis rule. The owner asked for no checkpoints: every owner decision of
architecture §12 is built with its documented safe default (item 3 below).

**Decision.** Phase 3 runs as eight components in three waves on the branch `phase-3`, each on its own flat
branch `phase-3-<component>` and worktree (D56 h; roadmap.md, "As executed"):

- (a) (Amended by D65 k: a ninth component, `p3-fixture-goldens`, ran in wave 3.) **Wave 1**: `p3-lead` (this record; 3.0 and the shared primitives below), `p3-asm-text`
  (`foundation/asm/{statements,layout}.ts`, the parser of the directive subset romlift emits and the layout
  of statements to bytes, D49, built before the writers so the text-layout check and the writers share
  them) and `p3-bench-inputs` (the bench's phase-3 inputs: the pinned objdiff-cli version and its locator,
  the reference objects of the tuning datasets, the deterministic 32 MiB synthetic image of `g3.large-rom`).
  **Wave 2**: `p3-model` (3.A: `buildModel`, `encodeModel`, `legalBorders`, `inferModules`,
  `configFromDiscover`, the model codes), `p3-printer` (3.B: `emitTree`, `printChunk`, `core/emit/print/**`,
  the header, crt0, function, orphan and module writers, `romlift/internal`'s emission exports),
  `p3-data-verify` (3.C: the data, ldscript and symbols writers, `verifyModel`, `checkEntry`, `checkPaths`,
  the verify codes) and `p3-write-plan` (3.D's `planWrites`, the write-plan codes, `applyWrites`,
  `withProjectLock` and `linkCheck` in `romlift/node`). **Wave 3**: `p3-generate` (3.D's
  `core/workflow/generate.ts`, the `model --json` and `verify` commands in `cli/commands/lists/emission.ts`,
  `src/api/workflow-generate.ts`, `bench/src/large-rom.ts`, and `explain`'s phase-3 part, `item` and
  `chunk`, architecture §9.2, D35) and `p3-bench-scaffold` (3.E: `bench run --scaffold` with both printers,
  the readability and objdiff families, `bench speed`'s `generate` and `init` timings, the `bench
  large-rom` command). The lead integrates, refreshes `bench/results.json` and `bench/baseline/speed.json`,
  writes `bench/baseline/readability.json` (the first committed readability shares, the floors of
  `g3.readability`) once, raises `test/gates/phase.json` and runs the closing gate (phase-3.md).
- (b) **Where the shared primitives live.** The label resolver (`resolverFor`, `resolverOver`, `moduleAt`,
  `wordValueOf`), the item table (`itemTableBuilder`, `itemAt`, `findItem`) and the shared paths
  (`chunkPaths`, `moduleSource`, `buildUnits`, `modulePathPrefixes`) live in `core/model/{resolver,
  item-table,paths}.ts`, because the printer (core/emit), the self-checks (core/verify) and the write plan's
  `retained` prefixes all need them, and core/verify may not import core/emit beyond tree.ts.
  `core/emit/symbol-resolver.ts` is not created. `resolverFor` takes `Pick<Model, 'labels' | 'modules'>`
  (a whole Model satisfies it) and indexes the labels once per Model (a WeakMap keyed by its labels array);
  `resolverOver` indexes afresh, for buildModel while it assembles the labels. A label lies in the module
  whose run range (runs_at modules first), else load span, contains its address; inside a module it is
  visible when it is global or lies there; several labels at one address print in the order func, table,
  pool, local, data, then name. `itemAt(items, i, rom, runOffset = 0)` gains the optional run offset of a
  runs_at chunk (`runAt - span.start`), so an instruction decodes at its run address while its span stays in
  load addresses (§6.7, D46).
- (c) **`configFromDiscover` lives at `core/workflow/config-from-discover.ts`**, owned by `p3-model`: the
  edge table forbids core/layout to import core/config, and `RomliftConfig` is a core/config type, while
  core/workflow may import every core module. Its options, `ConfigFromDiscoverOptions`, are the inference
  options and nothing else, in `core/layout/types.ts` with `DEFAULT_MODULE_SIZE` (0x10000, D20). In phase 3
  it writes every code module as kind `'asm'` (architecture §6.1: "Every module is asm"); phase 4 switches
  the agbcc-shaped modules to `'c'` when the c-stub writer lands.
- (d) **Contract members added to architecture §3.4**, each the minimum emission needs:
  - `EmitContext.printer?: Printer` (`'readable' | 'raw'`, default `'readable'`), so `verify --printer raw`
    and `g3.raw-link` select the PoC's all-data emission through the same stream.
  - `PrintStats` (`insns`, `rawInsns`, `branches` (b, bcc, bl and blx-immediate in code items),
    `symbolicBranches`, `poolLoads` (PC-relative loads), `symbolicPoolLoads`, `rawReasons`) and
    `PrintedChunk { lines; stats }`: what `printChunk(rom, model, chunk: number, cx: EmitContext):
    PrintedChunk` returns and the readability family sums (`addPrintStats`). The readability shares are
    `1 - rawInsns / insns`, `symbolicBranches / branches` and `symbolicPoolLoads / poolLoads`, each 1 when
    its denominator is 0.
  - The writer contract `Writer { id; scope: 'module' | 'global'; emit(rom, model, cx, module: number |
    null) }` and the frozen stream order (core/emit/tree.ts): per generated module in ROM order, the entries
    of every module-scoped writer sorted by path (code units), then the global writers' entries (ldscript.txt,
    symbols.ld) sorted by path; a module whose `generated` is false yields nothing. The registry
    (`core/emit/writers/index.ts`) lists the eight phase-3 writers.
  - `WritePlanInputs.retained`: the path prefixes of the `generated = false` modules
    (`modulePathPrefixes`), never written and never deleted, which §6.4's policy names but the inputs could
    not express; `WritePlan { ops; manifest; diagnostics }` names planWrites' result; `GENERATED_ROOTS`,
    `ROMLIFT_DIR`, `MANIFEST_PATH`, `JOURNAL_PATH` and `LOCK_PATH` are constants of
    `core/write-plan/types.ts`; the manifest and journal codecs (`core/write-plan/{manifest,journal}.ts`)
    are implemented in wave 1 (a decode returns an error value, never throws); `Journal = { schema: 1; ops:
    { op; path; baseSha1?; resultSha1? }[] }`, derived from a plan by `journalOf` (a keep is left out).
  - `ProposalSource` gains `{ kind: 'layout'; reason: 'header' | 'startup' | 'asm-only' | 'module-size' |
    'data' }` for module inference, which is not an analysis rule, so a RuleId would be false provenance;
    like `'analysis'` it is never persisted, and `sourceKey` returns undefined for both.
  - The verify report: `CheckId` (`tiling`, `reencode`, `module-size`, `text-layout`, `paths`, `assemble`,
    `link`), `CheckResult { id; ok; detail; diagnostics }`, `VerifyReport { ok; checks }`, `checkResult` and
    `combineReports` (checks in `CHECK_IDS` order, one id merged). The wave-2 checks have the signatures
    `verifyModel(rom, model): VerifyReport` (tiling, re-encode, module size), `checkEntry(rom, model, entry:
    FileEntry): readonly Diagnostic[]` (the text layout of ONE entry, so the check pass streams the
    emission and holds no tree, §9.4) and `checkPaths(paths: Iterable<string>): readonly Diagnostic[]`.
    `g3.text-layout` requires the `paths` check with the text-layout check, as §6.4 runs them in one pass.
  - The model's item encoding is public with `model --json`: `ITEM_RAW_REASONS` (an `aux` raw-reason code
    is its index), `DATA_NOTES` (a data note code is its index plus one, 0 for none), `NO_SPEC` (0xFFFF), and
    a table entry's `aux` is its target with bit 0 set when the stored value carries the Thumb bit. A
    `ModelJsonItem` is `[kind, start, length, specId | null, aux]`, addresses spelled as the analysis codec
    spells them.
  - `Module.dataStart` and `ModuleConfig.dataStart` are left out of the phase-3 types: `data_start` is a
    phase-5 key (§6.6), and nothing ships before its phase. `RomliftConfig` carries a zod schema
    (`validateConfig`) for in-memory configs; core/config has no `codes.ts` in phase 3 (no raiser yet).
  - The build compilers: `BUILD_COMPILERS` holds `agbcc` and `old_agbcc` (`tools/agbcc/bin/<id>`, the flags
    `-mthumb-interwork -Wimplicit -Wparentheses -O2 -fhex-asm`, `templates/compilers/<id>.mk`).
- (e) **Codes.** The phase lead creates `core/{model,verify,write-plan}/codes.ts` empty and unions them into
  `core/diagnostic-codes.ts`; each owner adds its codes in the commit of their first raiser (D45): model
  `E_MODULE_BORDER`, `E_MODULE_ORDER`, `E_NAME_COLLISION`, `E_OVERRIDE_INVALID`,
  `W_CROSS_MODULE_SHORT_BRANCH`; verify `E_SELF_CHECK_TILING`, `E_SELF_CHECK_REENCODE`, `E_MODULE_SIZE`,
  `E_SELF_CHECK_TEXT`, `E_PATH_CASE_COLLISION`; write-plan `E_PATH_NOT_OWNED`, `E_STALE_EDIT`,
  `W_UNOWNED_FILE`.
- (f) **The seam.** `test/golden/analysis/<fixture>.json` holds, for every committed fixture, the canonical
  `encodeAnalysis` of its seedless discover run under `profileById('agbcc')`; wave 2 builds on it before
  `buildModel` exists, and `test/helpers/model.ts` builds small hand-made Models for the printer, writer,
  check and write-plan unit tests.
- (g) **The mutation tests of phase 3** (`test/mutation/phase3/**`, `g3.checks-fail`) are owned by the
  checkers' components: `tiling`, `reencode`, `module-size` and `text-layout` by `p3-data-verify`,
  `plan-writes` by `p3-write-plan`, not by the integrator as roadmap 3.I lists.
- (h) **Every phase-3 threshold applies to all six tuning ROMs**: D60 revealed tmc as tuning data and kept
  the thresholds for all six ("the thresholds apply to all six"), so the self-checks, the text-layout check
  and the raw link cover six ROMs, the readable link at least three of the six (target all six), and the
  readability and objdiff families all six. The gate files' comments say so; no threshold changed. (Amended by
  D127: the readable link's floor is all six, and `g3.link` requires the self-checks and the text-layout check
  that `g3.self-check` and `g3.text-layout` made.)
- (i) **Architecture §12 item 3 is built with its safe default** while the owner has not answered (D15): a
  short Thumb branch across a border the user moved prints raw with `W_CROSS_MODULE_SHORT_BRANCH` and is
  counted in the readability family; `init`-style configs never contain such a border.
- (j) **objdiff-cli** is located by `ROMLIFT_OBJDIFF`, then `PATH`, then
  `$ROMLIFT_BENCH_ROOT/objdiff/target/release/objdiff-cli`, at the version of `bench/tools/objdiff.version`
  (D34). Amended by D65 j: the repository's and the main checkout's `bench/.local/objdiff-target` builds come
  before `PATH`.

**Consequences.** Every wave-2 component typechecks against frozen types and implemented primitives, and owns
files no other component of its wave touches; the g3 gates stay `pending` until the exports they need land;
the resolver and paths have one definition for writers, checks and the write plan.

**Rejected.** `core/emit/symbol-resolver.ts` (core/verify could not import it). `config-from-discover.ts`
in core/layout (it would need a core/config edge the table forbids, or a second config type). A RuleId such as
`layout.infer` on module proposals (no such rule exists; provenance would cite a rule that is not one).
`checkTree(entries)` holding the whole stream (memory, §9.4). Stubbing `data_start` in phase 3 (nothing ships
before its phase).

---

## D63. Wave-2 integration: the interface changes the components made, and what linking them together found

**Context.** The four wave-2 components of phase 3 (`p3-model`, `p3-printer`, `p3-data-verify`,
`p3-write-plan`, D62 a) were built in parallel against the frozen types and merged into `phase-3` without a
textual conflict. Their reports name interface changes no record held yet. Put together for the first time,
the model, the printer, the self-checks and `linkCheck` were run on every committed fixture and every tuning
ROM, both printers: the raw printer's tree linked to the ROM's SHA-1 everywhere, while the readable printer's
tree failed to assemble on 2 of the 47 fixtures and on all six tuning ROMs, with every self-check green. GNU as
2.45.1 refuses two shapes the model allowed: a PC-relative load or `adr` naming a label in another object
("invalid offset", "undefined symbol ... used as an immediate value", "address calculation needs a strongly
defined nearby symbol"), and a reference to a `local` label the printer could not place because it lies inside
an item (an ARM `adr r0, X + 1` before `bx r0` into Thumb, the m4a mixer's mode switch, on klonoa, sa2, sa3,
fe7j and pokeemerald; a Thumb `adr` naming the second halfword of a `bl`, on tmc).

**Decision.**

- (a) **`legalBorders(rom, analysis)`** replaces `legalBorders(analysis, profile)`, and `inferModules(rom,
  analysis, options?)` and `configFromDiscover(rom, analysis, options?)` take no profile: finding the
  references that cross a border means decoding the code bytes, and buildModel, which has no profile and may
  not import the profile registry, must compute the same set as `init` and the TOML patcher. The borders rest
  on the ARM word (4 bytes), agbcc's alignment. `test/gates/g4.toml-mutations.test.ts` is aligned to the new
  call; nothing in it is weakened.
- (b) **No PC-relative load or `adr` crosses a legal border** (`pcRelativeRefs` in core/layout/borders.ts:
  Thumb `ldr rd, [pc, #]` and `add rd, pc, #`, ARM `ldr rd, [pc, #]` and `adr`, the references
  core/model/labels.ts `codeRefs` names), for the same reason short branches do not (D15): `as` cannot
  relocate one to another object. A border the user moves across one is `E_MODULE_BORDER`, as for a short
  branch. architecture §5's "far pools ... labelled global when another module loads them" is replaced: a far
  pool always stays in the module of the load that names it.
- (c) **The data start moves past the code's PC-relative words.** `codeLayout`'s data start is the analysis'
  code end rounded up to a word, moved past every pool word or `adr` target a reference of the code names
  beyond it: such a word belongs with the code that loads it. Measured on tmc, the only tuning ROM where it
  moves: ARM functions from 0x080B23F0 load a shared pool at 0x080B2A30..0x080B2A6C past the code end
  0x080B2A30, so the data start is 0x080B2A70; without the move, (b) made the inferred data module's start
  illegal (`E_MODULE_BORDER` on tmc's own config). The analysis' `codeEnd`, which the scorer measures, is
  unchanged.
- (d) **A `local` label is made only where an item can start**: never at an odd code address, the second
  halfword of a 4-byte instruction that names an address (a `bl`), the inside of an ARM word, or the inside of
  a pool or table word. The instruction naming such an address then fails the printing rule and prints raw
  (`no-roundtrip`), counted by the readability family; the m4a mixer's `adr r0, X + 1` prints as `.inst
  0xE28F002F @ adr r0, 0x0804F3A7 (no-roundtrip)` on klonoa. **Corrected at the final review's fix round 2 (D107 f):** no label at
  the odd address is needed, since `adr r0, <label> + 1` with a label at X assembles to the same word; the raw print is
  the printer's current limit, carried, not a consequence of this rule.
- (e) **Contract members the components added**, kept: `printChunk(rom, model, chunk, how?: Printer |
  EmitContext)` (default `'readable'`; both callers of D62 d and the brief work); the included chunk files
  start with `.thumb`/`.arm`, not the dialect preamble, which only the unit files (`rom_header.s`, `crt0.s`,
  `<module>.s`, `data/<module>.s`) carry, because `as` refuses `macros.inc` twice; `WritePlanInputs.journal`
  (an interrupted run's journal: its paths count as owned, an edit it shows done is kept) and
  `WritePlanInputs.romlift` (the version on the new manifest), both optional; `checkEntries(rom, model,
  entries): VerifyReport` (the text-layout and paths results of one pass over a stream, naming a file the model
  needs that the stream lacks) beside `checkEntry`; `assembleCheck` beside `linkCheck` in `romlift/node`
  (each object's `.text` against its unit's ROM range outside its relocated fields, the `assemble` check id).
- (f) **The wave-2 round trip is a unit test**: `test/unit/emit/fixtures-round-trip.test.ts` runs, for every
  committed fixture and both printers, the model self-checks, `checkEntries` and (with binutils) `linkCheck`
  against the fixture's SHA-1. It is the ci-tier substance of `g3.self-check`, `g3.text-layout`, `g3.link`
  and `g3.raw-link` before wave 3 lands the commands those gates drive; it fails on the two fixtures without
  (b) and (c).

**Consequences.** On the integrated tree (phase-3.md, "Wave-2 integration"): all 47 fixtures and all six
tuning ROMs pass the model self-checks and the text-layout and paths checks, and link to their SHA-1 with
both printers. Only `adr-label-and-data` and `arm-pools-in-front` change their model goldens (one module
border each). The text-layout check passed every tree `as` refused: it does not check that a symbol an
instruction names is defined, nor that a PC-relative reference stays in its object; phase-3.md records it as a
limitation for wave 3, where `verify --assemble` and `g3.link` run the real toolchain.

**Rejected.** Printing a PC-relative reference into another module raw, like a cross-module short branch,
instead of (b): `init` would cut borders that make the readable tree less readable for no gain, and a new raw
reason would change the frozen `ITEM_RAW_REASONS`. Spelling the mixer's target `X + 1` (a label at the even
address plus an offset): the printing rule and the resolver have no offset form, and the instruction is in
hand-written assembly either way. Leaving the data start at the code end and exempting it from (b): tmc's
readable tree would still not assemble.

---

## D64. Closing phase 3: what the fix round changed, and the two gates it could not close

**Context.** The closing run of phase 3 (phase-3.md, "The closing gate") found, at `52ad363`: every
`generate`, `verify` and `init` run over the config `configFromDiscover` builds failed with
`E_PATH_CASE_COLLISION` (asm/crt0.s emitted twice; the two `todo` tests of wave 3); `g3.objdiff` failed on all
six tuning ROMs (45,414 differences on pokeemerald, 4,560 on klonoa, most of them pool words holding RAM
addresses that the base printed as plain values); `g3.speed-budget` measured pokeemerald's `generate` at
22.3 s and `init` at 26.9 s CPU (budgets 10 s and 15 s, calibrated 9.4 s and 14.1 s); `g3.large-rom`
measured 1,845.7 MiB (`init`) and 1,366.3 MiB (`generate`) peak RSS (budget 512 MiB); `g3.readability` had
no floor file. The orchestrator's brief takes every owner decision of architecture §12 with its safe default
and forbids weakening a gate.

**Decision.**

- (a) **`configFromDiscover` labels every entry inside another found extent, nothing clipped**
  (`coveredEntries`, the listed set `g2.confirm-equals-discover` builds), so the startup code inside the
  cartridge entry's extent is `label = true`. Without it the confirm run cut the cartridge entry at the
  startup code, read its `b` as a tail call and accepted the startup code as origin `call` before
  `seed.rom-entry` proposed it, the startup region shrank to four bytes, and the `crt0` module held a
  function chunk. The model and `codeLayout` keep the header clip of correctness-6 where they place chunks:
  a `label = true` entry that only the cartridge entry's extent covers (`headerCoveredEntries`) still
  starts a chunk (`isLabelEntry`). On the 47 fixtures the confirm run's functions, extents and startup region
  equal the discover run's, and the tree `generate` emits is the discover model's.
- (b) **A `[symbols]` entry outside the ROM names the pool words equal to its address.** It is a global data
  label that no file places and `symbols.ld` defines; the text-layout check resolves it through `[symbols]`
  as before. This is architecture §5's `ldr r0, _08001A3C @ =gFoo`, which the model did not implement (its
  labels held only the symbols inside the ROM). `configFromDiscover` writes no symbol, so no default tree
  and no golden changes.
- (c) **The objdiff base names the RAM symbols an ELF section defines**, beside the ROM data symbols D34
  already named, and leaves out absolute symbols (`REG_DMA3`, `INTR_VECTOR`), which the reference objects
  hold as plain constants. Differences per ROM, before and after (b) and (c): fe7j 1,296 → 256, klonoa
  4,560 → 320, pokeemerald 45,414 → 16,543, sa2 8,392 → 1,518, sa3 7,174 → 609, tmc 6,241 → 1,252.
- (d) **Generated files are written without a flush, an absent one in place.** architecture §6.4's "apply
  each op through a temporary file and a rename" is replaced by: the journal, the manifest, every `edit` and
  every scaffold or c-stub file go through a temporary file, an `fsync` and a rename; a generated file goes
  through a temporary file and a rename without the `fsync`, and one whose path does not exist yet is created
  in place with `O_EXCL` (synchronous calls). Recovery is unchanged in substance: the next run snapshots the
  sha1 of every generated path and the journal names its paths owned, so a file a crash left short or empty
  is rewritten; nothing a user wrote is touched without the flush. Measured on pokeemerald: `generate` and
  its write 22.3 s CPU (bench speed median, with the flushes) → 8.2 to 9.1 s warm with (d) and (e).
- (e) **Result-neutral speed and memory changes**: a built Reading keeps its instruction lengths in one byte
  array over its span, or a binary-searched pair of typed arrays when the span is sparse
  (`core/analysis/insn-lookup.ts`), not the walker's 4 KiB pages (210 MiB in 37,140 readings on the 32 MiB
  synthetic ROM); rejection keys are numbers (`2 * addr + arm`), not `${at}:${mode}` strings (47 MiB there);
  `factFrom` finds the dead runs of an extent with a native scan; the layout memo is keyed by slot (state,
  address mod 4) and then by the text itself; `hex()` formats eight digits from a byte table. The fixture
  goldens, `npm test`, the PoC parity and lockstep evidence and `epoch-reuse` are unchanged.
- (f) **The first readability floors** (`bench/baseline/readability.json`, D62 a) are the closing run's shares.

**Consequences.** `generate`, `verify --link` and `init` work on every fixture with the config
`configFromDiscover` builds, and the two `todo` tests pass; `g3.speed-budget` passes (pokeemerald `generate`
8,116 of 10,355 ms and `init` 9,674 of 15,532 ms CPU in the gate's own run) and `g3.readability` passes on its
floors. Two gates still fail and are owner questions in phase-3.md: `g3.objdiff` (Q1: what remains are naming
and comparison artefacts, classified there, which the gate as D34 writes it counts as failures) and
`g3.large-rom` (Q2: 1,019 to 1,495 MiB peak RSS measured against 512 MiB). Phase 3 does not land until the owner
answers them; nothing is waived.

## D65. Phase-3 fix round 1 of the review: what changed, and what stays with the owner

**Context.** The review of phase 3 at `9b3f244` (phase-3.md, "Review") found a blocker, eleven majors and
twenty-three minors. The brief takes every owner decision with its safe default and makes every gate change,
waiver or limitation the owner has not authorised an owner question.

**Decision.**

- (a) **The text-layout check models the section alignment of each build unit** (correctness-4). GNU as pads
  each object's section to the alignment it records (1 once Thumb state is entered, 2 for an ARM instruction, p
  for `.align p`, `.align 0` read as 2; measured with binutils 2.45.1), and ld places each section on it. A unit
  whose start or length is not a multiple of it fails text-layout, so a ROM whose size its last unit's
  alignment does not divide is refused before anything is written; the tree is not changed to make it link
  (owner question Q5).
- (b) **A case-only rename between runs deletes the old spelling first** (correctness-2): a tree path that only
  the case separates from a path the manifest or the journal lists is always written, and that old path's
  delete sorts before every other op (architecture §6.4).
- (c) **A `[symbols]` entry inside the ROM gets a label only where an item can start** (the D63 d predicate the
  local labels use); one inside an instruction, pool word or table entry gets none and is `W_SYMBOL_UNPLACED`.
  The text-layout check resolves through `[symbols]` only the entries outside the ROM, which symbols.ld defines
  (correctness-1). D64 b is unchanged.
- (d) **Names**: a function, alias or symbol name is a letter or `_`, then letters, digits, `_`, `.` and `$`
  (`foundation/asm/dialect.ts` isSymbolName); the config schema refuses others and buildModel raises
  `E_NAME_INVALID` (correctness-5). GNU as reads `$d` as a mapping symbol and `.text` as a section.
- (e) **Until the phase-4 c-stub writer, a module of kind `c` fails the check**: its source is a path the
  stream must hold (correctness-6). **`W_FUNCTION_OUTSIDE_ROM`** reports a `[functions]` entry outside the ROM
  and an `[[overrides]]` range reaching outside it (correctness-7).
- (f) **The re-encode check runs foundation/isa rawReason** for every instruction that names an address; only
  instructions that name none go through a cache keyed by their exact word (architecture-4). pokeemerald
  verifyModel 330-400 ms -> 610-700 ms.
- (g) **Plain data and one workflow** (architecture-2, -3): GenerateResult holds its EmitContext, not a
  closure (`generatedEntries` re-emits); core/workflow/generate.ts has the phase-3 `init` equivalents
  (`initConfig`, `initModel`, `generateFromRom`, `discoverModel`) and the pure `freshTreePlanInputs`;
  shell/project/fresh-tree.ts `writeFreshTree` is the one fresh-tree write.
- (h) **The toolchain verdicts are core's** (architecture-1): foundation/formats/elf.ts relocationsOf reads the
  relocations, core/verify/toolchain.ts decides `assemble` and `link`; link-check.ts runs the programs.
- (i) **The objdiff family** (delivery-1, -6): a function's base is assembled with the chunks of its module up
  to the far pools and adr targets it reaches (transitively), at the word phase it has in the ROM, so no base
  fails to assemble for a reason the tree does not have; a Thumb `b` and an ARM `bl` (addend -8) the reference
  resolved inside its object count as `resolved-call` like a `bl`. bench/src/objdiff-classes.ts and
  bench/tools/objdiff-classes.ts give Q1's classes from committed code. D34's gate is unchanged.
- (j) **Amends D62 j** (delivery-9): objdiff-cli is located by `ROMLIFT_OBJDIFF`, then the repository's
  `bench/.local/objdiff-target/release/objdiff-cli`, then the main checkout's (from a worktree), then `PATH`,
  then `$ROMLIFT_BENCH_ROOT/objdiff/target/release/objdiff-cli` (bench/src/objdiff-cli.ts findObjdiff), always
  at the version of `bench/tools/objdiff.version`.
- (k) **Amends D62 a** (delivery-8): phase 3 ran nine components; the ninth, `p3-fixture-goldens` (wave 3,
  branch `phase-3-fixture-goldens`, merged `f726652`), owned the writer goldens (`test/golden/writers/**`) and
  their test, `export-poc --mode raw` with `test/local/poc-raw-printer.test.ts`, `bench/tools/ci-digests.ts`
  (`@2`, the tree digests) and `test/local/emission-real.test.ts`, taking the writer goldens from 3.B and 3.C
  and the raw printer's PoC parity from 3.B.
- (l) **Records** (delivery-7) that the raw printer's PoC parity of roadmap 3.B ran narrowed: the local test
  feeds the PoC's own spans, labels and word kinds to printRawRange, so it proves the ported rawLines, not that
  romlift's tiling equals the PoC's. As a gate change the owner has not authorised it is owner question Q4.

**Consequences.** The blocker and the correctness majors are closed with tests that fail before their fix;
generate, verify and the bench share one workflow; the objdiff numbers move (phase-3.md, "Measured numbers").
The owner questions are Q1 to Q5 of phase-3.md (Q3: D64 d's durability, delivery-3; Q4: (l); Q5: the
limitations carried into phase 4). Phase 3 does not land until he answers them; nothing is waived.

## D66. Phase-3 fix round 2 of the review: what changed, and one recorded exception

**Context.** The review of fix round 1 (phase-3.md, "Review", fix round 2) found two majors (an objdiff classifier
whose same-word classes were not checked, architecture-r1-1; a case-only rename of a directory holding a file
romlift does not own, correctness-r1-1) and fifteen minors. The brief is unchanged: every owner decision takes its
safe default, and a gate change, waiver or limitation the owner has not authorised is an owner question.

**Decision.**

- (a) **A write gives its path the spelling the plan chose, on disk** (correctness-r1-1). Before a write or edit,
  shell/project/spelling.ts renames each existing component of its path that is the same directory entry under
  another case (same device and inode: a case-insensitive file system) to the op's spelling, through a temporary
  name; what the directory holds moves with it. readDiskState lists a file the walk finds under another case than
  an asked-for path, when both are one file, once, under the asked-for spelling. On a case-sensitive file system
  nothing is renamed and the other spelling stays another directory. Amends D65 b, which ordered the deletes but
  left a directory that did not become empty under its old spelling.
- (b) **Names are at most 200 characters, and no path component over 255 bytes passes the check pass**
  (correctness-r1-2): `foundation/asm/dialect.ts` MAX_SYMBOL_NAME bounds isSymbolName (and module names), so
  `<Name>_<ADDR>.s` fits the 255 bytes a file system stores per name; the paths check raises E_PATH_TOO_LONG.
  Amends D65 d.
- (c) **`W_OVERRIDE_OUTSIDE_ROM`** is raised for an `[[overrides]]` range reaching outside the ROM;
  `W_FUNCTION_OUTSIDE_ROM` only for `[functions]` entries (architecture-r1-14). Amends D65 e.
- (d) **Derived per-model indexes are memos keyed by the model's frozen arrays** (the exception
  architecture-r1-5 asked to record): core/model/paths.ts chunkPathsOf (by `model.chunks`, now shared by the
  writers and the text-layout check, so a generate computes the paths once) and core/model/resolver.ts's label
  index (by `model.labels`). Rejected: a field of the Model (it changes the public `romlift/model-json@1` lines and
  the 47 model goldens for data that is a function of the rest); a member of EmitContext or an EmitIndex passed to
  the writers (printChunk, resolverFor and the Writer contract take `(rom, model, ...)` and are frozen by D62 and
  public: the bench and the tests print chunk by chunk with only a printer, so every reader would still need the
  memo as its fallback). Correctness rests on a Model never changing, which its deeply readonly types state (D19);
  resolverOver indexes arrays that are still growing and caches nothing. To revisit when phase 4 reopens the writer
  contract for the C writers.
- (e) **Plain data** (architecture-r1-12): DecompState.defined is a `readonly string[]` in code-unit order, not a
  Set, so a GenerateResult's fields other than the model survive a JSON round trip. Amends the frozen
  core/emit/tree.ts type (D62); no writer reads it before phase 5.
- (f) **checkEntry takes the pass's index** (architecture-r1-9): `checkEntry(rom, model, index, entry)` with
  `textLayoutIndex(model)`, exported from `romlift`, built once per pass.
- (g) **The objdiff classifier checks every same-word claim** (architecture-r1-1): bench/src/objects.ts reads each
  relocation's addend (a RELA entry's own, a REL entry's implicit one from its field), bench/src/objdiff-cli.ts
  reads the base object too and gives each relocation difference the base addend or the base's plain value, and
  bench/src/objdiff.ts gives each difference the linked start of its reference section. A difference is
  `static-callee`, `value-named`, `alias`, `symbol-addend` or `value-for-symbol` only when the word (or branch
  target) each side links to, computed from the ELF's addresses, the Thumb bit and the addends, is the same;
  one whose facts are missing is the new class `unverified`, which option (b) of Q1 still gates. An objdiff kind
  the classifier does not know is an error. D34's gate is unchanged; Q1's table is re-measured with it.

**Consequences.** Both majors are closed with tests that fail before their fix; the public API changes are
`checkEntry`'s signature, `textLayoutIndex`, `assembleUnits`, `TextLayoutIndex`, DecompState's field type and the
two diagnostic codes. The owner questions stay Q1 to Q5 of phase-3.md (Q1 and Q2 with this round's numbers); phase
3 does not land until he answers them, and nothing is waived.

## D67. Phase-3 fix round 3 of the review: what changed

**Context.** The review of fix round 2 (phase-3.md, "Review", fix round 3) found three majors (a unit test that
assumed a case-insensitive file system, correctness-r2-1; a `[functions]` entry listed `arm` that Thumb code calls
passing every check and failing the link, correctness-r2-2; module names the model never checked, correctness-r2-3)
and eleven minors. The brief is unchanged: every owner decision takes its safe default, and a gate change, waiver or
limitation the owner has not authorised is an owner question.

**Decision.**

- (a) **Module names are checked by the model** (correctness-r2-3). `foundation/asm/dialect.ts` isModuleName is the
  schema's rule (letters, digits and `_`, not starting with a digit, at most MAX_SYMBOL_NAME characters), and
  buildModel raises E_NAME_INVALID for a module name it refuses. Two modules whose names are equal or fold to one
  (whatever their kinds) are the new E_MODULE_NAME_DUPLICATE: both would build `build/<name>.o`. The paths check
  raises the new E_PATH_INVALID for an emitted path that is not a project path (`isProjectPath`, moved to
  `foundation/util/project-path.ts` so core/verify can call it; core/write-plan re-exports it), so `writable()` can
  no longer pass a tree that planWrites throws on. Amends D66 b, which bounded module names only in the schema.
- (b) **A branch to a function of the other state prints raw** (correctness-r2-2). A `b` or `bl` whose target the
  module's resolver names by a `func` label of the other state (Thumb code calling an entry listed `arm`, or ARM
  code calling one listed `thumb`) is a raw-insn with the new reason `'interworking-branch'` (appended to
  ITEM_RAW_REASONS, so the codes of the earlier reasons are unchanged) and W_INTERWORKING_BRANCH names it: GNU ld
  would insert an interworking veneer for it, which moves every later byte and which the text-layout check, laying
  out the text alone, cannot see. Rejected: refusing the config (the user's mode may be right and the callers dead
  code; printing raw keeps the bytes either way) and re-validating the listed mode in the confirm run (an analysis
  change measured against g2's gates). No tuning ROM's or fixture's tree changes: none of them has such a branch.
- (c) **Case renames roll back** (architecture-r2-4): when the second rename of shell/project/spelling.ts renameCase
  fails, the entry is renamed back to its old name, and E_IO_WRITE names where it actually is (the old name, or the
  temporary `.romlift-case-*` name when the move back fails too). The rename is still not journalled; that stays a
  limitation carried into phase 4.
- (d) **Smaller cleanups** (architecture-r2-6, r2-7, r2-8): assembleUnits derives from buildUnits' one unit builder,
  and AssembleUnit is exported from `romlift` beside it (the `romlift/node` re-export chain is gone); the package
  layout of architecture §2 and the roadmap's ownership row list the files the earlier rounds added; label
  candidates carry their load address as `load` again, sorted through a view; a misplaced doc comment and an alias
  constant are gone. The case-rename test probes the file system's case sensitivity and passes on both (run on a
  case-sensitive APFS image as TMPDIR).

**Consequences.** The three majors are closed with tests that fail before their fix (test/local/config-mutations
links klonoa's tree with a mode-flipped listed function and refuses the renamed modules). The public changes are
three diagnostic codes, one raw reason and AssembleUnit's entry point. The other minors of the round are carried
into phase 4 (phase-3.md). The owner questions stay Q1 to Q5 of phase-3.md; phase 3 does not land until he answers
them, and nothing is waived.

## D68. The owner's answers of 19 October 2026 to the phase-3 owner questions

**Amended by D69 and D72**: the heap cap of (b) became 384 MiB, then 1,024 MiB.

**Context.** Phase 3 did not land after fix rounds 1 to 3 (D64 to D67): `g3.objdiff` and `g3.large-rom` failed, and
three narrowings or limitations had no authorisation in the owner's words. phase-3.md put five questions to the
owner (Q1 to Q5). Bruno Macabeus answered them on 19 October 2026; each chosen option is quoted as he gave it, and
these are the only gate changes he authorised.

**Decision.**

- (a) **Q1, `g3.objdiff`: "Move gate to phase 5".** `g3.objdiff` moves to phase 5 (where the `expected/` objects and
  objdiff targets are built) as `test/gates/g5.objdiff.test.ts`; phase 3 records the classified counts as its
  measurement (phase-3.md, Q1's table, from `bench/tools/objdiff-classes.ts`); the committed classifier stays. In
  phase 5 the gate applies as D34 writes it unless the owner amends it then. Its check is unchanged, so it still
  runs in every `bench gates` and fails on the six tuning ROMs; `--require 3` does not count a phase-5 gate.
- (b) **Q2, `g3.large-rom`: "Measure under a heap cap".** The `romlift` bin runs Node with `--max-old-space-size=256`
  (the first line of `src/cli/main.ts`, `#!/usr/bin/env -S node --max-old-space-size=256`, which `tsc` keeps in
  `dist/cli/main.js`), and so does every child of `bench large-rom` (`CHILD_NODE_ARGS`); each child reports the cap
  of its own command line (`maxOldSpaceSizeMiB`) and the gate requires both runs to exit 0 under it. The answer sets
  the budget from the measurement under the cap with a stated margin, and requires the 16 MiB tuning ROMs to be
  measured under the same cap and recorded, completing under it. Measured (phase-3.md, "Measured numbers"): the six
  tuning ROMs complete under the cap, 309 to 585 MiB peak RSS (`bench large-rom --rom <path>`, two runs each); the
  32 MiB synthetic ROM does not: `init` ends in V8's "Reached heap limit" (exit 128 for SIGABRT) in every run, and
  `generate` over a config built without the cap fails the same way under 256 and 320 MiB; both complete under 384
  MiB (866.5 and 801.4 MiB peak RSS). No budget can be set from a run that did not complete, so the gate keeps
  D42's 512 MiB and fails; that the cap does not hold the synthetic ROM is owner question Q6 of phase-3.md, not a
  silent change of the cap or of the image.
- (c) **Q3, D64 d: "Accept, don't flush generated".** Generated files are not flushed; the journal, the manifest, user
  edits, scaffold files and C stubs stay flushed (architecture §6.4); `g3.speed-budget` is unchanged.
- (d) **Q4, the raw printer's PoC parity: "Accept".** The narrowed parity of D65 l (`test/local/poc-raw-printer.test.ts`
  on the PoC's own spans, labels and word kinds) is roadmap 3.B's gate.
- (e) **Q5, the limitations carried into phase 4: "Accept Q5a; fix Q5b, c in phase 4".** (a) A ROM whose size the
  last unit's section alignment does not divide is refused (D65 a): a recorded release-1 limitation. (b) Padding-only
  orphans are folded into the next function and (c) the confirm run stops re-validating the functions discover
  listed (measured against g2's gates): both are phase-4 work items, in roadmap.md's phase 4.
- (f) **The minors carried from the review of fix round 2** (phase-3.md, "Review", fix round 3): architecture-r2-9 is
  fixed by a unit test (two module-scoped labels of one name in two modules, each module resolving its own).
  architecture-r2-2 and r2-3 (the classifier's addend decoder and its untested plumbing) move with the gate to
  phase 5; architecture-r2-1 and r2-5 stay carried into phase 4.

**Consequences.** `g3.objdiff` no longer gates phase 3; `g3.large-rom` measures under the cap and fails on the
synthetic ROM (Q6). Following the landing procedure, `test/gates/phase.json` was raised to `{ "landed": 3 }` and the
whole closing list ran in a fresh worktree (phase-3.md, "The closing gate"); `bench gates --require 3 --tier ci`
exited 1 on `g3.large-rom` alone, so the marker is back at `{ "landed": 2 }` and phase 3 does not land until the
owner answers Q6.

## D69. The owner's answer of 19 October 2026 to Q6 of phase 3

**Context.** Applying Q2's answer (D68 b) found that no run of the 32 MiB synthetic ROM completes under a 256 MiB
heap cap (`init` and `generate` end in V8's out-of-memory abort; 320 MiB likewise), while 384 MiB holds it.
phase-3.md put that to the owner as Q6, with three options: (a) keep 256 MiB and make the analysis hold about 100
MiB less, (b) raise the cap of the bin and the gate to a measured value that holds the synthetic ROM, (c) keep 256
MiB for the bin and run the gate under a larger cap.

**Decision.**

- (a) **Q6: "384 MiB for bin and gate".** The `romlift` bin launcher (the first line of `src/cli/main.ts`,
  `#!/usr/bin/env -S node --max-old-space-size=384`) and `g3.large-rom` (every child of `bench large-rom`,
  `LARGE_ROM_MAX_OLD_SPACE_MIB`) both use `--max-old-space-size=384`; this replaces Q2's 256 (D68 b). Every ROM size
  up to 32 MiB must complete under it. The gate requires both runs to exit 0 and to report the 384 MiB cap.
- (b) **The budget.** The gate's peak-RSS budget is set from the recorded runs under the 384 MiB cap plus a stated
  margin. Recorded (phase-3.md, "Measured numbers", the owner's answer to Q6; Node 24.15, macOS): seven runs of the
  synthetic ROM, `init` 817.2 to 866.5 MiB and `generate` 789.3 to 837.9 MiB, every one exiting 0 with the tree
  digest `9d9c915d…`. The margin is 25% over the largest recorded peak, rounded up to a multiple of 64 MiB: 866.5 ×
  1.25 = 1,083.1, so **1,088 MiB** (`MAX_RSS_MIB` in `test/gates/g3.large-rom.test.ts`, `LARGE_ROM_MAX_RSS_MIB` in
  `bench/src/large-rom.ts` for the human output). The gate's own runs in the closing list are recorded beside them.
  The 16 MiB tuning ROMs (and klonoa, 4 MiB) are re-measured under 384 MiB, two runs each: all complete, 310.6 to
  667.8 MiB peak RSS (pokeemerald the largest), each writing the same tree digest as under 256 MiB.
- (c) **The minors carried from the last review.** architecture-r2-5 is fixed (moduleIndexAt's `relocated` is
  required, the resolver.ts re-export is gone; no result changes). architecture-r2-1 stays carried into phase 4
  (a public API change with the writer contract D66 d reopens); r2-2 and r2-3 go to phase 5 with `g5.objdiff` (D68
  f).

These are the only gate changes authorised with D68.

**Consequences.** `g3.large-rom` measures the synthetic ROM under the bin's 384 MiB cap against 1,088 MiB. A user's
`romlift` run on a 32 MiB ROM holds about 0.8 to 0.9 GiB resident; a ROM whose live set exceeds the 384 MiB old
space ends in V8's out-of-memory report. With Q1 to Q6 answered, the landing procedure ran again at `739d665` (`test/gates/phase.json`
at `{ "landed": 3 }`, a fresh worktree): every command of the closing list exited 0, `g3.large-rom` passing at 850.4
MiB (`init`) and 789.9 MiB (`generate`) under the cap (phase-3.md, "The closing gate"). Nothing is merged or pushed.

**Revision (19 October 2026, the review of `d744f5d`: correctness-r0-1, -r0-2, gate-honesty-r0-1, -r0-2; D70).** The
sentence "A user's `romlift` run on a 32 MiB ROM holds about 0.8 to 0.9 GiB resident" was not measured on the bin:
every number behind it came from the bench's `init` and `generate` workflow children. The bin's own `verify`,
`model` and `analyze --json` aborted with V8's out-of-memory report on the synthetic ROM under the 384 MiB cap at
`d744f5d`, so (a)'s "every ROM size up to 32 MiB must complete under it" did not hold for the bin until D70 a. The
landing run at `739d665` is withdrawn as a landing for that reason. (b)'s range and margin are restated in D70 c.

**Revision (19 October 2026, the review of `16d1280`; D71).** (a)'s "every ROM size up to 32 MiB must complete under
it" is met for the synthetic image and the tuning ROMs, not for a 32 MiB ROM of real code density (pokeemerald twice
over), on which every bin command aborts under the cap: owner question Q7 (D71 a).

**Revision (19 October 2026, the owner's answer to Q7; D72).** (a)'s cap is replaced: the bin and `g3.large-rom` use
`--max-old-space-size=1024` ("Raise cap to 1,024 MiB"), and "every ROM size up to 32 MiB must complete under it" now
reads under that cap. (b)'s 1,088 MiB is replaced by 1,536 MiB, set again from the runs under 1,024 MiB with the same
margin (D72 b).

## D70. Phase-3 fix round 4: the bin's commands under the 384 MiB cap

**Context.** The review of `d744f5d` (correctness-r0-1 to -r0-5, gate-honesty-r0-1 to -r0-5) ran the `romlift` bin
itself on the 32 MiB synthetic ROM under the cap of D69 a: `verify` (with or without `--assemble`, `--link`, either
printer), `model`, `model --json` and `analyze --json` exited 134 with V8's out-of-memory report, while
`g3.large-rom` passed, because the gate measures the bench's `init` and `generate` workflow children
(`bench/src/large-rom.ts`), which take other paths than the CLI. The owner's answer to Q6 requires every ROM size up
to 32 MiB to complete under the cap, and says these are the only gate changes authorised.

**Decision.**

- (a) **The bin's paths fit under the cap; no result changes.** `generateFromRom` and `initModel` keep only the
  config of the discover run (`configAlone`), so the discover analysis is garbage before the confirm analysis runs
  (both were live at once). `analyze --json` and `model --json` stream their NDJSON through `writeLines`, 4,096 lines
  per stdout write, awaiting `CliIo.drained` between batches, so neither the output (114 MB for `analyze --json` on
  the synthetic ROM) nor a slow pipe's queue is ever whole in memory. Every output is byte-identical to `d744f5d`'s
  uncapped run (`analyze --json`, `model --json`, `verify --json`, `verify --assemble --link --json`).
- (b) **The bin's commands are measured, the gate is not changed.** `bench large-rom --bin [--rom <path>]`
  (`bench/src/large-rom-bin.ts`) runs `analyze`, `analyze --json`, `explain --json`, `model`, `model --json`,
  `verify --json`, `verify --assemble --link --json` and `verify --printer raw --link --json`, each its own process
  from source with the Node options of `src/cli/main.ts`'s launcher line, its peak RSS from a preload
  (`bench/src/rss-probe.ts`). `test/local/large-rom-bin.test.ts` requires every one to exit 0 with an ok summary (and
  the ROM's SHA-1 after `--link`); it runs in the closing list through `test:local` and fails at `d744f5d`. Making
  `g3.large-rom` run them would change a gate, which the owner has not authorised, so the gate keeps D69's `init`
  and `generate` runs.
- (c) **The budget's record.** `MAX_RSS_MIB` stays 1,088 MiB. It was set at `a206ac1` as the largest peak then
  recorded (866.5 MiB) plus 25%. The runs recorded since, among them the review's (`init` 945.5 MiB in a fresh
  clone's `run --scaffold`, 918.75 MiB by hand), put the largest recorded `init` peak at 945.5 MiB: the budget is
  15.1% above it, not 25%. Raising the budget to keep 25% over the new maximum would change the gate, so it is not
  done; the record states the headroom instead (phase-3.md, "Measured numbers", fix round 4).
- (d) **The binding limit is the old space, and it is recorded.** Each child of `bench large-rom` reports
  `peakLiveHeapMiB`, the largest heap V8 finds live after a full mark-compact (`node:v8` `GCProfiler`); measured
  on the synthetic ROM at 314.5 to 351.6 MiB (`init`) and 330.4 to 353.0 MiB (`generate`) of the 384 MiB cap (four runs, the closing list's `run --scaffold` among them; corrected by D71 f), while
  their RSS stays at least 140 MiB under the RSS budget. A run fails by the heap cap long before the RSS budget, and
  the headroom against the cap is about 31 MiB (8%). Growth of the live peak past about 355 MiB is a regression
  signal to act on before it becomes an abort; it is volatile (timings), not gated.
- (e) **The artifact shows the cap.** The memory member of `bench/results.json` keeps each run's
  `maxOldSpaceSizeMiB`; the memory family's summary says the runs are recorded and `g3.large-rom` judges them, since
  nothing in `run`, `regression` or `provenance` judges the budget.
- (f) **correctness-r0-5.** The data writer computes the relocated modules once per module; `moduleAt` is documented
  as the one-address form (it filters per call); resolver.ts's orphan comment is gone. pool.ts's
  `visibleLabelsAt` keeps calling `moduleAt`, once per address that has labels: threading the list through
  `wordText`, `labelForWord` and their callers changes the printer helpers' signatures for a filter over at most a
  few dozen modules.

**Consequences.** Every phase-3 command of the bin completes on the 32 MiB synthetic ROM under the 384 MiB cap
(peak RSS 765.3 to 811.8 MiB) and on the six tuning ROMs (238.8 to 697.4 MiB). The landing procedure runs again after
this round: at `81210eb`, `test/gates/phase.json` at `{ "landed": 3 }`, in a fresh worktree, every command of the
closing list exited 0, `test/local/large-rom-bin.test.ts` and `g3.large-rom` (840.4 and 772.3 MiB) among them
(phase-3.md, "The closing gate", fix round 4). No gate threshold changed. Nothing is merged or pushed.

**Revision (19 October 2026, the review of `16d1280`: correctness-r1-1, -r1-2; D71).** "Every phase-3 command of the bin
completes on the 32 MiB synthetic ROM" holds for that code-sparse image and the six tuning ROMs, not for every 32 MiB
ROM: a code-dense one (pokeemerald twice over) does not complete under the cap (D71 a, Q7). (d)'s headroom of about 31
MiB is that of the gate's children; the bin's commands reach 377.5 MiB of the 384 MiB old space (D71 b).

**Revision (19 October 2026, the owner's answer to Q7; D72).** The cap is 1,024 MiB and the budget 1,536 MiB (D72 a, b);
(c)'s and (d)'s numbers are those of the 384 MiB cap and stay as the record of it.

## D71. Phase-3 fix round 5: a code-dense 32 MiB ROM, the bin's live heap, and owner question Q7

**Context.** The review of `16d1280` (correctness-r1-1 to -r1-4, gate-honesty-r1-1 to -r1-3) built a 32 MiB ROM of real
code density, `pokeemerald.gba` concatenated with itself (SHA-1 `fb17b88d…`, never committed), and ran the bin on it
under the 384 MiB cap of D69 a: `analyze` and `verify --link` ended in V8's out-of-memory abort. D69 a reads "every
ROM size up to 32 MiB must complete under it", and D70's consequences said every phase-3 command of the bin
completes, which held for the code-sparse synthetic image only (3,639 functions; the doubled ROM has 29,084). The
review also found the recorded headroom (D70 d) measured on the gate's workflow children alone, while the bin's own
commands came within 9 to 22 MiB of the cap, four bin command forms above the recorded range, and the budget's basis
and two run counts stated inconsistently.

**Decision.**

- (a) **Q7 goes to the owner; no cap, gate or claim changes in this round.** Measured on the doubled ROM (phase-3.md,
  Q7): every one of the twelve bin command forms aborts under the cap, and so does `bench large-rom --rom`'s `init`;
  without a cap `verify` holds 721 MiB live after a full mark-compact and `analyze` 421 MiB; at 768 MiB every `verify`
  form still aborts, at 1,024 MiB every command completes. No change of a fix round's size halves `verify`'s live set:
  the readings' instruction spans and the text-layout check's whole-tree text and statements are what it holds, and
  shrinking them is a redesign. Fitting the doubled ROM under 384 MiB, raising the cap, or reading Q6's words as the
  sizes the synthetic image measures is the owner's choice (Q7's options a to c). Until he answers, the record claims
  completion under the cap for the synthetic image and the six tuning ROMs only, the doubled ROM is a recorded
  counterexample, and phase 3 does not land.
- (b) **The bin's live heap is measured, and the headroom restated from it.** `bench/src/rss-probe.ts` also reports
  the largest heap live after a full mark-compact (`node:v8` `GCProfiler`, through `bench/src/live-heap.ts`, which the
  gate's children share), and `bench large-rom --bin` records it per command (`peakLiveHeapMiB`). On the synthetic
  image the bin's commands reach 377.5 MiB (macOS) and 377.4 MiB (Linux), `verify --assemble` under Node 24, of the
  384 MiB old space: about 6.5 MiB, 2%, of headroom, where D70 d put it at 31 MiB from the gate's children (whose own
  live peak is at most 354.6 MiB, Linux Node 24). A bin command's live peak past the recorded maximum is the
  regression signal, replacing D70 d's 355 MiB; there is no margin left to set it at.
- (c) **`analyze`'s text output streams.** With the live heap measured, `analyze <rom>` (text) aborted on the synthetic
  image under the cap in 3 of 6 Node 22.18 runs on macOS and in the Linux Node 22.18 run: it built every row of its
  600,000-odd rejection table, then the output, as one string. `columnLines` yields one line per row, computing the
  widths in a first pass, and the command writes them through `writeLines` (D70 a); the output is byte-identical; the
  live peak falls from about 346 to 291.1 to 300.8 MiB, and every run completes on both Node versions.
- (d) **The budget's basis.** `MAX_RSS_MIB` stays 1,088 MiB. D69 b set it once, at `a206ac1`, from the runs then
  recorded: their largest peak, 866.5 MiB, plus 25%, rounded up to a multiple of 64 MiB. The largest peak recorded
  since is 945.5 MiB, which it is 15.1% above. Q6's rule ("set from the recorded runs under the 384 MiB cap plus a
  stated margin") was applied when the budget was set and does not ask for it to be set again with each later run;
  raising it would loosen the gate. The gate's comment, `bench/src/large-rom.ts`, roadmap 3.E and architecture §12 now
  say this. No owner question is open on the budget; the fix report's "needs the owner" is withdrawn.
- (e) **Four more bin command forms.** `BIN_RUNS` (and `test/local/large-rom-bin.test.ts`) adds `explain` and `verify
  --assemble` (text), `verify --assemble --json` and `verify --printer raw --assemble --json`: twelve forms.
- (f) **Counts corrected.** D70 d's live-heap ranges come from four runs (synthetic 1 to 3 and the closing list's `run
  --scaffold`), not five; phase-3.md's review row says eighteen runs, as its measured numbers do.
- (g) **Node 22.18 and Linux are measured.** `g3.large-rom`'s children and the bin's commands on the synthetic image run
  under Node 22.18 on macOS and under Node 22.18 and 24 on Linux (arm64, Debian bookworm containers): every run of the
  gate's children completes, and after (c) every bin command (phase-3.md, "Measured numbers", fix round 5). The phase
  pull request's CI numbers (ubuntu-latest and macos-latest, Node 22.18 and 24) are recorded when that pull request
  runs, before the merge.
- (h) **A printer defect the doubled ROM shows.** The readable tree of the doubled ROM fails the text-layout check on
  two `adr` lines naming a function label (verify exit 3); the check refuses it, so nothing wrong is written. No
  tuning ROM or fixture shows it; it is recorded, not fixed, in this round.

**Consequences.** No gate threshold changed. Every bin command completes under the cap on the synthetic image (Node
24.15 and 22.18, macOS and Linux) and on the six tuning ROMs (Node 24.15, macOS); on a code-dense 32 MiB ROM none does, which is
Q7. The closing list ran again at `71143d4` (`test/gates/phase.json` at `{ "landed": 3 }`, a fresh worktree): every
command exited 0, `test/local/large-rom-bin.test.ts` and `g3.large-rom` (887.2 and 772.8 MiB) among them (phase-3.md,
"The closing gate", fix round 5). Phase 3 is not landed;
nothing is merged or pushed.

**Revision (19 October 2026, the owner's answer to Q7; D72).** Q7 is answered, "Raise cap to 1,024 MiB" (option b):
(a)'s "no cap, gate or claim changes in this round" and "phase 3 does not land" are superseded. Under the 1,024 MiB cap
every bin command form completes on the doubled ROM, the raw printer's tree linking to its SHA-1; (h)'s readable
`verify` exit 3 there is a phase-4 work item the owner assigned and a recorded known limitation of phase 3 (D72 c).
(b)'s headroom of 2% is that of the 384 MiB cap; under 1,024 MiB it is restated in D72's consequences.

## D72. The owner's answer of 19 October 2026 to Q7 of phase 3

**Amended by D128 a**: the bin is a launcher that passes the 1,024 MiB cap to a child Node; `ROMLIFT_MAX_OLD_SPACE_MIB`
replaces it.

**Context.** Fix round 5 (D71 a) found that a 32 MiB ROM of real code density, `pokeemerald.gba` concatenated with
itself (SHA-1 `fb17b88d0535cc86b62604dedc09b05d881d888a`, never committed; "the doubled ROM"), does not complete any
bin command under Q6's 384 MiB cap, while 1,024 MiB holds every command. phase-3.md put that to the owner as Q7 with
three options: (a) keep 384 MiB and redesign the readings' storage and the check pass, (b) raise the cap of the bin
and the gate to a measured value that holds the doubled ROM, (c) read Q6's "every ROM size up to 32 MiB" as the sizes
the synthetic image and the tuning ROMs measure.

**Decision.**

- (a) **Q7: "Raise cap to 1,024 MiB" (option b).** The `romlift` bin launcher (the first line of `src/cli/main.ts`,
  `#!/usr/bin/env -S node --max-old-space-size=1024`, which `tsc` keeps in `dist/cli/main.js`) and `g3.large-rom`
  (every child of `bench large-rom`, `LARGE_ROM_MAX_OLD_SPACE_MIB`; the gate's `HEAP_CAP_MIB`, which each run's report
  must carry) both use `--max-old-space-size=1024`; this replaces Q6's 384 (D69 a), which replaced Q2's 256 (D68 b).
  Q6's "every ROM size up to 32 MiB must complete under it" now reads under the 1,024 MiB cap. Applied at `1443c2c`.
- (b) **The budget, set again.** `g3.large-rom`'s peak-RSS budget is set again from recorded runs under the 1,024 MiB
  cap plus a stated margin. Recorded at `1443c2c` (phase-3.md, "Measured numbers", the owner's answer to Q7; Node
  24.15, macOS): eight runs of `bench large-rom --json` on the synthetic image, every child exiting 0 under the cap
  with the tree `9d9c915d…`; `init` 964.1 to 1,040.6 MiB and `generate` 959.2 to 1,210.1 MiB peak RSS, live heap 287.7
  to 348.9 MiB. The margin is D69 b's: 25% over the largest recorded peak, rounded up to a multiple of 64 MiB:
  1,210.1 × 1.25 = 1,512.6, so **1,536 MiB** (`MAX_RSS_MIB` in `test/gates/g3.large-rom.test.ts`,
  `LARGE_ROM_MAX_RSS_MIB` in `bench/src/large-rom.ts`, the memory family's summary), at `745505f`. It replaces D69 b's
  1,088 MiB. V8 sizes its heap to the cap, so the same ROM's peak RSS rose by about 150 to 350 MiB from the runs under
  384 MiB (814.0 to 945.5 MiB) while its live heap stayed where it was.
- (c) **The doubled ROM, and the phase-4 work item.** Under the 1,024 MiB cap every one of the twelve bin command forms
  of `bench large-rom --bin --rom <the doubled ROM>` completes, none aborting: 951.6 to 1,376.0 MiB peak RSS, live heap
  365.4 to 922.7 MiB (the raw printer's two `verify` forms the largest, about 101 MiB, 10%, under the old space). The
  raw printer's `verify --link` links to its SHA-1 `fb17b88d…`. The four readable `verify` forms exit 3 on the
  text-layout check alone (two problems, `cannot encode \`adr r6, sub_0906A708\` at 0x0906A56C`): the readable printer
  names an `adr` target by a function label `as` cannot encode there. By the owner's answer that is a phase-4 work item
  (roadmap.md, phase 4, "Carried from phase 3"), and in phase 3 the exit 3 is a recorded known limitation, not a
  failure; `bench large-rom --bin --rom` therefore exits 1 on that ROM. `bench large-rom --rom` on it (the workflow
  children) completes too: `init` and `generate` exit 3 on the same check at 1,339.2 and 1,304.0 MiB, writing nothing.
- (d) **The synthetic image and the tuning ROMs, re-measured under 1,024 MiB.** The bin's twelve forms on the synthetic
  image: every one exits 0 (ok summaries, both `--link` forms linking `b846b945…`), 940.0 to 1,217.6 MiB peak RSS, live
  heap 299.1 to 422.6 MiB. The six tuning ROMs, the workflow children (`bench large-rom --rom`) and the twelve bin forms
  (`--bin --rom`), one run each: every run exits 0, each `--link` linking the ROM's SHA-1, the children writing the
  tree digests they wrote under 384 MiB; peak RSS 313.1 to 750.8 MiB (children) and 212.7 to 847.5 MiB (bin), both
  largest on pokeemerald.
- (e) **Not done.** No dense ROM is added to `g3.large-rom` (the owner did not authorise it); the gate keeps the
  synthetic image. `test/local/large-rom-bin.test.ts` keeps requiring the bin on the synthetic image, now under 1,024
  MiB. These are the only gate changes authorised with D68 and D69.
- (f) **The minors carried from the last review** (phase-3.md, "Review", fix round 5): gate-honesty-r1-3's remainder,
  the phase pull request's CI numbers, waits for that pull request (nothing is pushed); correctness-r0-5's remainder
  (pool.ts) and architecture-r2-1 and r2-4 stay carried into phase 4, r2-2 and r2-3 into phase 5. None is a change a
  fix of this size makes cheaply.

**Consequences.** The bin and `g3.large-rom` run under 1,024 MiB of old space, and the gate judges peak RSS below 1,536
MiB. D69 b's budget, D70 d's and D71 b's headroom statements are of the 384 MiB cap: under 1,024 MiB the synthetic
image's largest live heap of a bin command (422.6 MiB, `explain --json`) leaves about 601 MiB, and the doubled ROM's
(922.7 MiB, the raw `verify`) about 101 MiB. A code-dense ROM larger than the doubled one may still exceed the cap,
which ends in V8's out-of-memory report (exit 134); the memory work of Q7's option (a) stays possible later work, not a
phase-3 item. Following the landing procedure, with `test/gates/phase.json` at `{ "landed": 3 }`, the whole closing
list ran in a fresh worktree at `1b4d37f` (phase-3.md, "The closing gate", the owner's answer to Q7): every command
exited 0, `test/local/large-rom-bin.test.ts` and `g3.large-rom` (996.7 and 1,093.3 MiB under the 1,024 MiB cap) among
them, but `gates --require 3 --tier real`, whose `g2.speed` measured sa2's analysis at 787.3 ms against a limit of 786.8
ms, and the two provenance checks that read that verdict. That is outside the answers: `phase.json` is back at
`{ "landed": 2 }` and the question is Q8 of phase-3.md. Nothing is merged or pushed.

## D73. The owner's answer of 19 October 2026 to Q8 of phase 3

**Context.** The landing run after Q7's answer (D72), the whole closing list in a fresh worktree at `1b4d37f` with
`test/gates/phase.json` at `{ "landed": 3 }`, exited 0 on every command but three: `bench gates --require 3 --tier
real` failed on `g2.speed` alone, which measured sa2's median analysis CPU time at 787.3 ms against its limit of
786.8 ms (0.5 ms, 0.06% over), and `g1.provenance` and `bench provenance` failed on the gate record holding that
verdict. No analysis code had changed since the passing run at `71143d4`. That failure is outside the earlier answers,
so `phase.json` went back to `{ "landed": 2 }` (`afe4f78`) and phase-3.md put it to the owner as Q8 with three options:
(a) run the closing list again unchanged, (b) measure the cause before any further landing run, (c) change `g2.speed`.

**Decision.**

- (a) **Q8: "Re-run the gate list" (option a).** The whole closing list of phase-3.md runs again unchanged, at a commit
  that raises `test/gates/phase.json` to `{ "landed": 3 }` again, and phase 3 lands if every command exits 0. The gate
  is not changed (`g2.speed`, `bench/baseline/speed.json` and every threshold stay as they are), and the failed run at
  `1b4d37f` stays recorded (phase-3.md, "The closing gate", the owner's answer to Q7).
- (b) **No retry loop.** If `g2.speed`, or any other command of the list, fails again, that is a new owner question,
  not a further run: `phase.json` goes back to `{ "landed": 2 }` and phase-3.md records the run and the question.
- (c) **The only gate changes.** These and the answers of D68, D69 and D72 are the only gate changes the owner
  authorised; Q8's answer authorises none.
- (d) **The carried minors.** Looked at again with this answer: gate-honesty-r1-3's remainder (the phase pull
  request's CI numbers) still waits for that pull request; correctness-r0-5's remainder (pool.ts), architecture-r2-1
  and r2-4 stay carried into phase 4, r2-2 and r2-3 into phase 5 (D72 f). None changed since D72 f found them not cheap;
  the one cheap fix taken is this file's preamble, which listed the decisions only through D64 and now names D65 to D73.

**Consequences.** No code or gate changes. `test/gates/phase.json` was raised to `{ "landed": 3 }` at `0784b4e`, and the
whole closing list ran in a fresh worktree at that commit (phase-3.md, "The closing gate", the owner's answer to Q8):
every command exited 0, among them `gates --require 3 --tier real` with `g2.speed` passing (calibration ratio 0.978,
sa2 725 ms against 798 ms) and `gates --require 3 --tier ci` with `g3.large-rom` passing under the 1,024 MiB cap (1,039.2
and 1,002.9 MiB, budget 1,536 MiB). Phase 3 passes its closing gate; the marker stays at `{ "landed": 3 }`, the artifact
of that run (`meta.commit` `0784b4e`) is committed, and the merge to `main` waits for the phase pull request's CI.
Nothing is merged or pushed.

## D74. Phase-4 component boundaries as executed, and the contract members phase 4 needs

**Context.** Roadmap 4.0–4.I splits phase 4 into a lead, five parallel components (4.A config on disk, 4.B scaffold
and templates, 4.C C stubs, modules.mk and the C-data assertion, 4.D workflows and commands, 4.E end-to-end harness)
and an integrator, and its section "Carried from phase 3" adds three work items the owner assigned on 19 October 2026
(phase-3.md Q5 b, Q5 c and Q7, D68 e, D72 c) plus the carried minors. As in phases 1 to 3 (D54, D56, D62), freezing the
phase's types showed where the roadmap's split and the edge table do not fit: the C-unit text-layout check needs the C
tokenizer, which core/verify may not import; `scaffold --diff`'s command needs the project loading of 4.A; the C build
(compiler invocation, object paths, modules.mk's variables, the C-data ASSERT) is written by three components and read
by a fourth. The owner asked for no checkpoints: every owner decision of architecture §12 is built with its documented
safe default, and every choice below that is not in the owner's words is an owner question in phase-4.md, built with
its default while it waits (Q1 to Q3).

**Decision.** Phase 4 runs as eleven components in three waves on the branch `phase-4`, each on its own flat branch
`phase-4-<component>` and worktree (D56 h; roadmap.md, "Phase 4", "As executed (D74)"):

- (a) **Wave 1**: `p4-lead` (this record; 4.0 below), `p4-emission-carried` (Q5 b, padding-only orphans folded into the
  next function without changing a byte, then Q7, the readable printer's `adr` naming a function label, with the fixture
  `adr-function-label` that fails without the fix: `core/model/{chunks,items,labels,resolver,codec,printing-cache}.ts`,
  `core/layout/{borders,tiling}.ts`, `core/emit/print/{chunk,insn,pool,raw}.ts`, the function and orphan writers,
  `core/verify/text-layout.ts`, the writer, model and explain goldens) and `p4-confirm-listed` (Q5 c, the confirm run no
  longer re-validating the functions configFromDiscover listed: `core/analysis/{types,codec}.ts`,
  `core/analysis/driver/confirm.ts`, `core/workflow/generate.ts`'s `listedSeedsOf`, `test/local/listed-invalid.test.ts`).
  **Wave 2**: `p4-config` (4.A: `core/config/{keys,parse,serialize,patch,decomp-yaml,codes}.ts`,
  `shell/config/{load,save}.ts`, `shell/project/locate.ts`, the config goldens, `test/mutation/phase4/patch-planner`),
  `p4-scaffold` (4.B without its CLI: the templates but `MANIFEST.json`, `core/scaffold/render.ts`,
  `shell/project/templates.ts`, the scaffold goldens), `p4-c-modules` (4.C, below), `p4-fixtures` (4.E's three fixtures,
  `composite`, `multi-compiler` and `c-data`, and the old_agbcc support of the fixture build) and `p4-safety-minors`
  (`test/mutation/phase4/{lock,journal}`, and the carried minors that touch code outside the other components:
  architecture-r2-4, correctness-ci-1, correctness-r0-2, gate-honesty-r0-1). **Wave 3**: `p4-workflows` (4.D: `init`,
  `generate` over a project, `analyze --update`, `scaffold --diff`, the project mode of `model`, `verify` and `explain`,
  `shell/project/read-inputs.ts`, `shell/toolchain/npm.ts`), `p4-e2e` (4.E's harness: `test/helpers/e2e.ts`, the TOML
  mutation property test, `packed.yml`, the fixtures workflow's init step) and `p4-bench-init` (4.E's bench part: `bench
  run --scaffold` through `init`, `setup.sh` and `make`; `init` and `generate` in `bench large-rom --bin`). The lead
  integrates after each wave, regenerates `bench/results.json`, raises `test/gates/phase.json` and runs the closing gate.
- (b) **Deviations from the roadmap's owners.** Q5 b and Q7, which roadmap "Carried from phase 3" gives to 4.0, are one
  wave-1 component (`p4-emission-carried`): both regenerate the writer goldens, so they run in sequence in one place, and
  the lead's freeze is not blocked on them. Q5 c, which the roadmap gives to 4.D, is its own wave-1 component
  (`p4-confirm-listed`), measured against g2's gates before the workflows land. `scaffold --diff`'s command moves from 4.B
  to `p4-workflows`, because it reads a project through 4.A. `p4-c-modules` also owns configFromDiscover's kind flip of
  the agbcc-shaped modules to `c` (D62 c), the C units of the text-layout check and of `verify --assemble/--link`
  (`core/verify/{text-layout,link-scripts}.ts`, `shell/toolchain/link-check.ts`) and `objectPath` for C modules
  (`core/model/paths.ts`). 4.E is three components (fixtures in wave 2; harness and bench in wave 3). The roadmap gives
  `src/shell/codes.ts` to 4.0; the shell's codes land with their raisers instead (`p4-config`: `E_PROJECT_NOT_FOUND`;
  `p4-workflows`: `E_DIR_NOT_EMPTY`, `W_LOCKFILE_DEFERRED` and the others it raises), because
  `test/unit/diagnostics/codes.test.ts` requires every defined code to have a raiser (D45). Nothing else moves.
- (c) **The frozen workflow types** (`core/workflow/types.ts`, plain readonly data): `InitOptions { name?; moduleSize? }`
  (phase 4's `init` takes `<rom> [dir] [--name] [--module-size] [--json]`; `--no-signatures` lands with signatures in
  phase 6, since nothing ships before its phase); `InitInputs { rom; romFile; options; templates: ScaffoldTemplates;
  romliftVersion; agbcc: AgbccPin; profile? }`; `InitPlan = { ok: true; config; tomlText; decompYamlText; result:
  GenerateResult; scaffold: readonly FileEntry[]; diagnostics } | { ok: false; diagnostics }`; `ProjectInputs { rom;
  configText; config; cTexts: ReadonlyMap<src/<module>.c, text>; profile? }`; `GeneratePlan = { ok: true; result:
  GenerateResult; diagnostics } | { ok: false; diagnostics }`; `AnalyzeUpdateInputs { rom; configText; config; profile? }`;
  `AnalyzeUpdatePlan = { ok: true; proposals; text; changed; diagnostics } | { ok: false; diagnostics }`. Three choices
  beyond the roadmap's names: `GeneratePlan` is a union like the other two plans, because a ROM whose SHA-1 is not the
  config's `[rom] sha1` is refused before any analysis and has no result; `ProjectInputs.profile?` mirrors
  `GenerateInputs.profile?` (the dummy profile of `g2.second-profile`); `AgbccPin` is defined in
  `core/scaffold/vars.ts`, since core/scaffold may not import core/workflow. `GenerateInputs` and `GenerateResult` stay
  in `core/workflow/generate.ts` in their phase-3 form. The project's ROM is always `baserom.gba` (`BASEROM_PATH`, the
  config's `[rom] path`, the only file an `.incbin` reads); `InitInputs.romFile` is the name the user gave, which
  `init`'s shell copies to `baserom.gba` when it differs, keeping the original (g4.e2e-fixtures initialises
  `<fixture>.gba`).
- (d) **The scaffold contract** (`core/scaffold/vars.ts`). `ScaffoldVars { name; romFile: 'baserom.gba'; builtRom
  (<name>.gba); sha1; sha1File (<name>.sha1); romliftVersion; agbcc: AgbccPin; title (the header's game title) }`, built by
  `scaffoldVars`. `ScaffoldTemplate { target; source: string | null; executable }`, `ScaffoldManifest { schema: 1; files
  }`, `ScaffoldTemplates { manifest; texts: ReadonlyMap<source, text> }`. Templates and manifest targets spell a value as
  `@@<placeholder>@@`, one of `SCAFFOLD_PLACEHOLDERS` (`name`, `romFile`, `builtRom`, `sha1`, `sha1File`,
  `romliftVersion`, `title`, `agbccUrl`, `agbccCommit`; `placeholderValues`): `@@` occurs in none of the file kinds
  romlift ships, unlike `{{` (GitHub's `${{ … }}`). `decodeScaffoldManifest(json)` and `decodeAgbccPin(json)` return
  `{ ok: true; value } | { ok: false; message }` and never throw. A null `source` is exactly the five targets romlift
  renders itself (`ROMLIFT_RENDERED_TARGETS`): `@@sha1File@@` (`<sha1>  <name>.gba`, sha1sum format), `package.json`
  (the exact romlift version), `.gitmodules` (`tools/agbcc` at the pin's URL), `include/macros.inc` (`DIALECT.macrosInc`)
  and `include/include_asm.h` (`INCLUDE_ASM_HEADER`), so neither header can drift from the text the checks read.
  `templates/MANIFEST.json` lists `.github/workflows/build.yml` (from `build.yml`), `.gitignore` (from `gitignore`, as
  npm drops a packed `.gitignore`), `AGENTS.md`, `Makefile`, `README.md`, `setup.sh` (the only executable),
  `mk/<id>.mk` from `compilers/<id>.mk` for each build compiler (`BuildCompiler.rule`, D47), and the five rendered
  targets. `templates/agbcc.json` is `{ "url": "https://github.com/pret/agbcc", "commit":
  "da598c1d918402c42c0c0d7128ba14567f3175e9" }`, the commit the synthetic fixtures were built with; it is read, never
  copied.
- (e) **The C-stub constants** (`foundation/asm/dialect.ts`, shared by the c-stub writer, the reconciler, the
  text-layout check and the scaffold): `includeAsmStatement(module, name)` = `INCLUDE_ASM("asm/nonmatchings/<module>",
  <name>);`, where `name` is the chunk file's base name (`chunkPaths`: `<Name>_<ADDR>` for a member of a case-folded
  group), since the macro includes `<dir>/<name>.s`; `NONMATCHINGS_ROOT` (`asm/nonmatchings`); `INCLUDE_ASM_HEADER_PATH`
  (`include/include_asm.h`); `INCLUDE_ASM_HEADER`, guarded, defining `INCLUDE_ASM(DIR, NAME) asm(".syntax
  unified\n.include \"" DIR "/" #NAME ".s\"\n.syntax divided\n")` and including the macro file once per translation unit
  with a file-scope `asm` (romlift's `.s` files are unified syntax, agbcc emits divided; Klonoa's decomp uses the same
  form with agbcc and old_agbcc); `C_STUB_HEADER` (`#include "include_asm.h"` and a blank line), the lines every
  generated `src/<module>.c` starts with, its INCLUDE_ASM statements following one per line.
- (f) **The C build, frozen for the writers, the scaffold and the checks.** A C module `src/<m>.c` is preprocessed by
  the host C compiler (`$(HOSTCC) -E -x c -nostdinc -undef -I include src/<m>.c`), compiled by
  `tools/agbcc/bin/<compiler>` with `BUILD_COMPILERS[<compiler>].flags` plus the module's `cflags` into
  `build/src/<m>.s`, and assembled (`arm-none-eabi-as -mcpu=arm7tdmi`) to `build/src/<m>.o`; asm and data units keep
  `build/<m>.o` (`objectPath`). What agbcc appends or aligns at a unit's end is measured by `p4-c-modules` (D65 a's unit
  alignment) and encoded once. The Makefile includes `modules.mk` (generated, the `modules-mk` writer) and every
  `mk/<id>.mk`, whose C recipe reads the object's `CC1` and `CFLAGS`; an explicit rule the user adds for one object wins
  over the pattern rule (D47). modules.mk holds exactly: `OBJS := <every unit object in link order>`, `C_OBJS := <the C
  objects>`, and per C object the target-specific lines `build/src/<m>.o: CC1 := tools/agbcc/bin/<id>` and
  `build/src/<m>.o: CFLAGS := <flags>` (each names `src/<m>.o`, as `g4.multi-compiler` reads it). The ldscript places
  only `.text` of a C object and, per C module, exactly:

  ```
  .c_data_<m> (NOLOAD) : { *src/<m>.o(.rodata* .data* .bss* COMMON) }
  ASSERT(SIZEOF(.c_data_<m>) == 0, "src/<m>.c defines data; see AGENTS.md (data ranges arrive in phase 5)")
  ```

  The leading `*` (architecture §6.6 wrote `src/<m>.o`) matches the object ld is given, `build/src/<m>.o`.
- (g) **One more edge.** `core/verify` may import `core/reconcile` and `core/config/compilers.ts` (architecture §2,
  `test/helpers/architecture.ts`): the text-layout check reads a C stub's INCLUDE_ASM statements to lay out a C unit, and
  no regex runs over code (§6.6), so it must use the one C tokenizer and INCLUDE_ASM finder; it reads the module's build
  compiler for the unit's measured layout. core/reconcile imports only foundation, so no cycle arises.
- (h) **Codes.** The lead creates `core/config/codes.ts` and `core/reconcile/codes.ts` empty and unions them into
  `core/diagnostic-codes.ts`; their owners add each code with its first raiser (D45). `src/shell/codes.ts` is not the
  lead's in phase 4 (b).
- (i) **Barrels.** Empty: `src/api/{config,config-files}.ts` (`p4-config`), `src/api/{scaffold,scaffold-files}.ts`
  (`p4-scaffold`), `src/api/reconcile.ts` (`p4-c-modules`), `src/api/{workflow-one-shot,one-shot-files}.ts`
  (`p4-workflows`); the `*-files.ts` ones in `romlift/node`, the others in `romlift`. The frozen types and values of (c)
  to (e) are exported by the lead's `src/api/one-shot-types.ts` (`romlift`), as phase 3's `config-types.ts` was. The
  command lists `cli/commands/lists/{one-shot,scaffold}.ts` start empty and pass to `p4-workflows`.
- (j) **Every phase-4 threshold applies to the six tuning ROMs** (D60, as D62 h did for phase 3): the roadmap's "all
  five tuning ROMs" reads as the six; `g4.e2e-real` requires six tuning datasets, and the other gates' comments say six.
  This is stricter and loosens nothing. The g4 gate files' "expected interfaces" comments now name the frozen
  interfaces; no assertion changed, and every g4 gate stays `pending` until `init` is exported (wave 3).
- (k) **Owner questions** (phase-4.md): Q1, the scope of Q5 c (only `[functions]` entries with a `from` key are
  validated in the confirm run; a hand-added entry without `from` no longer warns), default (a), accept; Q2,
  correctness-r0-1 (sa2's `g2.speed` headroom), default (a), no change to the gate or `speed.json`; Q3, correctness-r0-2's
  `env -S` launcher requirement as a known limitation (the phase-3 review's words, not the owner's), default (a), record
  it with the launcher test. Q4 (raised by `p4-workflows` in wave 3: is deleting the last listed function a legal
  edit, which `g4.toml-mutations` failed on) was withdrawn by fix round 1, which made the edit legal in the product
  (D75 a). Fix round 1 adds Q5 (a project made by an unpublished romlift needs `ROMLIFT_CLI`, D75 o) and Q6 (the
  `W_UNLISTED_FUNCTION` that `generate` still raises after `init` on tmc and the doubled ROM). The phase does not land
  until Q1, Q2, Q3, Q5 and Q6 are answered. Q5 a (the alignment refusal, D65 a) stays a recorded release-1 limitation by the owner's
  answer (D68 e).

**Consequences.** Every wave-2 and wave-3 component codes against frozen types, paths and texts, and owns files no other
component of its wave touches; the g4 gates stay `pending` until `init` lands; the C-stub texts, the C object paths and
the ASSERT have one definition each.

**Rejected.** `{{name}}` placeholders (they collide with GitHub Actions expressions in `build.yml`). Rendering
`include/macros.inc` and `include/include_asm.h` from template files (two copies of a text the checks read). Exporting
the frozen types from an owner's barrel (two components would edit one file). Validating hand-added entries by a TOML
marker key (Q1's option c; it bloats `[functions]` against §6.5's layout).

## D75. Phase-4 fix round 1

**Context.** The review of phase 4's closing run at `10ff9ed` (phase-4.md, "Review", fix round 1) found two blockers:
the legal TOML edits of a `c` module left a project `make` could not build while `generate` and project-mode `verify
--link` reported success (correctness-1, correctness-2), and `g4.toml-mutations` failed on deleting the last listed
function, which phase-4.md filed as owner question Q4 with no default (delivery-1). R3 and architecture §13 say every
seeded legal edit keeps the link green and `generate` takes every border from the TOML; neither blocker is a gate
change, so each is fixed in the product, and the gates stay as they are or get stricter.

**Decision.**

- (a) **A module start in the data region is legal at every word-aligned address** (architecture §6.2, "Legal
  borders"): at or past the layout's data start no instruction lies, so no branch, PC-relative load or `adr` can cross
  a border there, and ld word-aligns every object. `planModules` takes the data start beside the legal borders
  (`BorderRule`, `isLegalStart`); `legalBorders` itself is unchanged, so `init`, the TOML patcher and every analysis
  golden stay as they were. After the user deletes the last listed function, the confirm run's code ends at the
  deleted entry and its data start moves down, but the `data` module keeps the start the TOML states: the bytes
  between are the tail of the module before, an orphan chunk there. This is phase-4.md's Q4 option (c), taken because
  it conforms to R3 (the TOML states the border) and leaves the gate unchanged; option (b) would have changed the
  confirm analysis and the g2 gates' inputs for the same result. Q4 is withdrawn as an owner question.

- (b) **`generate` reconciles the project's C files** (architecture §6.3 `c-stub` "scaffold at `init`, reconciled
  after", §6.4 `reconciled`, §6.6). An existing `src/<module>.c` of a generated `c` module is no longer a scaffold
  entry that `generate` keeps: `core/workflow/c-stubs.ts` runs `planIncludeAsm` over its text and the module's chunk
  files, and the project's write stream carries a `reconciled` entry (the text's base sha1 and its edits), applied by
  `planWrites` only while the file still has that sha1 (`E_STALE_EDIT` otherwise) and journalled like every edit.
  `planIncludeAsm` adds a missing stub (phase 4's case) and now also removes a stub of the module's own directory whose
  function is not wanted there (a rename, a deleted function, a function moved to another module by a moved or split
  border; a move is that removal plus the insertion in the other module's file). Roadmap 5.A owns "the move and remove
  cases"; they land in phase 4 because without them every legal TOML edit of a `c` module leaves a project `make`
  cannot build (correctness-1), which R3 and `g4.toml-mutations` forbid. Phase 5 keeps the rest of 5.A (renames inside
  C, the matchings split, `g5.reconciler`'s goldens). A stub of another directory, a definition, a comment and a string
  are never removed. A tree written elsewhere (`verify`'s temporary directory, `generate --out`) gets the reconciled
  text, so project-mode `verify --assemble/--link` links the C `make` compiles after `generate`, and refuses a unit that
  holds decompiled C (no compiler there) instead of linking a fresh stub. The check pass still checks the stub the model
  implies, so a C file with decompiled functions is not refused by `generate`.
- (c) **The scaffold's Makefile rebuilds an object whose inputs changed within the second** (`templates/Makefile`).
  The phase-4 Makefile recorded a source SHA-1 for C objects only; an asm unit rewritten by `generate` within the
  second of the previous build kept its old object under GNU make 3.81 (macOS), which compares modification times to
  the second, and the link then failed on a renamed symbol (measured on the composite fixture: `undefined reference to
  Renamed` from `build/crt0.o`). Every object now records the SHA-1 of the files its dependency lists name (the
  assembler's `.d`: its source and every chunk file it includes; a C unit's preprocessor `.c.d`), its source and
  `modules.mk`, and an object whose record differs is removed with the ELF before make decides. The ROM is written by
  the link alone (correctness-8: `objcopy` ran twice per link); the ROM rule only restores a ROM removed since.

- (d) **Padding-only orphans, all of them** (Q5 b, D68 e; review delivery-2, correctness-4, architecture-3). Phase 4
  folded a zero pad only into the function after it in the same module, so the pads at a module's end stayed orphan
  files (25 on the tuning ROMs, 11 in `c` modules, each with its own `INCLUDE_ASM` stub). Such a pad is now the last
  item of the function or orphan chunk before it in its module (`ChunkPlan.tailPad`), a padding item printed `.align
  2, 0`: it is the alignment of the object's end, which a decompiled last function reproduces because ld aligns the
  next object the same way. `test/local/padding-orphans.test.ts` now requires no zero-pad orphan anywhere on the six
  tuning ROMs. The fold changes no byte. The model's `Chunk` and `romlift/model-json@1`'s chunk line carry the entry a
  folded chunk opens past (`entry`, present only when it is not the span's start), so `chunkEntry` reads it instead
  of searching the functions by name, and the printer decides from the item table alone whether the pad is printed
  before the start macro (items.ts makes it data when a label lies in it); the fold rule lives in chunks.ts only. A
  0x46C0 nop pad stays an orphan: no start macro emits it (they open with `.align 2, 0`, zeros), and agbcc's output for
  the function before it does not hold it, so folding it either way would put into a function's file a byte its C
  cannot produce. On the tuning ROMs those are 21 (fe7j), 21 (klonoa), 15 (pokeemerald), 15 (sa2), 15 (sa3) and 0
  (tmc), every one in `c` modules; by the ELF maps, 15 on each ROM but tmc lie in libgcc's `_call_via_rX.o`, which
  phase 6's signatures move into a library `asm` module (architecture §12, "Signatures arrive in phase 6"), and 6 each
  in a hand-written assembly object (fe7j's `arm-call.o`, klonoa's `thunk.o`), which stays in a `c` module. Keeping
  them as orphans is phase-4.md owner question Q7.
  **Revision** (D78 b, correctness-a1-4): a module-end pad after a function of a `c` module is its own orphan again;
  the claim that ld aligns the next object the same way was wrong (gas ends the decompiled C object with a nop).

- (e) **The executable bit is part of the write plan** (review architecture-4). `FileEntry`'s scaffold member and the
  `write` op carry `executable?: true`; `applyWrites` sets the mode on the temporary file before the rename
  (`atomicWrite`'s `mode`), and `planWrites` gives an executable entry whose file exists without its executable bits a
  `mode` op (`WritePlanInputs.executables`, read by the shell), journalled as `{op: "mode", path}`. The chmod after the
  plan, outside the journal, which a crash could skip for good, is gone, and so is `isExecutableEntry`.

- (f) **One path to the config `init` writes** (review architecture-2). `core/workflow/init-config.ts` holds
  `initConfigOf(rom, options)`: the build name (`--name`, or the header's with `_build` on a collision), the discover
  run, configFromDiscover with `--module-size`, serialisation and the parse back. `init`, `generateFromRom` (`verify
  --rom`), `initModel` (`model --rom`) and the bench's "as init would write it" all call it; `discoveredConfig`,
  `configAlone` and the old `initConfig` are gone, so no command checks a config `init` never writes. The scaffold's
  rendering and drift (`projectScaffold`, `scaffoldDrift`) move to `core/workflow/scaffold-diff.ts`, the Myers line
  diff to `foundation/util/line-diff.ts` (architecture-5), and the four copies of the default-profile lookup become
  `discover.ts`'s `profileOrDefault` (architecture-6).
- (g) **The project's file names and the default function spelling live in `foundation/util/project-files.ts`**
  (`BASEROM_FILE`, `ROMLIFT_CONFIG_FILE`, `DECOMP_YAML_FILE`, `DECOMP_YAML_NAMES`, `defaultFunctionName`); core/config,
  core/model, core/scaffold and the shell import them, `nonmatchingDir` uses `NONMATCHINGS_ROOT`, and core/emit's
  `TextEdit` is core/reconcile's re-exported (architecture-7).
- (h) **Codes as architecture §9.1 lists them** (architecture-8, architecture-9). `E_TOML_SYNTAX` is renamed
  `E_TOML_PARSE`; `parseConfig` raises `E_UNKNOWN_COMPILER` for an unknown `[build] compiler` or module `compiler`
  (it was `E_TOML_SCHEMA`); `E_ROM_SHA1_MISMATCH` and its check move from `foundation/rom` (which then held project
  knowledge) to `core/config/rom-sha1.ts` (`romSha1Problems`). §9.1's table lists `E_DECOMP_YAML_INVALID`,
  `E_PROJECT_NOT_FOUND` and `E_TOOLCHAIN_FAILED`, which phase 4 raises.
- (i) **`[build] name` and `[rom] path` are held to the contract `init` and the scaffold assume** (correctness-6). The
  schema accepts only a build name `init` accepts (letters, digits, `.`, `_`, `-`, a letter or digit first, at most 100
  characters) and only `baserom.gba` as `[rom] path` (D74 c), which setup.sh, the Makefile and every `.incbin` name;
  either edit is `E_TOML_SCHEMA` with its line.
- (j) **`init`'s directory policy is core's** (architecture-1). `initDirVerdict(listing)` (absent, empty, the ROM plus
  `.git` and dot-files, or a project; otherwise `E_DIR_NOT_EMPTY`), `replacedProblems(dir, wanted, current)` (an
  existing project's romlift.toml, decomp.yaml or baserom.gba init would replace, compared by sha1) and
  `wantsLockStep` live in `core/workflow/init.ts`; `E_DIR_NOT_EMPTY` moves to `core/workflow/codes.ts`. The shell only
  lists the directory (`readInitDir`) and hashes files (`readDigests`), and the CLI sequences the calls.
- (k) **generate.ts sheds what is not generate** (architecture-13). `ProjectWriteState`, `projectPlanInputs`,
  `freshTreePlanInputs` and `planChangesNothing` move to `core/write-plan/project-plan.ts` (they take the retained
  prefixes as input) and `retainedPrefixes` to `core/model/paths.ts`; the init equivalents move to init-config.ts (f).

- (l) **c-unit.ts keeps one job** (architecture-10): the stub assembly agbcc emits and the chunk files a C stub
  includes. The banner each compiler prints is `BuildCompiler.banner` (measured once, both compilers print `gcc
  2.9-arm-000512`); the dead `BuildCompiler.rule` is gone, and a unit test holds `templates/MANIFEST.json` to one
  `mk/<id>.mk` from `compilers/<id>.mk` per registered compiler; the C-data `ASSERT` lines live in
  `foundation/asm/c-data-assert.ts`, which the ldscript writer and the ldscript check both import; `moduleCompile`
  throws `RomliftInvariantError` for a compiler the schema would have refused instead of inventing a path.

- (m) **`analyze --update --write` saves only over the text it read** (architecture-12). Under the project lock, the
  command reads romlift.toml again and `staleConfigProblems` (core/workflow/analyze-update.ts) compares it with the
  text the patch was planned from; a difference (a user edit or another `--write` during the analyses) is
  `E_STALE_CONFIG` (core/workflow/codes.ts) and nothing is saved, as a reconciled file's stale edit is `E_STALE_EDIT`.

- (n) **No index handle in the public API** (architecture-14, the carried architecture-r2-1). Phase 4 turned
  `TextLayoutIndex` into an opaque handle backed by a module-level `WeakMap`, hidden mutable state in pure core whose
  cloned handle threw. The handle, its registry and `textLayoutIndex` are gone: the index is built and dropped inside
  `checkEntries`, romlift's one public entry of the text-layout check; `checkEntry(rom, model, entry)`, which builds an
  index for one entry, stays in `core/verify/text-layout.ts` for tests and is not exported from `romlift`.
  `g3.text-layout` and `g3.checks-fail`, which run the checks through `verify` and the mutation tests, name
  `checkEntries` in their `needs` (the export whose absence makes a gate pending) instead of `checkEntry`; no
  assertion changes.

- (o) **The installed tarball and setup.sh's npm duty, gated** (delivery-3, delivery-4). `g4.e2e-real` runs the six
  tuning ROMs a second time from the packed and installed package (`npx romlift init` below the install, setup.sh's
  `ROMLIFT_CLI` the installed bin), as roadmap "Phase 4 exit" asks ("from the source tree and from the installed
  tarball"). `g4.packed-e2e` runs its first fixture without `ROMLIFT_CLI`: the project's package.json pins romlift as
  `file:<tarball>` (the one stand-in for a published version) and asm/ is removed, so setup.sh's duty 4 runs `npm
  install` and duty 5 `npx romlift generate` from that install, and `make` must still end at the SHA-1.
  `ROMLIFT_CLI` itself is recorded in architecture §6.3. That a project made by an unpublished romlift needs
  `ROMLIFT_CLI` (or a hand edit of package.json) until romlift is on the registry is a limitation the owner has not
  authorised: phase-4.md owner question Q5.

- (p) **One commit trailer** (delivery-9). From phase 4 the orchestrator asks that every commit end with the single
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` line, and every phase-4 commit does; AGENTS.md and
  roadmap.md said two lines (with `Claude-Session:`, which phases 1 to 3 carry). Both now state the one line, so the
  instruction and the history agree.

## D76. The owner's answers of 20 October 2026 to the phase-4 owner questions, and his scope decisions

**Context.** After fix round 1 (D75) the whole closing list of phase 4 passed at `34865f5`, and the phase waited only
for the owner: phase-4.md put Q1, Q2, Q3, Q5, Q6 and Q7 to him (Q4 was withdrawn by fix round 1, D75 a), each built
with its default. Bruno Macabeus answered them on 20 October 2026; each chosen option is quoted as he gave it, and these
are the only gate changes he authorised. The same day he took two scope decisions for the phases after this one, which
phase 4's documents must follow.

**Decision.**

- (a) **Q1, the scope of phase-3 Q5 c: "Only entries with `from`" (option a).** The confirm run validates only the
  `[functions]` entries that carry a `from` key (`Seed.validate`, set by `listedSeedsOf` exactly when the entry has
  `from`, as `p4-confirm-listed` built it); an entry without `from` is taken without the valid.* rules. Consequence,
  recorded as a release-1 limitation: a hand-added entry without `from` that fails validity no longer warns
  `W_LISTED_INVALID`. Nothing changes in the code: the default was the answer. Q1's facts cited `g5.import-legacy`'s
  expectation for a legacy entry; with (g) legacy import is dropped, so the `from` entries the confirm run validates
  are the proposals of the sources phase 6 keeps (`sig:<library>@<version>`, `evidence:<id>`) and an entry a user
  writes with `from`. Nothing in phase 4 depends on `g5.import-legacy`. (At the landing, `analyze --update`'s confirm
  run still validated every listed entry discover no longer found, with or without `from`; D77 e applies this answer
  there too, so the consequence above now holds without exception.)
- (b) **Q2, sa2's `g2.speed` headroom: "Median of more runs" (option c, a gate change the owner authorises).**
  `g2.speed` measures each tuning ROM's analysis over nine serial runs instead of five and takes the median
  (`ANALYSIS_SPEED_RUNS` in `bench/src/speed.ts`); the limit (1.5 × baseline × calibration ratio) and
  `bench/baseline/speed.json` are unchanged, and the calibration and the emission timings of `g3.speed-budget` stay the
  median of five (the answer names each ROM's runs, nothing else). `bench speed --json` names its run counts (`runs:
  {calibration: 5, analysis: 9, emission: 5}`), and the gate requires `runs.analysis` to be nine. (Two corrections by
  D77 f and g: at the landing `g3.speed-budget`'s 3 s analysis budget also read the nine-run median, since it shares
  `analysisCpuMs`, and `runs.analysis` was a constant, not a count of what was measured; since D77 the budget reads
  the median of the first five runs and the count is measured, so only then does a bench that measured fewer fail.) Stated in the gate's source, architecture §8.4, §8.5 and §13, and roadmap.md. If sa2
  still fails `g2.speed` at the landing run, that is a new owner question, not a retry.
- (c) **Q3, the `env -S` launcher: "Known limitation" (option a).** The bin's need for an `env` that accepts `-S`
  (BusyBox or Alpine, GNU coreutils before 8.30 cannot start it; `node dist/cli/main.js` runs uncapped) is a release-1
  known limitation, with the unit test of the built launcher's first line that `p4-safety-minors` added.
  (Superseded by D128 a: the bin is a launcher that needs no `env -S`.)
- (d) **Q5, `ROMLIFT_CLI` for an unpublished romlift: "Pre-release limitation" (option a).** Until romlift is published
  to the npm registry, a project `init` makes needs `ROMLIFT_CLI` (or a hand edit of package.json) for setup.sh's duty
  4, and every `init` ends with `W_LOCKFILE_DEFERRED`: a pre-release limitation. `ROMLIFT_CLI` is documented in the
  scaffold's `AGENTS.md` and `README.md` (`templates/`) as the way until then. Nothing is published.
- (e) **Q6, `W_UNLISTED_FUNCTION` after `init`: "Known limitation" (option a).** `generate` over `init`'s config raises
  `W_UNLISTED_FUNCTION` on tmc (1, 0x080B1A28) and on the doubled pokeemerald ROM (161): a known limitation of the same
  root as tmc's accepted confirm/discover differences (D61 e).
- (f) **Q7, the 0x46C0 nop pads: "Keep as orphans" (option a).** A pad of one Thumb nop up to a word boundary stays its
  own orphan file and, in a `c` module, its own `INCLUDE_ASM` stub (fe7j 21, klonoa 21, pokeemerald 15, sa2 15, sa3
  15, tmc 0); byte-exact, and the libgcc ones leave the `c` modules with phase 6's signatures.
- (g) **The owner's scope decisions: phase 5 skipped ("We don't need it. Skip phase 5") and "Keep rename and
  objdiff".** Legacy import (`import-legacy`, `g5.import-legacy`, the evidence merge of legacy files), the Klonoa
  migration tooling and the switch-over pull request are dropped; rename and the reconciler, the `expected/` and
  `objdiff.json` writers, the C data ranges and the objdiff gate move into phase 6. The owner also dropped the gba-kit
  trace integration from phase 6. Phase 6 records both decisions in its own decision and rewrites its plan (roadmap.md
  phases 5 and 6, architecture §11 and §13's g5 rows); phase 4 does not rewrite them. In phase 4's documents every item
  carried "to phase 5" that survives points to phase 6 instead (phase-4.md, roadmap.md "Carried from phase 4"), and the
  `g5.*` gate files keep their ids until phase 6 renames or drops them; `--require 4` never counts them.
- (h) **The minors of the review of fix round 1** (its architecture lens; the correctness lens and the landing agent
  failed on a service error, not a finding). Fixed: architecture-r1-1 (`cDataSectionLine` and `cDataAssertLine` in
  `core/model/c-data-assert.ts`, out of foundation; `foundation/util/project-files.ts` is a recorded exception to
  "foundation holds no project knowledge": the project's file names and the default function name, which core/config,
  core/model, core/scaffold and the shell share and no core module is upstream of all four, D75 g; architecture §2's
  tree says so); architecture-r1-5 (`E_UNKNOWN_COMPILER` decided by the refinement's structured marker, `params:
  {romliftCode}`, carried into `ConfigIssue.code`, never by the message; a unit test holds a compiler of the wrong type
  to `E_TOML_SCHEMA`); architecture-r1-8 in part (`projectRomProblems` deleted, its callers call `romSha1Problems`);
  architecture-r1-7 in part (`test/unit/util/line-diff.test.ts`, `test/unit/config/rom-sha1.test.ts`). Carried to
  phase 6 (roadmap.md, "Carried from phase 4"): architecture-r1-2 (the aliases of `BASEROM_FILE` and the two default
  name functions), r1-3 (one owner of the legal-start rule in core/layout), r1-4 (the stub banner from the module's
  compiler), r1-6 (one agbcc pin check and one `readAgbccPin`), r1-7's remainder (the tests that stayed in
  `read-inputs.test.ts` and a `c-stubs` unit test) and r1-8's remainder (`checkEntry`, which thirty text-layout tests
  call; a one-entry `checkEntries` adds the stream-level diagnostics those tests do not expect). Each changes code
  without a defect behind it, and phase 6 reworks the same modules (the reconciler, the C-data ranges).

**Consequences.** Q1, Q3, Q6 and Q7 change no code; Q5 changes the scaffold's `README.md` and `AGENTS.md` templates
and the scaffold golden; Q2 changes `bench speed` and `g2.speed` (more runs, the same limit). (Reworded by D77 k; the
first wording said Q5 changed no code.) The landing procedure followed: `test/gates/phase.json` raised to `{ "landed": 4 }` at `55899d1`, the whole
closing list of phase-4.md in a fresh git worktree with no local caches, and every command exited 0, `g2.speed` among
them (sa2 731 of 790 ms over nine runs; phase-4.md, "The closing gate", the owner's answers): phase 4 passes its closing
gate, and its merge waits for the phase pull request's CI.

## D77. Fix round 2 of phase 4: the review of the landing run after the owner's answers

**Context.** The review of the landing run at `6e5ccd1` (the first after the owner's answers, D76) raised twenty
findings: three majors (correctness-a0-1, correctness-a0-2, architecture-a0-1) and seventeen minors. This round fixes
all three majors and every minor but parts that are carried, and re-runs the whole closing list. Nothing here changes a
gate's verdict rule beyond what the owner authorised: (f) restores what `g3.speed-budget` measured before D76 b, and
(g) makes `g2.speed` check the nine runs D76 b says it checks.

**Decision.**

- (a) **The reconciliation refuses what its edits cannot fix** (correctness-a0-1, a0-7). Renaming or moving a function
  whose C the user wrote used to make `generate` exit 0 and `make` fail (the new name's `INCLUDE_ASM` beside the old
  name's definition: the function twice). Now `planIncludeAsm` raises `E_C_STALE_DEFINITION` (error) for a definition
  whose name the module does not want, lying where a missing stub goes, and `E_C_STUB_UNPLACED` (error) for a wanted
  name with no safe place (it was silently dropped); `reconcileStubs` raises `E_C_DEFINITION_MOVED` (error) for a
  definition of a function the TOML now gives another module, and `W_C_FILE_UNUSED` (warning) for a `src/*.c` that is
  the source of no module (a renamed `c` module, whose old file `make` silently stopped building). An error makes
  `generate` write nothing (`writable`). A definition no module wants and no missing stub lands next to (a static
  helper) is the user's and raises nothing; a stub the user writes by hand holds its name, which is the way past a
  false `E_C_STALE_DEFINITION`. Rename and move of decompiled C stay manual until phase 6's rename command; the
  scaffold's `AGENTS.md` says so. The last stub of a shared line now goes with the blanks before it.
- (b) **No stub inside a preprocessor conditional** (correctness-a0-2). `scanC` records the outermost `#if`/`#ifdef`/
  `#ifndef` … `#endif` regions; an anchor inside one moves to its outer edge (after the `#endif` line, or before the
  opening directive and the comments that lead into it); an unclosed region leaves no safe place inside or after it.
- (c) **A leading byte order mark** (correctness-a0-3) is no token: `tokenizeC` starts after it, with the first line
  still at its start, and no edit moves the mark off offset 0.
- (d) **`generate --out <dir>` writes the C files as generated files of that tree** (correctness-a0-4,
  `outTreeEntries`), recorded in its manifest, so a second run into the same directory rewrites (or deletes) them as it
  does `asm/`. `init`, the project and the fresh trees of `verify` and the bench are unchanged.
- (e) **`analyze --update` follows D76 a** (architecture-a0-1, correctness-a0-6). Its confirm run validated every
  listed entry discover no longer found, a second rule written nowhere; it now seeds through `listedSeedsOf` as
  `generate` does (`updateSeeds` is gone), so only an entry with `from` is validated in every confirm run. This applies
  the owner's answer ("the confirm run validates only [functions] entries that carry a `from` key") rather than
  qualifying it, so it is not put to him. Architecture §4 "Two modes, one driver" says which entries are validated.
- (f) **`g3.speed-budget` measures what it measured before D76 b** (gate-honesty-a0-1). Its 3 s analysis budget had
  read `analysisCpuMs`, the nine-run median after D76 b, a change the owner's answer did not name. Each ROM now also
  reports `budgetAnalysisCpuMs`, the median of the first five of the nine runs (exactly the warm-up and five serial runs
  of before), which the gate reads. `g2.speed` and the ratchet are D76 b's.
- (g) **The run counts are measured** (gate-honesty-a0-2). `medianTimes` returns its samples; each ROM reports
  `analysisRuns`, `runs.analysis` is the fewest any ROM measured and `runs.calibration` the calibration's, and
  `g2.speed` requires both the report's count and each ROM's to be nine.
- (h) **The C stubs' project paths live in `foundation/util/project-files.ts`** (architecture-a0-2, a0-3), the
  recorded exception of D76 h: `NONMATCHINGS_ROOT`, `nonmatchingDir`, `chunkFileOf` and `INCLUDE_ASM_HEADER_PATH`.
  `foundation/asm/dialect.ts` keeps the dialect texts (the macro file's path stays with the dialect, whose `.include`
  line is its own text). `includeAsmDir` is an alias of the one `nonmatchingDir`; `includedChunkFile`, `chunkPaths`
  and `stubName` build on it; `ROMLIFT_RENDERED_TARGETS` takes the two headers' paths from the constants the
  renderers are keyed by.
- (i) **Stale "phase 5" text** (architecture-a0-7, gate-honesty-a0-3): the project-mode `verify` problem text ends
  "(build decompiled C with make)"; the text-layout comment, AGENTS.md (two rows), the readability family summary and
  the code comments that named phase 5 for work phase 6 now does point to phase 6 (D76 g). The C-data ASSERT text and
  the scaffold's matching section stay carried (product text with goldens).
- (j) **`init` checks its own files under the project lock** (architecture-a0-8): the command passes the digests init
  writes; `writeInitProject` reads the files' digests inside the lock and refuses with `replacedProblems`'
  `E_DIR_NOT_EMPTY` before writing anything. `refusedExitCode`, `VERIFY_CODES` and `opCounts` moved to
  `cli/commands/analysis-records.ts`, so no command imports another's.
- (k) **Records** (gate-honesty-a0-4, architecture-a0-4, a0-6, a0-9, a0-10): D76's consequences say what Q5 changed;
  architecture §6.2 says who uses `legalBorders` (nobody in `src` yet) and records the `analyze --update` border
  limitation; architecture §2 lists the phase-4 modules (`init-config.ts`, `c-stubs.ts`, `scaffold-diff.ts`,
  `rom-sha1.ts`, `core/verify/c-stub.ts`, `project-plan.ts`, `write-project.ts`) and marks what D76 g dropped; §6.2
  names `initConfigOf`; the private `discoveredConfig` is `configBeforeSerialising`; roadmap.md's phase 6 enters
  after phase 4 and 6.C's gba-kit items are marked dropped; "Carried from phase 4" gains the `DECOMP_YAML_NAMES`
  re-export, the `legalBorders` callers and the remaining comments.
- (l) **`StubReconciliation.files` is a sorted array** (architecture-a0-5), so a GenerateResult survives a JSON round
  trip as D66 e requires; the views build a local map.

**Revision** (D78, the review of fix round 2): (a)'s rule for `E_C_STALE_DEFINITION` ("lying where a missing stub
goes") is kept only when no chunk files are on disk; otherwise a definition of a function of the previous tree is
stale wherever it lies (D78 a, correctness-a1-2, a1-3). (b) now also never edits a conditional region: its unwanted
stubs are `E_C_CONDITIONAL_STUB` (D78 a, correctness-a1-1). (g)'s `runs.emission` was still the configured count; it
is measured since D78 e. (j)'s two reasons were wrong (`generate` imported `verify`'s `verifyExitCode`; the shell
hashes): D78 f.

**Consequences.** The known limitations of phase-4.md gain the `analyze --update` border case and the manual rename of
decompiled C; `test/unit/workflow/c-stubs.test.ts` (architecture-r1-7's remainder, in part) and planner, CLI, analyze
and write-project tests hold the fixes. The closing list is re-run in a fresh worktree with `landed` 4 (phase-4.md, "The
closing gate", fix round 2).

## D78. Fix round 3 of phase 4: the review of fix round 2

**Context.** The review of fix round 2's closing run at `1c07b13` raised twenty-one findings: five majors
(correctness-a1-1 to a1-4, architecture-a1-1) and sixteen minors. Four of the majors are cases D77 a's reconciliation
still got wrong (a NONMATCHING block whose `#else` stub it removed, a rename or deletion together with a border move
that it let through, a static helper it refused, a case-folded pair it could never let through), and one is D75 d's
module-end pad fold, which is wrong once the function before the pad is decompiled. This round fixes every major and
every minor but the parts it carries or rejects with a reason (phase-4.md, "Review", fix round 3), and re-runs the
whole closing list. No gate's verdict rule changes: (e) moves `g2.speed`'s verdict into a tested helper unchanged, and
(g) removes two `g4.cli-contract` recipes of commands no registry holds.

**Decision.**

- (a) **The reconciliation keys on the previous tree, never edits conditional code, and tells a symbol from a stub
  name** (correctness-a1-1, a1-2, a1-3, a1-5, architecture-a1-1, a1-12). This replaces D77 a's rule for
  `E_C_STALE_DEFINITION` and D77 b's treatment of a conditional region.
  - A wanted chunk is a pair (`WantedChunk`, from `core/model/c-unit.ts` `stubChunks`): its symbol, which a C
    definition of it is called, and its stub name, the chunk file's base name an `INCLUDE_ASM` names; they differ
    for a member of a case-folded group (`<Name>_<ADDR>`). A definition holds its chunk by symbol, a stub by stub
    name, and a missing stub is inserted by stub name. `IncludeAsmWanted.chunks` replaces `names`.
  - Inside an `#if`/`#ifdef`/`#ifndef` region nothing is edited. A stub there holds its chunk (the `#else` branch of
    the NONMATCHING pattern is the default build's); a definition there holds nothing, so a chunk whose only C is
    conditional gets its stub outside the region. An unwanted stub there is `E_C_CONDITIONAL_STUB` (new, error,
    `core/reconcile`) instead of a removal, which left the default build without the function's code.
  - The previous tree is the chunk files on disk (the reason first given here, "`asm/` is committed, so a fresh
    clone has them", was the scaffold's unrecorded departure from R4; the owner's answer to Q9, D79 b, gitignores
    `asm/`, so this rule holds from the second `generate` of a clone, and the first, setup.sh's duty 5, has no tree on
    disk and uses the fallback rule below):
    `readProject` lists `asm/nonmatchings/*/*.s` (`ProjectInputs.previousChunkFiles`, a new optional member of the
    frozen type), `core/model/paths.ts` `chunkNamesOf` reads the names back (each base name, and `<Name>` for each
    member of a case-folded group, a directory holding two or more `<Name>_<ADDR>` files of different names that
    fold to one text, so `sub_<ADDR>` is never read as a group `sub`), and `reconcileStubs` passes the planner the
    previous names no module has now. A definition of one is `E_C_STALE_DEFINITION` wherever it lies, a border move
    included; a static helper, no function of any tree, raises nothing. Without chunk files on disk the planner
    keeps D77 a's rule (stale only where a missing stub goes). The message names the stub whose slot it holds, if
    any.
  - `E_C_DEFINITION_MOVED`'s advice depends on the destination module's kind: a `c` module's source, else delete the
    C or make that module `c`.
- (b) **A zero pad that ends a `c` module after a function stays its own orphan** (correctness-a1-4). D75 d folded it
  into the function as its last item, `.align 2, 0`, on the claim that "a decompiled function there ends its C
  object, whose section ld aligns the same way". That is wrong: gas pads the end of the C object's `.text` to the
  section's alignment with a Thumb nop (0x46C0), so the object already ends aligned and ld has nothing to fill, and
  the ROM's zeros became `C0 46` (measured on klonoa: `make` failed after a module split behind a decompiled
  `bx lr`). The pad is an orphan with its own `INCLUDE_ASM` again, as before D75 d, when the chunk before it is a
  function of a `c` module; it still folds after any chunk of an `asm` module and after an orphan. The owner's answer
  to phase-3 Q5 b (a pad before a function folds into it) is untouched; only D75 d's extension to module ends is
  narrowed. Orphan files on the tuning ROMs: fe7j 28 → 32, klonoa 23, pokeemerald 18 → 23, sa2 15 → 16, sa3 15,
  tmc 32 → 33 (the 11 pads D75 d counted in `c` modules); `test/local/padding-orphans.test.ts` requires every
  zero-pad orphan left to be exactly such a pad. Nine fixtures' model and writer goldens change; no byte changes.
- (c) **The C-data text names no phase** (correctness-a1-6, architecture-a1-10): the ASSERT says "src/<m>.c defines
  data; see AGENTS.md (romlift does not place C data yet)" and the scaffold's `AGENTS.md` heading "Data defined in C
  fails the link", since the owner skipped phase 5. `g4.c-data-fails-loud` matches only "src/<m>.c defines data; see
  AGENTS.md", so its verdict is unchanged; its comment, the ldscript goldens and the scaffold golden follow.
- (d) **Public names** (architecture-a1-4): `includeAsmDir`, `includedChunkFile`, `stubName` and `core/model/paths.ts`'s
  `nonmatchingDir` re-export are deleted; `romlift` exports `nonmatchingDir` once (from
  `foundation/util/project-files.ts`), `stubChunks` and `StubChunk`. `project-files.ts` gains `stubNameOf`
  (`chunkFileOf`'s inverse), `INCLUDE_DIR` and `INCLUDE_ASM_HEADER_NAME`; `C_STUB_HEADER` is built from the name, and a
  unit test holds the Makefile's `-I include` to `INCLUDE_DIR`. This completes D77 h.
- (e) **Speed** (gate-honesty-a1-2, a1-3, architecture-a1-8): `runs.emission` is the fewest samples behind any
  `generateCpuMs` or `initCpuMs` (0 when none was measured: the synthetic tier is no cartridge), not the configured
  count D77 g left it at; every count goes through `fewest`, never `Math.min()` of nothing. `analysisRow` builds a
  ROM's row, and a unit test holds `budgetAnalysisCpuMs` to the median of the first five of nine known samples and
  `analysisCpuMs` to the median of all nine. `g2.speed`'s verdict is `test/gates/speed-verdict.ts`'s, unchanged, with
  a unit test that a report or a ROM of five runs is rejected. No gate reads `runs.emission`.
- (f) **CLI and shell** (architecture-a1-2, a1-3, a1-6, a1-7): D77 j said the shared helpers moved "so no command
  imports another's"; `generate` still imported `verify`'s `verifyExitCode`. The module is now
  `cli/commands/command-common.ts`, holds `verifyExitCode`, and is listed in architecture §2. D77 j also said the
  command computes init's digests "since core never hashes"; `writeInitProject` is in the shell, which hashes, and
  the optional parameter let a caller skip the check. It now computes them from its own `files` and the ROM (one
  spelling of init's file set, `initTexts`) and returns `refused: true` when that check refused, which the command
  prints alone instead of matching diagnostic codes. `initDirVerdict` drops its unread `project`; `TreeSource` takes
  one `target: 'project' | 'out' | 'fresh'` instead of two exclusive booleans.
- (g) **Records and tests** (gate-honesty-a1-1, a1-4, architecture-a1-5, a1-9, a1-10, a1-11, a1-13): phase-4.md records
  the spread of the nine-run sa2 shares and where it comes from; roadmap.md's carry from phase 3 states D77 f; the
  families test title points to phase 6; `g4.cli-contract` drops its recipes for `import-legacy` and `trace`, which
  the owner dropped and no registry holds (a recipe of an absent command is never run, so no verdict changes). The
  `g5.*` gate files keep `phase: 5` and their headers: D76 g leaves their ids, phases and fate to phase 6, and
  `--require 4` does not count them. Architecture §6.2's "one path" sentence (D75 f) is limited to `init`, `verify
  --rom`, `model --rom`, `bench speed`'s emission timings and `run --scaffold`'s init build; `explain --rom` and the
  bench's printer, readability and objdiff models use `discoverModel` (D35: explain explains the discover run it
  traced). The legal-border gate oracle (architecture-a1-5) joins r1-3's carry to phase 6. New tests: the planner
  (conditional stubs, the previous tree, a case-folded pair), `reconcileStubs`, five `generate` CLI cases (the
  NONMATCHING rename, a border move with a move, rename or deletion, a helper, a case-folded pair), the module-end
  pad, `chunkNamesOf`, `command-common.ts`, `speed-verdict.ts`, `analysisRow`.

**Consequences.** The scaffold's `AGENTS.md` says what `generate` does with conditional code; phase-4.md's known
limitations name `E_C_CONDITIONAL_STUB` beside the manual rename of decompiled C. The closing list is re-run in a fresh
worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 3).

## D79. The owner's answers of 21 October 2026 to phase-4 Q8 and Q9

**Context.** The review of fix round 3's closing run (round a2, at `2314ffe`) raised two findings that only the owner
could settle, and phase-4.md put them to him as Q8 (gate-honesty-a2-1: D78 b keeps 11 zero pads as orphans, which
loosened the padding-orphans assertion that held phase-3 Q5 b's fold, with no owner question) and Q9
(architecture-a2-1: the scaffold commits the generated `asm/` and `data/`, against the plan's R4 and its scaffold
table, with no decision recording it, and D78 a rested a rule on it). Bruno Macabeus answered both on 21 October 2026;
each chosen option is quoted as he gave it. With D76's they are the only gate changes he authorised.

**Decision.**

- (a) **Q8, the zero pads that end a `c` module right after a function: "Keep as orphans".** The 11 pads D78 b keeps
  as their own orphan files (fe7j 4, pokeemerald 5, sa2 1, tmc 1; klonoa and sa3 none), because folding one into the
  function before it breaks the build once that function is decompiled (gas ends its C object with a 0x46C0 nop), stay
  orphans: byte-exact, one stub line each. A known limitation authorised by the owner, like Q7's nop pads (D76 f).
  `test/local/padding-orphans.test.ts` asserts exactly that rule: every zero-pad orphan left is such a pad, and their
  number per ROM is the 11 above.
- (b) **Q9, the generated tree in Git: "Gitignore, as R4 says".** The scaffold's `.gitignore` ignores the generated
  roots, every path R4 and plan.md's scaffold table mark "In Git: No": `/asm/`, `/data/`, `/expected/`,
  `/ldscript.txt`, `/symbols.ld`, `/modules.mk` and `/objdiff.json` (`GENERATED_ROOTS`, anchored at the project root).
  A fresh clone or `git worktree` builds through setup.sh's duty 5, which runs `romlift generate` when `asm/` is
  absent. The C reconciliation's rule that reads the previous tree on disk (D78 a) holds from the second `generate`
  of a clone; the first has no chunk files on disk and uses the fallback rule (a definition the module no longer has
  where a missing stub goes is `E_C_STALE_DEFINITION`). D78 a, `src/core/workflow/c-stubs.ts`, `include-asm.ts`,
  architecture §1 (R4), §6.3 and §6.6 and the scaffold's `AGENTS.md` and `README.md` say so. `g4.worktree` assumed
  nothing of a committed tree (its worktree ran setup.sh either way); it now requires that no generated root is
  committed and that the worktree's `setup.sh` ran duty 5. The scaffold's render test, which required the roots not
  to be ignored, requires each to be.

**Consequences.** Q8 changes no product code; the padding-orphans test pins the counts. Q9 changes the `.gitignore`
template, the scaffold golden, `g4.worktree` and the render test. correctness-a2-7 of the same review (a rename in a
fresh clone left the old chunk file, unowned, forever, since a committed `asm/` came without the gitignored manifest)
no longer arises: a clone has no `asm/`, and its first `generate` writes the whole tree under a new manifest.

## D80. Fix round 4 of phase 4: the review of fix round 3

**Context.** The review of fix round 3's closing run at `2314ffe` (round a2) raised eighteen findings: five majors and
thirteen minors. Two majors were owner questions, answered as Q8 and Q9 (D79). The three others are cases the C
reconciliation got wrong, each reproduced on klonoa by the review: a decompiled function renamed in C only had its
`INCLUDE_ASM` inserted again (correctness-a2-1, a regression of D78 a), a conditional whose branches open braces
differently made a definition swallow the file (correctness-a2-2), and a split inside an `#if` region put the new stub
after the region, out of ROM order (correctness-a2-3); each left `generate` exit 0 and `make` failing. No fix changes a
gate beyond D79's answers.

**Decision.**

- (a) **The reconciliation refuses what it cannot place exactly** (correctness-a2-1, a2-2, a2-3, a2-6).
  - A wanted chunk whose stub file the previous tree held in this module's own directory
    (`IncludeAsmWanted.priorStubs`, from `previousChunkFiles`; `previousStubs` since D81 d) and which the file neither includes nor defines had its
    `INCLUDE_ASM` replaced by C; a definition of another name where its stub goes is `E_C_STALE_DEFINITION` ("where the
    INCLUDE_ASM of X was, and module M still has X"). A chunk whose stub name is new to that directory (a TOML rename,
    a border move) keeps D78 a's helper exemption. `IncludeAsmWanted.previous` is renamed `retired`.
  - The scanner tracks every `#if`/`#ifdef`/`#ifndef` and requires each branch (at `#elif`, `#else` and `#endif`) to
    leave the brace and parenthesis depth the conditional found; a definition that never closes, and a `{` at file
    scope after a head that names no function (a K&R definition, an unreadable head), are unscannable too.
    `planIncludeAsm` refuses such a file whole with `E_C_UNSCANNABLE` (new, error, `core/reconcile`), no edit, so
    `generate` writes nothing. A definition's name skips `(*` declarator groups and GCC `__attribute__`/`asm` groups
    (`void (*B(void))(void)`, `__attribute__((section(".iwram"))) void B(void)`), so neither reinserts its stub.
  - A missing stub after a chunk held inside a region whose next held chunk lies in the same region has no safe place
    (`E_C_STUB_UNPLACED`). The ROM order is checked again over the planned text: an insertion that lands before the
    held chunk it was placed after, or after the one it was placed before, while the file held those two in order, is
    `E_C_STUB_UNPLACED` and is not written; an order the file already broke stays `W_C_ORDER`. (That rescan is
    removed by D82 c: no layout reached it.)
- (b) **One predicate, every C file read, and the edit checked at its write** (architecture-a2-3, correctness-a2-4,
  a2-5). `compiledDefinitions` (`core/reconcile/include-asm.ts`, a named definition outside every conditional) is what
  the planner counts as held and what `decompStateOf` lists. `reconcileStubs` reads the `src/*.c` of no module too:
  a function a module has, defined there, is `E_C_DEFINITION_MOVED` beside `W_C_FILE_UNUSED` (a `c` module merged into
  another, or made `asm`, no longer drops its decompiled C silently). `applyWrites` hashes an edit's file right before
  its write and stops with `E_STALE_EDIT` (the journal left) when a save landed since the plan.
- (c) **Smaller fixes** (architecture-a2-4, a2-5, a2-7): `isChunkFile` in `foundation/util/project-files.ts` and
  `isDirectory` in `shell/fs.ts` (absent only on ENOENT or ENOTDIR, any other failure `E_IO_READ`) for
  `readChunkFiles`, with its unit tests; the planner's neighbours are `earlier`/`later`; `WantedChunk` and `StubChunk`
  say that they mirror each other across the `core/reconcile` edge; `allDiagnostics` is `command-common.ts`'s, used by
  `verifyExitCode` and `verify`.
- (d) **Records** (gate-honesty-a2-2, a2-3, architecture-a2-2, a2-8): phase-4.md's Q7 and plan.md state D78 b's
  module-end rule and Q8; the memory limitation names every form and peak measured over the budget; architecture.md
  points the surviving phase-5 items to phase 6 and marks the dropped ones (D76 g); roadmap.md's r1-6 carry names
  the three `readAgbccPin`. Carried to phase 6: architecture-a2-6 (init's own file set, spelled in the shell's
  `initTexts`, to come from core's plan: it changes the frozen `InitPlan`, and no defect is behind it).

**Consequences.** New tests: the planner (a C-only rename, the reviewer's and sa2's conditional shapes, a split inside
a region, the named heads, `compiledDefinitions`), `reconcileStubs` (the module's own previous directory, a file of no
module), three `generate` CLI cases (a C-only rename, an unbalanced conditional, a merged module), `decompStateOf`,
`readChunkFiles` and `readProject`'s previous tree, and the stale edit at write. The closing list is re-run in a fresh
worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 4).

## D81. Fix round 5 of phase 4: the review of fix round 4

**Context.** The review of fix round 4's closing run at `32390c3` (round b0) raised twelve findings: four on
correctness (three majors, one minor) and eight on the architecture (minors). The majors were reproduced on klonoa: a
file whose `#if` branches inside a function open braces differently (`#ifndef NONMATCHING do { #endif … } while (0);`,
a common matching idiom) was refused whole by D80 a's `E_C_UNSCANNABLE` even when it needed no edit, so since asm/ is
gitignored (D79 b) a committed project that builds could not be built from a clone (correctness-b0-1); a `c` module
renamed with its source moved by hand kept the old directory's `INCLUDE_ASM` lines and `make` failed
(correctness-b0-2); and an `[[overrides]]` entry without `runs_at` silently did nothing (correctness-b0-3). No fix
changes what a gate requires; the two gate edits the review proposed are carried to phase 6 (below, c).

**Decision.**

- (a) **The scanner reads a conditional as the preprocessor would, and refuses only a file that needs an edit**
  (correctness-b0-1, b0-2; architecture-b0-2).
  - Each branch is scanned from the state its `#if` found (the current item, its depths and the open definition),
    and the state the first branch reached stands after the `#endif`; the items every branch completes are kept (the
    NONMATCHING pattern's `#else` stub still holds its chunk). Inside a body any branch shape scans (the do/while
    idiom, tmc's per-version `if (…) {` branches, sa2's `screen_mask.c`); a branch that closes the body it opened in
    is unscannable. At file scope the branches (the `#if`'s own state standing for an absent `#else`, unless an
    `#elif` chain covers the builds) must end alike: the same depths, the same open definition, and both with or
    without a parenthesis group in an unfinished head (`ASM_FUNC("…", void f(void))` with no `;` against a
    definition is unscannable; a bare `END_NONMATCH` is not). Measured over the 1,739 `.c` files of sa2, sa3,
    pokeemerald, fe7j, tmc, kleod and klonoa: 35 unscannable before, 2 after (both that `ASM_FUNC` shape in sa2).
    Of the files scannable before, all but 10 scan to the same definitions and stubs: in 9 a definition now starts
    at its own head rather than at a bare macro a conditional before it left unfinished (`#if COLLECT_RINGS_ROM
    END_NONMATCH #endif`), which had put its start inside that conditional and so out of the compiled definitions
    (such a leftover now ends with its region); the 10th is one of the 2 now unscannable.
  - A definition whose head a region holds and whose body runs past the region's `#endif` (sa2's `light_bridge.c`:
    a register pin in one head, the plain head in the other) is compiled in every build; the planner anchors after
    its body.
  - A file the scanner cannot split gets no edit. It needs one when a wanted chunk is neither named by a stub its
    tokens spell at any depth nor defined as far as the scanner read, when a stub at any depth would go, or when an
    unwanted stub lies in a region: `E_C_UNSCANNABLE`, as before. Otherwise `W_C_UNSCANNABLE` (new, warning,
    `core/reconcile`), with the E_C_STALE_DEFINITION of a definition of a retired function, and the file builds as it
    did; so `setup.sh`'s duty 5 in a clone no longer fails on a project whose C built.
  - `compiledDefinitions` returns the scanner's verdict with the definitions (`{scannable, definitions,
    unscannable?}`), so no caller can skip the precondition (D82 c: the planner reads its definitions and tests the
    scanner's verdict itself, editing nothing in a file it cannot split): the planner decides as above, a C file of no module is
    checked over what was read and warns `W_C_UNSCANNABLE` (`unscannableWarning`, a reconcile code raised through
    its helper), and `decompStateOf` states its policy (the definitions as read: phase 4 emits nothing differently
    for the DecompState).
  - A stub of another `asm/nonmatchings/<m>` directory whose file the new tree does not write (`IncludeAsmWanted.tree`:
    the tree's chunk files, and the directories of the `generated = false` modules, whose stubs stay the user's) is
    unwanted like one of the module's own: removed outside a region, `E_C_CONDITIONAL_STUB` inside one. A `c` module
    renamed with `git mv src/<old>.c src/<new>.c` keeps no stub of the old directory; the scaffold's `AGENTS.md` says
    how to rename a `c` module.
- (b) **One staleness rule** (architecture-b0-1): `staleEdit(op, sha1Now, when)` in `core/write-plan/plan-writes.ts`
  is the rule `planWrites` applies at plan time and the shell's `applyWrites` calls over the sha1 it reads right
  before an edit's write; the shell raises no core code itself. Architecture §6.4 steps 3 and 4 and §9.1 say so.
  This amends D80 b's "the edit checked at its write": the check is the shell's read and core's verdict.
- (c) **Two config defects get a diagnostic; their gate cases wait for phase 6** (correctness-b0-3, b0-4).
  `E_FUNCTION_MISALIGNED` (new, error, `core/model`): a `[functions]` key that is odd for Thumb or not word-aligned
  for ARM is refused naming the key (the pointer-value hint for an odd Thumb key), so `generate` exits 1 before the
  check pass instead of 3 with `E_SELF_CHECK_TEXT` on a generated file. `W_OVERRIDE_IGNORED` (new, warning,
  `core/model`): an `[[overrides]]` entry without `runs_at` that changes nothing (a data override always; a code
  override that gives no listed entry its extent), a known limitation recorded in phase-4.md, until phase 6 applies
  overrides to the analysis (roadmap.md, "Carried from phase 4"). Making `g4.toml-mutations`' add-override edit one
  that changes the model, and adding an odd key to its illegal edits, change a gate the owner has not authorised in
  phase 4 (his answers authorise only Q2's and Q9's): both are carried to phase 6 with the override semantics. The
  gate's legal edit stays what its header says (a code override over a found function, which now warns) and passes.
- (d) **Smaller fixes** (architecture-b0-3 to b0-7): `g4.worktree` reads the product's rule
  (`cx.need('underGeneratedRoot')`) instead of its own list of the generated roots, which is the same list, so the
  gate's verdict is unchanged (D82 e puts the gate's own R4 list back, united with the product's rule); the `romlift` reconcile barrel exports `compiledDefinitions`, `CompiledDefinitions`,
  `CUnscannable`, `CConditional`, `WantedChunk` and `StubTree`, its ownership line names phase 6, and the phase-4
  exports test covers it; `src/cli/index.md` lists the phase-4 commands and project mode, `src/core/index.md` and
  `src/shell/index.md` list the phase-4 modules, and `analyze.ts` and `core/index.md` no longer name legacy import
  as live; `isDirectory` and `readChunkFiles` have tests of a directory they cannot examine (mode 000, `E_IO_READ`);
  `moduleChunkStubs` in `core/model/paths.ts` beside `chunkNamesOf` is the one reader of a module's chunk files on
  disk, and `IncludeAsmWanted.priorStubs` is `previousStubs`. architecture-b0-8 needed nothing.

**Consequences.** New tests: the planner (the do/while idiom, per-version branches, `screen_mask.c` and
`light_bridge.c` shapes, a warning versus a refusal for an unscannable file, the stubs of a directory the tree no
longer writes), `reconcileStubs` (an unscannable file of no module, a moved module), `decompStateOf`, `staleEdit`,
the model (`E_FUNCTION_MISALIGNED`, `W_OVERRIDE_IGNORED`), five `generate` CLI cases (the idiom, then in a fresh
clone; an unscannable file warned then refused; a moved module with and without decompiled C; an odd key with and
without `from`; an ignored override), the shell's two mode-000 cases, and `test/local/decompiled-c.test.ts` on klonoa
with agbcc (the idiom, a fresh clone through `./setup.sh`, a renamed module moved by hand, each to the SHA-1). The
closing list is re-run in a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 5).

## D82. Fix round 6 of phase 4: the review of fix round 5

**Amended by D83 e**, which corrects (d)'s list of the readers of `insnAligned`.

**Context.** The review of fix round 5's closing run at `3a1eea7` (round b1) raised seventeen findings: five on
correctness (two majors, three minors), eight on the architecture (minors) and four on gate honesty (minors). The
majors were reproduced on a composite project: since the generated tree is gitignored (Q9, D79 b), a `git pull` that
changed `romlift.toml` left the old tree on disk, `make` failed in the assembler or the linker and `./setup.sh` could
not repair it (correctness-b1-1); and a split that moved decompiled C to a new module sent the user to a file that did
not exist, which, created with only the C, got `INCLUDE_ASM` lines and no `#include "include_asm.h"`, so it did not
compile (correctness-b1-2). No fix changes what a gate requires; two gate files are restored to what their own text
and the owner's Q9 answer say (gate-honesty-b1-1, b1-2), and one gate's note reports its counts by kind.

**Decision.**

- (a) **A generated tree older than `romlift.toml` stops `make`** (correctness-b1-1). `modules.mk` records the SHA-1
  of the `romlift.toml` bytes it was generated from, `ROMLIFT_TOML_SHA1` (the shell hashes the file and passes it in,
  `ProjectInputs.configSha1` and `EmitContext.configSha1`; `init` hashes the text it writes through its new `hash`
  argument; outside a project, `verify --rom` and the bench, there is no such line, so their trees and digests are
  unchanged). The scaffold's `Makefile` compares it with the file's SHA-1 before any build (`make clean` excepted) and
  stops with "romlift.toml changed since romlift generate last ran (a pull, a checkout or an edit): run npx romlift
  generate (or ./setup.sh), then make"; a C object's recorded SHA-1 leaves that line out, so a TOML edit does not
  recompile every C unit. `setup.sh`'s duty 5 runs `romlift generate` when `asm/` is absent or when `modules.mk`
  records another SHA-1 (or none). The scaffold's `AGENTS.md`, `README.md` and `.gitignore` say to run `npx romlift
  generate` (or `./setup.sh`) after a pull or a checkout that changes `romlift.toml`. An existing project keeps its
  `Makefile` (scaffold files are written once; `scaffold --diff` shows the new template).
- (b) **The C reconciliation follows the C a user writes where romlift sends it** (correctness-b1-2 to b1-5).
  - A file that gains a stub and holds neither an `INCLUDE_ASM` statement nor `#include "include_asm.h"` gains that
    include (`C_STUB_HEADER`) above its first line of code, below the comments that open it.
    `E_C_DEFINITION_MOVED` names the module's source path and says to create it with only the C.
  - A `src/*.c` that a module's source `#include`s at file scope (outside every item; the quoted path resolved from
    the file's directory) is part of that module: its compiled definitions hold their chunks at the `#include` line
    (`IncludeAsmWanted.fragments`, `CDefinition.via`), a function of another module in it is `E_C_DEFINITION_MOVED`
    naming it, a retired one `E_C_STALE_DEFINITION`, and it is no `W_C_FILE_UNUSED`. A quoted include of a file romlift
    does not read whose path does not end in `.h` refuses every insertion into the including file
    (`E_C_STUB_UNPLACED`), since that file may define the function; the scaffold's `AGENTS.md` says decompiled C goes in
    `src/<module>.c` or a `src/*.c` it includes.
  - A definition in every branch of a terminated conditional that has an `#else`, outside the conditionals nested in
    those branches, is compiled in every build (`compiledDefinitions`; the first branch's counts), so pret's `#ifdef
    NONMATCHING <C> #else NAKED <asm> #endif` holds its chunk and gets no second stub. A stub placed after such a
    definition goes after the region's `#endif`.
  - Every insertion takes the file's line terminator (`\r\n` when the first newline follows a carriage return).
- (c) **Smaller fixes of the planner** (architecture-b1-4, b1-5, b1-7). Fix round 4's rescan of the planned text for
  an insertion out of ROM order (`misplacedInsertions`) is removed: no test reached it, a 200,000-case fuzz never
  produced it, and every insertion lands between the held chunks it was placed between; architecture §6.6 and D80 a's
  clause no longer describe it. `heldOf` and the check of a file the scanner cannot split read
  `compiledDefinitions(scan).definitions`; the docstring, §6.6 and D81 a now say the planner tests the scanner's
  verdict itself (it edits nothing in a file it cannot split). `test/local/c-scan-corpus.test.ts` holds D81 a's
  measurement: over the 1,729 `src/**/*.c` of the six tuning checkouts (D81 a's 1,739 counted the 10 of the
  klonoa-empire-of-dreams working tree, which is no dataset checkout) the unscannable files are exactly sa2's two.
- (d) **Config and layering** (architecture-b1-1 to b1-3, b1-6). `E_FUNCTION_MISALIGNED` moves from `core/model` to
  `core/config` (`misalignedFunctionKeys` in `keys.ts`, raised by `parseConfig` after the schema, with the key's line),
  so `analyze --update` and every other command that loads `romlift.toml` refuse a misaligned key, and the confirm run
  never sees it beside a `W_LISTED_INVALID`; the predicate is `insnAligned(mode, addr)` with `insnUnit(mode)` in
  `foundation/rom/span.ts`, read by the assembler layout, the instruction rows, `seed.ram-copy` and the config.
  `valid.in-rom-unclaimed` keeps its Thumb-only test (no listed entry reaches it misaligned any more).
  `W_OVERRIDE_IGNORED` is derived from what `placeEntries` reports it applied (`PlacedEntry.override`), not from the
  override's kind, and is not raised for a range wholly outside the ROM (`W_OVERRIDE_OUTSIDE_ROM`'s). `staleEdit`
  takes a closed union (`EditedFileState`: sha1, absent, unread), the planner reads the disk first (an absent file is
  "absent"), the shell's write-time check reports a file removed since the plan, and `planWrites` has its docstring
  back. The shell builds the chunk paths with `chunkFileOf(nonmatchingDir(…), stubNameOf(…))` and lists `src/` with
  `isCSource` and `cSourceOf` (`foundation/util/project-files.ts`, beside `C_SOURCE_DIR`).
- (e) **Gates and records** (gate-honesty-b1-1 to b1-4, architecture-b1-8). `g4.worktree` holds R4's list of
  generated roots itself again (`R4_GENERATED`) and unites it with the product's `underGeneratedRoot`, so a product
  that lost a root still fails and a root a later phase adds is covered; this amends D81 d. `g4.toml-mutations`'
  snapshot of a refused `generate` leaves out only `.git` and `tools/agbcc` (the compiler checkout, which romlift never
  writes and which is too large to hash per edit), no longer the whole `tools/`, and its header says so; its note
  reports the legal edits by kind and that the add-override one is a no-op that warns (D81 c). The memory limitation
  states the range the runs measured, and fix round 5's closing row states the no-op share of its legal edits.
  roadmap.md "Carried from phase 4" lists the code whose only producers the owner dropped (`seed.evidence-hint`, the
  `legacy` and `evidence:trace` proposal sources, the trace reader and format), and architecture §2 marks
  `rename-tokens.ts` as phase 6's and the trace files as dropped.

**Consequences.** New tests: the planner (the header, CRLF insertions, a definition in every branch, fragments read
and unread), `reconcileStubs` (a fragment), the config (`E_FUNCTION_MISALIGNED` with lines), the model (an override
wholly outside the ROM), `staleEdit` (the union, the absent-and-unread message), `modules.mk`'s stamp, the scaffold's
`Makefile` and `setup.sh` duty 5 run against a stale and a current `modules.mk` (with `make`), the CLI (the stamp from
`init` and after a TOML edit, a split behind decompiled C, a fragment, a misaligned key in `generate` and `analyze
--update` with the full diagnostic list), `test/local/decompiled-c.test.ts` on klonoa with agbcc (a split at the
decompiled function with its C pasted alone into the new file, and a Git clone that pulls two upstream renames,
`make` stopping until `./setup.sh` or `romlift generate`, each to the SHA-1) and `test/local/c-scan-corpus.test.ts`.
The closing list is re-run in a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 6).

## D83. Fix round 7 of phase 4: the review of fix round 6

**Amended by D84 c**: (a)'s silence on two chunks held by one `#include` no longer holds.

**Context.** The review of fix round 6's closing run at `d615ceb` (round b2) raised sixteen findings: two majors
(correctness-b2-1, architecture-b2-1) and fourteen minors. correctness-b2-1 was reproduced on klonoa: with an
`INCLUDE_ASM` line moved from `src/main_3.c` into a `src/part.c` it `#include`s, `generate` exited 0 and inserted the
stub again (make: `invalid offset`), and after a TOML rename of that function it left the fragment's stub naming a file
no longer written (make: `can't open`); fix round 6 read a fragment's definitions but not its statements.
architecture-b2-1: the scaffold's `Makefile` and `setup.sh` hash `romlift.toml` by name against `modules.mk`'s stamp
(D82 a), while `decomp.yaml`'s `tools.romlift.config` could name any project path, so a relocated config stopped
`make` after every `generate`. Each fix is the simplest rule that cannot break a user's build, with a test that
reproduces the reviewer's case and then runs `make`. No gate changes what it requires.

**Decision.**

- (a) **A fragment's `INCLUDE_ASM` lines are read; romlift never edits a fragment** (correctness-b2-1,
  architecture-b2-4, b2-5). The planner (`IncludeAsmWanted.fragments`, now the texts of the `src/*.c` that are no
  module's source) reads each fragment a module's file `#include`s at file scope, and each `src/*.c` that fragment
  includes in turn: its compiled definitions and its `INCLUDE_ASM` statements (at any depth when the scanner cannot
  split it) hold their chunks at the module file's `#include` line (`IncludeAsmStatement.via`, `fragmentLine`), so no
  stub a fragment holds is inserted again, and two chunks one `#include` holds raise no `W_C_ORDER`. romlift never
  edits a fragment: a stub in one that the module no longer wants, or that names a file of a directory the tree no
  longer writes it in, is `E_C_FRAGMENT_STUB` (new, error, `core/reconcile`), naming the fragment and the line; a
  missing stub whose ROM-order place lies between two chunks one `#include` holds is `E_C_STUB_UNPLACED` naming the
  fragment; a fragment the scanner cannot split is `W_C_UNSCANNABLE` naming it, or `E_C_UNSCANNABLE` (no edit) when the
  module's file needs one. Each error makes `generate` write nothing; `make` then stops on the stale-tree guard
  (D82 a) until the user edits the fragment. An `#include` of another module's source (`IncludeAsmWanted.sources`) is no
  fragment, since make compiles it on its own: it refuses every insertion as an unread file does, and the message says
  which module's source it is (it had said romlift does not read the file).
- (b) **The config is always `romlift.toml`** (architecture-b2-1). `readDecompYaml` refuses a `tools.romlift.config`
  other than `romlift.toml` with `E_DECOMP_YAML_INVALID`, as the schema refuses a ROM path other than `baserom.gba`
  (D74 c), so the one file the `Makefile` and `setup.sh` hash is the one romlift reads. Every command that loads the
  project refuses such a `decomp.yaml` before anything is read or written, and `make` keeps building the tree it has.
  The hand-written-`decomp.yaml` test that read `config/project.toml` now expects the refusal, and `saveConfig`'s test
  saves at `romlift.toml`.
- (c) **The C sources' spelling has one owner** (architecture-b2-7, b2-12). `C_SOURCE_DIR`, `isCSource` and
  `cSourceOf` stay in `foundation/util/project-files.ts`, the recorded exception (D76 h), and every layer imports them
  from there: `core/model/paths.ts`'s `isCSource` re-export is gone, `src/api/reconcile.ts` re-exports it from
  foundation, and `c-data-assert.ts` spells the source with `cSourceOf`. Architecture §2's exception list and
  `src/foundation/index.md` name every spelling the exception holds.
- (d) **The stamp and the write** (correctness-b2-2, b2-3, architecture-b2-2, b2-3, b2-11). `planWrites` orders the
  write of `modules.mk` after every other op, so a `generate` that stops part-way (E_IO_WRITE, the write-time
  E_STALE_EDIT, a kill) leaves the old `ROMLIFT_TOML_SHA1` and `make` still asks for `romlift generate`. `loadConfig`
  returns the SHA-1 of the bytes it decoded (`ProjectConfig.sha1`), which `readProject` passes as `configSha1`; the
  second read of `romlift.toml`, and its absolute-path diagnostic, are gone. The scaffold render test builds the
  stamp's spelling from `CONFIG_SHA1_VARIABLE` and writes `modules.mk` with `modulesMkText`, so a renamed constant fails
  it. `applyWrites`' check before an edit reads through the disk snapshot's own `digestOf`, one absence rule (ENOENT
  and ENOTDIR) for both; typing the snapshot as a closed union is carried to phase 6. A pull that changes the romlift
  version `package.json` pins is not noticed by `make` or `setup.sh`: the scaffold's `AGENTS.md` and `README.md` say to
  run `./setup.sh` and then `npx romlift generate`, a known limitation; recording the version in `modules.mk` is
  carried to phase 6, with publication (Q5).
- (e) **Overrides and alignment** (architecture-b2-6, b2-8). `PlacedEntry.override` is the analysis options' override
  object `placeEntries` applied, and `W_OVERRIDE_IGNORED` matches each applied override to one `[[overrides]]` entry of
  its kind, span and mode, so a data override, or a second code override, on the span of an applied one is reported.
  `insnAligned`'s docstring names its two readers (the assembler layout and the config); routing the analysis' own
  bit tests through it is carried to phase 6, and `test/unit/rom/span.test.ts` tests `insnUnit` and `insnAligned`.
  This amends D82 d's "read by … `seed.ram-copy`" (it reads `insnUnit`).
- (f) **Edits and records** (architecture-b2-10, b2-9, gate-honesty-b2-1). `TextEdit.reason` is `'add-stub' |
  'remove-stub' | 'add-header'`, the include insertion's own reason; `'move-stub'` and `'rename'` are gone until phase
  6's renames produce theirs (a joined insertion at one offset keeps its first reason). The split of
  `include-asm.ts` (architecture-b2-9) is carried to phase 6 with `rename-tokens.ts`. The memory limitation is
  rewritten from every measured run, the review's re-run of fix round 6's list included: `generate --json` at
  1,541.8 MiB joins the forms over D72 b's budget, so neither one-shot command is held under it on the doubled ROM.

**Consequences.** New tests: the planner (a fragment's stubs held, nested fragments, `E_C_FRAGMENT_STUB` for a renamed
stub and a stale directory, `E_C_STUB_UNPLACED` inside a fragment for stubs and for definitions, insertions beside a
fragment, an unscannable fragment, an include of another module's source, the header's reason), `reconcileStubs`
(nested fragment, `E_C_FRAGMENT_STUB`), the CLI (a stub moved into `src/part.c`, `generate` keep-only; a TOML rename
refused naming the fragment, nothing written; the fragment fixed by hand, exit 0; a `decomp.yaml` naming
`cfg/romlift.toml` refused by `generate`, `analyze --update` and `model`, nothing written), `readDecompYaml` and
`loadConfig` (the refusal, the SHA-1 of the bytes), the write plan (`modules.mk` last), the model (the same-span
override cases), span.ts, and `test/local/decompiled-c.test.ts` on klonoa with agbcc: three stubs moved into a
fragment, `generate` and `make` to the SHA-1, the middle one renamed in the TOML (`E_C_FRAGMENT_STUB` and
`E_C_STUB_UNPLACED`, nothing written, `make` stopping on the stale tree), fixed in the fragment, `generate` and `make`
to the SHA-1; then `decomp.yaml` naming `cfg/romlift.toml`, `generate` refused and `make` to the SHA-1. The closing
list is re-run in a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 7).

## D84. Fix round 8 of phase 4: the review of fix round 7

**Context.** The review of fix round 7's closing run at `8b03b1f` (round c0) raised nine findings: one major
(correctness-c0-1) and eight minors (corrected from "eight findings … seven minors" by D85 e; gate-honesty-c0-1 and
correctness-c0-2 are one defect of the memory limitation, its count of forms, raised under two lenses). correctness-c0-1 was reproduced on klonoa: with a module's last `INCLUDE_ASM`
lines moved into a `src/tail.c` its file `#include`s, a split that names the new module `tail` at the fragment's
first function made `tail.c` that module's source while the old file still included it. `generate` exited 0 with no
diagnostic, since D83 a refused an include of another module's source only when the file needed an insertion; `make`
then compiled the fragment's chunks twice (in both objects) and the ROM was 2,724 bytes too large, and before that
`tail.c` lacked the header that had come from the including file. Fix round 7 recorded architecture-b2-5 as fixed;
only its insertion half was. Each fix is the simplest rule that cannot break a user's build, with a test that
reproduces the reviewer's case and then runs `make`. No gate changes what it requires.

**Decision.**

- (a) **An include of another module's source is always refused** (correctness-c0-1). `planIncludeAsm` raises
  `E_C_MODULE_INCLUDED` (new, error, `core/reconcile`) for every file-scope `#include` of another module's source, in
  the module's file or in a fragment it includes, whether or not the file needs an edit, naming the including file,
  the line and the module, and saying make compiles that source on its own; `generate` writes nothing. The unread
  includes that are no module's source keep D82 b's rule (they refuse only the insertions they might duplicate, with
  `E_C_STUB_UNPLACED`). A file that `#include`s itself is no refusal. A file whose every `INCLUDE_ASM` statement the
  plan removes, and that has no `#include` or `#define` that could define the macro, gains `#include "include_asm.h"`
  with its new stubs: a fragment made a module's source, whose stubs served another directory under the including
  file's header. A file that keeps a stub, or has such a directive, is left as D82 b left it. This corrects D83 a's
  last sentence and the phase-4.md row of architecture-b2-5. (D85 a replaces "or has such a directive": a fragment
  with an `#include` of its own, a `global.h` for its types, was left without the header and its new stubs did not
  compile; such a file now gains the header unless it includes `include_asm.h` itself or `#define`s `INCLUDE_ASM`.)
- (b) **A nested fragment is named through its chain** (correctness-c0-3). A fragment's statements and definitions
  carry `chain`, the `#include` lines that reach them from the module's file, and every message about one
  (`E_C_FRAGMENT_STUB`, `E_C_STUB_UNPLACED` inside a fragment, `E_C_STALE_DEFINITION`, `E_C_DEFINITION_MOVED`,
  `W_C_UNSCANNABLE`, `E_C_UNSCANNABLE`, `W_C_ORDER`, `E_C_MODULE_INCLUDED`) names it as `src/b.c, which src/a.c
  includes (line 3), which src/main.c includes (line 68)` (`fragmentPhrase`).
- (c) **W_C_ORDER reads a fragment's order** (architecture-c0-3). A fragment's items carry `order`, the offsets of
  the `#include` lines that reach them and then their own offset, and the warning compares the held chunks by it, so
  stubs out of ROM order inside one fragment, or across a nested one, warn naming the fragment. This replaces D83 a's
  "two chunks one `#include` holds raise no `W_C_ORDER`". (Across a nested fragment the message named neither file
  until D85 c.)
- (d) **An unscannable fragment's verdict follows what the file needs** (architecture-c0-1). The fragment is
  `E_C_UNSCANNABLE` when the module's file needs an edit: one planned, one refused (a stub left unplaced), its own
  `E_C_UNSCANNABLE`, or a stub that must go from a fragment or a conditional; otherwise `W_C_UNSCANNABLE`, whose text
  now says the file "needs no INCLUDE_ASM line changed". This amends D83 a, which decided on "an edit was planned".
- (e) **Fragments are read directly under `src/` only; records** (architecture-c0-2, c0-4, gate-honesty-c0-1,
  correctness-c0-2). The shell reads only the `src/*.c` directly under `src/` (`readCTexts`), as before; the tests
  that put a nested fragment under a subdirectory now use top-level paths, a CLI test asserts the refusal of a
  subdirectory include, and `E_C_STUB_UNPLACED`'s advice, the scaffold's `AGENTS.md` and architecture §6.6 say
  "directly under `src/`". Reading `src/**/*.c` was not chosen: it would make every file of a subdirectory that no
  module includes a `W_C_FILE_UNUSED`. `src/foundation/index.md`, architecture §2 and roadmap.md no longer say the
  project-files spellings are never re-exported: the internal layers import them from `project-files.ts`, the public
  `api/` modules re-export some, and the aliases of architecture-r1-2 stay carried to phase 6. The memory limitation
  counts its five forms.
- (f) **The PoC's scaffold directory is per run** (architecture-c0-5). `export-poc` gives each PoC child a fresh
  temporary directory as its working directory and `TMPDIR` (removed when the child exits), so the PoC's
  `os.tmpdir()/romlift-bench/<name>` is no longer shared by two runs on one machine. The closing procedure still
  requires an idle machine for the timed gates (phase-4.md).

**Consequences.** New tests: the planner (`E_C_MODULE_INCLUDED` with and without an edit, from a fragment, no refusal
for a file without such an include; the header for a file whose every stub is replaced, not with an `#include`; a
nested fragment's `E_C_FRAGMENT_STUB` message and a definition's chain; `W_C_ORDER` inside a fragment, across a nested
one and outside it; the unscannable fragment's two probe cases), the CLI (the reviewer's split named after a fragment
on the composite fixture, refused and nothing written, then the `#include` removed and the new module's file with the
header and its stubs; a fragment in `src/inner/` refused with the "directly under `src/`" advice, then moved and kept),
`reconcileStubs` (the nested fragment at a top-level path), and `test/local/decompiled-c.test.ts` on klonoa with agbcc
(step 9: boot's last stubs moved into `src/tail.c`, kept and built; the split named `tail` refused with
`E_C_MODULE_INCLUDED`, nothing written; the `#include` removed, `generate` and `make` to the SHA-1). The closing list is
re-run in a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 8).

## D85. Fix round 9 of phase 4: the review of fix round 8

**Context.** The review of fix round 8's closing run at `1392483` (round c1) raised twelve findings: two majors
(correctness-c1-1 and architecture-c1-1, one defect raised under two lenses) and ten minors. The majors were reproduced
on klonoa and on the composite fixture: a `src/*.c` fragment made a module's source by D84 a's flow, whose file had any
`#include` or `#define` of its own (a `types.h` or `global.h` for its types, as decompiled C has), lost its stubs'
header. D84 a took any such directive for one that might define `INCLUDE_ASM`, so `generate` exited 0 with no
diagnostic and wrote the new module's stubs without `#include "include_asm.h"`; `make` failed with a syntax error at
each `INCLUDE_ASM` line. Each fix is the simplest rule that cannot break a user's build, with a test that reproduces
the reviewer's case and then runs `make`. No gate changes what it requires.

**Decision.**

- (a) **A file whose every stub is replaced gains the header unless it provides the macro itself**
  (correctness-c1-1, architecture-c1-1). `headerInsertion` adds `#include "include_asm.h"` to a file that gains a stub
  and keeps no `INCLUDE_ASM` statement of its own unless the file itself includes `include_asm.h` or `#define`s
  `INCLUDE_ASM`; another `#include` or `#define` no longer stops it. The generated header is guarded
  (`GUARD_INCLUDE_ASM_H`), so a second include through a `global.h` that includes `include_asm.h` is harmless; it is
  not harmless through a `global.h` that defines `INCLUDE_ASM` and includes `macros.inc` itself, under its own guard,
  where the second `macros.inc` breaks the assembler (corrected by D86 a, which decides from what defines the macro;
  this sentence first called every second include harmless, and the rule also reached a renamed module's source moved
  with `git mv`, correctness-c2-1, architecture-c2-1). This replaces D84 a's "or has such a directive". The scaffold's
  `AGENTS.md` says the new module's file gains the header unless it includes it itself.
- (b) **An include of a module's source is refused even under a conditional** (correctness-c1-2): recorded, not
  changed. `E_C_MODULE_INCLUDED` reads every file-scope quoted include, `#if 0` included; the refusal writes nothing and
  names the line, and removing a dead line is the fix. Downgrading a conditional one to a warning would let a taken
  `#ifdef` build a module's functions twice. A known limitation (phase-4.md), and the scaffold's `AGENTS.md` says
  "even under `#if 0`".
- (c) **W_C_ORDER names both files across nested fragments** (correctness-c1-3). Two chunks out of order in
  different files of the include chain give `<file> holds X before Y, which comes first in ROM order, through its
  includes: X is in <file or fragment chain>; Y is in <…>`, with the path of X's fragment; one fragment keeps D84 c's
  message.
- (d) **The planner's public contract** (architecture-c1-3). `IncludeAsmWanted.sources` is documented as read only
  while includes are followed, with `path` and `fragments` both given (an empty `fragments` checks the includes
  alone), and as covering an include under a conditional; `CIncludeLink` is exported from `api/reconcile.ts`. The
  product path (`c-stubs.ts`) always passes both.
- (e) **Records** (gate-honesty-c1-1, c1-2, correctness-c1-4, architecture-c1-2, c1-4, c1-5).
  `core/config/decomp-yaml.ts` no longer re-exports `DECOMP_YAML_FILE` and `ROMLIFT_CONFIG_FILE`: `shell/config/save.ts`,
  `shell/project/write-project.ts` and the decomp-yaml unit test import them from `project-files.ts`, and
  `api/config.ts` re-exports them from there, so D84 e's sentence (the internal layers import the spellings from
  `project-files.ts`) holds; `src/foundation/index.md` and architecture §2 name `api/config.ts` among the public
  re-exports, and roadmap.md's architecture-r1-2 no longer lists the decomp-yaml re-export. D84's Context counts nine
  findings. The memory limitation no longer states a closed range: the peaks vary from run to run by about 60 MiB on
  one machine, and it gives the largest measured (1,596.5 MiB, the readable `verify --assemble`, in the review's
  re-run of fix round 8's list). roadmap.md's architecture-b2-9 gives `include-asm.ts`'s size and adds the
  include-resolution helpers to the phase-6 split.

**Consequences.** New tests: the planner (the header for a replaced file with `#include "global.h"` or `#define UNUSED
1`, none with `#include "include_asm.h"` or `#define INCLUDE_ASM`; the nested `W_C_ORDER` message and the one across a
fragment and the module's file; an include of a module's source under `#if 0` refused; `sources` without `fragments`
not followed), the CLI (the fragment made a module with an `#include "global.h"`, then a `#define UNUSED 1`, prelude:
refused, then the header and its stubs, idempotent), and `test/local/decompiled-c.test.ts` step 9 on klonoa with agbcc,
run twice, the second time with `src/tail.c` starting with `#include "types.h"`, each through `make` to the SHA-1. The
closing list is re-run in a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 9).

## D86. Fix round 10 of phase 4: the review of fix round 9

**Amended by D87 b**: (a)'s exception for a `src/*.h` and an angle include no longer holds.

**Context.** The review of fix round 9's closing run at `5e73637` (round c2) raised six findings: one major
(correctness-c2-1) and five minors. The major was reproduced by the reviewer on klonoa: D85 a's `headerInsertion` adds
`#include "include_asm.h"` to every file whose stubs are all replaced and that does not include that header by name or
`#define` `INCLUDE_ASM` itself. A `c` module renamed with `git mv`, as the scaffold's `AGENTS.md` describes, whose file
gets `INCLUDE_ASM` from the user's own `include/global.h` (which defines the macro and includes `macros.inc` under its
own guard, as `include_asm.h` does), gained the header; `generate` exited 0 with no diagnostic, and `make` failed in
the assembler (`include/macros.inc:26: Error: Macro 'thumb_func_start_local' was already defined`). Fix round 8's code
built the same tree. architecture-c2-1 is the same rule seen as a scope defect: it fires on a module rename, not only
on the fragment made a module it was written for. No gate changes what it requires.

**Decision.**

- (a) **Whether a file needs the header is decided from what defines the macro** (correctness-c2-1, architecture-c2-1).
  A file that gains a stub and keeps no `INCLUDE_ASM` statement of its own gains `#include "include_asm.h"` only when
  neither the file itself nor any header it reaches defines the macro: the planner follows the file's quoted includes
  that resolve under `include/` (as the Makefile's `cpp -I include` finds them: from a header, its own directory
  first, then `include/`), transitively and each header once, so a cycle ends, and adds nothing when one of them
  `#define`s `INCLUDE_ASM` or includes `include_asm.h`. The shell reads every file under `include/`
  (`readHeaderTexts`, `ProjectInputs.headerTexts`, `IncludeAsmWanted.headers`; `reconcileStubs` takes them as a fourth
  argument). An include that resolves to no file read (above `include/`, a `src/*.h`, an angle include) defines
  nothing as far as the planner knows. So the reviewer's rename keeps its `global.h` alone, and fix round 9's fragment
  made a module whose `types.h` only declares types still gains the header (D85 a holds for it). The fragment-only
  narrowing (the review's second option) was not taken: a renamed module whose `global.h` only declares types, and
  whose stubs `include_asm.h` served through a line the rename does not remove, is no different from that fragment.
  D85 a's "harmless" sentence, architecture §6.6 and the scaffold's `AGENTS.md` (the fragment paragraph and the rename
  paragraph) say so.
- (b) **Records** (gate-honesty-c2-1, correctness-c2-2, architecture-c2-2, architecture-c2-3). Fix round 9's section
  of phase-4.md counts its minors as the table does: eight fixed, one recorded, one nothing new. roadmap.md "Carried
  from phase 4": the a0-10 bullet says `write-project.ts` takes `SCAFFOLD_ROM_FILE` from `core/scaffold/vars.ts` and
  the other two names from `project-files.ts` since fix round 9, and the b2-7/b2-12 bullet lists `api/config.ts`'s
  re-export of `DECOMP_YAML_FILE` and `ROMLIFT_CONFIG_FILE`.

**Consequences.** New tests: the planner (the reviewer's rename with a `global.h` that defines the macro, directly,
through a nested header from its own directory and from `include/`, and through `include_asm.h` by name: no header; a
`global.h` of types alone, a cycle of headers none of which defines it, an include that resolves above `include/`, and
no headers given: the header; fix round 9's fragment with `types.h`: the header), the CLI (a `c` module renamed with its
source moved, whose `global.h` reaches a nested header that defines the macro: no header, idempotent; the same header
of types alone: the header), and `test/local/decompiled-c.test.ts` step 10 on klonoa with agbcc (the reviewer's flow:
`include/global.h` defining the macro and including `macros.inc`, `src/boot.c` including it, `make` to the SHA-1;
module boot renamed boot2 and `git mv src/boot.c src/boot2.c`; `generate` exit 0 with no diagnostic and no header added;
`make` to the SHA-1), with steps 5 and 9 (fix rounds 6, 8 and 9's cases) still building. The closing list is re-run in
a fresh worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 10).

## D87. Fix round 11 of phase 4: the review of fix round 10

**Context.** The review of fix round 10's closing run at `625d710` (round d0) raised six findings: two majors
(correctness-d0-1, architecture-d0-1) and four minors. The two majors are one defect raised under two lenses: D86 a's
`macroProvided` followed only the module file's own quoted includes, never those of the `src/*.c` fragments the file
`#include`s, though the planner reads those fragments (D83 a). A `c` module renamed with `git mv`, whose
`src/<module>.c` starts with `#include "part.c"` and whose `part.c` includes a `global.h` that defines `INCLUDE_ASM`
and includes `macros.inc`, gained `#include "include_asm.h"`; `generate` exited 0 with no diagnostic and `make` failed
in the assembler (`include/macros.inc:1: Error: Macro 'arm_func_start' was already defined`), where fix round 8's
code built the same tree. Three minors (gate-honesty-d0-1, correctness-d0-2, architecture-d0-2) are one record defect
under three lenses: an angle include of a header under `include/` (`#include <global.h>`, which the scaffold's `cpp
-nostdinc -I include` resolves there) was not followed, with the same failure, and phase-4.md said the scaffold's
`AGENTS.md` stated that limitation when it did not. The fourth minor (architecture-d0-3) is the shell reader
`readHeaderTexts`: a second directory walker that followed symbolic links, untested. No gate changes what it requires.

**Decision.**

- (a) **The fragments' includes are followed** (correctness-d0-1, architecture-d0-1). `macroProvided` starts from the
  module's file and every fragment `withFragments` read for it (`included`, transitively, each once): a fragment that
  `#define`s `INCLUDE_ASM` or includes `include_asm.h` provides the macro, and its includes are followed into the
  headers like the file's own. `planScanned` passes `included` to `headerInsertion`.
- (b) **Includes resolve as the scaffold's cpp resolves them** (correctness-d0-2, architecture-d0-2, gate-honesty-d0-1),
  the findings' code option rather than a recorded limitation: `#include "…"` from the including file's own directory
  first, then from `include/`; `#include <…>` from `include/` alone (`includeSpelling`, `headerPath`). The shell reads
  every `.h` under `src/` beside every file under `include/`, so a quoted `src/local.h` that defines the macro, or a
  `src/global.h` that shadows `include/global.h`, is read as cpp reads it. What stays unevaluated is an `#if` around an
  `#include`, an `#include` spelled with a macro and an include directory the user adds to `CPPFLAGS`; the scaffold's
  `AGENTS.md` says so, with the consequence (`make` stops in the assembler on a second `macros.inc`) and the remedy
  (delete the added line; romlift adds it only to a file with no `INCLUDE_ASM` line left of its own). phase-4.md's
  limitation sentence is replaced by that one; D86 a's "a `src/*.h`, an angle include" exception no longer holds.
- (c) **One directory walker** (architecture-d0-3). `readHeaderTexts` lists `include/` and `src/` with disk-state's
  `filesUnder`, now exported, which uses `lstat` and never follows a symbolic link into a directory: a link to a file is
  read as that file, a link to a directory or a dangling link is left out, so a link cycle ends. HEADER_DEPTH is gone.
  Unit tests: no `include/` or `src/` gives an empty map; nested files keyed by project path, only `.h` under `src/`;
  two links to `.` end, a link to a file is read; an unlistable directory or unreadable header is `E_IO_READ`;
  `readProject` passes `headerTexts`, and none with `withoutC`; `reconcileStubs`' fourth argument and the fragments
  (`c-stubs.test.ts`). `src/shell/index.md` names the headers among what read-inputs reads.
  **Replaced by D88 a and b** (fix round 12): the `lstat` walk read nothing behind a symbolic link to a directory, a
  regression against fix round 10 that broke the build of a module renamed with `git mv`; `readHeaderTexts` follows
  such a link, a cycle ending by real path (not exactly as cpp does: the layouts of D89 a and D90 a), and the shell
  keeps two link policies, each named.

**Consequences.** New tests: the planner (the reviewers' fragment flow, two fragments deep, an angle include in the
fragment, a fragment defining the macro or including `include_asm.h`: no header; a fragment whose `global.h` declares
types: the header; `#include <global.h>` directly and nested, `<include_asm.h>`: no header; an angle include never finds
`src/global.h`; a quoted include finds `src/local.h`, and `src/global.h` before `include/global.h`), the CLI (a `c`
module renamed with its source moved, for each of the three layouts: no header, no diagnostic, idempotent), and
`test/local/decompiled-c.test.ts` step 11 on klonoa with agbcc (the three layouts in turn, each built to the SHA-1, then
the module renamed with `git mv`: `generate` exit 0, no diagnostic, no header, `make` to the SHA-1; at `625d710`'s code
the step fails at "fragment: the stubs renamed, no header added"). The closing list is re-run in a fresh worktree with
`landed` 4 (phase-4.md, "The closing gate", fix round 11).

## D88. Fix round 12 of phase 4: the review of fix round 11

**Context.** The review of fix round 11's closing run at `9085564` (round d1) raised six findings: three majors
(gate-honesty-d1-1, correctness-d1-1, architecture-d1-1) and three minors. The three majors are one defect raised under
three lenses: D87 c made `readHeaderTexts` list `include/` and `src/` with disk-state's `lstat` walk, which never
follows a symbolic link into a directory. The headers behind a linked `include/` (listed as the bare entry `include`,
then dropped by the `include/` prefix filter), a linked subdirectory such as `include/gba -> ../shared/gba`, or a
linked directory under `src/` were no longer read, though the scaffold's `cpp -nostdinc -I include` follows those
links. A `c` module renamed with `git mv` whose defining `global.h` sat behind such a link gained
`#include "include_asm.h"`; `generate` exited 0 with no diagnostic and `make` stopped in the assembler
(`include/macros.inc:1: Error: Macro 'arm_func_start' was already defined`), where fix round 10's code (`625d710`)
built the same tree to the SHA-1. Only D87 c named the mechanism, and the read-inputs test asserted it as intended. The
minors: phase-4.md's summary header still ended at D86 and fix round 10's run (gate-honesty-d1-2); the records said
the shell has one walker with one link policy, while `readChunkFiles` and `readCTexts` follow links through `stat`
(architecture-d1-2); and the rule "a `.h` is a header" was written in the shell and in core with no shared definition
(architecture-d1-3). No gate changes what it requires.

**Decision.**

- (a) **`readHeaderTexts` follows a symbolic link to a directory** (gate-honesty-d1-1, correctness-d1-1,
  architecture-d1-1), the findings' code option, not the recorded limitation, since the limitation would keep a
  regression against fix round 10. disk-state's `filesUnder` takes `{ followLinks: true }`: it walks with `stat`, so a
  link to a directory, `include/` or `src/` itself among them, is walked under its own project path (`include/gba/
  macro.h`, as `#include "gba/macro.h"` names it), and a link to a file is read as that file. A cycle ends by real path
  (`realpath`), not by a depth bound: a directory whose real path is the project directory's or that of a directory
  the walk is already inside is not entered, as `find -L` ends one, so two links to `.`, a link to `..` and
  `include -> .` all end, while a second, non-cyclic path to a directory (`include/alias -> real`) is listed under both
  spellings, as cpp finds both. A dangling link or a link loop (ENOENT, ENOTDIR, ELOOP) is left out.
  **Amended by D89 a** (fix round 13): this is not exactly as cpp follows links, and the records no longer say "like
  cpp". A `..` in an include, in a header reached through a linked directory, is resolved against the link's path, not
  its target (the planner's `resolveInclude` normalizes it lexically), and a link whose target is the project
  directory, or a directory the walk is already inside (one of the link's own parent directories), is not entered
  (`include -> .` reads nothing, while cpp reads the files there); D90 a corrected this sentence, which fix round 13
  wrote as "a link back to the project or to a directory already walked", and added the third layout, a link to a
  directory above the project, which is entered and read in full. When the
  header that defines `INCLUDE_ASM` lies behind either layout, a `c` module renamed with `git mv` gains
  `#include "include_asm.h"`, `generate` exits 0 and `make` stops in the assembler; the remedy is deleting the added
  line, as for the unevaluated forms of D87 b. A cpp-exact resolution is carried to phase 6.
- (b) **Two link policies, each named** (architecture-d1-2), the finding's second option. `filesUnder` is the
  recursive walker of the disk snapshot and of `readHeaderTexts`; the snapshot keeps `lstat` (a link is one entry,
  hashed through to its target), since it lists what romlift wrote, and `readHeaderTexts` follows links, since it
  reads what cpp reads. `readCTexts` (`src/*.c`, one level) and `readChunkFiles` (`asm/nonmatchings/<module>/`, two
  levels) keep their `stat`-based fixed-depth listing, which follows a link as make and cpp do; so every reader of the
  build's inputs follows links, and only the snapshot does not. The comment in `disk-state.ts`, D87 c and phase-4.md
  say so; nothing is carried.
- (c) **One header predicate** (architecture-d1-3). `isHeaderPath` in `foundation/util/project-files.ts`, beside
  `isCSource`, is the rule both sites use: the shell's `src/*.h` listing and the reconciler's choice not to report an
  unread quoted `.h` include as an unread `src/*.c` fragment (`core/reconcile/include-asm.ts`).
- (d) **Records** (gate-honesty-d1-2). phase-4.md's scope line runs to D88, and its Verdict paragraph has fix round 11's
  run at `b42513e`. Corrected by D89 b: fix round 12's own closing run was interrupted during `npm test` and never
  finished, so no run of fix round 12 is recorded; fix round 13's closing run, at its records commit, is the run that
  covers fix round 12's code.

**Consequences.** New tests: read-inputs (a linked `include/gba` outside the project, a second path `include/alias ->
real`, a linked `src/sub`, a link to a file: read; two links to `.`, a link to `..`, a dangling link and a link loop:
ended or left out; `include/` and `src/` themselves links outside the project: read; `include -> .`: nothing; fix
round 11's test of the opposite policy is replaced), `isHeaderPath` (`paths.test.ts`), the CLI (a `c` module renamed
with its source moved, whose defining header is behind a linked `include/` or a linked `include/gba`: no header, no
diagnostic, idempotent; at `9085564`'s code it fails), and `test/local/decompiled-c.test.ts` step 12 on klonoa with
agbcc (a linked `include/gba` holding a defining `macro.h` reached through `include/glue.h`, then a linked `include/`;
each built to the SHA-1, then the module renamed with `git mv`: `generate` exit 0, no diagnostic, no header, `make` to
the SHA-1; at `9085564`'s code the step fails at "linked include/gba: the stubs renamed, no header added"). The scaffold's
`AGENTS.md` says romlift follows a symbolic link; architecture §6.6 and phase-4.md's known limitation say it too, with
the two layouts D89 a records. Fix round 12's closing run was interrupted during `npm test` and is not recorded (D89
b); the closing list was run next by fix round 13 (phase-4.md, "The closing gate", fix round 13).

## D89. Fix round 13 of phase 4: the review of fix round 12

**Context.** The review of fix round 12's records at `cc874b0` (round d2) raised six findings, all about records and
none about the product: one major (gate-honesty-d2-1) and five minors. The major and two minors (correctness-d2-2,
architecture-d2-2) are one defect under three lenses: fix round 12's closing run was interrupted during `npm test` and
never finished (its summary ends at `npm test` with no exit line, its log says "Interrupted while running"), yet D88 d
and phase-4.md's fix-round-12 section said the Verdict paragraph had that run and cited "The closing gate" for it,
which had no fix-round-12 section. The other three minors (gate-honesty-d2-2, correctness-d2-1, architecture-d2-1)
are one record defect under three lenses: D88 a and the scaffold's `AGENTS.md` said romlift follows a symbolic link
"like cpp", which two layouts contradict, each ending with `generate` exit 0 and a `make` that stops in the assembler.
The reviewers' own runs of the whole closing list at `cc874b0`, in fresh clones with `landed` 4, exited 0 at every
command. No gate changes what it requires.

**Decision.**

- (a) **The two link layouts are recorded, not changed** (gate-honesty-d2-2, correctness-d2-1, architecture-d2-1),
  the findings' record option. D88 a (amended), the scaffold's `AGENTS.md` (`test/golden/scaffold/scaffold.txt`
  regenerated), architecture §6.6 and phase-4.md's known limitations drop the "like cpp" claim and state that a `..`
  in an include behind a linked directory is resolved against the link's path, not its target, and that a link back
  to the project or to a directory already walked is not entered (corrected by D90 a: a link whose target is the
  project directory or a directory the walk is already inside, one of the link's own parent directories; a second
  path to a directory walked before is entered); the remedy is deleting the added
  `#include "include_asm.h"` line. A cpp-exact resolution (resolving a quoted include from a followed header's real
  directory, and reading through a link to the project or an ancestor) is carried to phase 6 (roadmap.md "Carried
  from phase 4"). No code under `src/` changes; its comments that say links are followed "as cpp does" go with the
  carried item (reworded by D90 b instead, with `src/shell/index.md` and two tests, which this sentence missed).
- (b) **Only runs that exist are cited** (gate-honesty-d2-1, correctness-d2-2, architecture-d2-2). D88 d, D88's
  consequences and phase-4.md's fix-round-12 section say that fix round 12's closing run was interrupted and is not
  recorded. Fix round 13 runs the whole closing list at its records commit in a fresh worktree with `landed` 4, detached
  in its own process group and waited on until every command had an exit line (corrected by D90 c, which fix round 13
  wrote as "in the foreground to its last command"), commits the `bench/results.json` artifact and adds "Fix round 13's
  closing run" and the Verdict sentence.

**Consequences.** Records only: `templates/AGENTS.md` and its golden, `docs/` and `bench/results.json`. The closing
list's result is in phase-4.md, "The closing gate", fix round 13.

## D90. Fix round 14 of phase 4: the review of fix round 13

**Context.** The review of fix round 13's closing run at `b189922` (round e0) raised seven findings: one major
(correctness-e0-1) and six minors. They are three record defects. First (correctness-e0-1, gate-honesty-e0-1,
architecture-e0-2): fix round 13 wrote, in seven places, that "a link back to the project or to a directory already
walked is not entered", while `filesUnder` (`disk-state.ts`) refuses a directory only when its real path is the project
directory's or one on the walk's current path (`inside`, built per branch), so a second, non-cyclic link to a directory
walked before is entered, as D88 a's own sentence and the read-inputs test say; and a link from `include/` or `src/` to
a directory above the project is entered and every file there read as text, a layout no record named. Second
(gate-honesty-e0-2, correctness-e0-2, architecture-e0-1): "as cpp does" survived in `src/shell/index.md`, in D87 c's
replacement note and in two tests, which D89 a's carry did not name. Third (correctness-e0-3, architecture-e0-3): fix
round 13's closing run was started detached in its own process group (`nohup`), not "in the foreground", as its records
said. The reviewers' runs found the run itself complete, every command exit 0. No gate changes what it requires.

**Decision.**

- (a) **The link rule says what the code does** (correctness-e0-1, gate-honesty-e0-1, architecture-e0-2), the findings'
  record option; no behaviour changes. The scaffold's `AGENTS.md` (golden regenerated), architecture §6.6, phase-4.md's
  known limitation, D88 a's amendment, D89 a, the fix-round-13 row and roadmap.md's carried item say: a link whose
  target is the project directory, or a directory the walk is already inside (one of the link's own parent
  directories), is not entered. They add the third layout: a link to a directory above the project is entered, all of
  it but the project directory below it, and every file there is read as text. The tree is not wrong, since a header
  no `#include` names never decides `INCLUDE_ASM`; the cost is the time and memory of reading it, and `E_IO_READ` on an
  unreadable file. Seeding `inside` with the project's ancestors was not chosen: it would stop reading the headers an
  `#include "up/other/x.h"` names through such a link, which cpp reads. A unit test asserts the recorded behaviour
  (`include/up -> ../..` lists the files above the project and none of the project's). The carried item now asks phase 6
  to read, through such links, only the files an `#include` names.
- (b) **"As cpp does" is gone from the records and the code's comments** (gate-honesty-e0-2, correctness-e0-2,
  architecture-e0-1), the findings' reword option rather than a longer carry: `src/shell/index.md`, the comments in
  `disk-state.ts` and `read-inputs.ts`, D87 c's replacement note, the read-inputs test's name and comment and
  `test/local/decompiled-c.test.ts`'s step list say links are followed, not exactly as cpp does (D89 a, D90 a). The
  roadmap's carried item no longer lists comments to fix. Comments only: no code path changes.
- (c) **The run is described as it ran** (correctness-e0-3, architecture-e0-3). phase-4.md's fix-round-13 closing run,
  its gate-honesty-d2-1 row and D89 b say it ran detached in its own process group and was waited on until every
  command had an exit line. Fix round 14's closing run is recorded with how it was launched.

**Consequences.** One new unit test (read-inputs, the link above the project); comments in two `src/shell/project`
files, `src/shell/index.md`, `templates/AGENTS.md` and its golden, `docs/`. The closing list is re-run in a fresh
worktree with `landed` 4 (phase-4.md, "The closing gate", fix round 14).

## D91. The owner's decision of 20 October 2026: the gba-kit trace is dropped

**Context.** The plan's gba-kit evaluation (plan.md, "gba-kit evaluation") proposed an optional `romlift trace` command
with `@gba-kit/gba-node` as an optional peer dependency, a trace file read as one more evidence source, the tracing code
moved into gba-kit as a supported API, and roadmap 6.C built it with `g6.ram-code-mapped` and `g6.evidence-conflict`
reading a trace. The evaluation itself measured how little a trace reaches: 5.6% of Klonoa's code region in 600 boot
frames, 8.4% after 440 in-level frames, against 98.8% classified statically in about four seconds. D76 g recorded that
the owner dropped the integration and left the plan's rewrite to phase 6. Bruno Macabeus's words, given on 20 October
2026: **"I think we can skip this part of the plan, since very few functions are called and found by gba-kit"**.

**Decision.**

- (a) **Dropped**: the `romlift trace` command, the optional peer dependency `@gba-kit/gba-node`,
  `src/shell/trace/gba-kit.ts`, `src/foundation/formats/trace-json.ts` (the trace's format) and
  `src/shell/evidence/read-trace.ts` (its reader), the trace fact kinds (`executed`, `returned-call`,
  `indirect-target`, `copied-to-ram`, `data-extent`), and any change in the gba-kit repository (the pull request that
  would have made its tracing code a supported API). None of these files existed in the tree at `89deb54`; only their
  architecture and roadmap entries go.
- (b) **Kept, because none depends on a trace**: code run from RAM through hand-written `[[overrides]]` entries with
  `runs_at` (the non-identity `AddressMap`, the walk's run-space targets, the ldscript's `runs_at` emission with
  `AT(<load>)` and `__load_<module>`, the RAM-copy fixture's expectations; architecture §6.7, D46).
- (c) **`g6.ram-code-mapped` is restated without a trace.** ci: every committed fixture whose `expect.json` has
  `ramCopy` (the override appended by hand after `init`) is mapped and links to its SHA-1, as before. real: on Klonoa the
  range `0x0804F318 -> 0x03000388` is given as an `[[overrides]]` entry with `runs_at` in the bench config
  `bench/overrides/klonoa.json` (`{"schema": 1, "overrides": [{start, size, kind: "code", mode?, runsAt}], "source"}`,
  written by p6-ram-code); the gate appends it after `init`, runs `analyze --update --write`, requires one module
  spanning exactly the range with `runAt` `0x03000388`, its ldscript `AT(...)` and `__load_<module>`, then `./setup.sh`
  and `make` to the dataset's SHA-1. Its `needs` no longer name `parseTrace` or `runTrace`.
- (d) **`g6.evidence-conflict` is restated over the evidence that remains.** With the trace gone and phase 5's legacy,
  ELF and map importers dropped (D92), library signatures are the only external source of proposals, and they can
  contradict the analysis and the config, so the gate stays: a signature proposal that contradicts the analysis (a
  function in the other mode at a found entry) or the config (a listed function in the other mode; a function under a
  `data` override) gives `W_EVIDENCE_CONFLICT` from `checkProposals` and changes nothing, the kept proposals being
  exactly those kept without the contradiction (architecture §7.4, §13; D93 freezes `CheckProposals`).
- (e) **What no producer is left for goes.** With no evidence importer: `core/evidence` (`EvidenceFact`,
  `EvidenceSource`, `mergeEvidence`), `core/legacy`, `shell/evidence`, the `ProposalSource` variants `{kind: 'legacy'}`
  and `{kind: 'evidence', id}` with their `from` spellings `legacy` and `evidence:<id>` (the lead's, D93), and the rule
  `seed.evidence-hint` with its `evidence` origin (p6-analysis-layout's). `W_EVIDENCE_CONFLICT` survives with the
  proposal screen; `W_LEGACY_ENTRY_INSIDE` and `W_LEGACY_ENTRY_REJECTED` go with legacy import (D92). The plan's
  gba-kit evaluation stays in plan.md as the measured reason, with its integration marked dropped by the owner.

**Consequences.** romlift has three runtime dependencies and no optional peer dependency (`g1.runtime-deps`); code run
from RAM needs a hand-written override, which the analysis then honours (the plan's "Phase 6 is where … code run from
RAM stop[s] needing overrides" no longer holds: release 1 keeps the override); the RAM gate proves the mapping, not its
discovery. The word "evidence" keeps its meaning (an external fact, AGENTS.md), and signature proposals are the only
such facts in release 1.

**Rejected.** Keeping a trace importer without the command (a format with no producer). Deleting `g6.evidence-conflict`
(a source that can conflict remains, so the gate has a subject). Proposing `runs_at` from `seed.ram-copy`'s IWRAM
copies (a new rule after the gate's restatement; not asked).

## D92. The owner's decision of 20 October 2026: phase 5 is skipped; rename and objdiff move into phase 6

**Context.** Phase 5 (Migration) planned legacy import, the reconciler and `rename`, the `expected/` and `objdiff.json`
writers, the C data ranges and the Klonoa switch-over (roadmap "Phase 5", D51, D52). D76 g recorded the owner's scope
decision and left its plan to phase 6. Bruno Macabeus's words, given on 20 October 2026: **"We don't need it. Skip phase
5"**, and then, asked what to keep, he chose **"Keep rename and objdiff"**.

**Decision.**

- (a) **Phase 5 never runs and never lands**: there is no `docs/phase-5.md`, no `phase-5` tag, and
  `test/gates/phase.json` goes from `{ "landed": 4 }` to `{ "landed": 6 }` when phase 6 lands. `bench gates --require 6`
  and every path that reads `landed` (provenance, the gate record) work with no phase-5 gate: architecture §1's phase-5
  row lists no gate id and says the phase was skipped, which `test/gates-index.test.ts` accepts for a skipped phase
  only.
- (b) **Dropped**: 5.B legacy import (the luvdis-cfg, ldscript-symbols and thumb-aliases parsers, renames-toml,
  `import-legacy`, read-elf, read-map and read-legacy, `analyze --evidence`, the evidence merge), 5.D the Klonoa
  migration tooling (`bench/migration/`, `bench/src/migration.ts`), 5.I the switch-over pull request. Nothing in the
  Klonoa repository is touched, created or pushed. The gates `g5.evidence-merge`, `g5.import-legacy`,
  `g5.klonoa-rehearsal` and `g5.klonoa-switch` are deleted, with the gate input `klonoa` that only they read. D51 and D52
  are superseded; architecture §12's owner decision 2 (adopting a legacy repository's boundaries) is moot.
- (c) **Moved into phase 6**, as components of its own waves (D93): 5.A the reconciler's move and remove cases and
  `romlift rename` (`g5.reconciler`, `g5.rename` become `g6.reconciler`, `g6.rename`, both ci); 5.C the `expected/` and
  `objdiff.json` writers and the C data ranges, which replace phase 4's C-data assertion for a module that declares a
  range (`g5.expected-bytes`, `g5.c-data-ranges` become `g6.expected-bytes`, ci and real, and `g6.c-data-ranges`, ci,
  whose C object is `build/src/<module>.o`, D74 f); and the part of 5.0 they need, the `[[modules]]` key `data_start`
  (`ModuleConfig.dataStart`).
- (d) **The objdiff gate moves with them.** The gate the owner moved from phase 3 to phase 5 (phase-3.md Q1, "Move gate
  to phase 5", D68 a) is `g6.objdiff` (real) and applies as D34 writes it: on every tuning ROM whose readable build
  links, every agreeing function scores 0 under objdiff-cli but `unnamed-target`. Its baseline is phase-3.md Q1's table,
  the differences the committed classifier counted that D34 gates: fe7j 200, klonoa 320, pokeemerald 13,788, sa2 1,374,
  sa3 564, tmc 895 (`unnamed-target`, reported only: 55, 0, 2,758, 143, 44, 357). The carried minors architecture-r2-2
  (one REL/RELA addend decoder shared with `foundation/formats/elf.ts`, the `R_ARM_*`/`SHT_*` constants in one place) and
  architecture-r2-3 (fixture tests for `objdiffDifferences`' `sectionBase` and `baseField` plumbing) come with it. If the
  gate still fails after phase 6's fix rounds, the phase does not land: the measured counts and the options go to the
  owner (phase-6.md, "Owner questions"); no amendment of D34 is assumed.

**Consequences.** The gate index loses four phase-5 ids and renames five; `g4.cli-contract`'s `rename` recipes apply in
phase 6; `explain`'s signature part, `analyze --update` and `init` read only `sig:<library>@<version>` from `from`
(D91 e); the Klonoa decomp keeps its own tooling. Release 1 has no import path for an existing decomp's function list.

**Rejected.** Renumbering phase 6 as phase 5 (every `g6.*` id, the roadmap and the records cite phase 6). Keeping the
phase-5 gate files as pending (a gate no phase can land is not a gate). Keeping `{kind: 'legacy'}` for a future importer
(nothing ships before its phase).

## D93. Phase-6 component boundaries as executed, and the contracts frozen for them

**Amended by D98 b and c**: tmc has a floor in `g6.signatures-judged`, and the name rule of (h) is the owner's.

**Context.** Roadmap 6.0–6.I splits phase 6 into a lead, four parallel components (6.A signature builder and specs, 6.B
matcher and placement rules, 6.C trace and code run from RAM, 6.D proposals plumbing and full explain) and an
integrator. D91 drops the trace half of 6.C, D92 moves phase 5's reconciler, rename, writers, data ranges and objdiff
gate in, and the section "Carried from phase 4" holds the minors phase 4 carried (D76 h to D90). As in phases 1 to 4
(D54, D56, D62, D74), the owner asked for no checkpoints: every owner decision of architecture §12 is taken with its
documented safe default (signature files stay local and gitignored, D40; §12 item 3, a border across a short branch,
stays as built, D15), and any gate change, waiver or limitation the owner has not authorised in his own words is an
owner question in phase-6.md, never assumed.

**Decision.** Phase 6 runs as twelve components in three waves on the branch `phase-6` (cut from `main` at `89deb54`,
`landed` 4), each on its own flat branch and worktree under `romlift-wt/` (the flat `phase-6-<component>` spelling,
because Git cannot hold `phase-6` and `phase-6/<component>` at once; D55 j); roadmap.md "Phase 6", "As executed
(D93)", lists them with what they take, and phase-6.md records their merges.

- (a) **Wave 1**: `p6-lead` (this record, the gates, the contracts below, the documents of D91 and D92; then the
  integration after each wave), `p6-analysis-layout` (the rule `seed.evidence-hint` and its origin deleted, D91 e; the
  analysis's alignment bit tests through `insnAligned`, architecture-b2-8; one owner of the legal-start rule in
  core/layout and the gate oracle over it, architecture-r1-3, a0-4, a1-5; the override semantics of correctness-b0-5;
  `test/gates/g4.toml-mutations.test.ts`), `p6-hygiene` (the carried minors that change no behaviour: architecture-r1-2's
  aliases, r1-4, r1-6 with a2-8, r1-8's remainder, a2-6) and `p6-reconcile-carried` (the C scanner and include resolution
  split out of the planner, architecture-b2-9; the closed union of the disk snapshot, b2-11; r1-7's remaining test moves;
  the shell's walks listing regular files only, gate-honesty-e1-2). **Wave 2**: `p6-signatures-build` (6.A: specs for m4a,
  libagbsyscall, libgcc and the serial libraries, `extractSignatures`, `buildSignatures`, `locateSignatures`, `romlift
  signatures build`, the library fixtures, `bench/tools/convert-poc-signatures.ts`), `p6-c-data-expected` (5.C: the
  `expected` and `objdiff` writers, the C data ranges replacing the ASSERT for a module with `data_start` and its
  semantic checks, the c-data fixture's ranges, the objdiff gate's classifier minors architecture-r2-2 and r2-3),
  `p6-ram-code` (6.C without the trace: the non-identity `AddressMap`, run-space walk targets, the ldscript `runs_at`
  emission, the RAM-copy fixture's `ramCopy`, `bench/overrides/klonoa.json`), `p6-rename` (5.A: `rename-tokens.ts`, the
  move and remove cases, `planRename`, `rename`, the CLI, the matchings split, correctness-r0-5's remainder) and
  `p6-include-links` (the cpp-exact include resolution behind a symbolic link through
  `ProjectInputs.headerRealPaths`, D89 a, D90 a, gate-honesty-e1-1). **Wave 3**: `p6-signatures-match` (6.B: the five
  placement rules, `matchSignatures`, `resolvePlacements`, `proposeFromSignatures`, `romlift signatures <rom>`,
  `bench signatures` with its judged, held-out and leave-one-out runs), `p6-proposals` (6.D: `checkProposals`, the
  signature proposals of `init` and `analyze --update`, `init --no-signatures`, the `LibraryRegion` wiring into module
  inference, explain's signature part and its `sig/` goldens) and a twelfth component whose name and files the
  integrator records at its merge (phase-6.md). The waves of the wave-2 and wave-3 components are as planned when
  wave 1 started; a component that moves is recorded at its merge.
- (b) **The frozen signature contract** (`core/signatures/schema.ts`, `spec.ts`; plain readonly data, D19):
  ``MemberId = `${string}@${string}.o` ``; `SignatureRuleId = 'sig.unique-fit' | 'sig.link-order-run' |
  'sig.neighbour-spacing' | 'sig.pinned-both-sides' | 'sig.short-member-window'` (`SIGNATURE_RULE_IDS` in strength
  order); `SignatureReference {dataset, commit, romSha1}`; `LinkOrderMember {id, addr}` (the member's address in that
  reference, which fixes the spacing); `SignatureFunction {id, name, mode, size, bytes, mask}` and `SignatureTable {id,
  name, size, bytes, mask, names?}` (lower-case hex, two digits per byte; `names` one entry per whole aligned word, a
  `MemberId` or null); `LibraryVersion {id, idNote, references, linkOrder: {reference, members}[], functions, tables}`;
  `SignatureFile {schema: 3, library, builtWith, versions}`; `SignaturePlacement {library, version, member, name, kind:
  'function' | 'table', addr, size, mode?, rule, constants?: {offset, reference, rom}[]}`; `SignatureSpec {library,
  versions: {id, idNote, references: {dataset, objects, tables?}[]}[], reviewedNames: Record<MemberId, {name,
  reason}>}`. `parseSignatureFile(json)` and `parseSignatureSpec(json)` return `{ok: true, value} | {ok: false, error}`,
  validate by hand (core/signatures may not import zod), refuse unknown keys and never throw. Architecture §7.1 wrote a
  reference as `{project, commit, romSha1}` and a link-order member as a bare `MemberId`; the dataset name (the spec's
  word) and the member's address (which the spacing rules read) replace them.
- (c) **The empty registries and codes.** `core/signatures/rules/index.ts` exports `SIGNATURE_RULES: Readonly<Record<string,
  RuleMeta>> = {}` (to p6-signatures-match); `core/signatures/codes.ts` exports `SignatureCodes = defineCodes({})`, in
  the `core/diagnostic-codes.ts` union (to p6-signatures-build, then p6-signatures-match).
- (d) **Proposals** (`core/proposals/types.ts`): `ProposalSource` is `signature | analysis | layout`; `sourceKey`
  spells `sig:<library>@<version>` or undefined (D91 e). The config, patch and workflow tests that used the dropped
  sources use a signature source instead.
- (e) **Config**: the `[[modules]]` key `data_start` (`ModuleConfig.dataStart?: Addr`), TOML spelling `data_start` in
  the parser's key table and its message spelling, serialised right after `kind`; syntax only (its semantic checks are
  p6-c-data-expected's); the canonical goldens carry a case.
- (f) **Workflow types** (`core/workflow/types.ts`): `InitOptions.signatures?: boolean` (false = `--no-signatures`);
  `InitInputs.signatureFiles?` and `AnalyzeUpdateInputs.signatureFiles?: readonly SignatureFile[]`;
  `ProjectInputs.headerRealPaths?: ReadonlyMap<string, string>` (a header's project spelling to its real path, for
  p6-include-links); `CheckProposalsContext {analysis: AnalysisResult; config?: RomliftConfig}`, `ProposalCheck {kept:
  readonly Proposal[]; conflicts: readonly Diagnostic[]}`, `type CheckProposals = (proposals, cx) => ProposalCheck`.
  `core/workflow/explain.ts`: `ExplainSignature {library, version, name, rule?: SignatureRuleId}` and `signature?` on
  `ExplainReport` (the type only; p6-proposals fills it).
- (g) **Barrels and command lists.** `src/api/signatures-types.ts` (`romlift`: the frozen types, the two validators,
  `isMemberId`, `SIGNATURE_RULE_IDS`, `SignatureCodes`, the CheckProposals and ExplainSignature types),
  `src/api/internal-signatures.ts` (`romlift/internal`: `SIGNATURE_RULES`); empty: `src/api/signatures-build.ts`
  (`romlift`) and `signatures-files.ts` (`romlift/node`) to p6-signatures-build, `signatures-match.ts` (`romlift`) to
  p6-signatures-match, `rename.ts` (`romlift`) and `rename-files.ts` (`romlift/node`) to p6-rename, `proposals.ts`
  (`romlift`) to p6-proposals; `cli/commands/lists/signatures.ts` (one command, `signatures build <spec>` and
  `signatures <rom>`) to p6-signatures-build, `lists/rename.ts` to p6-rename. The edge table of `test/helpers/architecture.ts`
  drops the `core/evidence`, `core/legacy` and `shell/trace` rows (architecture §2).
- (h) **The gates.** The g6 files' expected interfaces and `needs` name these contracts; `g6.ram-code-mapped` and
  `g6.evidence-conflict` as D91 c, d; `g6.signatures-judged` compares names through the placement member's symbol (the
  `MemberId` before '@'), reports reviewed display names without gating them, takes its floors from
  `bench/baseline/poc-2026-10-16.json` for the five PoC ROMs and judges tmc by the ELF checks with no floor;
  `g6.signatures-rebuild` builds with `romlift signatures build <spec> --out <dir> --json` and compares every field but
  `builtWith`; `g6.explain-coverage` also requires `SIGNATURE_RULES` to hold exactly `SIGNATURE_RULE_IDS` (stricter:
  it loosens nothing); `g4.cli-contract` gains the `signatures` and `rename` recipes and `init --no-signatures`, each run
  once its command or option is registered.
- (i) **The exit loop's build command.** Roadmap 6's exit list built the signature files with `npx romlift signatures
  build`; romlift is not published (D76 d), and npx would query the registry, so the closing list runs `node
  --conditions=source src/cli/main.ts signatures build "$s"` instead.
- (j) **Integration** (the lead after each wave): merge the wave's components in listed order, typecheck, `npm test`,
  `npm run bench -- gates --require 4 --tier ci`; after wave 2, `UPDATE_GOLDEN=1` only for the library fixtures and the
  `expected`/`objdiff` writers, every diff reviewed; after wave 3, build the signature files, raise `phase.json` to
  `{ "landed": 6 }` in its own commit, run the closing list (real tier before ci) in a fresh worktree, commit
  `bench/results.json` as the run's artifact. A gate that still fails after the fix rounds is recorded with measured
  numbers as an owner question, and the phase is not merged; a CI job GitHub refuses to start is not a pass.

**Consequences.** Every wave-2 and wave-3 component codes against frozen types and owns files no other component of its
wave touches; the g6 gates stay `pending` or `fail` until their exports and writers land, and no g5 gate exists.

**Rejected.** Freezing the matcher's internal shapes (candidate, fit) now: they are p6-signatures-match's. A zod schema for
signature files (forbidden in core/signatures). Keeping the `phase-6/<component>` branch spelling (Git refuses it beside
`phase-6`).

**Amendment (phase-6 fix round 1, delivery-5).** The phase ran thirteen components, not twelve: `p6-objdiff` merged in
wave 3 (`11ec05d`) as the thirteenth, unplanned. It delivered `g6.objdiff`'s work (the readable printer's words inside
named, sized entries and `.inst.n`, the objdiff family's base per reference object, one REL/RELA decoder), took
architecture-r2-2 and r2-3 from `p6-c-data-expected` and correctness-r0-5's remainder from `p6-rename`, and changed
readable-printer files outside 6.F's Owns (`src/core/emit/print/pool.ts`, `print/data.ts`, `src/core/model/resolver.ts`);
roadmap.md "As executed (D93)" and phase-6.md "Deviations from the roadmap" record it.

**Revision (4 December 2026, D126).** Schema 3 gains two optional keys on a version, `idString` and `build`, additive
(a file without them decodes as before); the spec carries them, and the builder refuses a reference ROM without its
version's ID string (`E_SIGNATURE_ID_STRING_ABSENT`).

## D94. Phase-6 closing round: four matcher refinements, and leave-one-out counted by counterpart

**Amended by D98 b**: the counterpart rule of (d) is the owner's.

**Context.** The wave-3 integration recorded that `g6.signatures-judged` and `g6.signatures-loo` fail on the real tier
(phase-6.md Q7). Measured at the closing round (`bench signatures`, `bench signatures --loo`, the built files of the six
specs): on pokeemerald eight 20-byte librfu wrappers that differ only in a masked pool word were all placed at
`0x082E4A00` by `sig.link-order-run`, each "run" reaching `rfu_CB_pollConnectParent` by skipping the links between them
inside `librfu_rfu.o`, and the resolver kept `rfu_REQ_RFUStatus` there (`rfu_REQ_pollConnectParent` in the ELF); on sa2
`Mod.o` (6 bytes) ends off a word and the next object starts on the next word, so sa2's own chain broke there and Fire
Emblem 7's `DivRem@gba-syscall.o` (8 bytes, its padding counted) took the address; on sa2 and sa3 `sSetupInfos` (agb_flash,
every byte masked, no word naming a function) was placed by spacing alone inside another object. Leave-one-out failed
only on member ids: a member a left-out reference shared is renamed in the rebuilt version (Emerald's
`BgAffineSet@BgAffineSet.o` becomes Fire Emblem 7's `BgAffineSet@gba-syscall.o`, the first remaining reference's id), and
the bench counted the rename as one added and one missing member at the same address.

**Decision.**

- (a) **No member over a placed member.** Within one library version no rule places a member over the bytes of another
  placed member (`overlapsPlaced`, core/signatures/rules/state.ts): a library's members are linked side by side.
- (b) **A fully masked member needs a pointer.** A member whose every byte is masked fits anywhere, so
  `sig.neighbour-spacing` and `sig.link-order-run` place it only where one of its words names a placed function of the
  version and holds its address (`evidenced`). m4a's pointer tables (`gMPlayJumpTableTemplate`, `gXcmdTable`) are proved
  by their functions; `sSetupInfos`, whose words name tables, is not placed by spacing.
- (c) **Runs.** `sig.link-order-run` weighs the runs of every chain of the version together (the `chains` sweep, which
  replaces the per-chain `chain` sweep: `ChainRule.place(state)` reads `state.chains`), ties in chain then link order;
  skips a link only when the skipped member's object is neither the object before nor the one after the gap (an object
  is linked whole); and lets the next member start at the next word where one object ends and another begins (the
  linker's section padding). The PoC's step 2 had none of these; its libraries (m4a, libagbsyscall, libgcc) never showed
  the cases, and every PoC floor of `g6.signatures-judged` still holds.
- (d) **Leave-one-out by counterpart.** `bench signatures --loo` maps each member of the rebuilt version to the full
  build's member that a remaining reference links at the same address (`counterparts`), counts `moved` for a member at
  another address than the full build placed it, `added` for a placement at an address where the full build placed no
  member of the version, and `missingShared` for a shared member whose counterpart is not placed. The gate file is
  unchanged; this is how its words ("adds no placement, moves none, and still places every member that another
  reference of the version also has") are counted. It changes what the gate reads, so phase-6.md puts it to the owner
  (Q8).

**Consequences.** `bench signatures`: every judged check passes on the six tuning ROMs (no wrong placement, table or
size, no name differing from a reference's own) with every PoC floor held; the sealed ROMs pass by counts; leave-one-out
reports 0 added, 0 moved and 0 missing on all seven runs. librfu's two stray placements on fe7j and sa3 (ROMs that do not
link librfu) are gone. Five rule tests fail on the old matcher and pass on the new one; the explain goldens are unchanged;
`looCounts`' unit test moves its added member to an address the full build left unplaced, and two cases cover the
counterparts.

**Rejected.** Preferring, on a reference ROM, that reference's own chain (the matcher would need to know which ROM it
matches). Trimming a trailing zero halfword from unsized members in the builder so `DivRem` and `Mod` merge
(`g6.signatures-rebuild` compares the real builds with the PoC's converted files). Counting leave-one-out by member id
alone (a renamed member is counted as one added and one missing member, against the gate's words).

## D95. Phase-6 fix round 1: the review of the NOT-LANDED closing record

**Context.** The adversarial review of `phase-6` at `1484ab0` (38 findings: 1 blocker, 16 major, 21 minor; their
dispositions are phase-6.md "Review") agreed with the NOT LANDED verdict and found, besides record errors, five design
defects in the phase's own code: the objdiff targets do not score an untouched project at 100%, `rename` accepts a
name `generate` then refuses, the proposal workflow became a god module with the module-planning rule written three
times, the signature decoders throw for content inside the pure core, and the signature files are located by four
copies of one call that disagree on `W_SIGNATURES_ABSENT`. None of the answers below changes a gate's threshold; the
two gate edits (e) restore strictness, and every gate question stays with the owner.

**Decision.**

- (a) **`expected/` is the build unit's assembly with the ROM's bytes** (correctness-2). The `expected` writer emits
  `expected/<module>.s`, the module as its build unit assembles it (a `c` module's chunk files included in ROM order,
  at their `asm/matchings` twin once decompiled; an asm or data module's own source included), and
  `expected/rom/<module>.s`, its ROM range. `make expected` assembles both and writes the ROM's bytes over the first
  object's `.text` (shell `head`/`cat`/`tail` at the offset `readelf -S` gives, after checking both `.text` sizes are
  equal), keeping its relocations: the target has the base object's symbols, mapping symbols and relocations, and
  `g6.expected-bytes` still reads the ROM range from the unlinked object (ci: 225 modules on 54 ROMs). `objcopy
  --update-section` was measured and rejected: it drops the section's relocations. The orphan-chunk mapping mismatch
  is gone (sa1: 34 functions below 100% become 33); the rest is objdiff reading a relocated field as its implicit
  addend (ARM REL): with the ROM's bytes in the field, a base jump-table word or a `bl` to the next function resolves
  inside the function in the base and outside it in the target (klonoa 51 of 422 functions, every differing row in
  that class: 3,276 words, 4 calls). No target can hold the ROM's bytes and those addends at once, so the remainder is
  an owner question (phase-6.md Q12), and `test/local/objdiff-json` pins it on klonoa.
  **Replaced by D101 a** (fix round 4, step 3): the owner chose Q12's option (b), so the target is the unit's assembly
  as it is, with no ROM bytes written over it and no `expected/rom/<module>.s`, and `g6.expected-bytes` judges it
  linked at its module's address.
- (b) **The signature layer and module planning have one home each** (architecture-1, -2, -4). `core/workflow/proposals.ts`
  is the screen alone; `signature-layer.ts` holds the layer (`signaturesOver` with the one policy for an analysis that
  failed, `signaturesOnRom`, `signatureLayer`, `foldSignatures`, `updateProposals`, the library-module notes) and
  `signatureNotes`: the shell's notes on the files it located (`W_SIGNATURE_FILE_SKIPPED`, `W_SIGNATURES_ABSENT`, from
  `shell/signatures/locate.ts loadSignatureFiles`, the one locator call of `init`, `analyze --update`, `explain --rom`
  and `signatures <rom>`) are reported by a run that uses signatures, which the workflow decides (`InitInputs` and
  `AnalyzeUpdateInputs` gain `signatureNotes`). `core/layout/module-proposals.ts` plans the runs_at borders and the
  library modules of a project; `freeModuleName` beside `runsAtName` is the one naming rule, which init's inference now
  uses for library names too (same names: `m4a`, `m4a_2`).
- (c) **`rename` refuses the model's names and lists what it leaves out** (correctness-1, architecture-5). It reads the
  project's ROM and refuses (`E_RENAME_EXISTS`) a new name the confirm model emits: a default chunk or symbol name, a
  local label. A file under `src/` or `include/` it cannot edit (a symbolic link, a file that is not UTF-8, a binary) is
  `W_RENAME_SKIPPED`, or `E_RENAME_SKIPPED_FILE` when its bytes name the old name as an identifier. `C_KEYWORDS` and
  `directiveOf` live beside the tokenizer.
- (d) **The signature decoders are zod schemas** (architecture-3). `core/signatures` may import `zod` (architecture §2's
  edge table, `test/helpers/architecture.ts`), as `core/config` does; `parseSignatureFile` and `parseSignatureSpec` keep
  their `{ok, value | error}` results and their refusal texts (`issues.ts`); `Refusal`, `refuse` and `decodeHelpers` are
  deleted. The spec refuses a library name that is no file name; `isSealedDataset` is core's, read by the builder and
  the bench (architecture-6).
- (e) **Two gate edits of D93 h are undone, none loosened** (correctness-4, -10). `g4.cli-contract` fails when a recipe's
  option is missing from the command's `--help` (D93 h skipped the recipe silently); `g6.signatures-judged` requires
  every proposed size to be equal, different or `unjudged` and reports the unjudged count. Whether `unjudged` sizes and
  the member-symbol name rule of D93 h may stand is the owner's (phase-6.md Q13, Q14).
- (f) **Smaller corrections.** `runs_at` load addresses print as `__load_<module> + n` (correctness-5); a run range over
  the ROM's load space or another run range is `E_OVERRIDE_INVALID` (correctness-8); `loadSpaceImage` returns a
  `RomBytes` view, never a `Rom` (architecture-9); one `incbinLine`, `functionAt`, `alignUp`, `le32`, `hexBytes`/
  `bytesOfHex` and `parseSourceKey` (architecture-7, -8, -12); `renamedFunction` keeps every key but `from`
  (architecture-13).

**Consequences.** `npm test`: 2,836 tests, 0 fail, 0 todo (the `__load_<module>` todo is a test). The writer goldens of
`expected` and the scaffold golden (the Makefile's `expected` rule) are regenerated; `generate` after a decompilation
also rewrites the module's `expected/<module>.s` (its include moves to `asm/matchings`). `test/local` gains
`listed-invalid-signatures` (init with signatures: 17 `W_LISTED_INVALID` on the six tuning ROMs, Q10) and the klonoa
case of `objdiff-json`. The phase still does not land: Q1 to Q3, Q5, Q6 and Q8 to Q14 are open.

**Rejected.** Symbolic `expected/` objects with no ROM bytes (objdiff 100%, but `g6.expected-bytes` reads the unlinked
`.text`: a gate change, offered to the owner as Q12 option b). Adding `.reloc` directives to the byte printer (it would
have to predict every relocation GNU as emits). Ending Klonoa's `runs_at` range before its ROM-called tail (the RAM code
loads a pool word there PC-relatively, D63). Leaving `isSealed` as the bench's own copy.

## D96. Phase-6 fix round 2: the review of fix round 1

**Context.** The review of `phase-6` at `ea1dbcb` (fix round 1, D95) raised 16 findings (3 major, 13 minor; their
dispositions are phase-6.md "Review", fix round 2). Two of them say fix round 1 changed what a gate measures without
the owner: `make expected` writes the ROM range over the target's `.text`, which `g6.expected-bytes` then compares with
the same range, so the gate could only catch a wrong size (correctness-r1-1, measured: two chunk files swapped in
`expected/main.s` of sa1 passed); and the bench's `objectWords` rewrites romlift's pool words as the reference object
spells them before `g6.objdiff` scores them (delivery-r1-1). A third shows `rename` and the model accepting the name the
linker script defines for a `runs_at` module (correctness-r1-2).

**Decision.**

- (a) **`g6.expected-bytes` judges the unit's object as assembled** (correctness-r1-1, a tightening). `make expected`
  keeps `expected/<module>.s` as assembled at `build/expected/<module>.o` and writes the ROM over a copy
  (`expected/<module>.o`, objdiff's target, unchanged). The gate keeps its comparison of the target's `.text` and adds
  two on the kept object: its `.text` equals the ROM range at every byte outside a relocated field (`readelf -r`, each
  ARM relocation type's field width; an unknown type fails), and every symbol it defines that the model places
  (`model --json`'s chunk names, entries and inner labels) sits at the model's offset. Run against the committed
  fixtures before it was frozen (225 modules on 54 ROMs pass); a scratch copy of the gate that swaps two includes of
  c-data's `expected/main.s` fails with the byte at `0x080000F8` and both symbols out of place. Fix round 1's ROM
  overwrite and Q12 stand as they were.
  **Replaced by D101 b** (fix round 4, step 3): with the ROM overwrite gone the target is the unit's object as
  assembled (`build/expected/<module>.o`), and the gate links it at its module's address and compares every byte,
  relocated fields included, with the symbol check kept and `runs_at` modules judged (Q12 option (b), Q16 option (a)).
- (b) **The `objectWords` method is the owner's** (delivery-r1-1). The bench's rewrite of pool words into the reference
  object's spelling is a change to what D34 measures, which no owner words allow; it becomes phase-6.md Q15 with both
  measurements (`bench/tools/objdiff-classes.ts --own-spelling` scores romlift's own spelling). Nothing is reverted
  before he answers, so `g6.objdiff`'s committed counts stay the ones measured with the rewrite.
  **Replaced by D102** (fix round 4, step 4): the owner chose Q15 option (c); `objectWords` and `--own-spelling` are
  removed and romlift's own spelling is the only one scored.
- (c) **The linker script's names are the model's** (correctness-r1-2). A config name (function, alias, symbol) equal
  to a `runs_at` module's `__load_<module>` is `E_NAME_COLLISION` (`names.ts linkerNameCollisions`), and `rename`
  counts it among the model's names (`modelNamesOf`), so `rename SoundMain __load_ram_03000388` on Klonoa with its
  override exits 1 with `E_RENAME_EXISTS` and a TOML edit to that name makes `generate` exit 1, where both reached an
  exit-3 self-check failure before. `loadSymbolOf` moves to `core/model/modules.ts` beside `relocatedModules`.
- (d) **Two more run ranges are refused** (correctness-r1-3): a `runs_at` that is not its start plus a multiple of 4,
  and a run range that ends past `0xFFFFFFFF`, are `E_OVERRIDE_INVALID` in `planModules`, so `analyze --update` refuses
  its patch and `generate` exits 1.
- (e) **`expected/<module>.s` of a `c` module is `c-unit.ts stubAssemblyText`** (architecture-r1-3), the one encoding of
  agbcc's output of a stub, over the written chunk paths. The statement parser (D49) reads `.syntax divided` as a
  no-byte directive under which no instruction or include may follow until `.syntax unified`; the text-layout check
  has one include resolver and one macro-order rule.
- (f) **Smaller corrections.** A symbolic link whose target cannot be read is `E_IO_READ` for `rename`, never a link
  to nothing (architecture-r1-1); `explain --rom` places through `signaturesOver` (architecture-r1-2); one
  `runsAtOverrides`/`runsAtSpans`, `alignWord` for the word rule, `peek32`/`u32` through `le32`, `compareCodeUnits` in
  the spec, the bench's `romSignatures` returning core's `RomSignatures` and refusing a run with an error
  (architecture-r1-6); `zod-helpers.ts` and `sealing.ts` apart from the spec format (architecture-r1-8); the C-data
  assertion's message names data ranges and still matches `g4.c-data-fails-loud` (correctness-r1-4).

**Consequences.** The writer goldens of `expected` (159 files) and the scaffold golden (the Makefile's `expected` rule)
are regenerated; `npm test` gains tests for each branch architecture-r1-4 lists. `g6.expected-bytes` is stricter and
its file changed (the change is a tightening, recorded here and in phase-6.md). The phase still does not land: Q1 to
Q3, Q5, Q6, Q8 to Q15 are open.

**Rejected.** `objcopy --update-section .text=` for the ROM overwrite (architecture-r1-5): measured again with binutils
2.45.1, it drops `.rel.text` (one relocation before, none after), which D95 a needs kept; the rule now checks that the
object has exactly one `.text` instead. Linking each target at its module's address to judge it (it needs every other
module's symbols, which an `expected/` build does not have; Q12 option b offers it to the owner as a gate change).
Reverting `objectWords` before the owner answers Q15.

## D97. Phase-6 fix round 3: a runs_at module's section name, and the landing attempt

**Context.** The review of `phase-6` at `b64f0b7` (fix round 2, D96) raised 10 findings (1 major, 9 minor;
phase-6.md "Review", fix round 3; counts corrected at fix round 6, D105 f). The major (correctness-r2-1): the ldscript writer emits a `runs_at` module as the
output section `.<module>`, and nothing stopped that name from being another section the script emits. Measured by the
review on Klonoa with `bench/overrides/klonoa.json`: a module named `text` duplicated the ROM's `.text`, `generate`
exited 0 and the ROM no longer matched its SHA-1 (`__load_text` resolved to `0x08000000`); one named `c_data_main`
made `generate` exit 3 (`E_SELF_CHECK_TEXT`). The orchestrator then asked to land the phase with the minors carried.

**Decision.**

- (a) **A `runs_at` module's section may be no other section of the script** (correctness-r2-1). `names.ts
  sectionNameCollisions` makes a `runs_at` module whose `.<module>` is `.text` (`modules.ts ROM_SECTION`), a `c`
  module's `.c_data_<m>` or a data range's `.rodata_<m>` (`c-data-assert.ts cDataName`, `cRodataName`)
  `E_NAME_COLLISION` (exit 1). A module name holds no `.`, so no `.text.<module>` section can be one. The writer and
  the check build the section and `__load_` names with `runSectionOf` and `loadSymbolOf` (part of architecture-r2-2).
  The emitted ldscript does not change, so no golden changes; §6.7 and the scaffold AGENTS.md state the rule.
  Rejected: a reserved prefix for the RAM section (`.ram.<module>`), which would change every `runs_at` project's
  ldscript and its check for a rule the model can state.
- (b) **The phase still does not land.** Fourteen owner questions (Q1 to Q3, Q5, Q6, Q8 to Q16) are unanswered and the
  gates that wait for them still fail (run 4), so no pull request is opened. Of the 9 minors, eight are recorded as
  carried and one (architecture-r2-1, `g6.expected-bytes` judging no `runs_at` module) is Q16, since its fix changes a
  frozen gate file.

**Consequences.** Measured on Klonoa with its override (`init --no-signatures`, the override appended, `analyze
--update --write`, `generate`): the module renamed `text` makes `generate` exit 1 with `E_NAME_COLLISION … would be
ldscript.txt's section .text`, renamed `c_data_main_6` exit 1 with `… the data check section of c module main_6`; the
unedited project generates and `verify --link` gives `a0a298d9…`. `npm test` 2,849 of 2,849; `test:local` ram-code,
config-mutations and emission-real pass; `g6.ram-code-mapped` (ci and real), `g6.expected-bytes`, `g6.c-data-ranges`
and `g4.c-data-fails-loud` (ci) pass.

## D98. The owner's answers of 25 October 2026 to phase-6 Q1 to Q3, Q5, Q8, Q9, Q11, Q13 and Q14

**Context.** Fix round 3 (D97) left fourteen owner questions open (phase-6.md "Owner questions"). Bruno Macabeus
answered them on 25 October 2026. This decision records, verbatim with the option each chose, the answers applied in
the first step of fix round 4: the gate edits and the records. The answers to Q6, Q10, Q12, Q15 and Q16 are applied
by the later steps of the round and recorded there. Q4 and Q7 need no answer.

**Decision.** In the owner's words:

- (a) **Q1, Q2, Q3, Q5, chosen "Apply all four"**: "Q1 (a) keep f534ddd's parse fix of g6.ram-code-mapped; Q2 (a)
  g6.reconciler skips the string directly after `INCLUDE_ASM (`, as the golden runner does; Q3 (a) g6.rename selects
  with /^0x[0-9A-F]{8} = "(sub_[0-9A-F]{8})"$/gm; Q5 (a) g6.evidence-conflict scenario (c) picks a G whose entry lies
  outside F's extent (or covers only [F.entry, F.entry + 4)). The owner authorises these edits of the gate files."
  Applied (`fb16a0f`): `g6.ram-code-mapped` keeps `f534ddd` unchanged; `g6.reconciler` leaves out of the untouched
  tokens exactly the string token whose two predecessors are `(` and `INCLUDE_ASM`, the golden runner's test;
  `g6.rename` reads the `[functions]` lines with that regular expression; `g6.evidence-conflict` keeps F the first
  found function and takes G the first found function whose entry lies outside F's extent (the first of Q5's two
  forms; the data override still covers F's whole extent).
- (b) **Q8, Q13, Q14, chosen "Accept all three"**: "option (a) each (the leave-one-out counterpart count; `unjudged`
  sizes accepted and reported; member symbols compared on a reference ROM, the reviewed display name reported).
  Write each as the owner's rule." The owner's rules, which replace D93 h's and D94 d's standing as the lead's:
  - *Leave-one-out by counterpart* (Q8): `bench signatures --loo` counts a member that leaving its first reference
    out renames (its id becomes the first remaining reference's) as its counterpart, the full build's member a
    remaining reference links at the same address (D94 d).
  - *Unjudged sizes* (Q13): a proposed size with nothing to compare (no ELF size, a zero ELF size, or a FUNC that
    spans another FUNC) is `unjudged`, accepted and reported per ROM; equal + differ + unjudged = proposed, and no
    size may differ.
  - *Member symbols on a reference ROM* (Q14): on a ROM that is one of the specs' references, every placed member's
    symbol (its `MemberId` before `@`) equals that reference's own symbol at the placement; a display name the spec
    reviewed (pokeemerald's `_fpadd_parts_f`) is reported, never gated.
  The gate files already apply these rules; architecture §8.4 and the roadmap's thresholds now cite them as the
  owner's.
- (c) **Q9, chosen "Measured counts as floor"**: "option (b): tmc's floor in g6.signatures-judged is libagbsyscall 13
  functions, m4a 55 functions and 10 tables, 68 placements with 0 wrong; tmc may not drop below." Applied
  (`fb16a0f`): `g6.signatures-judged`'s `OWNER_FLOORS` holds tmc's per-library floor and its 68 placements; a ROM
  with a PoC row keeps the PoC's floor (checked against the pinned baseline as before), and a dataset with neither is
  still judged by the ELF checks alone, with a note.
- (d) **Q11, chosen "Tighten"**: "option (a): g4.toml-mutations' add-override edit must be one that changes the
  model, and an odd [functions] key joins its illegal edits. The owner authorises editing that frozen phase-4 gate
  file." Applied (`fb16a0f`). A code override that covers a function the config lists is a no-op (the listed seed
  takes the entry first, `W_OVERRIDE_IGNORED`), and so is one at a function another found function calls (round 0
  accepts each seed with its own worklist, so `seed.call` takes it before `seed.override`'s seed; measured on the
  composite fixture at `0x080001C4`). So the edit takes a found function F out of `[functions]` (listed, no label, no
  module start, no found function's call target, no override over it) and covers F's extent with a `code` override
  in F's mode; the gate keeps the edit only when the confirm run of the edited config accepts F with origin
  `override` (at most 32 candidates tried per target, in the target's seeded order), requires `generate` to warn no
  `W_OVERRIDE_IGNORED`, and fails when no target takes such an edit. The illegal edits gain the first Thumb
  `[functions]` key plus one (`E_FUNCTION_MISALIGNED`, correctness-b0-4's case). Rejected: a `data` override over a
  found function (the callers' `bl` would name data, and a `c` module would hold data in its `.text`), and a code
  override at a place no rule finds code (no general way to find one on a tuning ROM). **Corrected at fix round 5
  (D104 a):** this edit did not change the model. The gate counted F as accepted when F appeared only among the confirm
  run's unlisted findings, and a confirm run takes only `[functions]`: what an override's seed finds beyond the list
  is reported (`W_UNLISTED_FUNCTION`) and claims nothing, so the tree was the delete-function edit's, byte for byte
  (correctness-o0-1). The sentences above that say the confirm run accepts F are wrong; D104 a replaces the edit.

**Consequences.** Run on `10fe83a` in a fresh worktree: on the ci tier `g6.reconciler` (9 cases, 11 golden tests, 16
comment and string tokens untouched), `g6.rename` (`sub_080000F4` renamed on the composite fixture),
`g6.evidence-conflict` (162 contradictions on 54 fixtures) and `g4.toml-mutations` (212 legal edits on 54 fixtures, add-override 23 of them, 215 illegal) pass; on the real tier
`g6.signatures-judged` (tmc libagbsyscall 13, m4a 55 and 10, 68 placements, 0 wrong: at its floor) and
`g4.toml-mutations` (242 legal edits on 60 ROMs, add-override 29 of them, all six tuning ROMs among them; 239 illegal) pass. The questions answered here are closed in phase-6.md.

## D99. Phase-6 fix round 4, step 1: fix round 3's eight carried minors

**Context.** Fix round 3 (D97) carried eight minors (nine until fix round 6 corrected the count, D105 f; phase-6.md "Review", fix round 3). The orchestrator asked to fix
those that are cheap in the first step of fix round 4 and to record each disposition.

**Decision.**

- (a) **One list of the linker-defined names** (architecture-r2-2). `modules.ts linkerDefinedNames(modules)` lists
  each runs_at module's `__load_<module>` with its load start; names.ts (`linkerNameCollisions`), rename.ts
  (`modelNamesOf`), text-layout.ts and the ldscript check read it. The check's `LOADADDR` pattern no longer spells
  the prefix: it reads `<symbol> = LOADADDR(.<section>);` and accepts it only for a name of that list, so a
  `LOADADDR` line naming no runs_at module is now `unexpected` (it was ignored).
- (b) **runs_at through its readers, one word** (architecture-r2-3). `runAddresses` reads `runsAtOverrides`,
  `checkProposals`' module case `runsAtSpans`; `DATA_ALIGN` and chunks.ts's `WORD` are `layout/align.ts`'s `WORD`.
- (c) **One reading of absence in the shell** (architecture-r2-4). `shell/fs.ts isAbsentError`: ENOENT, ENOTDIR and
  ELOOP (a link loop is a link to nothing) read as absent, at every stat, lstat, realpath and digest site that read
  ENOENT with ENOTDIR (`isDirectory`, `isRegularFile`, locate, disk-state, read-inputs, spelling); any other failure
  stays E_IO_READ. A loop was E_IO_READ in `isDirectory`, `isRegularFile` and `digestOf` and is now absent there.
  `linkedFileBytes` is `isRegularFile`, then `readBytes`.
- (d) **`placeSignatures` is module-private** (architecture-r2-5), dropped from `api/proposals.ts`; the explain
  goldens find a rule's placement through `signaturesOver`.
- (e) **Texts** (architecture-r2-7): the `.syntax <other>` refusal names the two dialects read; `bytes.ts`' header
  names its readers. Not done: the header comment of the frozen `g4.c-data-fails-loud`, which quotes the C-data
  assertion's old text, since editing a gate file is not among the owner's authorised changes (its pattern still
  matches the new text).
- (f) **Files behind a symbolic link to a directory** (correctness-r2-3). `readRenameTexts` reads every rename text
  below such a link (filesUnder following links, as cpp does) and lists each as skipped with its bytes, so
  `planRename` refuses (`E_RENAME_SKIPPED_FILE`) one that names the old name; a file whose real path is one rename
  edits through its own path is not listed; a link to nothing, or to a directory with no such file or one the walk
  does not enter (above the project), stays one `W_RENAME_SKIPPED` without bytes.
- (g) **Moved to the later steps of this round**: correctness-r2-2 (`make expected`'s objects under `expected/` warn
  `W_UNOWNED_FILE`) to the step that applies Q12, which changes what `make expected` writes; architecture-r2-6
  (`nameBase`'s positional `rewriteWords`) to the step that applies Q15, which removes the bench's rewrite (done by
  D102 c: the parameter went with the rewrite).

**Consequences.** `npm test` 2,850 of 2,850 (`readRenameTexts`' link test: a link to an empty directory; a new test
for a linked directory's files and a link to an edited directory). `g6.ram-code-mapped` (ci and real),
`g6.expected-bytes` (225 modules on 54 ROMs), `g3.self-check`, `g3.link` and `g6.explain-coverage` pass on the ci tier
at `10fe83a`.

## D100. Phase-6 Q10, the owner's answer of 25 October 2026: the confirm run validates a listed extent per mode

**Context.** With the signature layer `init` lists m4a functions with `from = "sig:m4a@<version>"`, which every
confirm run validates (D76 a), and 17 of them on the six tuning ROMs warned `W_LISTED_INVALID` (phase-6.md Q10,
pinned by `test/local/listed-invalid-signatures`): umul3232H32 and SoundMainRAM, Thumb entries that switch to ARM in
place with their ARM code folded in as an inner `label = true` of mode `arm` (`valid.dense`: the Thumb walk leaves
the ARM code unwalked, walk.inline-arm-switch, so it counted as holes), and ldrb_r3_r2, two bytes that fall through
into chk_adr_r2 (`valid.returns-or-prologue`). Phase 4's `listed-invalid` premise (no `W_LISTED_INVALID` after
`init`) held only without signatures, and `test/local/decompiled-c` ran `init --no-signatures`.

**Decision.** In the owner's words (Bruno Macabeus, 25 October 2026), Q10, chosen "Validate per mode": "option (c):
the confirm run validates a listed extent per inner label's mode (an ARM part folded in as an inner `label = true` of
mode arm is checked as ARM) and accepts a fall-through into the next listed function, so the 17 m4a entries no longer
warn W_LISTED_INVALID after init; test/local/listed-invalid-signatures.test.ts pins the empty set; restore phase 4's
listed-invalid premise for init with signatures if it now holds."

Applied in `src/core/analysis/driver/listed-extent.ts` (`checkListed` calls its `whyListedInvalid`):

- (a) **Per mode.** The listed extent is `extentEndOf`'s (the listed size, else the reading cut at the next listed
  entry that is not a label). The listed Thumb entry is judged by the validity slot over its Thumb reading with the
  bytes the ARM readings of the extent's inner labels of mode `arm` cover (instructions, pools, tables) counted as
  covered; each such label that is not a function yet is then judged as ARM, by the slot over its own ARM reading
  (`validity.ts firstInvalid`, whose `checkEntry` path stays Thumb-only), its failure reported as "its arm label
  <addr>: …". A label outside the extent is not judged with it. An extent with no such label and no fall-through is
  judged exactly as before (`whyInvalid`'s reading).
- (b) **Fall-through.** A reading falls through into the next listed function when its last instruction ends
  exactly at the extent's end, that address is a listed entry that is not a label, and the instruction flows on
  (decoded: an ordinary instruction, `adr`, `bl`, a conditional branch or a pool load not into pc, with no exit of the
  reading at it). The judged reading then counts that fall-through as a tail exit (rule `seed.listed`), as a branch to
  the next function would be. Anything else gains nothing and still warns: an extent ending before the next function
  (a data override there, say), a label at the end, a last instruction that branches, returns or jumps.
- (c) **The tests.** `test/local/listed-invalid-signatures` pins the empty set on the six tuning ROMs; phase 4's
  premise now holds with signatures too, so `test/local/decompiled-c` runs `init` with the signature layer again (its
  `--no-signatures` of fix round 1 removed). `test/unit/analysis/driver/listed-extent.test.ts` covers an ARM inner
  label (no warning; 12 holes in 16 without the label), an ARM label whose code the rules refuse (warns, naming the
  label), the labels judged, a fall-through (with and without a listed size) and three non-fall-throughs.

Rejected: cutting the extent into parts at each label and judging each part's reading only up to the next cut.
SoundMainRAM's Thumb entry branches (`beq`) to Thumb code after its first ARM run, so its Thumb reading spans the
ARM parts; the parts' coverage has to be counted together (measured: the cut version still warned on SoundMainRAM,
576 hole bytes in 926; the covered version leaves 2 in 932).

**Consequences.** Measured with ROMLIFT_REQUIRE_LOCAL=1 and the built signature files (rebuilt from the specs: equal
to the local ones): `listed-invalid-signatures` no `W_LISTED_INVALID` on fe7j (134 signature-named functions), klonoa
(120), pokeemerald (377), sa2 (147), sa3 (189) and tmc (68), 17 before; `decompiled-c` with signatures passes (141.8
s); `listed-invalid` (no signatures) still 0 on each ROM, and with every listed entry validated three fewer warnings
per ROM than phase 3 measured (fe7j 2, klonoa 1, pokeemerald 3, sa2 1, sa3 1, tmc 21); `epoch-reuse` equal. `npm test`
2,855 of 2,855. Gates passing after the change: ci `g2.determinism`, `g3.self-check`, `g3.link`, `g4.e2e-fixtures`,
`g4.generate-idempotent`, `g4.toml-mutations`, `g6.explain-coverage`, `g6.evidence-conflict`, `g6.reconciler`; real
`g2.confirm-equals-discover`, `g4.e2e-real`, `g4.toml-mutations` (phase-6.md "Review", fix round 4, step 2).

## D101. Phase-6 Q12 and Q16, the owner's answers of 25 October 2026: symbolic objdiff targets, judged linked

**Context.** Fix round 1 made each objdiff target the build unit's assembly with the ROM's bytes written over its
`.text` (D95 a); objdiff then read a relocated field's ROM bytes as an implicit addend, so an untouched project scored
functions below 100% (klonoa 51 of 422, sa1 33 of 2,013; phase-6.md Q12). Fix round 2 made `g6.expected-bytes` judge
the unit's object as assembled outside its relocated fields (D96 a), but its one `runs_at` branch returned before the
symbol check and no target had a `runs_at` module (Q16). Fix round 3's carried correctness-r2-2 (`make expected` wrote
`expected/*.o`, `expected/rom/*.o` and `expected/rom/*.bin` under a generated root, so each later `generate` warned
`W_UNOWNED_FILE`: sa1 69, Klonoa 81) was moved to this step (D99 g).

**Decision.** In the owner's words (Bruno Macabeus, 25 October 2026):

- Q12, chosen "Symbolic targets": "option (b): expected/<module>.o is the unit's assembly as it is, without the ROM's
  bytes written over .text, so objdiff shows 100% on every untouched function; g6.expected-bytes judges the target
  after relocation, linked at its module's address, against the ROM range, and keeps the symbol-offset check. Measure
  objdiff on an untouched project (sa1 and klonoa at least) and record the counts below 100% (expected 0)."
- Q16, chosen "Tighten": "option (a): g6.expected-bytes judges runs_at modules (each symbol at the model address minus
  the chunk's runAt, or the equivalent under Q12's linked judgment) and its targets include the RAM-copy fixture with
  its hand-written runs_at override, as g6.ram-code-mapped does."

Applied:

- (a) **The target is the unit's assembly as it is** (Q12). The `expected` writer emits one file per generated module
  with chunks, `expected/<module>.s` (unchanged: a `c` module's stub assembly over its chunk files in ROM order, an asm
  or data module's own source included); `expected/rom/<module>.s` and its writer, `paths.ts expectedRomSourcePath` and
  the text-layout check's `expected-rom` target are gone. The scaffold's `make expected` is one `$(AS)` per module
  (`build/expected/%.o: expected/%.s FORCE`); the shell splice and `READELF` are gone. The text-layout check lays a
  `runs_at` module's `expected/<module>.s` out at its run address, as it does the module's source. `objdiff.json` keeps
  `functionRelocDiffs = none`, the scoring of `objdiff-cli report`.
- (b) **`g6.expected-bytes` judges each target linked** (Q12, Q16; the owner authorised this edit of the gate file).
  After `make expected` the gate writes its own linker script, one output section per target at its module's address
  (`runAt` loaded `AT(start)` for a `runs_at` module, with `__load_<module>` defined; `INCLUDE symbols.ld` for the RAM
  symbols), links every target with `arm-none-eabi-ld`, and requires each section's bytes (`objcopy -O binary -j`) to
  equal the module's ROM range, naming the symbols over a first difference, and every `.text` symbol the object defines
  that the model places to link at the model's address: an inner label at its `addr` (the run address), a chunk name at
  its entry plus the chunk's `runAt` minus its start (Q16's "model address minus the chunk's runAt", as an offset). The
  unlinked comparisons of fix rounds 1 and 2 (the target's `.text`, and the unit object outside its relocated fields)
  are replaced: the linked bytes include every relocated field. The ci targets gain each fixture whose `expect.json`
  has `ramCopy` (code-copied-to-ram), run a second time with that range appended as an `[[overrides]]` entry with
  `runs_at`, then `analyze --update --write` and `generate`, as `g6.ram-code-mapped` writes it; the gate fails when no
  fixture declares one, and when no `runs_at` module starts at the override.
- (c) **The objects live under `build/`** (correctness-r2-2). `expectedObjectPath` is `build/expected/<module>.o`, so
  `EXPECTED_OBJS` and `objdiff.json`'s `target_path` name it, `make clean` removes it with `build/`, and nothing `make
  expected` writes lies under the generated root `expected/`.
- (d) **Tests.** `test/local/objdiff-json` runs an untouched sa1 (`$ROMLIFT_BENCH_ROOT/sa1.gba`) and klonoa project
  through `init`, `./setup.sh`, `make` and `make expected` and requires every function objdiff-cli reports at 100%
  (the class check of fix round 1 is gone); the c-data case is unchanged. The writer's and the text-layout check's unit
  tests drop the ROM file; the goldens of the `expected`, `modules-mk`, `objdiff` writers and the scaffold follow.

Rejected: linking through the project's `ldscript.txt` with each object path rewritten (ties the gate to that writer's
text, and a data range's `.rodata` section and assertion would need the C object, D92); adding Klonoa with
`bench/overrides/klonoa.json` to the gate's real targets (the owner named the RAM-copy fixture; measured instead, below).

**Consequences.** objdiff-cli 3.7.2 on untouched projects: sa1 0 of 2,013 functions below 100% (14 units; 33 before),
klonoa 0 of 422 (12 units; 51 before), c-data every unit at 100%. `g6.expected-bytes` passes: ci 229 modules on 55
targets (1 `runs_at`), real 452 modules on 61 targets (1 `runs_at`); a scratch copy that swaps the `sub_080000F8` and
`sub_0800010C` includes of c-data's `expected/main.s` fails (the byte at `0x080000F8` and both symbols), and a scratch
copy that links the `runs_at` module at its load address fails (both symbols of the range, and `main`'s pool word at
`0x08000110`); a scratch copy on Klonoa with its override passes (27 modules, 1 `runs_at`). After `make expected`,
`generate` warns no `W_UNOWNED_FILE` (sa1 0, Klonoa 0). Measured numbers: phase-6.md "Review", fix round 4, step 3.

## D102. Phase-6 Q6 and Q15, the owner's answers of 25 October 2026: the printer spells `sym + addend`, and `g6.objdiff` gates on a ceiling

**Context.** `g6.objdiff` (D34) gated every objdiff difference but `unnamed-target`, and the bench's `objectWords`
(`bench/src/objdiff.ts`, `1347bfb`) rewrote romlift's pool words as each reference object spells them before scoring
(phase-6.md Q15, D96 b). Measured at the start of this step (`bench/tools/objdiff-classes.ts`, all six tuning ROMs, the
map given), gated fe7j, klonoa, pokeemerald, sa2, sa3, tmc: with the rewrite 19, 131, 157, 4, 55, 17; romlift's own
spelling 21, 135, 201, 2,665, 1,664, 51, the two rows of Q15 unchanged. The readable printer already spelled a word
inside a named, sized entry `name + offset` (`574849b`), but only when the entry's label was visible from the word's
module, and it gave a Thumb function sized by the TOML an even word it cannot link to.

**Decision.** In the owner's words (Bruno Macabeus, 25 October 2026), Q6 and Q15, chosen "Printer spells sym+addend,
then ceiling": "(1) Q15 option (c): move the `sym + addend` spelling into romlift's printer, as phase-3.md Q1 option
(a) says (an emission rule; sizes in [symbols] where needed), and remove the bench's objectWords rewrite, so g6.objdiff
scores romlift's own spelling. (2) Amend D34 by phase-3.md Q1 option (b) (report, not gate, the differences whose two
sides are checked to link to the same word) and by Q6 option (c) (a function objdiff-cli refuses to read, the `tool`
class, is counted uncompared and reported, not gated). (3) g6.objdiff then gates on a ceiling: the gated count per
tuning ROM measured after (1) and (2) on the final product, committed as a baseline file the gate reads; any count
above its ceiling fails; the ceiling may be lowered, never raised, without the owner. Record every count, before and
after, in phase-6.md." The owner authorised these changes of `g6.objdiff`.

Applied:

- (a) **One rule for what a word names** (the printer, core). `resolver.ts wordNameOf`: among the labels that link to
  exactly the word, the first that is a named entry (a function, a `[symbols]` entry) names it; else the innermost
  named, sized entry holding the word (a `[symbols]` entry with `size`, a function whose extent is the TOML's `size`)
  names it `name + offset`, the offset from the word its label links to, when `.4byte name + offset` links to the word
  (`linkedWordOf`, R_ARM_ABS32's (S + A) | T: a Thumb function's name never links to an even word, so an even word
  inside a Thumb function is never spelled from it; `574849b` spelled it, one below the ROM's word, in a model with
  TOML sizes); else a label that links to the word, never a local label; else nothing (`__load_<module> + n` or the
  value, as before). `pool.ts wordText` prints it; `labels.ts` reads the same rule for the label scopes, so the
  entry's label is global when the word lies in another module (the entry was invisible there before, and the word
  printed by its own `gUnk_` label or as a value), a local label is never made global by a pool word (it never named
  one), and a pool word a placed sized entry holds makes no `gUnk_<ADDR>` data label of its own. The rule is
  deterministic (it reads the model's sorted labels and entries) and changes no byte: the sizes come from `[symbols]`
  and `[functions]` `size` (the bench's `namedConfig` gives the ELF's; a user's TOML or a signature table's proposed
  size gives them in a project).
- (b) **The bench scores romlift's own spelling** (Q15). `objectWords`, `dataNameAt`, the `ownSpelling` input and
  `bench/tools/objdiff-classes.ts --own-spelling` are removed; `nameBase` renames labels to the reference object's
  names by address and binds them, as D34 says, and rewrites no word.
- (c) **D34 amended** (phase-3.md Q1 option (b), Q6 option (c)). `objdiff-classes.ts isGated`: the classes
  `resolved-call`, `static-callee`, `value-named`, `alias`, `symbol-addend` and `value-for-symbol` (checked to link to
  the same word) and `missing-symbol` and `tool` (uncompared functions) are reported with `unnamed-target`; `unverified`,
  `trailing-pad`, `relocation-other`, `instruction-other`, `assemble` and `score` are gated. `value-named` now also
  reads the base's `name+0x<addend>` (`-0x` below): romlift's `name + offset` against the reference's constant is the
  same word when the name plus the addend links to it (checked as every same-word class is; with the Thumb bit
  R_ARM_ABS32 sets). Before, that shape fell to `instruction-other`; the bench's rewrite had turned most such words
  back into the constant. The verdict (`objdiffVerdict`) classes every difference with the reference ELF's names, and
  the row's `objdiff` member gains `classes` (`counts`, `gated`, `uncompared`, `gatedExamples`; absent in an artifact
  written before).
- (d) **The ceiling** (Q6 and Q15 (3)). `bench/baseline/objdiff-ceiling.json` (`romlift-bench/objdiff-ceiling@1`)
  holds each tuning ROM's gated count measured on the final product of this step: fe7j 7, klonoa 1, pokeemerald 12,
  sa2 1, sa3 4, tmc 25. `g6.objdiff` reads it and fails on a count above its ceiling or a ROM without one.
  `bench/tools/objdiff-classes.ts --write-ceiling` writes a measured count only where it is lower
  (`objdiff-ceiling.ts lowerCeilings`), so the tool never raises a ceiling; raising one is the owner's. **Pinned at
  fix round 5 (D104 b):** `g6.objdiff` holds these six values as `OWNER_CEILINGS`, the most a committed ceiling may be,
  as `g6.signatures-judged` holds tmc's floor; a ceiling file that gives a ROM more than its pinned value, or names a
  ROM without one, fails the gate, so a lowered file passes and a raised one does not; `--write-ceiling` refuses to
  add a ROM; a tuning ROM whose readable build does not link fails the gate instead of escaping its ceiling.

**Consequences.** Every fixture and tuning ROM still links to its SHA-1 (`g3.link`, `g3.raw-link` and the init builds
of `bench run --scaffold`, `g4.e2e-real`, `g6.expected-bytes`), and no golden changed: no committed fixture has a sized
entry or a pool word naming another module's local label. Measured with `bench/tools/objdiff-classes.ts` (all six, the
map given), gated under D34 as amended: fe7j 7, klonoa 1, pokeemerald 12, sa2 1, sa3 4, tmc 25 (romlift's own
spelling before this step, classed the same way: 7, 1, 12, 1, 8, 26); uncompared 0, 130, 2, 0, 0, 0; every class but
`unnamed-target` (D34 as first written) 21, 135, 196, 2,664, 1,658, 50. What stays gated depends on what the
reference's source chose and the ROM does not hold: a relocation against a symbol with a negative addend or one past
its ELF size (`gClassData - 84` where romlift names `gCharacterData + 13072`, `gHUD + 52`), and the `.hword 0x0` the
base adds after `MP2K_event_rept` (`ply_rept`). The per-class counts, before and after, are in phase-6.md, Q6 and Q15.

**Rejected.** Keeping the plain value where the reference holds a constant (which spelling the source chose is not in
the ROM; the printer follows the model's sizes, and the classifier checks the word); counting an `unnamed-target`
under the ceiling (D34 reports it); a ceiling per class (the owner named a count per tuning ROM).

## D103. Phase-6 landing, the owner's answer of 25 October 2026: the checks run locally

**Context.** AGENTS.md ("Phases and Git") merges a phase to `main` only when its closing gate passes and the CI
workflows (`ci.yml`, `printer.yml`, `provenance.yml`, `fixtures.yml`, `packed.yml`) have run on the phase's pull request,
and a job GitHub refuses to start is not a pass. GitHub may refuse to start the jobs (billing).

**Decision.** In the owner's words (Bruno Macabeus, 25 October 2026): "You don't need to wait for my review. You can
land phase 6 normally. Just run the checks locally". Applied to phase 6 only: if GitHub refuses to start the pull
request's CI jobs, the checks those jobs run are run locally instead, recorded in phase-6.md, and the pull request is
merged without waiting for the owner's review. Every command of phase-6.md's closing gate still has to exit 0 in a
fresh worktree at `landed` 6 first (run 5, phase-6.md).

**Consequences.** The rule of AGENTS.md stands for later phases; this answer replaces it for phase 6's merge alone.

**Rejected.** Waiting for the owner's review or for GitHub to start the jobs (the owner said not to).

## D104. Phase-6 fix round 5: the review of fix round 4 (`3befe08`)

**Context.** The review of fix round 4 raised one major and fifteen minors (phase-6.md "Review", fix round 5). The
major (correctness-o0-1): `g4.toml-mutations`' add-override edit, as D98 d applied Q11, does not change the model
(D98 d, corrected there). Measured on the 54 fixtures with their discover configs: no `code` override without
`runs_at` changes a confirm model. Its seed takes nothing a confirm run does not list (it is only reported), it takes
nothing already listed (the listed seed did), and `placeEntries` gives an extent from it only to a listed entry the
analysis did not take, which happens only inside a `data` override. A `data` override over the deleted F changes
nothing either (0 of 54 fixtures): the unlisted bytes are a data chunk without it.

**Decision.**

- (a) **The add-override edit is a `data` override that changes the model** (Q11 option (a), the owner's words "the
  add-override edit must be one that changes the model", which name no override kind). The edit takes a found function
  F that `[functions]` lists (no label) with a pool word at or past its code end inside its extent, and adds a `data`
  override from the first such word to the end of F's extent, F still listed. A confirm run ends every extent at the
  first data override after its entry (`facts.ts extentEndOf`), so F's extent ends there and the words become a chunk of
  their own. The gate keeps the edit only when the model `buildModel` builds from the edited config's confirm run
  differs from the original config's in its functions' extents or its chunks (at most 32 candidates per target), and
  requires `generate` to warn no `W_OVERRIDE_IGNORED`, the link to reproduce the SHA-1 and `make` to exit 0, as every
  legal edit; at least one target must take it. Measured on the ci tier: 243 legal edits, add-override 54 (every
  fixture), 215 illegal. D98 d's objection to a data override over a whole function (a caller's `bl` would name data)
  does not apply: the override covers pool words, which were data already, and no instruction. The gate's header,
  D98 d and phase-6.md Q11 say so. The gate gains the call `buildModel` (core/model, exported by `romlift`).
  **Recorded at fix round 6 (D105 b):** since this edit, no gate exercises a `code` override without `runs_at`;
  architecture §6.5 and phase-6.md "Known limitations" say what such an override does (only the extent `placeEntries`
  gives a listed entry the analysis did not take).
- (b) **The owner's ceilings are pinned** (gate-honesty-o0-1, correctness-o0-4, architecture-o0-7; D102 d). The owner
  said a ceiling "may be lowered, never raised, without the owner"; nothing checked it. `g6.objdiff` now holds
  `OWNER_CEILINGS` (fe7j 7, klonoa 1, pokeemerald 12, sa2 1, sa3 4, tmc 25) and fails on a committed ceiling above
  its pinned value or a ROM without one; `lowerCeilings` refuses a measured ROM that has no ceiling; a tuning ROM
  whose readable build does not link fails the gate. Each tightens the gate the owner authorised for Q6 and Q15 toward
  his own rule; none changes a threshold. **Corrected at fix round 6 (D105 e):** the last one changes the gate's
  scope: a tuning ROM whose readable build does not link was a note and now fails the gate (the roadmap read "every
  tuning ROM that links"); it follows the owner's per-ROM rule ("the gated count per tuning ROM … any count above its
  ceiling fails"), and roadmap.md now says every tuning ROM must link.
- (c) **One pass rule for objdiff** (gate-honesty-o0-2, architecture-o0-3). `ObjdiffVerdict.pass` ("no gated
  difference"), which no gate read and which was false on all six tuning ROMs while `g6.objdiff` passed, is removed:
  the ceiling is the one rule. The fixture tests assert `classes.gated`. The verdict classes each difference once
  (`countClasses` over one classed array, read by the counts and the gated examples).
- (d) **An override a confirm run only reports is ignored** (correctness-o0-2). `appliedOverrides` no longer counts a
  code override whose seed only gave an unlisted finding, so `generate` warns `W_OVERRIDE_IGNORED` for it, naming the
  unlisted start and `analyze --update`, beside `W_UNLISTED_FUNCTION`.
- (e) **One R_ARM_ABS32 rule** (architecture-o0-1). `foundation/asm/relocation.ts abs32Word` computes (S + A) | T.
  The assembler layout reads it for every data value (its resolver now returns a symbol's address and whether it is a
  Thumb function, `SymbolValue`, instead of a value with the Thumb bit added), core's `linkedWordOf` and the bench's
  classifier read it (through `romlift`). Before, the layout computed (S | T) + A: `.4byte F + 3` laid out to F + 4
  while ld writes F + 3 (measured with binutils 2.45.1: F + 3, F + 4, F - 1 give 0x08000003, 0x08000005, 0x07FFFFFF).
  No emitted file reached the difference (the printer never spells a Thumb function with an odd addend that differs),
  so no byte changed; the layout's unit test that expected (S | T) - 1 for `Func - 1` now expects ld's word.
  **Corrected at fix round 6 (D105 a, architecture-o1-1):** the sentence before is wrong. The jump-table printer still
  found its addend by the old rule and printed `Func - 1` for an even entry whose target is a Thumb function, which ld
  links to S - 1; a legal TOML edit (an inner label at a case target of table-jump-hoisted) reached it, and since this
  decision the layout refuses it at `generate` (`E_SELF_CHECK_TEXT`). D105 a gives the table printer the one rule.
  Also recorded then (architecture-o1-4): the public `LayoutInput.resolve` (`romlift`, api/verify.ts) now returns
  `SymbolValue | undefined` instead of `number | undefined`, an API change of romlift's unpublished 0.0.0, which is why
  `abs32Word` and `SymbolValue` are exported from the public root.
- (f) **One lookup of a sized entry's label** (architecture-o0-5). `resolver.ts entryLabelOf` (the label named as the
  entry at its run address, not local) is the `entryLabel` of all three readers of `wordNameOf`; `labels.ts` reads the
  candidates already built, through the run address's load address, instead of the config's map keyed by load
  address. Byte-neutral today (a `runs_at` entry's addresses are RAM, which no data word in a data module names).
  **Corrected at fix round 6 (D105 c):** the run-to-load conversion could not change any model `buildModel` accepts,
  so no test could hold it; `labels.ts` now looks the candidates up at the entry's address, which is what the printer
  reads.
- (g) **The emission rule assembled and linked in `npm test`** (architecture-o0-6). `test/unit/emit/sized-entries.test.ts`
  gives three fixtures one sized entry each (a `[symbols]` entry a pool word of another module points inside; a
  TOML-sized Thumb function with an odd word inside it, printed `name + 4`; one with an even word, never printed
  `name + n`) and requires each tree to pass the text-layout check and link to its SHA-1 with binutils. No gate's
  config has a sized entry (every gate tree is `configFromDiscover`'s), so no gate is changed for it. **Corrected at
  fix round 6 (D105 f):** only the ci tier's configs have none (`init` places no signature on the synthetic
  fixtures); the real-tier gates build `init`'s configs, which hold signature sizes and tables (27 `size =` entries on
  Klonoa), so the real tier exercises the rule. No gate needed a change either way.
- (h) **Recorded, not changed** (correctness-o0-3, correctness-o0-5, architecture-o0-8): phase-6.md "Known
  limitations" records that the ci tier's only `runs_at` target of `g6.expected-bytes` has every symbol at offset 0 of
  its module, that a sized entry drops the default-named `gUnk_` labels inside it (C that names one stops linking,
  loudly, at `make`), and that the frozen `g4.c-data-fails-loud` header still quotes the C-data assertion's old text
  (the owner did not authorise editing that file; its pattern matches the new text).

**Consequences.** `npm test` 2,865 tests pass (new or changed: the unlisted code override in `model.test.ts`, `entryLabelOf`, the layout's
(S + A) | T case, the sized-entry link test; the ceiling and verdict tests rewritten). The closing list ran again in a
fresh worktree at `d66d802` (phase-6.md, run 6): all 20 commands exit 0; `g4.toml-mutations` takes the data-override
edit on every target (ci 54 of 54, real 60 of 60: 273 legal edits, 239 illegal); `g6.objdiff` at the pinned ceilings.

**Rejected.** Writing the add-override question to the owner again: his answer names the edit and the property, not
the override kind, and the data override satisfies both on every fixture. Keeping the nominal code-override edit (it
changes nothing). Moving the ceilings into the gate file alone (the baseline file stays what `--write-ceiling` lowers;
the gate pins the maximum).

## D105. Phase-6 fix round 6: the review of fix round 5 (`553a922`)

**Context.** The review of fix round 5 raised two majors and fourteen minors (phase-6.md "Review", fix round 6; two of
the minors, gate-honesty-o1-3 and correctness-o1-5, are recorded empty scope checks). The first major
(architecture-o1-1): D104 e left two R_ARM_ABS32 rules. The jump-table printer found its addend as `stored -
wordValueOf(label)`, the inverse of the old (S | T) + A, so an even entry whose target is a Thumb function printed
`Func - 1`, which ld links to S - 1. Reproduced on table-jump-hoisted with `0x0800013C = { name = "CaseA", label = true }`
(a case target of sub_08000108's table): at `553a922` `generate` exits 3 (`E_SELF_CHECK_TEXT … line 17: the file lays
out 0x3b where the ROM holds 0x3c (at 0x08000124)`), at `3befe08` it exited 0 and the link failed the SHA-1. The second
(architecture-o1-2): architecture §6.5 still gave the phase-4 override semantics.

**Decision.**

- (a) **One rule for jump-table entries** (architecture-o1-1). `resolver.ts addendTo(label, word)` is the addend from
  the word the label links to, kept only when `linkedWordOf(label, addend)` (abs32Word) gives the word back, so a Thumb
  function names an odd word with addend 0 and never an even one. `print/table.ts tableEntryOperand` prints the
  preferred visible label at the target that `addendTo` accepts, else the stored value. `labels.ts` gives an even
  entry's target that only Thumb functions name its local label, extending the `adr` rule (D72 c), and the label scopes
  reference the label the entry prints. On the repro the entry prints `.4byte _0800013C`, `generate` exits 0 and
  `verify --link` gives `d3ff0e07…`, the fixture's SHA-1. `test/unit/emit/table-function-target.test.ts` holds that case
  (the model's two labels, the spelling, the text-layout check, both printers' links); `table.test.ts` expects the
  stored value where it expected `Case - 1`. No committed tree changes: an even entry at a Thumb function never linked
  before, so no fixture or tuning ROM had one.
- (b) **Architecture §6.5 gives phase 6's override semantics** (architecture-o1-2, correctness-o1-1). A `data` override
  is claimed as data and ends every extent at it; a `code` override seeds `seed.override`, which a discover run takes
  and a confirm run only reports as unlisted, its one confirm effect the extent `placeEntries` gives a listed entry the
  analysis did not take. phase-6.md "Known limitations" records that a code override without `runs_at` changes no
  `generate` model on its own and that no gate exercises one since D104 a (noted there). The switch of the gate's edit
  to a data override stays the reading of Q11 both reviewers accepted.
- (c) **A sized entry's label is looked up at its address** (architecture-o1-5). D104 f's run-to-load conversion in
  `labels.ts candidatesOf` changed no model `buildModel` accepts: only a word of a ROM data module is asked about, a
  function's entry holding one is outside every run range (`modules.ts runAddresses` refuses a run range overlapping
  the cartridge), where run equals load, and a symbol's candidate is keyed by its own address. So no test could hold
  it; the lookup now reads the candidates at the entry's address, what the printer reads. `model.test.ts` adds a
  TOML-sized function of a `runs_at` module whose pool word prints `RamFunc + 4` at the run address;
  `sized-entries.test.ts` runs the text-layout check without binutils and skips only the link.
- (d) **`W_OVERRIDE_IGNORED` names the reason that applies** (correctness-o1-2). For a code override: its start is
  listed (the override is redundant and can be removed), a confirm run reported its start unlisted (list it, `romlift
  analyze --update` proposes it, after which the override is redundant), another rule started a function there, or its
  seed added no function and it gave no listed entry its extent. Measured on table-jump-hoisted: with `0x080001A8`
  unlisted and a code override there the warning says to list it; after `analyze --update --write` it says the
  override is redundant. `model.test.ts` covers the four reasons.
- (e) **`g6.objdiff`'s scope is recorded** (architecture-o1-8). D104 b's last tightening, a tuning ROM whose readable
  build does not link fails the gate, changes the gate's scope (roadmap.md read "every tuning ROM that links"); it
  follows the owner's per-ROM ceiling rule, so no owner question is needed. D104 b and roadmap.md say so. The gate's
  `judged === 0` check, which could fire only without datasets, is now "no tuning ROM dataset to judge", within the gate
  edit the owner authorised for Q6 and Q15.
- (f) **Records corrected** (gate-honesty-o1-1, o1-2, correctness-o1-3, o1-4, architecture-o1-3, o1-4, o1-7). Run 5's
  `g4.toml-mutations` cell and verdict carry a note that D104 a superseded them; run 6's window is 03:01 to 04:43;
  D104 g, the fix round 5 row and `sized-entries.test.ts` say "no ci-tier gate's config" (the real tier builds
  `init`'s configs, 27 `size =` entries on Klonoa); `relocation.ts` names the public `romlift` export, and D104 e records
  the public `LayoutInput.resolve` type change and its own wrong sentence; fix round 3 had 10 findings (1 major, 9
  minor), of which eight were carried and one became Q16 (phase-6.md, D97, D99).
- (g) **Absence is read once in the shell** (architecture-o1-6). `readInitDir`, `readDigests`, the C-text and rename
  reads of `read-inputs.ts` and `disk-state.ts readOptionalText` read absence through `isAbsentError`; `init` into a path
  under a file now fails at the write (`E_IO_WRITE … ENOTDIR`) instead of the read. Only `apply-writes.ts`' removal of a
  file takes ENOENT alone as already gone; `shell/index.md` says so.

**Consequences.** `npm test` 2,876 tests pass. No gate threshold changed, no golden moved. The closing list ran again in
a fresh worktree at `74aa225` (phase-6.md, run 7): all 20 commands exit 0, the gate counts and ceilings as run 6.

**Rejected.** Moving `abs32Word` to `romlift/internal` (architecture-o1-4's other option): the public
`LayoutInput.resolve` returns a `SymbolValue`, so the rule that reads one belongs beside it. A test that holds D104 f's
conversion on an input `buildModel` refuses.

## D106. Final review, fix round 1: the review of the six phases (`0ccc5a0`)

**Context.** The final review of the landed project (main at `0ccc5a0`, tag `phase-6`) ran a clean clone through the
README, a new user through init, setup and the commands, the gates, the architecture and the documents against the
plan, and raised 15 majors and 32 minors (docs/final-review.md, which records every disposition). The majors that
asked for code: the README's first command fails (romlift is not on npm), signature naming cannot work from a clone or
the package, `bench run` silently drops the signatures family, `bx pc` veneers become 4-byte C modules, the verify
composition lives in the CLI (against D36), the plan's scaffold headers are missing, and `[signatures] libraries` does
nothing.

**Decision.**

- (a) **The verify composition is core's and the shell's** (architecture-1). `core/workflow/verify.ts` decides which
  toolchain checks run, whether they run (not while a self-check or the model fails), with which units, and the report;
  `shell/project/verify-run.ts runToolchainChecks` carries the plan out and is exported from `romlift/node`. The CLI's
  edge row lets it take values from only the api barrels of reading, formatting, codecs and doctor, types from any
  (architecture §2), and a mutation case proves the checker refuses another.
- (b) **The package ships no signature spec** (clean-clone-2, docs-and-plan-2, end-to-end-user-2). A spec names bench
  datasets the package does not ship, so `signatures build` cannot work from an installed package; `files` drops
  `signatures/specs/`. `W_SIGNATURES_ABSENT` says files are not shipped and that a build needs a source checkout and the
  reference decomp checkouts under `ROMLIFT_BENCH_ROOT`; an unreadable reference and an unknown dataset say the same.
  Shipping built files stays the owner's (D40, architecture §12 item 1). Rejected: shipping built files now, which
  reopens D40 without the owner.
- (c) **`[signatures] libraries` limits the files a run uses** (docs-and-plan-4). `analyze --update` uses only the built
  files of the libraries the key lists (all when absent); `init` keeps writing the libraries it placed. Rejected:
  dropping the key, which `init` writes in every project with signatures.
- (d) **The scaffold writes `include/global.h`, `include/gba/types.h` and `include/gba/io_reg.h`** (docs-and-plan-1):
  the plan's table promised them. Written once and the user's; the C stubs do not include them, so a project may
  replace them (the reconciler tests that lay out their own headers remove them first). Rejected: recording their
  absence, since every decompiled function needs the types.
- (e) **Tool configs** (docs-and-plan-5). `decomp.yaml` always carries `tools.asmlift` (decided 16 October 2026: asmlift
  reads nothing else, and an unused block costs nothing); Mizuchi's config is deferred, with no request flag, until a
  project asks; Transmuter's block stays open (architecture §12 item 8). plan.md's "written only on request" is
  annotated.
- (f) **The Map iteration rule's scope is stated as enforced** (architecture-3). §4.4 names the five scopes the checker
  enforces; elsewhere iteration over sorted or sorted-filled input is a convention. Rejected for this round: widening
  the scope and rewriting the 21 sites, each deterministic today.
- (g) **A Thumb `bx pc` stub is assembly-only** (end-to-end-user-3). `asmOnlyReasons` gives a Thumb function with a
  veneer (`walk.bx-pc-veneer`) the reason `mode-switch`, so the stub joins its ARM half, and a run of veneers, their nop
  orphans and their ARM code is one `asm_<ADDR>` module: klonoa's thunks go from eleven 4-byte modules to one (15
  modules with signatures). The analysis' function boundaries are unchanged (still a 2-byte Thumb function and an ARM
  function), so no score moves; the bx-pc-veneer and adr-label-and-data goldens move one module start, and the zero pad
  before a stub now ends the C module before it, so the pads kept at a `c` module's end under the owner's Q8 rule (D79
  a) are 13, not 11 (klonoa 0x08051BA2 and one on fe7j; `test/local/padding-orphans.test.ts`). Rejected: one function
  spanning both modes, which changes the analysis, the model and the printer. **Recorded at fix round 2 (D107 e):** the two fixtures
  no longer offer `g4.toml-mutations` a place for `move-start` or `split-module`, so its legal edits fell from 273 to
  269 on the real tier and from 243 to 239 on the ci tier.
- (h) **Signature warnings a user cannot act on are folded** (clean-clone-6, end-to-end-user-16). `W_SIGNATURE_AMBIGUOUS`
  is one line per version, saying when the version placed nothing (the library is likely not linked);
  `W_SIGNATURE_DROPPED` is not raised for a version every placement of which another version of the same library took
  first.
- (i) **`src/*.c` fragment includes resolve lexically** (architecture-7): the cpp-exact resolution of D89 a is for
  headers; `resolveInclude` keeps popping `..` textually for a fragment, recorded rather than changed.
- (j) **Smaller fixes**: `romlift --version`; the generated Makefile names `$(ROMLIFT_CLI)` and stops with a message
  without `baserom.gba`; setup.sh prints the `ROMLIFT_CLI` remedy when npm cannot install romlift; init skips the npm
  lock step while `ROMLIFT_CLI` is set; a project without its ROM says how to get one, `generate --rom` warns
  `W_PROJECT_ROM_ABSENT`, and `verify`, `model` and `explain --rom` inside a project warn `W_PROJECT_CONFIG_IGNORED`;
  `bench run` refuses to write an artifact without the signatures family the committed one carries; hex through
  `hexSize`, enforced by the checker; §9.1's code table regenerated and tested against the `codes.ts` files; shared
  `codeEnd` and placeholder helpers; `readTextIfPresent` for the lock and the corpus inputs; dead exports removed.

**Consequences.** Every phase gate runs again (docs/final-review.md, "Gate results"). What stays open is listed in
roadmap.md "Carried past phase 6" and asked of the owner in docs/final-review.md.

## D107. Final review, fix round 2: the review of fix round 1 (`a1a4328`)

**Context.** A second review pass over main at `a1a4328` (fix round 1 merged) re-ran a clean clone, a new user's
session and the whole closing list, and raised 1 blocker, 1 major and 11 minors (docs/final-review.md, "Fix round 2").
The blocker: the closing list failed in a fresh clone because `g3.speed-budget` measured sa2's analysis at 795.3 ms
against its `g2.speed` limit of 788.0 ms (100.9%), with `g1.provenance` and `bench provenance` failing on that record;
sa2 had run at 94 to 101% of its limit since phase 3 (D73), with no code regression found (fix round 1, gates-2). The
major: `bench run` without the PoC's dumps wrote tmc's row with no PoC reference, kept the gate record and exited 0.

**Decision.**

- (a) **sa2's margin is restored by result-neutral speed changes, not by a gate or baseline change** (gates-r1-1). A
  profile of sa2's analysis showed per-instruction work the result does not need: `insnAligned` took `%` of every walked
  pc (now a mask, exact for the non-negative integer addresses it is asked about); `factFrom` built a new span object per
  instruction while merging code spans (now one per merged run); `claim()` built a `ClaimEdit` per instruction (now
  `writeSpan` with the same `touch` per instruction, and an instruction's few bytes stored without a native fill);
  `claimRuns` scanned the ROM-sized claim array byte by byte (now four equal claims at a time through a `Uint32Array`
  view). The analysis digest (sha256 of the canonical result) of all six tuning ROMs is unchanged. `bench speed --only
  sa2` measured 728.3 ms of a 746.8 ms limit (97.5%) before and 610.0 to 624.9 ms of 751.0 to 769.4 ms (81%) after, at
  load average 2 to 3. `g2.speed`, its 1.5 ratchet, `bench/baseline/speed.json` and `g3.speed-budget` are unchanged;
  re-measuring the baseline stays the owner's (O1).
- (b) **`g3.speed-budget` keeps failing on a non-zero `bench speed --json` exit** (gates-r1-2, not changed). The exit
  is 1 whenever a ROM exceeds the `g2.speed` limit, so one slow sa2 run fails both speed gates. Judging only the 3 s,
  10 s and 15 s budgets needs the gate file to read the JSON whatever the exit code, or `bench speed --json` to exit 0
  over the ratchet, which `test/unit/bench/speed.test.ts` pins as 1 and which `g3.speed-budget`'s header states as its
  contract: a gate change, the owner's (D73 c). Asked as O5; (a) removes the trigger for now.
- (c) **`bench run` refuses to write without a committed row's PoC dump** (clean-clone-r1-1). When the committed
  artifact's row of a tuning ROM has `poc.source` `dump` (tmc, D60) and `bench/.local/poc/<rom>/scored.json` is
  missing, writing `bench/results.json` is refused, naming the file and `npm run export-poc -- --mode scored`; a `--json`
  run is not refused. AGENTS.md's real-tier prerequisites and `bench run` rows name the four `export-poc` modes.
- (d) **Smaller fixes**: `E_RENAME_UNKNOWN` of a default name of the project's model names the `[symbols]` entry to
  add first (end-to-end-user-r1-2); `W_SIGNATURE_POINTERS` is not raised for a version that kept no placement while
  another version of its library is placed, as D106 h treats `W_SIGNATURE_DROPPED` (end-to-end-user-r1-4; klonoa's
  m4a@2004 `gMPlayJumpTableTemplate` line is gone); `W_LIBRARY_MODULE_DROPPED` names one range, the one the module
  border check read, and says when it adds the region's trailing pad (end-to-end-user-r1-5); `romlift model`'s text
  prints `-` as the compiler of an asm or data module, while the `--json` header keeps the model's field, a public
  schema (end-to-end-user-r1-6); the README exports `ROMLIFT_CLI` before `init`, so init skips the npm lock step
  (end-to-end-user-r1-3); the project README says the CI workflow cannot build until romlift is published
  (clean-clone-r1-2); AGENTS.md's Environment table gains `ROMLIFT_SIGNATURES`, `ROMLIFT_AGBCC` and
  `ROMLIFT_AGBCC_COMMIT` (clean-clone-r1-3); the README's signature loop stops with `|| exit 1` (clean-clone-r1-4).
- (e) **D106 g cost `g4.toml-mutations` coverage** (gates-r1-3, recorded). Since the `bx pc` stubs left the C modules,
  the bx-pc-veneer and adr-label-and-data fixtures hold no `c` module that `move-start` or `split-module` can edit: the
  real tier's legal edits went from 273 (move-start 48, split-module 48) to 269 (46, 46), the ci tier's from 243 to 239
  (move-start 40, split-module 40). Extending the bx-pc-veneer fixture with a `c` module after its veneers is a fixture
  rebuild and its goldens, carried.
- (f) **D69 d's raw `adr r0, X + 1` is avoidable** (end-to-end-user-r1-1, recorded and carried). D69 d holds that no
  label lies at an odd address, but the m4a mixer's two ARM `adr r0, X + 1` need none: `adr r0, <label> + 1` with a
  label at X assembles to the same word (arm-none-eabi-as 2.45.1: `e28f0001`), and klonoa's `SoundMainTail.s` has
  `_0804F698` in the same chunk. Printing it needs a `label + 1` form of the ISA's `target` operand (format and parse),
  `adrResolverFor` accepting a label at target − 1 for an odd ARM target, a local label at X where only a Thumb
  function label lies (whose link value is X + 1 and which GNU as offsets under interworking, D72 c), the text-layout
  check and the corpus; carried, since it changes the foundation's instruction syntax for two instructions.
- (g) **Not changed**: g2.held-out's waived family conditions (gates-r1-4) stay open until a fresh-family pair is
  sealed (O3).

**Consequences.** Every phase gate runs again (docs/final-review.md, "Fix round 2"). sa2's `g2.speed` headroom is
about 19% at ordinary load instead of 0 to 5%; the gate, its limit and the baseline are as the owner left them.

## D108. The CLI keeps the five commands a project's user runs, and CI runs on Linux only; the owner's words of 4 November 2026

**Context.** After the final review the CLI had ten commands. Only five are what a user of a generated project runs, and
only those five are named by the scaffold (`AGENTS.md`, `Makefile`, `setup.sh`): `init`, `generate`, `rename`, `analyze
--update` and `explain`. The others were used by the gates, the bench and the repository's own docs, never by a project:
`verify` ran the self-checks `init` and `generate` already run and an `as`/`ld` pass that `make` repeats; `model --json`
printed what `romlift.toml` and the tree already show, read only by gates; `analyze <rom>` was the harness of
`g2.determinism`, and its `--disable` duplicated `bench run --disable`; `signatures <rom>` was used by nothing but its own
test and `g4.cli-contract`; `signatures build` needs a romlift source checkout and the reference decomps, so it cannot
run from the package; `doctor` overlapped `setup.sh`'s toolchain check, and its `R_ARM_THM_JUMP11` probe tested a
cross-object `b` that D15 rules out; `scaffold --diff` compares against templates of a version romlift has not
published.

**Decision.** The owner kept `init`, `generate`, `rename` and `explain`, renamed `analyze --update` to `update` ("Let's use
`romlift update`"), dropped `doctor` and `scaffold --diff` ("Drop them"), and for the rest followed the review's
suggestion with no code, documentation or compatibility kept for a removed command ("Follow your suggestion. Do not keep
documentation or any code for the removed commands, don't do backward compatibility"):

- (a) **Removed**: `verify`, `model`, `analyze <rom>` (with `--disable`), `signatures <rom>`, `doctor`, `scaffold --diff`,
  their command files, the per-component command lists (`cli/commands/lists/`, D43's pattern for parallel phases), the
  workflow and shell code only they used (`core/workflow/doctor.ts`, `shell/toolchain/doctor.ts`,
  `core/workflow/scaffold-diff.ts`, `signaturesOnRom`, `discoverTuned`, `disabledTuning`, `parseRuleIds`), their tests,
  and `g1.doctor`. The corpus threshold `corpusOk` moved from `core/workflow/doctor.ts` to
  `foundation/corpus/threshold.ts`, where the corpus run and `npm run corpus` read it.
- (b) **Renamed**: `analyze --update [--write]` is `update [--write]` (`commands/update.ts`); its workflow is
  `core/workflow/update.ts`, `updateProject`.
- (c) **Moved**: `signatures build <spec>` is `npm run signatures -- build <spec> [--out <dir>] [--json]`
  (`bench/tools/signatures.ts`, over romlift/node's `buildSignatures`), a maintainer's tool like `npm run fixtures`.
- (d) **The checks stay; the gates call them through romlift/node.** `g3.self-check`, `g3.text-layout`, `g3.link` and
  `g3.raw-link` run `generateFromRom` and `runToolchainChecks` in process (`test/gates/verify-rom.ts`);
  `g2.determinism` runs `encodeAnalysis(discover(rom))` in two child processes with the varied environment;
  `g6.expected-bytes`, `g6.ram-code-mapped` and the local `objdiff-json` and `ram-code` tests read the project's model
  through `readProject`, `confirmProject` and `encodeModel`; `g4.toml-mutations` drops its `verify --link` step, since
  `make` already ends at the SHA-1; `g4.packed-e2e` drops its `doctor` run; `g4.cli-contract` requires exactly the five
  commands. `encodeModel` stays: it is the model goldens' format. `bench large-rom --bin` measures `explain --rom`,
  `init`, `generate` and `update`.
- (e) **CI on Linux only** ("Remove from GitHub Actions the `macOS` job. Keep only Linux"): `ci.yml`, `packed.yml` and
  `fixtures.yml` lose their macOS matrix entry and `printer.yml` its Homebrew binutils job; the digests job compares the
  two Node versions' files (`--expect 2`).
- (f) **The scaffold** names `update` and `explain` in its `AGENTS.md` command table and no longer names `scaffold --diff`.

**Consequences.** The `romlift` bin has five commands. The CLI's NDJSON contracts of `verify --json`, `model --json`,
`analyze --json`, `doctor --json` and `signatures <rom> --json` are gone; `encodeModel` (`romlift/model-json@1`) remains
in the API. The corpus runs in CI with one binutils build (Ubuntu's apt), so an encoding that differs on another binutils
is found only by `npm run corpus` run with it or by `make`; the Linux/macOS byte-identity comparison of D30 is gone
(the tool still supports macOS, untested in CI). The phase records (docs/phase-*.md, docs/final-review.md, the
roadmap) and the decisions before this one describe the commands as they were and are not rewritten.

**Rejected.** Keeping the removed commands as maintainer commands of the bin (they would ship in the package for no
user). Replacing `doctor`'s probe with an `R_ARM_THM_JUMP8` one (the owner dropped `doctor`). An `analyze` alias for
`update` (no backward compatibility, the owner's words).

## D109. Module borders inside assembly-only runs, and hand-written sources (`[[modules]] source`); the owner's words of 4 November 2026

**Context.** Dogfooding romlift on a new project (Klonoa 2, kl2dct) mirrored the original developers' files for
hand-written ARM code: kleod's `heap_arm.s` at 0x080001D0 and `rand_arm.s` at 0x08000278. `generate` refused the second
module's start with `E_MODULE_BORDER` while nothing crossed it: no short branch, no PC-relative load or adr. The only
reason was D20's third border rule, no border strictly inside a run of consecutive assembly-only functions (here nine
ARM functions, 0x080001D0 to 0x08000318), and the message did not say so. That rule was module inference's default (one
asm module per run) turned into legality. A border needs only what rules 1 and 2 give: a word-aligned chunk start (`ld`
word-aligns every object) that no short Thumb branch and no PC-relative load or adr crosses (D63). Every other reference
across it is a relocation `ld` resolves (ARM `b` and `bl`, Thumb `bl`, `.4byte` words), and code that falls through or a
`bx pc` that jumps to the next word runs the same bytes, since the modules link back to back. The project also had no
home for a hand-written source: romlift owns `asm/`, and the only way to build a module from a user's file was an explicit
Makefile rule (`generated = false` keeps romlift's own files, under `asm/`, which is gitignored).

**Decision.** The owner dropped the rule for ARM and Thumb functions alike ("What about dropping rule 3, for both ARM and
Thumb functions?", then "Go ahead, and merge once CI passes"), and chose a TOML key for hand-written sources over a
directory convention or explicit Makefile rules ("A toml key"):

- (a) **Borders** (`core/layout/borders.ts`): a legal border is a word-aligned chunk start that no short Thumb branch and
  no PC-relative load or adr crosses; the assembly-only check is gone. `CodeLayout.asmOnly` stays, for module inference,
  which still proposes one asm module per run, so `init`, `generate` and `update` write what they wrote before. A start
  below the data start that is no legal border is refused with its reason (`BorderRule.why`): not word-aligned, no chunk
  start, or the first short branch or PC-relative load that crosses it, by site; `E_MODULE_BORDER` carries it.
- (b) **`[[modules]] source = "<path>"`**: an `asm` module builds from a hand-written assembly file the user owns.
  romlift writes no file for the module (no `asm/<module>.s`, no chunk files, no objdiff target; `generate` deletes
  those it wrote before), `moduleSource` is the path, and `modules.mk` holds the module's build rule (the asm unit's
  recipe with the source as its prerequisite) and `SOURCE_build/<module>.o`, which the scaffold Makefile's stale check
  reads (`OBJ_SOURCE`); the rule lives in `modules.mk` so a project whose Makefile `init` wrote earlier builds it too.
  The file must define, globally, every label of the module the rest of the tree names, in `.text`; `make` names a
  missing one. The key is syntax in the config; the model refuses (`E_MODULE_SOURCE_INVALID`, the module then building
  as generated) a source on a module that is not `kind = "asm"` or is `generated = false`, a path that is not a relative
  `.s` path of letters, digits and `_ . + -` with no segment starting with a dot, one under a tool-owned root (`asm/`,
  `data/`, `expected/`, the generated files, moved to `foundation/util/project-files.ts` for it) or `build/`, and one
  that another module already names. `update` keeps the key.
- (c) **`rename`** edits the hand-written sources too: the shell reads each module's `source` as a text, and
  `core/reconcile/rename-asm.ts` renames its GNU as symbol tokens (never one in an `@`, line-opening `#` or `/* */`
  comment, a string, a character constant, a number, a local label or a longer symbol).
- (d) **Proof and gates.** Before landing, every asm module of every committed fixture and of the six tuning ROMs was
  split at every legal start inside it at once (pokeemerald 12, fe7j 20, klonoa 12, tmc 20 of which 7 inside runs, sa2 1,
  sa3 1, ten fixtures 1 to 4), and the tree passed the self-checks and the assemble check and linked to the ROM's SHA-1.
  `g4.toml-mutations` gains a `split-asm-module` edit (an asm module other than the header's and crt0 split at a legal
  start, which at least one target must take; last in its kind list, so the other kinds' seeded draws are unchanged),
  and `g4.e2e-fixtures` builds the composite fixture's assembly-only module from the fixture's own `hand.s` through
  `source`, its functions renamed to hand.s's names with `romlift rename`, to the ROM's SHA-1.

**Consequences.** A project can mirror the original split of hand-written code, and keep that code in its own files
under its own names. The proof found a fault D109 does not touch: a module start inside the startup region (pokeemerald
0x08000204 in `crt0`) is legal by the border rule, but both halves claim `asm/crt0.s`, so `generate` refuses with
`E_SELF_CHECK_TEXT` and `E_PATH_CASE_COLLISION` rather than a border message; it is the same on the commit before this
decision, and is left open.

**Rejected.** Keeping the rule for the other assembly-only reasons (unaligned entry, shared tail, tiled hole, `bx pc`): a
border at a 2-mod-4 entry is not word-aligned, a shared tail's branch is a short branch, and a tiled hole's or a veneer's
bytes run the same in two objects. A directory convention for hand-written files (a path is the user's choice, and a TOML
key names it where the module is). Making `source` imply `generated = false` or combining the two (a module with a
source has no generated file to keep).

## D110. Least extents of unsized work-RAM symbols, and `W_POOL_WORD_PAST_SYMBOL`; the owner's words of 8 November 2026

**Context.** D102 made the printer spell a word inside a named, sized entry `name + offset`, with sizes from `[symbols]`
"where needed". A project's RAM symbols rarely have one: in kl2dct none does, so a pool word 0x39 bytes into
`gUnk_03005220` printed `.4byte 0x03005259`, while the same function loaded `gUnk_03005220` by name. agbcc emits
`.word g+0x39` for `((u8 *)&g)[0x39]`, `(u8 *)&g + 0x39` and a held `&g.f39`, so the number is a relocation whose name
was lost. Downstream the object has two spellings: asmlift refuses such a function, since a symbol and a cast number are
two objects to agbcc (the asmlift coordinator's report of 8 November 2026 counted 33 kl2dct functions with both). The
report proposed sizes in the TOML, sizes from an ELF, an extent running to the next named symbol, and a diagnostic.

**Decision.** In the owner's words (Bruno Macabeus, 8 November 2026), after the proposals were weighed ("Do the romlift
part, and merge once CI passes"): sizes stay the project's to give (proposal 1; an ELF is built from romlift's own
output, proposal 2), and romlift adds what the code proves and a diagnostic, not an extent to the next named symbol.

- (a) **The least extent** (`core/model/extents.ts`, `ModelSymbol.inferredSize`). For a `[symbols]` entry without `size`
  in work RAM (EWRAM, IWRAM; never I/O, never inside a runs_at range), a straight-line constant propagation over each
  Thumb function's code follows the registers a pool load sets to the entry's address, through `movs`, `mov`, `adds`,
  `subs`, `add` (hi) and the constants `movs` and `lsls` build, and records each load or store through them, at an
  immediate or a constant register offset, and each `ldmia`/`stmia`. The largest end of such an access is the entry's
  inferred size, cut at the next named start in work RAM (another `[symbols]` entry, a function's run address, a runs_at
  range) and at its region's end. Registers are forgotten at every branch target, jump-table target and code span,
  after every instruction that does not fall through, and as each row's register effect says (a `bl` clobbers r0-r3,
  r12 and lr). `resolver.ts buildEntries` reads `size ?? inferredSize`, so a word inside prints `name + offset` and the
  label scopes agree. The size is a lower bound: GCC 2.95 has no section anchors, so it never reaches one object through
  another's address, and an access proves the object reaches at least that far; it can leave a word of a larger object
  numeric, never name one past the object's end. No byte changes: `name + offset` links to the same word.
- (b) **`W_POOL_WORD_PAST_SYMBOL`**, one per entry: the functions that load an unsized work-RAM entry also load words past
  its inferred size and before the next named start; the message lists them with their offsets (eight, then a count)
  and says to give the entry a size, or to name them when they are other objects.
- (c) The model JSON's symbol line carries `inferredSize` when set.

**Consequences.** On kl2dct (local checkout `fd6ceb9`), 32 pool words gained names, `sub_0801E528`'s word prints
`gUnk_03005220 + 57`, the tree still builds to the SHA-1, and 16 entries get the diagnostic. The inferred sizes also
expose a misread layout: kl2dct declares `u8 gEntitySlotCount`, while hundreds of accesses reach 0x22 bytes past it
through its address and the word 0x30 past it is a separate pool literal, the shape of a struct whose first member the
project named. ARM code is not read (its rows carry no register effects); nor is the code of a runs_at range.

**Rejected.** An extent running to the next named symbol, or to the end of the region (proposal 3 as written): an
unnamed object after a named one would be named after it with nothing to show, and naming a symbol would move the
spelling of words far from it. Reading sizes from a built ELF or map (proposal 2). Raising the diagnostic per word
(kl2dct's 92 words would be 92 lines).

## D111. Default names for RAM, function labels global unless their name repeats, and a warning for a restored stub; the owner's words of 8 November 2026

**Context.** The kl2dct session reported, after porting 74 functions (`kl2dct-handoff/romlift-feedback.md`, 8 November
2026), what cost it time. Three points are this decision's:

- (1) A work-RAM address got a name only from `[symbols]`, so its pool words printed as numbers (1,163 words, 156
  addresses in kl2dct): C could not name a variable until someone wrote its entry, the two PRs needed about 40 by hand,
  asmlift's C read `*(s32 *)50352084`, and AGENTS.md implied a default RAM label existed.
- (3) 369 of kl2dct's 580 function files opened with `thumb_func_start_local`: a function nothing outside its module
  referenced was module-scoped, so `as` resolved a call to it from its own module with no relocation, while the object
  built from C keeps an `R_ARM_THM_CALL` for a call to a C function. objdiff scored an untouched caller below 100% once
  its callee was decompiled, and asmlift did not read the `_local` macro.
- (6) A decompiled function's chunk file moves to `asm/matchings/` (D92), so an `INCLUDE_ASM` line restored by hand
  failed in the assembler until `generate` ran.

**Decision.** The owner, on the recommendation that ranked them first ("Yes, do 1–3 next, and merge once CI passes"):

- (a) **Default RAM names** (`core/model/symbols.ts withDefaultRamSymbols`, `ModelSymbol.default`). Every work-RAM word
  of a pool that no symbol is at, no sized entry holds (D102, D110) and no runs_at range runs over gets a model symbol
  `gUnk_<ADDR>`, the ROM's default data spelling, so the word prints the name, symbols.ld defines it and the label is
  global. It is no knowledge: the inferred extents of D110 read the config's symbols only, so a default name bounds
  none. The model JSON marks it `default: true`.
- (b) **`rename` of a default data name** (`core/workflow/rename.ts defaultDataAddress`): `gUnk_<ADDR>` that the model
  emits at that address (a ROM data label or a RAM default) and no entry carries renames directly, adding
  `<ADDR> = "<new>"` to `[symbols]` (the patch planner, so every comment is kept) and renaming the identifiers of `src/`
  and `include/` as before. Any other default name still needs its entry first.
- (c) **Function labels** (`core/model/labels.ts uniqueFunctionNames`): a `func` label is global when no label or alias
  of another module carries its name, referenced or not; a repeated name stays module-scoped unless referenced, as
  before (static functions repeat in real decomps), and prints with the `_local` macros. Only the relocations of the
  objects change: every byte links as before. The report's alternative, `.global` in `expected/` only, was rejected: a
  decompiled caller of a function still in assembly would then differ the other way.
- (d) **The restored-stub warning** (`modules.mk`): with C units, make reads the C sources' `INCLUDE_ASM` lines and
  warns, before building, of each whose `asm/nonmatchings/` file is gone while its `asm/matchings/` twin exists, naming
  `romlift generate`. It is in modules.mk, a generated file, so every project gets it at its next `generate`; a warning,
  since a stub inside `#if 0` can name such a file harmlessly. The report's other option, keeping the file under
  `asm/nonmatchings/`, was rejected: that directory is the list of what is left to decompile.
- (e) **`g6.objdiff`'s `default-name` class** (`bench/src/objdiff-classes.ts`), the owner's answer of 9 November 2026
  ("Yes", to counting default names as same-word). The closing run found one new gated difference, on sa2, above its
  ceiling of 1: `OamMalloc`'s pool word 0x030022C8, which the reference relocates as `gOamMallocBuffer - 8` (8 bytes
  before the array, where no object is) and which (a) now names `gUnk_030022C8`. It was a plain value before, the
  same-word `value-for-symbol`; as a relocation to a name outside the reference's symbol it fell to the gated
  `relocation-other`. A relocation whose base symbol is a default data name `gUnk_<ADDR>`, with both sides linking to the
  same word, is now `default-name`, a SAME_WORD class: reported, not gated. A real name outside the reference's symbol
  stays `relocation-other`, and no ceiling changes. Raising sa2's ceiling to 2 was rejected (a number with no rule
  behind it, which would let a real regression through), as was dropping (a).

**Consequences.** On a copy of kl2dct, every RAM pool word prints a name (none is left a number), symbols.ld grows to
222 names, no function file uses a `_local` macro (654 files), a restored stub warns before the assembler's error, and
the tree builds to the SHA-1. The goldens of every fixture change accordingly. A default name can still mislead: sa2's
`gUnk_030022C8` is `gOamMallocBuffer - 8`, which no forward extent (D110) can prove. W_POOL_WORD_PAST_SYMBOL's words now print
as their own default names, and its message says to rename them when they are other objects. A pool word that is a
constant in work RAM's range, never an address, now prints as a name too; its bytes are the same.

**Rejected.** A `romlift symbol add` command (the five commands of D108 stay; the default names and `rename` cover the
need). Default names only for words that a load or store uses as a base (a RAM address passed to a function, a DMA
source, is an address too).

## D112. INCLUDE_ASM selects `.text`, and the data range says why it fails; the owner's words of 9 November 2026

**Context.** The kl2dct session's second report (`kl2dct-handoff/romlift-report-2026-11-09.txt`, after five PRs on
`ad340c3`) found what blocked its first C data range (D92, `data_start`):

- (8) include/include_asm.h emitted `.syntax unified`, the `.include` and `.syntax divided`, with no section. After a
  `const` definition agbcc stays in `.rodata` until its next C function, which a file-scope `asm` is not, so every
  stub between a `const` and the next C function assembled into `.rodata`. Only a module with a data range has a
  `const`, and its size ASSERT was the only symptom: kl2dct's main_4.o had 0xB28 bytes of `.rodata` for a 0x14-byte
  range, three functions and the data. No gate saw it: the c-data fixture's overlay decompiled every function.
- (9) The size ASSERT compares the C's `.rodata` with the range; a range ending in the zeros that pad the next object
  to its alignment can never match, since the padding is the next object's, and nothing said so.
- (10) A `data_start` with no module after it ran to the ROM end (3.86 MB in kl2dct) without a word; AGENTS.md said the
  range lies "in the data at the end of the code", which reads as right after the module's own code.
- (12 a) It asked that `generate` warn of absent signature files, since entries with `from = "sig:…"` would go unchecked.

**Decision.** The owner, on the recommendation (findings 8, 9, 10 and 12 a in one PR; "Follow your suggestion, and
merge the PR fixing them as soon as the test passes locally"):

- (a) **INCLUDE_ASM** (`foundation/asm/dialect.ts INCLUDE_ASM_HEADER`) wraps each include in `.pushsection .text` and
  `.popsection`, as the report proposed: a bare `.text` would leave agbcc's record of its section wrong, so its next
  `const` would land in `.text`. The stub assembly the checks lay out (`core/model/c-unit.ts`) follows, and the layout
  reader (`foundation/asm/statements.ts`) reads both as no bytes (`.pushsection` only with `.text`). Measured: agbcc
  prints the two lines inside the stub's file-scope `asm` like the others, byte for byte as the unit tests encode it.
  The c-data fixture's overlay keeps its first function as a stub right after the array, so `g6.c-data-ranges` fails
  with the old macro and passes with the new one. A project keeps the include/include_asm.h `init` wrote; kl2dct
  carries the fix already.
- (b) **The size ASSERT's message** adds: "if the range ends in the zero padding before an aligned object, extend it
  over that object, as the original file did" (report option b: the check stays exact). The linker script and its
  check read one function, so they agree; the ROM's bytes are not known there, so the hint is conditional, and
  AGENTS.md explains it.
- (c) **`W_DATA_RANGE_TO_ROM_END`** when no module starts after a data range's start, so it runs to the ROM end; it
  says to end the range with a `data` module. AGENTS.md now says the range may lie anywhere in the data after the code
  and ends at the next module of any kind.
- (d) **12 a is not done**: `generate` reads no signature file. The check of a listed entry that carries `from` is
  `W_LISTED_INVALID` (the validity rules over the code, core/analysis/driver/confirm.ts), which runs with or without the
  files, so a warning on every `generate` would report a gap that is not there.

**Consequences.** Every C module's stub assembly and the scaffold golden change by the two lines; the c-data fixture's
gate now covers a stub after a `const`. The data-range unit tests whose range runs to the ROM end expect the warning.

**Rejected.** Accepting a shortfall below the range end's alignment (report option a): it would pass a size error that
happens to be small. A post-link check that `.rodata_<m>` holds no function symbol: (a) removes the cause.

## D113. No default names in the BIOS's top of IWRAM, and `make expected` after a decompile; the owner's words of 9 November 2026

**Context.** The kl2dct session's fourth report (`kl2dct-handoff/romlift-report-2026-11-09-round4.txt`, on `0e307dc`)
confirmed D111 and D112 and found one regression of D111 (a):

- (13) The default names reached the words the BIOS owns at the top of IWRAM: `gUnk_03007FF0` (the sound info
  pointer, 14 m4a functions), `gUnk_03007FF8` (the IRQ check flags, 9 functions), `gUnk_03007FFA` (the soft-reset
  flag), `gUnk_03007FFC` (the IRQ vector), `gUnk_03007FA0` (the IRQ stack's top). C reaches them through
  `gba/defines.h`'s `SOUND_INFO_PTR`, `INTR_CHECK` and `INTR_VECTOR`, constant casts that agbcc emits as plain pool
  words, while `expected/` now relocated them (R_ARM_ABS32 against `gUnk_…`). The ROM linked the same, but six
  decompiled interrupt handlers of kl2dct no longer matched their targets in an instruction-and-relocation comparison,
  and every m4a or interrupt function decompiled with the standard headers would follow. `g6.objdiff` did not see it:
  the reference decomps use the same macros, and a plain value against a relocation to the same word is the same-word
  `value-for-symbol` class.
- (15) A decompile or a revert rewrites `expected/<module>.s`, since the file it includes moves between
  `asm/nonmatchings/` and `asm/matchings/` (D92, D111 d); the report read AGENTS.md as asking for `make expected` after
  each.

**Decision.** The owner ("Yes, fix it and merge once the tests pass locally"):

- (a) `withDefaultRamSymbols` (core/model/symbols.ts) gives no default name to a word in [0x03007F00, 0x03008000)
  (`foundation/rom/memory-map.ts isBiosIwram`): the default user stack's top, the IRQ and supervisor stacks, and the
  BIOS's words at 0x03007FF0 to 0x03007FFF. Such a word prints as its number, as before D111; a `[symbols]` entry
  there is honoured as any other, for a project that declares one as a variable.
- (b) AGENTS.md says a decompile or a revert changes only the include path of `expected/<module>.s`, not the target,
  so it needs no `make expected`.

**Consequences.** symbols.ld loses the BIOS words' default names; their pool words print as numbers again, and an
interrupt handler written with `INTR_CHECK` matches its target's relocations. A RAM word below 0x03007F00 keeps its
default name, so a game variable placed in the user stack's area still gets one.

**Rejected.** Naming a fixed address only when the project's headers do not `#define` it (the report's other option): it
would make the model read the C headers. A printed comment naming the register: no other pool word carries one. The
report's finding 14 (a `W_POOL_WORD_PAST_SYMBOL` that ends once its first word is listed): the words after it then lie
past a listed symbol, which is the extent rule working; left as is.

## D114. The canonical pass: every reading under the final function set, in both modes; the owner's words of 15 November 2026

**Context.** `g2.confirm-equals-discover` accepted eight tmc functions and four claim runs as a known limitation
(D61 e, g). A reading is taken once, under the function set and the claims of that moment: the walk stops when it
falls into an accepted function, a branch to one or into code another function claimed is a tail exit
(`walk.branch-into-function`), and nothing reads it again. Discover accepts functions one at a time, so code that
several entries share goes to whichever entry is read first; confirm lists every entry from round 0. On tmc,
0x080B255C was read before 0x080B2874 was accepted, so its walk ran through 0x080B2874's code to 0x080B299C, while
confirm, which knows 0x080B2874 from the start, read it otherwise. Measured on the six tuning ROMs, entries strictly
inside another found extent are not a tmc quirk: every ROM has 7 to 9 (the startup piece, the m4a mixer's and
`umul3232H32`'s inner entries, short shared tails), tmc 36 (those, and its hand-written clusters). The ELFs disagree
on what they are: the same m4a inner entries are FUNC symbols in fe7j, klonoa and tmc, and plain labels inside a
sized `SoundMainRAM` in the pret decomps. D8's `resettle` re-read every function with every entry a boundary, which
cut those sized functions at their inner entries and moved the rows; it was reverted.

**Decision.** The owner, after the investigation ("Follow with approach, and update the artifact as soon as you are
done. Merge the PR as soon as the tests passes"):

- (a) **Discovery and extents are separate.** Discovery decides which entries exist and which are inner labels
  (heuristic, and recorded by `init`: every entry in `[functions]`, `label = true` for one strictly inside another
  found extent). The canonical pass (`core/analysis/driver/canonical.ts`), after the passes and in both modes, makes
  every reading a function of the ROM, the entries and the labels only.
- (b) **Labels and boundaries.** In discover mode the labels are the entries strictly inside another function's
  extent, grown to a fixpoint (an entry a re-read extent now covers becomes a label too); in confirm mode, the listed
  labels. Every other entry is a boundary.
- (c) **The canonical walk** (`AnalysisView.isBoundary`, `boundaryBetween`). A boundary function's walk stops when it
  falls into a boundary entry and passes through inner labels; a forward branch is a tail exit when its target lies
  past another boundary entry, whatever the claims say, which is where the source lays the functions out (a shared
  tail belongs to the entry it follows). A backward branch is judged as before (ARM: a tail exit; Thumb: one at a
  boundary entry or into claimed code), the claims being those of the lower entries' final readings, which the pass
  rebuilds in ascending entry order as it reads: so tmc's `__divsi3` still reaches `_divide_by_zero` below it, as on
  `main`. An inner label's own walk is bounded by every entry (the `entry-stub-table` fixture's `SwampFx` is 4 bytes,
  as its ELF size says). `bl` verdicts read the final function set: `bl.self-or-accepted` answers for every entry.
- (d) **Only what may change is read again.** A function is re-read when it is an inner label, a boundary or a label
  lies inside its code, it has a backward branch, a followed branch would now leave, a tail exit would now be followed or would now name a
  function, or a far `bl` targets an entry; a reading of the same shape is kept, with its verdicts' provenance. The
  internal tuning `canonicalSweep: 'full'` re-reads every function; `test/unit/analysis/driver/canonical.test.ts`
  (every fixture, both modes) and `test/local/canonical.test.ts` (the six tuning ROMs) hold the selection to it,
  analysis for analysis. The epoch's readings of entries not accepted, and 'epoch-reuse' carried readings, are
  dropped first. The pass emits no trail event.
- (e) **The gate is strict.** `KNOWN_DIFFERENCES`, its records and its staleness checks are removed
  (`test/gates/confirm-differences.ts`); any differing function or claim run fails, on any ROM. The binding of
  `TMC_AT_D61` stays for the two other tmc scopings (D61 c, d).

**Consequences.** Measured against `main` (`fed7767`): confirm equals discover on all six tuning ROMs (tmc: 8
functions and 4 claim runs differed); on fe7j, klonoa, pokeemerald, sa2 and sa3 no reading changes; on tmc the
entry set is the same and the bench row is identical (precision, recall, extents 8,388 of 8,388, code end, baseline
rows, every byte's claim kind), the extents that move are those of hand-written code with several entries (the
eight, and inner labels whose own extents now run to their cluster's end), and tmc's listed labels go from 36 to 31.
A first version judged a Thumb branch below the entry a tail exit too; it freed 18 bytes of tmc code only backward
branches reach (`_divide_by_zero`, `reset_vel`), which lowered tmc's readability shares (`bench regression`), and was
changed before landing. Every tuning row and the
sealed pair's counts are unchanged; `init` to `make` still gives tmc's SHA-1. The 32 MiB synthetic ROM of
`g3.large-rom` has the same functions and extents and four more files, because the rebuilt claims drop a 2-byte code
claim with no owner that a replaced reading had left. pokeemerald has the same functions and extents and four fewer files: with the claim
rules applied in ascending entry order, four 2-byte pads inside 0x082DEEE2's extent (m4a code), which no function owned,
become its dead code, and the word at 0x082DF034 a pool word of 0x082DF012 rather than dead code; the tree still links to
the SHA-1. Measured back to back on pokeemerald (`bench speed`), discover's CPU
grows from 2,189 to 2,530 ms and generate's falls from 9,880 to 9,099 ms (the confirm run takes 1,995 ms against
2,512: it re-reads few functions and no longer depends on claims left by readings it replaced). A function with absorbed blocks keeps its merged reading.

**Rejected.** `resettle` as D8 designed it (every entry a boundary: it cuts sized functions at inner entries).
"The lowest entry owns shared code" (an ascending re-read with claims deciding): it gave the `entry-stub-table`
fixture's `DrownFx` the shared tail its ELF sizes at 4 bytes. A fresh reading at take time only (D60 k: it refreshes
the reading being taken, not those taken before). Writing every function's `size` into the TOML (it would freeze
discover's order-dependent extents into the project instead of removing them). Re-reading every function in
production (it doubled the analysis time on pokeemerald while changing nothing there).

## D115. Node 24.7 is the engines floor; the owner's words of 15 November 2026

**Context.** `engines.node` was `>=22.18` and CI ran Node 22.18 and 24 (D2, D30). `@match-kit/decomp-yaml`, a runtime
dependency, declares `node >=24`, so `npm ci` on Node 22.18 printed an `EBADENGINE` warning, which AGENTS.md and
`ci.yml` explained away.

**Decision.** The owner: "Use Node.js 24, so we can avoid the warning. Clean up this note on `AGENTS.md`":

- (a) `engines.node` is `>=24.7`, and `@types/node` is pinned to the floor's types, `~24.7.0` (D2). Not 24.0: the
  CLI starts on `import.meta.main`, which Node has from 24.2 (and 22.18, the old floor's reason), and `@types/node`
  before 24.7 does not typecheck with TypeScript 6 (`https.d.ts`: `AgentOptions` extends two types whose `port`
  differ; measured on 24.0, 24.2, 24.3, 24.5 and 24.6). Node 24.7 is the first 24 whose types build.
- (b) CI runs Node 24 only: `ci.yml`'s and `packed.yml`'s matrices lose 22.18, and `ci.yml`'s final job, which
  compared the digests of the two Node versions, goes with its artifact upload; each job's run in a varied
  environment and another directory still compares its own digests (D30). `bench/tools/ci-digests.ts --compare`
  stays, unused by CI.
- (c) The generated project's `setup.sh` and README, and romlift's README, ask for Node.js 24.7 or later; the
  AGENTS.md note on the warning is gone.

**Consequences.** No `EBADENGINE` warning on Node 24.7 or later: the engines floor and every dependency's agree. A
machine on Node 22, or on Node 24 before 24.7, gets `EBADENGINE` for romlift itself. The scaffold goldens change
with the two template lines.

**Rejected.** Keeping Node 22.18 in CI as an unsupported extra (it would test a floor romlift no longer claims).

## D116. `[entry_points]`: the entries inside a function's code get a table of their own; the owner's words of 15 November 2026

**Context.** `[functions]` held two kinds of entry: functions, which get a file and are decompiled one by one, and
entries inside another function's code (`label = true`): the startup code the cartridge entry branches to, m4a's ARM
parts of `SoundMainRAM`, shared tails and second entries of hand-written code. Which an entry is cannot be read from the
bytes (D114: both readings are consistent, and the ELFs disagree), so the TOML must record it; but a boolean on one line
said nothing of the function it is inside, "label" already named three other things (local, data and default labels),
a `label = true` on an entry inside nothing did nothing, and the generated AGENTS.md did not describe it.

**Decision.** The owner, after the comparison ("Do the schema change, by adding `[entry_points]`, on an upcoming PR"):

- (a) **`[entry_points]`** (`EntryPointConfig`: `name`, `mode`, `size`, `aliases`, `from`, as a function's; `size` is the
  entry point's own extent and never cuts the function around it, as `size` did on a `label = true` entry): one line per entry point,
  written between `[functions]` and `[symbols]`, its header even when empty. `label` is gone from `[functions]`, with
  no compatibility: schema 1 changes, as romlift is unpublished (the owner's rule of D108).
- (b) **One address, one table**: an address in both is `E_DUPLICATE_ADDRESS`; the alignment check covers both
  (`E_FUNCTION_MISALIGNED`).
- (c) **The parent is derived**, not written: an entry point lies in the code of the function around it, the nearest
  listed function below it whose extent covers it. `generate` refuses one that no listed entry's extent covers
  (`E_ENTRY_POINT_OUTSIDE`, a model error): it would start no file yet lie in none.
- (d) **Inside, nothing else changes.** `listedEntries(config)` merges both tables where every listed entry counts (the
  confirm seeds, the model's names, labels and aliases, the proposal screen, `rename`); an entry point is the
  analysis's inner label (D114, `Seed.label`) and the model's label entry (no chunk; the startup exception of D64 a
  stays).
- (e) **Who writes it.** `init` (configFromDiscover) lists every entry inside another found extent there; a signature
  that restores an extent moves the listed functions it holds there (`foldSignatures`, `updateProposals`); `update`
  proposes `entryPoint: true` for an unlisted entry inside a found extent. The patch planner moves a `[functions]` line
  to `[entry_points]` (deleting the old line, keeping every other line and comment), adds a missing `[entry_points]`
  table before `[symbols]`, and never moves an entry point back; `rename` renames an entry point on its line. `update
  --json` prints `"entryPoint": true` where it printed `"label": true`.
- (f) **AGENTS.md** describes the table: what an entry point is, why such a function is not one C function as it
  stands, and how to move a line between the two tables to split or fold code.

**Consequences.** A project's `romlift.toml` gains an `[entry_points]` table (the far-jump fixture's has one line, the
startup code at 0x080000C0); every generated file is the same as before. An existing project moves its `label = true`
lines by hand once (kl2dct). The config goldens and tests change with the schema.

**Rejected.** `within = <addr>` on each line (the parent can be derived, and a stored one can go stale). A nested
table under the parent function (TOML inline tables cannot span lines, and the one-line-per-address patching would go).
Keeping `label` with a clearer name (it would still mix the two kinds in one table).

## D117. The architecture rules are ESLint rules; the owner's words of 15 November 2026

**Context.** D5 enforced the layer rules with `test/helpers/architecture.ts`, 804 lines over the TypeScript compiler
API: an edge table with its own glob matcher and first-row semantics, the globals allowlist, the locale, sort and hex
members, the Map/Set iteration rule, the one `readdir` site, the barrel shape and the dynamic-import rule. It worked,
and its mutation test proved each rule fired, but nobody had a reason to know its format, a violation showed only when
the test ran, and half of it reimplemented what standard tools do. The owner asked whether a tool such as
dependency-cruiser would be better; dependency-cruiser checks the import graph alone, which is one of the five jobs (D5
rejected it for that). The owner chose the recommendation: "Yes, do it as D117 and merge once tests pass".

**Decision.**

- (a) **ESLint, with `eslint.config.js`, checks the architecture and nothing else**: no style rule, no recommended
  set. `npm run lint` is `eslint --max-warnings 0`; `test/architecture.test.ts` runs ESLint over the repository and the
  typechecker in `npm test` (`g1.architecture` runs that file). An editor with the ESLint extension shows a violation
  as it is typed. Dev dependencies, pinned: `eslint` 10.14.0, `typescript-eslint` and `@typescript-eslint/utils`
  8.72.1, `eslint-plugin-boundaries` 7.4.0.
- (b) **The import edges are eslint-plugin-boundaries policies** (`lint/edges.ts`): an element per folder of the table
  of architecture §2 (first match wins), an allow policy per element, a reset-then-allow pair for the files whose rights
  are not their folder's (the entry barrels, `core/diagnostic-codes.ts`, `cli/commands/index.ts`, a family's
  `index.ts`), and the guards of the rule files last (boundaries applies the last matching policy). `checkInternals`
  makes an import between two files of one element a checked edge too, and an additional dependency node makes
  `import('…')` in a type one. Equivalence was measured before the old checker was deleted: over 40 importers (every
  row, and a file of no row) times 54 files and 12 package specifiers, as a value import, a type-only import, a value
  and a type-only re-export, an `import('…')` type and a dynamic import, the old table and the new policies gave the same
  verdict in all 15,636 cases.
- (c) **Built-in rules where one exists**: `@typescript-eslint/require-array-sort-compare` (with string arrays; the old
  rule refused any argument-less `.sort()`, the new one refuses it on arrays, where the default order is a string
  order), `no-restricted-properties` (the locale members everywhere in `src/`, `Math.random` in foundation and core),
  `no-restricted-syntax` (`.toString(16)` outside the hex formatters, `import.meta` in foundation and core, a
  directory listing in the shell outside `shell/fs.ts`). `no-import-type-side-effects` and `consistent-type-exports`
  make every type-only import and export say so at the top, where boundaries reads the kind (`src/api/formats.ts` and
  `src/api/profile.ts` became `export type *`).
- (d) **romlift's own rules** (`lint/plugin.ts`) are the four no plugin has: `romlift/globals` (the allowlist, as D5),
  `romlift/map-iteration` (as D5), `romlift/barrel` (the barrel and api-file shape) and `romlift/dynamic-import` (a
  dynamic import names its module with a string literal, so boundaries checks it as an edge; the files that load the
  PoC are exempt). The globals and Map rules read the program typescript-eslint builds. `test/gates/gate.ts` imported an
  entry point through a union-typed variable; it now names each entry point literally.
- (e) **No rule can be switched off in a file**: `noInlineConfig` ignores every `eslint-disable` comment, and the
  warning ESLint gives for one fails the lint (`--max-warnings 0`). An exception is a change to `eslint.config.js` or
  `lint/`, reviewed as such.
- (f) **The mutation test** (`test/mutation/phase1/architecture.test.ts`, `g1.checks-fail`) builds the same clean
  mini-repository with the repository's `eslint.config.js` and `lint/`, and each of its 21 faults, plus an inline-type
  import and an `import('…')` type reaching the shell from core, must make ESLint report exactly one problem of the
  expected rule; a disable comment must leave the problem reported and add one of its own.

**Consequences.** `test/helpers/architecture.ts` is deleted. An import of a file that does not exist is left to the
typechecker (`TS2307`), as boundaries checks resolved files only. ESLint over the repository costs about 35 s of CPU,
most of it typescript-eslint's program, which `npm test` now spends once more; the mutation test, about 25 type-aware
runs on a tiny tree, a minute. The dev dependencies grow from two packages to six direct ones (about 200 installed).

**Rejected.** dependency-cruiser (the graph alone; the globals, sort, Map and barrel rules would stay custom, in a
second tool). Keeping the custom checker (it works, but only a test run shows a violation, and its format is
romlift's alone). An ESLint denylist for globals, `no-restricted-globals` (incomplete by construction, as D5 said).

## D118. Faster tests by faster code, not by caches; the owner's words of 16 and 20 November 2026

**Context.** CI's one job took about 40 minutes: 34 of them the ci tier of the gates, 4.5 `npm test`. The owner asked
to "Investigate how to make the tests run faster. Avoid relying on caches; focus on trying to optimize the code", and,
after the first findings, to continue "following your recommendation": run each gate's fixtures at once, and stop
typechecking the repository twice. Measured locally (10 cores) with every child process of the slowest gates timed: of
the ci tier's 1,832 s, about 450 s were nine builds of agbcc (one per gate that runs setup.sh), about 600 s some 1,500
CLI processes (each about 0.27 s before it does anything, Node stripping and compiling about 270 TypeScript files),
about 230 s init's lock step asking the npm registry for an unpublished romlift (0.6 s each), about 175 s copying the
73 MB agbcc checkout into each project, and 20 of the 61 s of g3.large-rom's init one function, `holesOf`.

**Decision.**

- (a) **`holesOf`** (`core/analysis/reading.ts`) decides each uncovered stretch of an extent whole, in constant time,
  instead of halfword by halfword: inside a gap every halfword is a hole but the last, which a zero halfword followed by
  a covered byte or the end spares. A differential run against the old function gave the same holes and hole bytes on
  20,000 random readings. g3.large-rom: 96 s to 55 s.
- (b) **`joinAtOffsets`** (`core/reconcile/include-asm.ts`) joins the insertions at one offset with one `join`,
  keeping only the last `eol.length` characters to test the end, where it grew a string piece by piece and tested
  `endsWith` on the whole of it each time: 20,000 stubs at one offset, 555 ms to 3 ms; the same edits on 200,000 random
  cases.
- (c) **The decode tables** (`foundation/isa/decode.ts`) are built from typed arrays of the rows' masks and matches
  rather than by 65,536 `findIndex` calls: 27 ms to 6 ms in every process that decodes; the same row for every Thumb
  halfword.
- (d) **The gates run `init` on their many projects with `ROMLIFT_CLI` set** (`CHECKOUT_CLI_ENV`), as they already ran
  setup.sh and make, so its lock step defers without the registry (W_LOCKFILE_DEFERRED either way, the same files
  written). The unit tests cover the step; g4.cli-contract, g4.e2e-real, g4.packed-e2e, g4.c-data-fails-loud and
  g6.rename still run init with npm asked.
- (e) **A project borrows the first project's agbcc as installed** (`copyAgbcc`): `bin/`, `include/` and `lib/`, what
  pret's install.sh writes and all the build reads, 9 MB, not its whole checkout.
- (f) **A gate works on its committed fixtures at once**, one per core (`FIXTURE_PARALLELISM`), each in its own
  project: g2.determinism, g2.rule-coverage, g3.tree-determinism, g4.e2e-fixtures, g4.generate-idempotent,
  g4.no-toml-write, g4.packed-e2e, g4.toml-canonical, g4.toml-mutations, g4.worktree and g6.expected-bytes. `pooled`
  returns the results in the fixtures' order and, after a failure, starts nothing more and throws the earliest failing
  fixture's error, so a gate reports exactly what its serial loop did: 43 of the 45 ci-tier records were byte for byte
  those of the serial run (the other two, g1.provenance's source digest and g3.large-rom's peak RSS, differ by what they
  measure). `withSharedAgbcc` runs fixtures one at a time until one has built agbcc, then the rest together. The tuning
  ROMs of the real tier stay one at a time (one init of one can hold a gigabyte), and the gates themselves still run one
  at a time (`--test-concurrency=1`), so no speed or memory gate measures beside another process of the run.
- (g) **The repository is typechecked once per run of a check**: g1.architecture no longer runs `tsc --noEmit` beside
  test/architecture.test.ts, whose "the repository typechecks" builds the same program; the gate instead requires that
  test and the ESLint one to pass by name. CI drops its `npm run typecheck` step, which `npm test` repeated.

**Consequences.** The ci tier of the gates: 1,832 s to 746 s locally. About 450 s of what remains is the nine agbcc
builds; building it once per run and lending it to every gate is reuse across gates, close to the caches the owner
ruled out, and is left to the owner. The rest of a CLI process's start is Node's own work on the source files.

**Rejected.** Caching anything between runs (the owner's words). Running the gates themselves at once (the speed and
memory gates measure the machine). Loading the CLI's commands lazily (`generate` needs 274 of its 303 modules).

## D119. Prettier formats the code, with gba-kit's settings; the owner's words of 20 November 2026

**Context.** Nothing formatted romlift's code: its style (two spaces, single quotes, semicolons) held by habit, and 7,321
of its 108,227 lines of TypeScript ran past 120 columns, the longest 552. The owner asked for a code formatter, took
the recommendation, and chose its settings: "Use Prettier, and copy the same settings as `gba-kit`".

**Decision.**

- (a) **Prettier 3.8.1 and `@trivago/prettier-plugin-sort-imports` 6.0.2**, pinned exactly, the versions gba-kit's lock
  file resolves, so the two projects format alike. `.prettierrc.json` is gba-kit's, byte for byte: width 120, single
  quotes, trailing commas, semicolons, two spaces, and imports sorted with packages (and `node:` builtins) first, then
  relative ones, a blank line between, the names inside each sorted.
- (b) **What it formats**: the TypeScript and JavaScript (`src/`, `test/`, `bench/`, `lint/`, `eslint.config.js`) and
  the hand-written configuration (`package.json`, the tsconfigs, the workflows). `.prettierignore` leaves out, beside
  gba-kit's entries, the Markdown (the phase records, decisions and indexes, kept as written) and every file romlift
  writes or compares byte for byte: `templates/` (what `init` renders), the JSON goldens and fixtures, the results,
  baselines, datasets and overrides the bench writes, and the signature specs and built signatures.
- (c) **`npm run format` and `npm run format:check`**, gba-kit's scripts; CI runs the check right after installing.
- (d) **One commit reformats the code and changes nothing else**, and `.git-blame-ignore-revs` names it, so `git blame`
  (with `blame.ignoreRevsFile`, which GitHub reads on its own) passes over it. Measured on it: each of the 770 files
  parses to the same syntax tree as before, its imports compared as a sorted set, with redundant parentheses, trailing
  commas, the spelling of a literal and the quotes of a property name set aside; the typechecker and ESLint pass
  unchanged, and so do the tests but one: a mutant of `test/mutation/phase4/lock.test.ts` finds the line it rewrites
  by its text, `notes.push(diagnostic(`, which the formatter split, so it now rewrites `notes.push(` (its own commit); no file's header comment moved (the import sorter carries a comment with its import,
  and every header stayed above the first one); no import has side effects, so their new order changes no evaluation
  order that matters; `src/cli/main.ts` keeps its launcher line first.

**Consequences.** 770 files change once. The source digest changes with them, so the real tier ran again on the
reformatted tree. A contributor formats with `npm run format` (or an editor's Prettier extension, which reads
`.prettierrc.json`); ESLint still checks the architecture alone and no style rule (D117).

**Rejected.** Biome (faster, but a second linter beside ESLint and a formatter close to Prettier's, not equal to it);
dprint; formatting the Markdown too (Prettier would realign every table of the records for no reader's gain); a wider
line than gba-kit's (the owner chose its settings).

## D120. agbcc is a submodule, `tools/agbcc`, from macabeus/agbcc; the owner's words of 21 November 2026

**Context.** romlift found an agbcc build three ways: `ROMLIFT_AGBCC` (a directory holding `bin/agbcc`) and
`ROMLIFT_AGBCC_COMMIT` (its commit) for the fixtures and four `test/local` tests, falling back to
`bench/.local/agbcc` or `$ROMLIFT_BENCH_ROOT/pokeemerald/tools/agbcc`, while `bench run --scaffold` fetched pret/agbcc
at `templates/agbcc.json`'s commit into `bench/.local/agbcc` and the workflows compiled it by hand. The owner proposed
"a git submodule for agbcc (cloning `git@github.com:macabeus/agbcc.git`) at `./tools/agbcc`", with every scaffolded
project registering the same repository at the same commit, and the two variables removed. They accepted the changes
recommended (an HTTPS URL, `templates/agbcc.json` kept as the pin the package ships and tested against the submodule,
`ignore = dirty` and `shallow = true`) except staying at pret's commit: "I think `macabeus/agbcc` produces exactly the
same result as the original pret's agbcc. You can confirm it by compiling using `macabeus/agbcc` and check the final
rom's hash". macabeus/agbcc is a fork of pret/agbcc whose master, `a0f70c956e8f982ee2a1f67f9fbead46cbaef339`, is
pret's `da598c1` and eight commits (instrumentation flags, a WebAssembly package, a `dwarf2out` fix) that touch the
compiler's sources.

**Measured before the decision**, with agbcc and old_agbcc built from the fork's master, in clones of the seven
matching decompilations, each first built with its own agbcc to its SHA-1, then cleaned and built with the fork's:
pokeemerald (310 C compiles), sa2 (242), tmc (619) and kleod with the fork's compiler, headers and libraries,
FireEmblem7J (84) with its compiler and headers, klonoa-empire-of-dreams (10) with all three, and sa3 (213) with its
compiler and sa3's own libraries (sa3 needs a C library with `powf`, which neither pret's nor the fork's has): every
ROM equals its SHA-1. The fork's `libc.a` and `libgcc.a`, compiled by the fork's agbcc, disassemble identically to
those pret's agbcc compiled at `da598c1` (27,160 and 6,912 lines), and the 54 synthetic fixtures rebuild to the same
bytes.

**Decision.**

- (a) **`tools/agbcc` is a submodule** of `https://github.com/macabeus/agbcc.git` at `a0f70c9`, `shallow = true`
  (a build needs the commit, not its history) and `ignore = dirty` (the build lives inside it). After cloning,
  `git submodule update --init tools/agbcc`; `npm run agbcc` builds it in place, with its own `build.sh` and
  `install.sh`, into `tools/agbcc/{bin,include,lib}`, and stamps the build with the pin, so it builds again only when
  the pin moves (`bench/src/agbcc.ts`, `checkoutAgbcc`). It refuses a submodule that is not checked out, or is
  checked out at another commit than the pin's.
- (b) **One agbcc for everything romlift builds**: the fixtures (`npm run fixtures`, which records the pin's commit;
  the 54 `build.mk` now record `a0f70c9`), `bench run --scaffold`'s init builds (each project gets the build's
  `bin`, `include` and `lib`), the `test/local` tests, and the workflows `fixtures.yml` and `packed.yml`, which check
  the submodule out and run `npm run agbcc` instead of compiling pret/agbcc's `gcc/` by hand. `ROMLIFT_AGBCC`,
  `ROMLIFT_AGBCC_COMMIT`, the `bench/.local/agbcc` cache, the `pokeemerald/tools/agbcc` fallback and the benchmark
  root's `agbcc/` mirror are gone; a prebuilt agbcc must carry the pin's stamp.
- (c) **The pin a project gets** stays `templates/agbcc.json`, since the published package holds no git metadata:
  it names the same URL and commit as the submodule, which `test/unit/bench/agbcc.test.ts` checks against the
  index's gitlink and `.gitmodules`. A scaffolded project's `.gitmodules` (written by `init`) gains `shallow = true`,
  and `setup.sh` registers and builds macabeus/agbcc at that commit.
- (d) **ESLint and Prettier leave `tools/agbcc/` alone**: it is another project's sources, with configs of its own.

**Consequences.** A romlift clone needs the submodule only to build C (the fixtures, the scaffold builds, `test/local`);
`npm test` and the CLI do not. No compatibility is kept for the removed variables (there are no users, the owner's
words of 21 November 2026; D108). The gates still build agbcc through `setup.sh` once per gate, from the pin's URL,
as a user's project does.

**Rejected.** An SSH URL (`git@github.com:`): it needs a GitHub SSH key, which CI, contributors and users' projects
may not have. Reading the pin from the submodule at run time (the package has no submodule). Staying at pret's
`da598c1` (the owner's choice, measured above).

## D121. The instruction set is the package `@match-kit/isa`; `romlift/isa` is gone; the owner's words of 22 November 2026

**Context.** The instruction set lived in `src/foundation/isa/` and was exported as `romlift/isa`, "importable alone so
gba-kit can share it" (architecture §2, D1), with open question 6 asking whether it should be a package of its own.
gba-kit never imported it: romlift is not published, and gba-kit kept a disassembler of its own (726 lines, display
only). Compared over every Thumb halfword and 300,000 ARM words, that disassembler printed four kinds of instruction
wrongly (Thumb `ldmia` with the base in its list, `lsr` and `asr` by 0, the undefined `0xDExx` space as a branch, ARM
`ldrt`/`strt`/`ldrbt`/`strbt` without the `t`). The owner decided: "Let's create a new package under `@match-kit/*` to
share the ISA. Note that `@match-kit/*` aims to create generic packages for decompilation, not only for GBA". On the
plan's questions they took the recommended name; said of `romlift/isa`, "Remove it, and make it use `@match-kit/isa`";
and answered "Yes" to changing `g1.runtime-deps`.

**Decision.**

- (a) **The package is `@match-kit/isa`**, in the match-kit repository, with one entry point per architecture and no
  root entry: `@match-kit/isa/armv4t` holds what `src/foundation/isa/` held (the Thumb and ARM tables, `decode`,
  `encode`, `format`, `formatRaw`, `parse`, `assemble`, the printing rule, `registerEffect`, the flow classes), and
  exports the internals romlift reads besides (`ROWS`, `rowOf`, `rowFor`, `fieldsOf`, `specsOf`, `printingOf`,
  `isConditional`, the Thumb prefilters, `pcOf`, `thumbAlignedPc`, `popcount`, `CONDITIONS`). It has no dependency and
  no `node:*` import, and names no platform: an address is a number, and its `thumbWordAt` takes a reader. In the
  package an instruction's operands have a type and a closed set of names of their own (`operandsOf`), the row's
  flow class is `FlowClass` (`pool-load` and `load-pc`, where romlift said `pc-load` and `pop-pc`), `registerEffect`
  covers ARM, and `assembleText` says why a text has no encoding.
- (b) **What stays romlift's**: the assembler dialect (`Dialect` and `DIALECT`, `foundation/asm/dialect.ts`, exported
  by `romlift`), which is about a project's files and not about instructions; `thumbWordAt` over a `Rom`
  (`foundation/rom/rom.ts`); and the round-trip corpus (`foundation/corpus/`, `npm run corpus`, the `g1.*` gates),
  which now checks the package's text against GNU `as`. `foundation/rom/span.ts` re-exports the package's `Addr`,
  `Mode` and `insnUnit`, so there is one definition.
- (i) **What romlift reads into the instruction set is `src/foundation/isa.ts`**, exported by `romlift`. The package
  says only what the architecture says, so the readings the analysis was tuned on are romlift's, in one module:
  half a Thumb `bl` is not code (the package gives each half its own flow and the reason `bl-half`; here its flow
  is `invalid` and its reason `undefined`, through `decode`, `flowClassOf`, `rawReason`, `printing` and
  `encodingReason`, so `RAW_REASONS` and the corpus summary keep their five reasons); a call changes r0-r3 and r12
  and a BIOS call r0-r3 (the package's `bl` writes `lr` alone); and a Thumb write to pc through `add` or `mov` has
  no register effect, as before. With the adapter, `init` on the six tuning ROMs writes the trees `main` writes,
  file for file (615 to 15,968 files each).
- (j) **ARM register effects are read** (the owner's words: "Use them and run a new benchmark run"). They were
  nothing before the package had them; `registerEffect` now gives an ARM instruction's own, with a call's clobbers
  as for Thumb. Measured with `bench run --json` on the six tuning ROMs before and after: the output is the same
  byte for byte (every row, `analysisDigest` and `treeDigest`), while the analysis reads 9,012 ARM effects in that
  run, 7,206 of them with a write. The readers that see ARM code (`seed.ram-copy`'s search for a jump through a
  loaded IWRAM pointer) decide the same on these ROMs; on another ROM a register overwritten between the load and
  the jump now ends the search.
- (k) **The package's names follow Arm's and the tools'** (a naming review the owner agreed to). Row ids: ARM
  data-processing forms are `_imm`, `_reg` and `_rr` (were `_imm`, `_ims`, `_rs`), and the PC-relative load is
  `ldr_literal`, so `_pc` always means the row writes pc. Fields: `reglist` (was `rlist` and `list`, the operand
  too), `imm5`, `imm24`, `imm4h`, `imm4l`, `h1`, `h2`. Functions: `thumbAlignedPc`, `printingOf`, `formatLoose`,
  `thumbMayReference`. romlift's golden files carry the ids and the field names, so 92 are regenerated; each equals
  its old text with the names mapped. A decoded flow says `call` and `interrupt` (were `bl` and `swi`; the row's
  class keeps the mnemonic). Nothing the analysis decides changes: `bench run --json` prints the same bytes.
- (c) **`romlift/isa` is removed** (`src/isa.ts`, `src/api/isa.ts` and the `exports` entry): romlift has three entry
  points. The bench, the gates, `test/local` and `test/corpus` import `@match-kit/isa/armv4t` beside them
  (`lint/edges.ts`), and a gate's `needs` are looked up in it as in an entry point.
- (d) **The import rule**: every layer that may import `foundation` may import `@match-kit/isa`, and so may the CLI
  (`lint/edges.ts`, `ISA`). Foundation still imports no other package and no `node:*` module.
- (e) **Four runtime dependencies**: `g1.runtime-deps` expects `@match-kit/decomp-yaml`, `@match-kit/isa`,
  `smol-toml` and `zod` (the owner's "Yes"), and still checks that the production tree has no install script and no
  native code. The version is pinned exactly, since a change to the tables can change printed text.
- (f) **The corpus inputs digest covers the package's code as installed**: `corpusInputsDigest` followed relative
  imports only, which no longer reach the tables, so it also hashes every `.js` module under
  `node_modules/@match-kit/isa/dist` (`CORPUS_INPUT_PACKAGES`). A new version of the package makes the recorded
  corpus summary stale, as an edit to the tables did.
- (g) **Its unit tests moved with it** (`test/unit/isa/{arm,thumb,text,decode,registers,isa.prop}`), ported to
  vitest, where they run on Node, Bun and Chromium. romlift keeps `test/golden/isa`, the dialect and helper tests,
  the corpus and the `g1.*` gates. The package also pins sha256 digests of the printed text, row and control flow of
  every Thumb halfword at both alignments, 16,384 `bl` pairs and 262,144 ARM words; they were computed from romlift's
  sources at `1d4ba37` first and equal the package's, so the move changed no output.
- (h) **An `IsaInvariantError`** (an unknown row id, a broken table) is the package's own class; the CLI reports it
  as `invariant violated`, like `RomliftInvariantError`, with the same exit code.

**Consequences.** romlift depends on `@match-kit/isa` 0.1.0, published on 23 November 2026; the bench and the gates
of both tiers were recorded against the registry's package. gba-kit's
`@gba-kit/arm-emulator/disassembler` becomes an adapter over the same tables, which fixes the four kinds above and
changes its text to GNU `as` unified syntax. No compatibility is kept for `romlift/isa` (there are no users; D108).

**Rejected.** A dependency of gba-kit on `romlift` (unpublished, and it would bring `zod` and `smol-toml`). A package
per architecture, `@match-kit/isa-armv4t` (match-kit names packages by job and splits them by entry point; a bundler
ships only the entry imported). An interface shared across architectures now (with one architecture it would be a
guess). Keeping `romlift/isa` as a re-export (the owner's choice).

## D122. asmlift scores with each module's own compiler and flags, read from `objdiff.json`; the kl2dct end-to-end test of 23 November 2026

**Context.** The owner asked for an end-to-end test of the merged tree on kl2dct (a project from `init`, the existing
project's C imported, functions decompiled with asmlift), then to "mention asmlift on `AGENTS.md`", to "fix
`setup.sh`" and to investigate asmlift's note `objdiff.json has no unit defining <function>`, which "might be a bug
that needs to be fixed". Three defects were measured:

- **The flags.** asmlift takes a function's flags from the `objdiff.json` unit whose target object defines it, and
  only a unit with `scratch.compiler` and `scratch.c_flags` counts. romlift's units had no `scratch`, so asmlift
  printed the note and read the flags from `tools.asmlift.compiler`, which named `[build] compiler` and its default
  flags. A module with its own `cflags` or `compiler` (kl2dct's `entity`, `-fprologue-bugfix`) was scored with the
  wrong flags, silently.
- **`setup.sh`.** Run before `git init`, it fetched `tools/agbcc` as a plain checkout; run again inside the
  repository it returned as soon as it saw the build, so the checkout was never registered and `git add` warned of
  an embedded repository.
- **`AGENTS.md`** did not name asmlift, although `decomp.yaml` configures it.

**Decision.**

- (a) **Each `objdiff.json` unit carries `scratch`**: `platform` `gba`, `compiler` the module's build compiler id
  (decomp.me's names, `agbcc` and `old_agbcc`) and `c_flags` the flags `modules.mk` gives the object (the compiler's
  defaults, then the module's `cflags`).
- (b) **`tools.asmlift.compiler` takes them** through asmlift's placeholders: `./tools/agbcc/bin/{{cc}} … {{flags}}`.
  It names no compiler or flag itself, so it cannot disagree with the build. `renderDecompYaml` no longer takes a
  compiler; `BUILD_COMPILER_DIR` is the directory every registered cc1 lies in.
- (c) **`setup.sh` registers `tools/agbcc` on every run** in a Git repository: `git submodule add` for a checkout
  the index does not hold as a gitlink, `git submodule init` for a gitlink the repository's configuration does not
  know. The scaffold's README says to run it again after a late `git init`.
- (d) **The scaffold's `AGENTS.md` has a short section on asmlift**: what it is, how to install it, the one command,
  and that `make` is the verdict. It points to asmlift's README for everything else: the two projects are released
  apart, and detail copied here would drift.

**Measured** on the kl2dct test project with asmlift 0.11.0: with (a) and (b) the note is gone, a function of
`main_3` reads `-mthumb-interwork -O2 -fhex-asm (objdiff.json unit main_3)` and one of `entity` reads the same with
`-fprologue-bugfix`.

**Consequences.** `--score-against` needs `make expected` first: asmlift finds the unit by its built target, and
refuses a command with `{{flags}}` when nothing gives them. `decomp.yaml` is written once by `init`, so a project
made before this decision keeps its old command; with the new `objdiff.json` asmlift refuses it and prints the
command to write instead. No compatibility is kept (there are no users, D108). objdiff offers a decomp.me scratch
for a unit with `scratch`.

**Rejected.** Leaving the command as it was and documenting `--cflags` (the user would have to copy a module's flags
by hand, and a forgotten one is a silent wrong score). Writing a per-module command into `decomp.yaml` (the format
has one `compiler` per tool).

## D123. `libc` is a signature library, built from the compiler's own archive and the tuning games; twins are never placed by bytes alone; the owner's words of 24 November 2026

**Context.** In kl2dct the function at 0x08051950 is agbcc's libc `memcpy` (96 bytes, identical to `memcpy.o` of
`libc.a`, no relocations), and romlift left it `sub_08051950`: D32 lists the signature libraries, and libc is not
one. Nine functions call it; asmlift declines each, since a call that passes a frame address to an unnamed callee
may be a copy into a local or a struct returned through a hidden pointer. The owner asked for the library to be
"safer and more generic, and not specific for a game", for agbcc's source to be studied first, and then: "Make it.
But write the code planning that we might support other compilers later".

**Measured before the decision.**

- **The archives.** `libc.a` of seven agbcc installations (pokeemerald, sa2, sa3, kleod, FireEmblem7J,
  klonoa-empire-of-dreams and the pinned submodule): `memcpy`, `memset`, `strlen`, `strcpy`, `strcmp`, `memmove` and
  `memchr` are byte-identical in all. SAT-R's fork (sa2, sa3) builds 146 more members, a full math library; of the
  247 members it shares with the pin, 245 are identical (the hand-written `setjmp` and `trap` differ).
- **agbcc's source.** `libc/Makefile` compiles every C file under `libc/` with `old_agbcc -O2 -fno-builtin`: one
  recipe, no option a game sets. The compiler itself writes calls to `memcpy` (a block copy that is not word-aligned,
  not of a constant size, or over 48 bytes: `movstrqi` fails, `expr.c`), `memset` (a clear, likewise), `memcmp` (a
  block compare, `optabs.c`) and `abort`. No tuning game links `memcmp`.
- **Where libc lies.** In the five tuning ROMs with a map, libc is one block with libgcc at the end of the code.
- **Twins.** 122 of the 381 members have a twin: another member with the same size, mask and unmasked bytes (the
  `_x_r` wrappers, `sprintf` and `siprintf`, `malloc` and `free`'s wrappers), which differ only in a masked call.
  With the whole archive as a reference and the matcher as it was, three members took their twin's name on sa3
  (`siprintf` for `sprintf`, `_link_r` for `_fstat_r`, `_open_r` for `_read_r`), and leaving sa3 out moved one
  member and lost seven.

**Decision.**

- (a) **`libc` is a signature library** (this revises D32's list), with one version, `agbcc`: a C library is its
  compiler's, so the version id names the compiler, and another compiler's libc is another version.
- (b) **Its references are the pinned compiler's own archive and the six tuning games.** The archive gives every
  member, including `memcmp`; the games give the members only another fork builds (sa3's math functions) and show
  that real ROMs hold the same bytes. The file has 381 functions.
- (c) **A toolchain reference** is the new kind of reference that reads an archive: an image linking the whole
  archive, built locally from a recipe (`bench/dataset/toolchain/<name>/build.mk`) by `npm run toolchain -- build`
  into `bench/.local/toolchain/<name>/`, with a record of the toolchain, its commit, the image's SHA-1 and the
  recipe's digest. Nothing built is committed. The builder reads it as any reference (ELF, map and image), so the
  signature format and the extractor are unchanged. `libc-agbcc` is the first.
- (d) **No rule or tool names a compiler.** `rules.mk` takes `LIBDIR`; a recipe's `TOOLCHAIN` names an entry of
  `TOOLCHAINS` (`bench/src/toolchain-refs.ts`), the one place that knows an installation's library directory and
  commit. Another compiler is an entry there, a recipe, and a version of the library.
- (e) **A toolchain reference gives no link order**: its members lie in the archive's order, which no program has.
- (f) **A twin is never placed by its bytes alone.** `sig.unique-fit` and `sig.short-member-window` refuse a member
  with a twin in its version; the rules that read a reference's link order still place it, under the name that
  reference linked. This holds for every library.
- (g) **`update` reports an unlisted library** (`W_SIGNATURE_LIBRARY_UNLISTED`): a project's
  `[signatures] libraries` is the list `init` wrote, so without the warning a project written before a library
  existed never learns that its ROM holds it. The list still decides: nothing is named until the user adds it.
- (h) **`g6.no-heldout-references`** and the specs unit test accept a toolchain reference beside a tuning dataset.
  The gate's purpose is unchanged, no held-out ROM as a reference; a toolchain reference holds no ROM.
- (i) **Leave-one-out never leaves a toolchain reference out**: nothing is judged on its image. Since it gives no
  link order, the members a game "shares" are still those another game links.

**Measured after it.**

- Every tuning ROM: zero wrong placements; names on a reference ROM all equal (sa3 107 of 107). The existing
  libraries place exactly what they placed before (f).
- Leave-one-out: 13 runs (six of libc, seven of the other libraries), each 0 added, 0 moved, 0 missing.
- sa3 with no reference of its own: the archive names 78 of its libc functions, none wrong (the games alone, 5).
- Sealed ROMs, counts only: 353 to 450 and 226 to 229 placements, each at an ELF function.
- kl2dct: `init` names `memcpy` and gives it a `libc` module in place of the one-function C module; a project made
  before, with `"libc"` added to its list, gets the one rename from `update`; both build to the SHA-1, the second
  with `<string.h>` included. asmlift then lifts a caller with its `memcpy` calls.

**Consequences.** A twin that only the archive holds stays unnamed on a ROM no reference links like; that is the
safe outcome, and the call it makes would tell the twins apart (a signature would record each masked call's callee,
as a table records the members its words name). The two hand-written members whose labels have no type (`setjmp`,
`longjmp`) give no signature. libgcc keeps its game references; a `libgcc-agbcc` recipe would add the members no
game links. Built signature files stay local (D40), so the image's SHA-1 need not be the same on every machine.

**Rejected.** Game references alone (no `memcmp`, and members only as far as the tuning games happen to link
them). The archive alone (it lacks the members another fork builds). A reader of `ar` archives in the builder, with
masks from relocations (a second extraction path beside the one every reference shares). Committing the built
image (the repository commits no ELF or map but the self-authored fixtures'). Making the image a synthetic fixture
(the fixtures are run by some twenty gates that expect exact analysis results, and this one is a compiler's output,
not a case written for a rule). Leaving libc out of sa3's references.

## D124. The scaffold points at gba-kit for runtime analysis, and `make debug` builds the ELF it reads; the owner's words of 25 November 2026

**Context.** The owner: "I think we need to have any mention for gba-kit on the generated `AGENTS.md`, so it can be
used to improve the code quality with runtime analysis", then, on the plan: "Follow your recommendations, but include
on this same phase the recipe on makefile to build a rom that includes the debug symbols". The scaffold named asmlift
and objdiff and no way to run the code. Its ELF has the symbol table and no debug sections, so a tool that reads the
ELF resolves names in it and neither source lines nor types.

**Measured before the decision.** On kl2dct at `b79b9f4` (nine C modules, all `agbcc`):

- `-g` after each module's flags gives five debug sections in the linked ELF (`.debug_line`, `.debug_abbrev`,
  `.debug_info`, `.debug_pubnames`, `.debug_aranges`) and `objcopy -O binary` of it is the built ROM, byte for byte.
- `old_agbcc -g` on one preprocessed unit: the same `.text` bytes as without it, and debug sections in the object.
- `@gba-kit/debug-info` 0.9.0 on that ELF maps `sub_0800141C + 4` to `src/main.c:351` and gives the function's
  signature; on the ELF `make` links both are `null`. `@gba-kit/gba-node` 0.9.0 runs the ROM with no BIOS file:
  600 frames in about a second, `AgbMain` entered once from `Init`, `InputHandler_Normal` 556 times from `AgbMain`.
- `npm install` in the project fails with a 404 while romlift is not on the registry (its `package.json` pins it).

**Decision.**

- **a. `make debug`.** `modules.mk` gains the target: each C unit compiled again by its compiler's recipe with `-g`
  after its own flags, into `build/debug/src/<module>.o`; linked with every other object of the build through
  `build/debug/ldscript.txt` (`ldscript.txt` with `build/src/` rewritten) into `build/debug/$(NAME).elf`. The recipe
  writes the ELF's bytes beside it and fails, removing the ELF, unless they are the built ROM's: debug information is
  only worth reading when its addresses are the ROM's. The C units are rebuilt on every run (FORCE), as `make
  expected` rebuilds its targets. Everything lies under `build/`, so `make clean` and `.gitignore` already cover it.
- **b. In `modules.mk`, not the `Makefile`.** As the rule of a hand-written source (D109) and the restored-stub
  warning (D111): a project whose `Makefile` init wrote earlier has the target at its next `generate`. The template
  `Makefile` only names it in its header.
- **c. `AGENTS.md`.** A section after asmlift's: when to run the code, what the debug ELF is and how it differs from
  the one `make` links, the install in a directory with its own `package.json` (`runtime/`, since the project's
  cannot install yet), one script that was run as printed, what else the engine does, and the rules that keep a
  result worth citing (addresses from the ELF, one change between two runs, a name claims what was observed, evidence
  for names and never for matching). `README.md` gets one paragraph, `.gitignore` `/runtime/out/`.
- **d. No dependency and no generated script.** The scaffold's `package.json` does not name gba-kit and romlift
  writes no file under `runtime/`: a project that never runs the game carries nothing, and romlift has no script to
  keep working against another package's interface. asmlift is named the same way.

**Measured after it.** `npm test`: 2,819 pass. `g4.multi-compiler` now runs `make debug` after reaching the SHA-1 and
requires the two debug sections, each C module's source name in the ELF and the ROM's SHA-1 for its bytes; it
passes with `agbcc` and `old_agbcc` units. On kl2dct, `generate` rewrites `modules.mk` alone and `make debug` works
with the `Makefile` of `a9b337d`.

**Consequences.** Every `generate` after this one changes `modules.mk`, so each object is rebuilt once (the stale
check hashes that file). A function still in `INCLUDE_ASM` has a symbol and no debug information in either ELF. A
module whose own `cflags` hold `-g` gets it twice in the debug build, which the compilers accept.

**Rejected.** Adding `-g` to the build itself (measured as neutral, but the ROM's build would then rest on a
property the SHA-1 check does not explain when it fails). Assembling the asm units with `--gdwarf-2` for line
information of the disassembly (not measured, and the listing already carries each address). A `debug` target in the
`Makefile` template (it would reach no existing project). A starter script written by `init` (d).

## D125. The scaffold preprocesses C with agbcc's system headers after the project's; the owner's decision of 4 December 2026

**Context.** A scaffolded project preprocessed C with `cc -E -x c -nostdinc -undef -I include` (D74 f), in the
`Makefile` and in the asmlift compiler line of `decomp.yaml`. Every other agbcc project (pokeemerald, sa2, sa3, tmc,
kleod, klonoa-empire-of-dreams) adds `-I tools/agbcc/include`, where agbcc's `install.sh` puts libc's and the
compiler's headers, and the standard `include/gba/` headers include `<stdint.h>`, `<stddef.h>` and `<string.h>`.
romlift's own headers include nothing with `<…>`, so a fresh scaffold built; it broke as soon as a project added the
usual headers. kl2dct patched its `Makefile` and CI by hand and kept `decomp.yaml` as written, whose line fails on
`src/main.c` with `'string.h' file not found`.

**Measured before the decision.**

- The C reconciliation (c-scan.ts headerCandidates, read-inputs.ts readHeaderTexts) resolved `#include <…>` from
  `include/` alone and `#include "…"` from the including file's directory, then `include/`. `<string.h>` therefore had
  one candidate, `include/string.h`, which no project holds: the include was left out silently, as any missing one
  is, with no diagnostic and no error. Since agbcc's headers define no `INCLUDE_ASM`, the planner's answer was right
  for them; it was wrong only where cpp would go on from an agbcc header to a project one (agbcc's `<string.h>`
  includes `<stddef.h>`, which cpp looks up in `include/` first).
- The CI template cached `tools/agbcc/bin` alone; on a hit `setup.sh` builds nothing, so `tools/agbcc/include` would
  be missing.

**Decision.**

- **a. `-I include -I tools/agbcc/include`.** The template `Makefile`'s `CPPFLAGS` and `decomp.yaml`'s asmlift line
  (`AGBCC_INCLUDE_DIR` in project-files.ts) pass both, the project's first, so a project header shadows agbcc's of the
  same name. `-I tools/agbcc` itself is not added (the owner's decision).
- **b. The CI caches both directories** `install.sh` fills, under a new key, `agbcc-include-<os>-<commit>`, so a cache
  saved with `tools/agbcc/bin` alone is never restored.
- **c. The reconciliation follows cpp's search order:** a quoted include from the including file's directory, then
  `include/`, then `tools/agbcc/include/`; an angle include from `include/`, then `tools/agbcc/include/`. agbcc's
  directory is never listed or walked as project headers are (it holds about a hundred files the project does not
  own): readHeaderTexts reads from it only the files an `#include` names that the project does not hold, and what
  those include in turn, a handful of small files. Before `./setup.sh` has run there is no such directory and the
  include is left out, as before. headerPath without `headers` still answers the `include/` key, never agbcc's.
- **d. `AGENTS.md`** states the search order and that a header under `include/` wins; architecture §6.3 and §6.6 say
  the same.

**Measured after it.** `npm test`: 2,821 pass. `g4.multi-compiler` now prepends a project `include/system.h` holding
`#include <stddef.h>`, `<stdint.h>` and `<string.h>` to both C modules: `make` (agbcc and old_agbcc units) and
`make debug` reach the SHA-1, and the `cc -E` line of the project's `decomp.yaml` preprocesses the old_agbcc module
with agbcc's `memcmp` and `uint32_t` in its output. With the old `CPPFLAGS` the gate fails in `make`:
`include/system.h:1:10: fatal error: 'stddef.h' file not found`. On a copy of kl2dct at `db764f4` (its `tools/agbcc`
linked), `generate` from this branch keeps all 731 files (exit 0), `make` reaches the SHA-1, and the new `decomp.yaml`
line preprocesses `src/main.c`, which the old one does not.

**Consequences.** A project made before this keeps its `Makefile`, `decomp.yaml` and CI as written: `generate` and
`update` rewrite none of them, so it needs the three lines by hand (kl2dct has two of them). An `INCLUDE_ASM` defined
in a header under `tools/agbcc/include/` would now be seen; none is.

**Rejected.** Listing `tools/agbcc/include/` as `include/` is listed (every file read on every run for nothing it can
answer). Leaving the reconciliation as it was (right in practice, but its resolution would no longer be the
`Makefile`'s). Rebuilding agbcc in `setup.sh` when `tools/agbcc/include` is missing beside a built compiler (the new
cache key already prevents the one way that happens).

## D126. romlift infers each C module's build flags: a library's own build, -O0's frame pointer, the idioms of -O1

**Amended by D128 f**: the -O2 reader also accepts `ands t, x`; the vote counts here were not measured again.

**Context.** A module's `compiler` and `cflags` (D47) were the user's to find. init wrote every C module at agbcc -O2,
so a project whose code was built otherwise learnt it only when no C it wrote would match: kl2dct's EEPROM code, built
at -O1, sat in a C module at -O2. Three things in a ROM tell a level apart. Nintendo's save libraries are built at
-O1 in every decomp that builds them. -O0 sets up a frame pointer in every function. -O1 and -O2 spell some
operations differently.

**Measured before the decision.**

- **The last `-O` wins**, on agbcc and on old_agbcc. A module's `cflags` follow its compiler's defaults
  (`-mthumb-interwork -Wimplicit -Wparentheses -O2 -fhex-asm`), so `-O1` there replaces the -O2 only if cc1 takes the
  last one. agbcc on tmc's preprocessed `eeprom.i`: the defaults then `-O1` give the same `.text` as `-O1` alone and as
  tmc's own flags, and `-O1 … -O2` the -O2 result. old_agbcc on kleod's `eeprom.i`: the same. tmc's Makefile
  (`-O2 … -O1`) and FE7J's (`CFLAGS += -O1`) already rely on it. Appending is enough; the level never has to replace
  the default.
- **Each version's compiler, by compiling.** Each reference's preprocessed C, compiled with both compilers, the
  defaults and the Makefile's level, and compared by `.text` with the reference object (equal but for the 2-byte
  pad after the last function):

  | Version | Where | Makefile | Compiled `.text` equal with |
  | --- | --- | --- | --- |
  | `EEPROM_V121` | kleod `src/eeprom.c` | old_agbcc -O1 | old_agbcc -O1; agbcc -O1 differs |
  | `EEPROM_V124` | tmc `src/eeprom.c` (kl2dct links it too) | -O1 | agbcc -O1; old_agbcc -O1 differs |
  | `FLASH1M_V103` | pokeemerald `src/agb_flash*.c` | -O1 | agbcc -O1, all three; old_agbcc differs for two |
  | `SIIRTC_V001` | pokeemerald `src/siirtc.c` | -O0 | agbcc -O0; old_agbcc -O0 differs |
  | `SRAM_F_V102` | FE7J `asm/agb-sram.s` | old_agbcc -O1 | not compilable: FE7J's file is hand assembly |
  | `FLASH512_V130`, `_V131` | sa2, sa3 `src/lib/agb_flash/` | agbcc -O1 | not compiled (no version of their own) |
  | `FLASH_V126` | sa1 | -O1 | not compiled (sa1 is no reference) |

- **The idioms.** Per object of the six tuning ROMs' maps (1,679 objects), the votes of the four sequences below:
  514 objects vote only -O2, 1,157 not at all. 3 objects (tmc, sa2, fe7j) hold one stray -O1 vote in -O2 code, a
  `movs` and a `cmn` with a branch between them; FE7J's -O0 code in `asm/` votes -O1 in 3 objects, since -O0 does not
  negate either; sa3's `agb_flash.o`, real -O1 code, votes 4 for -O1 and none against; one FE7J object of mixed
  code votes both. No C object built at -O2 votes -O1 twice with no -O2 vote.

**Decision.**

- **a. Three rules, per C module, the first with evidence decides** (`core/workflow/build-flags.ts`):
  1. **Library.** Every function of the module lies in the region signatures placed of one library version whose
     spec gives its `build`, or the module names the library (`library`, `version`). The save libraries' ID strings
     (`EEPROM_V`, `FLASH_V`, `FLASH512_V`, `FLASH1M_V`, `SRAM_V`, `SRAM_F_V`, three digits and a NUL; not the tail
     of a longer word; `core/signatures/library-ids.ts`) are the cheap check of which version the ROM holds: a placed
     version whose ID string is not the ROM's, or a version no signature file has, gets its family's level with no
     compiler. A library's code beside other code in one module is reported (`I_BUILD_FLAGS_MIXED`), never given the
     library's flags. Only libraries whose build is known count, so m4a's code in a module says nothing.
  2. **Frame pointer.** At least half of the module's Thumb functions set up `r7` from `sp` (`mov r7, sp` or
     `add r7, sp, #0`) within their first four instructions, read from the entry only (a `bl` pair is one
     instruction): -O0.
  3. **Level idioms.** `movs t, #k; bics x, t` and `movs t, #k; cmn x, t` vote -O1; `movs t, #k; negs t, t; ands x,
     t` and `movs t, #k; negs t, t; cmp x, t` vote -O2; `t` is one register throughout and never `x`. At least two
     votes, all for one level, decide it; votes for two levels are reported (`I_BUILD_FLAGS_MIXED`), never proposed.
     The rule comes after the frame pointer's because -O0 spells these as -O1 does.

  The numbers and the two idiom readers live in the profile (`CompilerProfile.buildLevels`,
  `idioms.setsFramePointer`, `idioms.levelIdiomAt`; D12), which the analysis never reads for them.
- **b. Precedence.** A module whose config sets `compiler` or `cflags` is the user's: nothing is inferred for it, and
  evidence that disagrees is `W_BUILD_FLAGS_DISAGREE`, the config kept. Library evidence beats the idioms; the
  frame-pointer rule applies to any C module.
- **c. Each version's build in its spec**, and so in the built file (schema 3, additive: `idString` and
  `build: { compiler?, cflags, note }` on a version, the compiler left out when no local build shows it). The builder
  refuses a reference ROM that does not hold its version's ID string (`E_SIGNATURE_ID_STRING_ABSENT`). New specs:
  `agb_eeprom` (`EEPROM_V121` from kleod, old_agbcc -O1; `EEPROM_V124` from tmc, agbcc -O1) and `agb_sram`
  (`SRAM_F_V102` from FE7J, -O1, compiler unknown). `agb_flash` 2004 carries `FLASH1M_V103` and agbcc -O1, `siirtc`
  2004 `SIIRTC_V001` and agbcc -O0.
- **d. A version with no evidence gets -O1, compiler unknown.** Every public decomp that overrides these libraries'
  flags builds them at -O1 (or `-O`, the same level): kleod, tmc, FE7J, pokeemerald, sa2, sa3 and sa1. A level that
  turns out wrong costs one line of the config; a compiler guessed wrong costs the same, and no evidence picks one.
- **e. init and update.** init writes the keys that differ from the module's default build and prints why, one
  `I_BUILD_FLAGS_INFERRED` each, such as `eeprom: -O1 (EEPROM_V124: Nintendo's EEPROM library)` or `main_9: -O1
  (14 idiom votes for -O1, 0 against)`. update proposes them as a `build` proposal, printed as `build 0x080512F0 eeprom: cflags
  = ["-O1"] (EEPROM_V124: …)`; `planPatch` adds the `compiler` and `cflags` lines after the block's last key, to a
  module that has neither, and still refuses any other change to a listed module. The regions of every built
  signature file count, listed in `[signatures] libraries` or not: a build names nothing. An ID string whose code no
  module can be tied to is `I_LIBRARY_BUILD_UNLOCATED`, with the keys to set.
- **f. `g6.build-flags`** (real tier). `bench build-flags` makes each object of a tuning ROM's map one C module and
  infers over them, then runs init. The gate requires the objects whose Makefile level it knows to get it (Klonoa's
  EEPROM old_agbcc -O1, tmc's -O1, FE7J's five -O0 files and its SRAM library, Emerald's flash and siirtc, sa2's and
  sa3's `agb_flash.o`), no other C object to get flags, and no init module given flags to overlap an object built
  otherwise.

**Measured after it.** `npm test`: 2,845 pass. `g6.build-flags` passes on the six tuning ROMs:

| ROM | Objects | Given flags | Notes |
| --- | --- | --- | --- |
| Klonoa | 34 | 1 | its EEPROM library, old_agbcc -O1 |
| tmc | 614 | 1 | its EEPROM library, -O1 |
| Emerald | 334 | 4 | its three flash files at -O1 and siirtc at -O0 |
| FE7J | 177 | 11 | the five -O0 files and the SRAM library, all right; five `asm/` objects of -O0 code by their frame pointers, unjudged; one object mixed |
| sa2, sa3 | 246, 274 | 1 each | `agb_flash.o` at -O1; the other flash objects get nothing; one object mixed each |

No C object built at -O2 gets flags on any of the six. init gives flags only on FE7J: 11 of its 47 modules, all -O0, over the -O0 files and `asm/` code alone. Every other init puts the save library in an `asm` module.

The new specs place 5 more members on FE7J (SRAM), 10 on Klonoa and 9 on tmc (EEPROM), none wrong. `bench run --scaffold` reaches every SHA-1. Every real-tier gate passes, `bench provenance` is clean and `bench regression` finds nothing.

On a copy of kl2dct (its `romlift.toml` holds an `eeprom` C module at 0x080512F0 and no flags), `update` proposes `build 0x080512F0 eeprom: cflags = ["-O1"] (EEPROM_V124: Nintendo's EEPROM library)`. `--write` adds the one line, and `generate` rewrites `modules.mk` and `objdiff.json` with it. Without signature files, `update` gives `I_LIBRARY_BUILD_UNLOCATED` with the same keys instead.

**Consequences.**

- The flags reach every consumer through the config, as hand-written ones did: `modules.mk` (the build and
  `make debug`), `objdiff.json`'s `scratch.c_flags`, and the asmlift line of `decomp.yaml`, which takes its unit's
  compiler and flags from `objdiff.json`. `make expected` assembles and needs none. On a copy of kl2dct, the written
  `cflags = ["-O1"]` gives `-mthumb-interwork -Wimplicit -Wparentheses -O2 -fhex-asm -O1` in all three.
- **At -O1 agbcc writes each address a function loads into `.rodata` too**, as a word nothing reads (`.LC0: .word
  gEepromConfig`), and the original builds did: kl2dct's ROM holds them after `EEPROM_V124`. A module at -O1 whose C
  holds such a function therefore defines read-only data, and the link refuses it until the module has a data range
  (`data_start`, D92). On a copy of kl2dct, the two functions of `src/eeprom.c` that take an address
  (`IdentifyEeprom`, `VerifyEepromDword`), C that matched at -O2 by chance, had to go back to `INCLUDE_ASM` for the
  link; with a data range they can stay. The scaffold's `AGENTS.md` says so.
- A module init cuts at 64 KiB may hold objects of two levels; the idioms then abstain (`I_BUILD_FLAGS_MIXED`, an
  info, since a stray vote is as likely as a real second level).
- **Limits.** -O3 and -Os were not tested, and no rule proposes them. No real -O1 game code was at hand: the tuning
  games build their own code at -O2, so the idioms are measured on -O1 library code and synthetic bytes, never on an
  -O1 game. A library version none of the specs holds is known only by its ID string. sa2's and sa3's flash objects
  past `agb_flash.o` get nothing, since no signature places them.

**Rejected.**

- **A learned -O1/-O2 classifier.** Mining instruction patterns from the tuning ROMs and judging them
  leave-one-game-out: about 100 patterns that told the levels apart on the other games were wrong on 5% to 42% of the
  held-out game's -O1 modules. A rule from codegen (what the compiler does at each level) holds where a statistic
  of five games does not; the four sequences above are such rules.
- **Asking asmlift.** Compiling each module's lifted C at each level and keeping the closest would need C for every
  function first, which is what the flags are for, and its score measures the lifter as much as the level.
- **Replacing the default `-O2` with the module's level** in the flag list (the last `-O` wins on both compilers, so
  appending already gives the level, and a hand-written project's `cflags` keep their meaning).
- **Placing a save library by the address of its ID string** (the string lies in the data, far from the code: kl2dct's
  `EEPROM_V124` is at 0x081D5618, its code at 0x080512F0, and SRAM's code never reads its string).

## D127. Fewer gates, each command run once: 64 gates become 47, every gate timed; the owner's request of 4 December 2026

**Context.** The real tier took about three and a half hours, and nobody could say where the time went: a gate
record held a verdict but no time. Much of it was the same work done again. `bench run --json`, the most expensive
command, ran once each for `g2.baseline-rows`, `g2.entries`, `g2.extents`, `g2.code-end` and `g3.readability`;
`bench speed --json`, nine serial analyses per ROM, once each for `g2.speed` and `g3.speed-budget`; `bench
dataset-check` for `g1.dataset-elf` and again for `g2.entries`; and `g3.self-check`, `g3.text-layout` and `g3.link`
each analysed and emitted every tuning ROM. Some gates checked what another gate or `npm test` already checks, and
eleven ci gates only re-ran tests CI runs anyway. tmc's PoC reference was read from `bench/.local/poc/tmc/scored.json`,
a gitignored dump, so a clean clone could not write the artifact without first running the PoC. The owner approved
the plan below: keep every check, run shared work once, time every gate, and remove the six gates he named.

**Decision.**

- **a. Six gates are removed**, each because another gate or test already holds what it checked:
  - `g3.self-check` and `g3.text-layout`: `g3.link` runs the same pass (tiling, re-encode, module size, text layout,
    paths) before it links, on every fixture and tuning ROM. It now fails unless each of those checks is reported
    and passes on every target, and on the real tier it requires all six tuning ROMs to link (`MIN_TUNING_LINKS`
    3 → 6, amending D62 h; all six linked before the change too).
  - `g1.dataset-elf`: `g2.entries` already runs `bench dataset-check` as its precondition. Its one extra check, that
    the tuning datasets are exactly fe7j, klonoa, pokeemerald, sa2, sa3 and tmc, moved into `g2.entries`, with its
    messages.
  - `g2.code-end`: `g2.regression` fails a code end more than 16 bytes from the ELF's on every tuning ROM
    (`bench/src/regression.ts`), which is the whole family.
  - `g2.poc-parity`: `historical` since phase 2 landed. Its evidence is frozen in `results.json`, and
    `test/local/poc-parity.test.ts` and `poc-lockstep.test.ts` check the same digests, rows and lockstep sets. Its
    one check those lacked, that the evidence's commit is an ancestor of HEAD, moved into `poc-parity.test.ts`. Its
    tmc scoping (`SCOPED_OUT`, D61 c) goes with it.
  - `g1.bench-harness`: it rescored the PoC's frozen dumps through `bench poc-check`. `g2.baseline-rows` compares
    romlift's rows with the same baseline (misses by reason, false entries by origin, size and owner, extent
    mismatches), and `test/unit/bench/score.test.ts` holds `scoreAnalysis` to `scoreRun`. Not covered: the frozen
    dumps' own counts, their scaffold verdicts and their determinism flags. They cannot change, since the PoC is
    pinned by content, so the owner accepted the removal. `bench poc-check`, `bench/src/poc-check.ts` and
    `bench/src/rescore.ts` go with it.
- **b. Eleven gates are folded into `npm test` or into one gate.** Each was checked line by line against the test
  that replaces it. Where a gate checked something the test did not, that check moved into the test:
  - `g1.checks-fail` … `g4.checks-fail` re-ran `test/mutation/phase<n>/`, which `npm test` runs anyway. Their one
    further check, that the files exist (a deleted mutation test passes by not running), is
    `test/mutation/inventory.test.ts`.
  - `g2.no-unreviewed` was `test/unit/bench/vocabulary.test.ts`'s check, which is stricter: every row of every
    dataset, sealed ones included, has a defined category.
  - `g2.synthetic-analysis` was `expectProblems` over every fixture in `test/unit/fixtures/analysis.test.ts`, also
    stricter on negative fixtures. The test now also fails when no fixture is found.
  - `g2.second-profile`: the gate built its dummy profile from agbcc through the entry points, which differs from
    the helper's `DUMMY_PROFILE`, so that derived dummy moved into `analysis.test.ts`, which now runs both on every
    fixture. The gate's `tsc` is `test/architecture.test.ts`'s.
  - `g1.thumb-roundtrip`, `g1.bl-sample`, `g1.arm-sample`, `g1.encoder-agrees` and `g1.context-corpus` read one
    corpus summary five times. `g1.corpus` reads it once, runs all five checks with their thresholds unchanged, and
    reports every failure, not just the first.
- **c. Shared runs.** `GateContext.npmShared(script, args)` runs an npm script once per `bench gates` invocation.
  `bench gates` makes a fresh directory in its scratch space and passes it to every gate process as
  `ROMLIFT_GATE_SHARED`. The first gate to ask runs the command under a lock (`withLock`) and writes the `ExecResult`
  there, keyed by sha256 of the command, its arguments and the gate's checked input digests. Every later gate with
  the same key reads it. A failing exit is shared as it is, so each gate judges exactly what it would have judged on
  its own. Outside `bench gates` (no directory) the gate runs the command itself, so every gate still runs alone.
  `bench run --json` (`g2.baseline-rows`, `g2.entries`, `g2.extents`, `g3.readability`) and `bench speed --json`
  (`g2.speed`, `g3.speed-budget`) are shared. Checks with different thresholds stay in their own gates; only the
  command's output is shared. After (a), `bench dataset-check` has one reader. The repeated analysis and emission
  of the g3 tree gates went with `g3.self-check` and `g3.text-layout`. Of the rest, `g3.raw-link` and `g3.link` use
  different printers, and `node --test` runs each gate file in its own process, so no in-memory result can be shared.
- **d. Every gate is timed.** A gate record carries `ms`, its wall time from the start of its test to its verdict.
  `bench gates` prints it beside the verdict. The real tier keeps it in `results.json`'s gate record, and
  `bench provenance` fails a real-tier record without it ("re-run the real tier").
- **e. tmc's PoC row is committed.** `bench/baseline/poc-dump-rows.json` (`romlift-bench/poc-dump-rows@2`) holds the
  row itself beside its dataset digest, row digest and tp; `export-poc --mode scored --pin` writes it. `bench run`
  reads it from there, refusing a row of another PoC source or made on another dataset (re-pin). No gate and no
  `bench run` reads a PoC dump any more; only `test/local/poc-raw-printer.test.ts` needs `--mode raw`.
- **f. `historical` is retired.** `g2.poc-parity` was its one user, so `historicalAfter`, `gateStep` and
  `decideHistorical` are gone, and provenance accepts only `pass`. Four verdicts remain (amending D29 and D50).
- **g. Smaller fixes.** The §13 rows of `g2.determinism` and `g3.tree-determinism` and their file headers said
  "both Node versions agree", stale since D115. `g4.c-data-fails-loud`'s header quoted an old `ASSERT` message.
  `g4.e2e-real` also built the sealed ROMs and counted them without letting them decide its verdict. The docs
  promise those counts, but `bench run --scaffold` already records them in `results.json` (each sealed entry's
  `init`), so the gate's repeat is dropped.

**Kept.** `poc-source.json` (export-poc, doctor-real and tmc's row are bound to it), `poc-digests.json`, the
`parity` member and `bench/src/parity-evidence.ts` (each row's parity digest and the local tests), `test/local/poc-*`,
`scoreRun` (the oracle `score.test.ts` holds `scoreAnalysis` to), `scored-run.ts` (export-poc), and `phase.json` at 6.

**Measured after it** (4 December 2026, on the owner's machine). `npm test`: 2,837 pass. The ci tier: every gate passes
but `g1.provenance` until the real tier is recorded, then all of them. The real tier, `bench gates --require 6 --tier
real`, took 1,934 s (32 min) of wall time for 24 gates, against about three and a half hours before (no gate was timed
then). Its ten slowest gates:

| Gate | Time |
| --- | --- |
| `g4.toml-mutations` | 442.9 s |
| `g2.speed` | 340.3 s (with the one `bench speed --json` run) |
| `g4.worktree` | 224.8 s |
| `g4.e2e-real` | 167.4 s |
| `g6.objdiff` | 141.2 s |
| `g6.ram-code-mapped` | 136.2 s |
| `g4.generate-idempotent` | 100.9 s |
| `g6.expected-bytes` | 64.1 s |
| `g6.signatures-loo` | 59.2 s |
| `g6.signatures-rebuild` | 56.1 s |

`g3.speed-budget` (0.3 s), `g2.entries` (6.7 s), `g2.extents` (0.4 s) and `g3.readability` (0.4 s) read the runs the
gate before them made; `g2.baseline-rows` (21.3 s) ran `bench run --json`. `g3.link` links all six tuning ROMs after
every self-check passes on each. `bench run --scaffold` reaches every SHA-1 and no row changed; `bench provenance` is
clean and `bench regression` finds nothing.

**Consequences.**

- 47 gates instead of 64: 4 in phase 1, 11 in phase 2, 7 in phase 3, 11 in phase 4 and 14 in phase 6.
- What a removed gate checked is now checked by a test or another gate, not by the gate record. Most of it runs on
  every `npm test`, not only when someone runs the gates.
- A slow gate can be found from the committed artifact.
- A clean clone writes the artifact without running the PoC.

**Rejected.**

- **Merging checks with different thresholds** into one gate, such as `g2.speed`'s 1.5× and `g3.speed-budget`'s
  absolute budgets. They share one measurement and stay separate gates.
- **Running gate files concurrently.** The speed gates measure CPU time, and need a quiet machine.
- **Sharing an analysis in memory across gates.** `node --test` isolates each file in its own process. Sharing
  through files is enough for the commands that cost the most.
- **Keeping `historical`** for a gate that no longer exists.

## D128. Preparing the first npm release: what the release audit found, what was fixed, and what the owner still decides; 5 December 2026

**Context.** romlift has no release yet: `package.json` is `private` at `0.0.0`, and the repository has been public
since 21 November 2026. Before the first `npm publish` the owner had the tree audited as a stranger would meet it:
the tarball, a fresh user's first run, the README and docs, the internal docs, the core, the shell and CLI, and the
generated project. Each finding was then checked again by a second reader. 87 findings were confirmed: 8 blockers,
24 major and 55 minor; 55 a change of code or text could settle, 20 that need the owner, and 12 about the
project's guide page, which is not in this repository. The blockers were three facts seen from several sides: on a Node older than 24.2
every command printed nothing and exited 0; the README, the templates and one diagnostic said romlift is not on npm;
and the README was a development log with no usage documentation. This record covers the three steps that fixed the
first kind, on the branch `release-prep`, and lists the second kind. No gate, threshold or budget changed, and
`version` and `private` were left as they are.

**Decision.**

- **a. The bin is a launcher that refuses an old Node** (amending D68 b and D72). `package.json`'s `bin` is
  `dist/cli/bin.js`: `src/cli/bin.ts`, a plain `#!/usr/bin/env node` file, calls `src/shell/launcher.ts`, which
  refuses a Node below 24.7 with one line and exit 1, then runs `main.js` in a child Node under the heap cap. Before,
  the bin was `main.js` behind `#!/usr/bin/env -S node --max-old-space-size=1024`: `import.meta.main` is undefined
  before Node 24.2, so its entry block never ran, and `env -S` needs an `env` that splits its argument. Both files
  keep to syntax an old Node parses. The cap stays 1,024 MiB (D72) and `ROMLIFT_MAX_OLD_SPACE_MIB` replaces it; a
  command that is aborted, as V8 ends a process at its heap limit, prints how to raise it. `main.ts` keeps its first
  line for a `main.js` executed directly, and refuses an old Node too.
- **b. Packaging.** `npm run build` removes `dist/` first and emits nothing on a type error; `prepack` builds, and
  strips the `source` export conditions from the packed manifest (`bench/tools/pack-manifest.ts`), which `postpack`
  restores. `package.json` gains `keywords`, `homepage`, `bugs`, a `./package.json` export and `os: ["darwin",
  "linux"]`. CI and `packed.yml` run the newest Node 24 and 24.7.0, the engines floor.
- **c. The command line.** A usage error of a known command prints its message and a pointer to that command's
  help, not the program's usage. With `--json` a usage error and an internal error print a diagnostic line (`E_USAGE`,
  `E_INTERNAL`, the CLI's own `codes.ts`) and the summary, so every `--json` run ends in NDJSON. `help [command]`,
  `-v`, an exit-codes line in the usage, `init --no-lock`, a progress line while npm is asked, and `explain` by name
  or bare eight hex digits are new. `rename` says to run `generate` next. `help <command>` prints that command's
  help whatever follows it: until the review of pull request 26 `help init rom.gba` ran `init`.
- **d. Input and config mistakes are named up front.** An odd-length ROM is `E_ROM_NOT_GBA`, not a failed self-check
  (exit 1, not 3). An odd `size` on a function is `E_FUNCTION_MISALIGNED`. A `kind = "c"` module over the header or
  the startup code is `E_MODULE_KIND_INVALID`. A signature file whose library or member name is not a legal name is
  skipped by name (`W_SIGNATURE_FILE_SKIPPED`) instead of ending `init` with exit 70. `[build] name` edited after
  `init` is `W_BUILD_NAME_IGNORED`: it is diagnosed, not honoured, because honouring it would rewrite write-once
  files.
- **e. Writes.** `init` appends the patterns a `.gitignore` that was already there lacks (`I_GITIGNORE_EXTENDED`),
  so `git add .` cannot stage the ROM. `generate --out` never replaces a file it does not own (`E_PATH_NOT_OWNED`).
  Write temporaries are deleted, and the scaffold's `.gitignore` ignores `.*.tmp`.
- **f. The -O2 idiom reader accepts `ands t, x`** (amending D126). `levelIdiomAt` read only `movs t, #k; negs t, t;
  ands x, t`; agbcc at -O2 writes either operand order. Checked on agbcc and old_agbcc output of a 24-function
  sample (only -O2 votes at -O2, -O3 and -Os; none from -O0 or -O1 output) and on the objects of five tuning ROMs'
  maps (1,065 objects: the new order occurs in 172, in none that also holds an -O1 vote). tmc was not checked. D126's
  vote counts predate this and were not measured again.
- **g. What a user reads stands on its own.** No diagnostic message, help text, generated file or template cites a
  decision number, a phase, a review finding or a document the package does not ship, and none says romlift is not
  published. romlift is described as the npm package (`npx romlift`, `npm install romlift`); `ROMLIFT_CLI` is the
  way to run a source checkout, as `node <checkout>/dist/cli/bin.js`. Two tests hold this:
  `test/unit/diagnostics/user-facing-text.test.ts` over the strings of `src/`, and
  `test/unit/scaffold/render.test.ts` over every rendered scaffold file. The `meaning` strings of the code tables,
  which no command prints, and the contributor docs still cite decisions.
- **h. The generated project.** `setup.sh` checks the ROM before it fetches or builds agbcc, so its duties are now
  (1) the toolchain, (2) the ROM, (3) agbcc, (4) romlift, (5) the tree; the tool check covers `make`, `git`, the host
  compiler, binutils under the Makefile's `PREFIX`, and `node` at the engines floor with `npm` unless `ROMLIFT_CLI`
  is set. It registers `tools/agbcc` as a submodule only when the project is the top of its repository. The scaffold
  title is one printable line (`displayTitle`), the build name when the header's title is empty. `AGENTS.md` gains a
  `romlift.toml` reference and no longer cites a header the project lacks; the README and `AGENTS.md` name every
  file `init` writes, and say macOS, Linux and WSL 2.
- **i. Workflows.** Every action of romlift's five workflows and of the generated `build.yml` is pinned to a commit
  SHA with its version in a comment, with `permissions: contents: read` and no persisted checkout credentials. The
  generated workflow has a `rom` job that checks for the `BASEROM_URL` secret and a `build` job that needs it:
  without the secret the build is skipped and the run says "Not built", so a green check is not read as a match. Its
  header says the URL must be private storage of the user's own dump.
- **j. The README is a user's README**, since it is the page npmjs.com shows: what romlift is and is not, the
  requirements and platforms, the quick start, the five commands, what a generated project contains, library
  signatures as they behave today, the limitations, the ROM note, how to report a bug, and running from a source
  checkout. Every `sh` block in it was run as written in bash and in zsh against the `far-jump` fixture, `npx
  romlift` through a shim since the package is not on the registry. The phase history that was its Status section
  is `docs/history.md`, unchanged.
- **k. Three user references under `docs/`**: `cli.md` (each command's options, the environment variables, the exit
  codes, the `--json` lines), `romlift-toml.md` (every key the schema accepts and how `compiler` and `cflags` are
  inferred) and `diagnostics.md` (every code, what it means and what to do).
  `test/unit/diagnostics/reference.test.ts` holds the last equal to the codes the `codes.ts` files define, severity
  included. They are linked from the README and are not in the tarball: `files` stays `dist/` and `templates/`, and
  no message points at a document.
- **l. Contributor docs follow the code.** `AGENTS.md` no longer says there is no formatter (D119), and has the
  launcher, the heap variable, the CI matrix and a section on what a user reads. `signatures/index.md` no longer
  names `romlift signatures build` (D108) or says the specs ship. Four stale rows of architecture.md are corrected
  (§13 `g1.runtime-deps`, the §2 tree's exports, the file of the sig rules in §4.1, §8.5's commands and scripts).
  The owner's home directory in eight documents is `<bench-root>`, a path text change only.
  `CHANGELOG.md` starts with an "Unreleased" entry for the first release.

**Measured after it** (5 December 2026, on the owner's machine, macOS, Node 24.15). `npm test`: 2,874 pass, 0
fail; `npm run lint`, `npm run format:check` and `npm run typecheck` clean. The packed tarball installed into a
scratch project built the `far-jump` fixture to its SHA-1 (step 1). A project nested in another repository and one
at its own repository root both built to their SHA-1 from the real agbcc (step 2). The README's blocks: a fresh
clone, `npm ci` and `npm run build`; `init`, `./setup.sh` and `make` ending `rlfx.gba: OK`; `generate --dry-run`,
`update --write`, `rename`, `generate` and `explain` by address and by name, in bash and in zsh (step 3). The
refusal of an old Node was seen on Node 14.20, 16.20.2, 18.20.4, 20.12.1 and 22.12.0.

The job's last step then ran the real tier once, on the same machine, and committed `bench/results.json` at
`c08ca5a6`. `npm run corpus`: 100% round-trip. `npm run bench -- run --scaffold` (213 s): every tuning ROM links
to its SHA-1 with both printers and builds as a user builds it (`init`, `./setup.sh`, `make`); no count of any row
moved against the artifact of D127 (entries, extents, signatures placements, objdiff differences, readability),
both sealed ROMs pass, and only the tree digests, the source digest and the memory figures changed (32 MiB synthetic
ROM under the 1,024 MiB cap: `init` peak RSS 1,130 MiB, `generate` 1,007 MiB). `npm run bench -- gates --require 6
--tier real`: 24 of 24 gates pass in 1,805 s (`g2.speed` at calibration ratio 1.009, load average about 2 to 4).
The `ands t, x` order (f) moved one figure of `g6.build-flags`: tmc, which step 1 could not check, now has 1 object
whose level votes are mixed (0 before); the objects and `init` modules given flags are the same on all six ROMs
(tmc 1 object, 0 of 53 modules), so no inferred flag changed. Which tmc object it is was not looked up. `bench
provenance` and `bench stale-check` accept the artifact, and `bench regression` finds none against `e4cadd7d`. The same step packed the
tarball (715 files), installed it into an empty directory and ran the README's quick start on the `far-jump`
fixture from the installed bin, to `rlfx.gba: OK`, with `ROMLIFT_CLI` set for `./setup.sh` because the registry
answers 404 for `romlift`; without it `init` defers the lock (`W_LOCKFILE_DEFERRED`) and `./setup.sh` stops at its
npm duty with npm's own message.

**Not verified.**

- Node 24.7.0 itself, the engines floor, was not run locally (the oldest local Node 24 is 24.13). Its first run was
  the CI matrix of pull request 26, where `ci.yml` (`npm test`, the ci-tier gates) and `packed.yml` (the installed
  tarball through `init`, `./setup.sh` and `make`) pass on it.
- The generated `build.yml` has not run on GitHub. romlift's own five pinned workflows have: all seven jobs of pull
  request 26 pass.
- The npm path of a generated project (`init`'s lock step, `setup.sh`'s `npm ci`, a bare `npx romlift generate`)
  has never run against a registry that holds romlift: every end-to-end run so far sets `ROMLIFT_CLI` or installs a
  local tarball (`g4.packed-e2e`).
- No run on Linux was made in these steps, and none on Windows or WSL at any time.

**Open owner decisions before the release.** The audit's findings that code cannot settle. Facts as found; no legal
conclusion is drawn here. An item the owner has since decided says so.

1. **The version and the `private` flag.** `package.json` has `"version": "0.0.0"` and `"private": true`. `init`
   writes the package's version as an exact pin into each project's `package.json`, so the first released version
   is what every new project installs, and the projects made so far pin `0.0.0`.
   *Decided by the owner, 25 December 2026:* the first version is 0.1.0. The version and the removal of `private` are
   applied in the pull request that also brings the source comments and the templates up to date.
2. **The npm name.** `npm view romlift` returned E404 at the audit: the name is not registered. The public README
   and every generated project install `romlift` by that name.
3. **Whether library signatures ship** (D40). The tarball holds no signature file and no spec, so an installed
   romlift names no library and prints `W_SIGNATURES_ABSENT`. Built files hold masked bytes of library code read
   from commercial ROMs; building them needs six reference checkouts with their ROMs. D40's alternatives stand:
   ship nothing, ship the built files, or ship hashed windows. The README describes today's behaviour and announces
   none of them.
   *Decided by the owner, 25 December 2026, for the first release only:* it ships no library signature files. Later
   releases stay open (D40).
4. **The release procedure.** No workflow has a tag or release trigger or an `npm publish` step, there is no
   version tag, and no run of the default install path against a registry (see "Not verified"). `prepack` now
   builds, so a manual publish cannot ship a stale `dist/`. A prerelease under a dist-tag other than `latest` would
   exercise that path before `latest` exists.
5. **The public `docs/` process log.** `docs/` holds about 19,000 lines of plan, phase records, reviews and
   decisions. They link an artifact outside readers cannot open, name files and a project that are not public, and
   describe a private proof of concept. This step moved the README's log into `docs/history.md` and changed nothing
   else there.
6. **The personal email in the commit history.** The audit counted 1,170 commits under the owner's personal
   address and 24 under GitHub's noreply address. The repository is already public.
7. **The provenance of `templates/include/gba/io_reg.h`.** 222 of its 236 macro names also appear in
   pret/pokeemerald's header, and it follows that header's conventions. D106 d records that the scaffold writes
   these headers, not where their content came from. Whether text was copied was not established. The file ships in
   the tarball under romlift's MIT licence.
   *Decided by the owner, 25 December 2026:* the file stays as it is, after a comparison with pret/pokeemerald's
   `include/gba/io_reg.h`: 222 of its 236 names are shared, all with equal values, 215 of them in the same order, and
   183 of its 240 non-blank lines are equal apart from spacing.
8. **Third-party symbol names in bench data and specs.** `bench/baseline/`, `bench/results.json`, the datasets and
   `signatures/specs/` name symbols, object paths and commits of the reference decompilations (pret, SAT-R,
   zeldaret, MokhaLeee, testyourmine). No ROM bytes are present, and none of it is in the tarball.
9. **The agbcc fork.** Every generated project fetches `https://github.com/macabeus/agbcc.git` at one pinned commit
   (`templates/agbcc.json`). GitHub reports it as a fork of pret/agbcc with no licence file detected. A project
   already made breaks at `setup.sh` if that commit stops being reachable; `AGBCC_URL` names a mirror.
10. **The `./internal` export and the library API.** `package.json` exports `.`, `./node` and `./internal`, and the
    tarball carries modules only the bench reaches (the corpus harness, the signature builder). No user document
    describes the API or says whether it is stable; the README describes the CLI only.
11. **The proof of concept behind the real tier.** `bench doctor-real` and part of `npm run test:local` need the
    checkout `ROMLIFT_POC` names, which has no remote. Since D127 no gate and no `bench run` reads a PoC dump, but an
    outside contributor cannot pass `doctor-real`.

Two findings of that kind were settled as the job's instructions directed, and stay the owner's to reverse: the
platform statement with `os: ["darwin", "linux"]` (b, h, j), and the generated workflow's ROM secret (i).

**Consequences.**

- An unsupported Node, an unusable command line and a bug each end in a message and a non-zero exit, in text and in
  NDJSON.
- A change a user can see now touches more than the code: the README, one of the three references, the changelog,
  and for a new code a row of `diagnostics.md`, which a test demands.
- One more Node start per command (the launcher's child).
- The generated tree's bytes changed (comment tags in `modules.mk`), as did the scaffold's, so every tree and
  source digest of `bench/results.json` was regenerated by the job's last step. More small -O2 modules can reach
  the vote minimum (f); no row of the real tier moved, and one tmc object's votes became mixed (see "Measured after
  it").
- Projects made before this keep their old write-once files: no romlift command rewrites them.

**Rejected.**

- **Shipping the three references in the tarball** so that a message could point at them. No message points at a
  document (g), and the README's links resolve on GitHub and on npmjs.com.
- **Generating `diagnostics.md` from the code tables.** A table's `meaning` is written for contributors and cites
  files and decisions; a user's row says what to do. The test holds the two sets equal instead.
- **Honouring a `[build] name` edited after `init`** (d): it would rewrite files `init` wrote once.
- **Editing `bench/baseline/poc-2026-10-16.json`**, which holds the owner's home directory as `benchRoot`: it is the
  proof of concept's frozen baseline, pinned by content (D11, D50).
- **Rewriting the phase records** beyond the path text: they are history.
- **Announcing a decision on signatures, the version or the API in the README.** It states what the package does
  today.

## D129. A low optimisation level comes with a word on the data range it needs; 26 December 2026

**Context.** D126 lets `init` write, and `update` propose, `-O0` or `-O1` for a C module. Below -O2, both compilers
also write each address a function loads into `.rodata`, and the linker script places a C object's read-only data only in
a data range (`data_start`, D92). In a trial on kl2dct, `update --write` gave its `eeprom` module `cflags = ["-O1"]`, and
the next build failed with "src/eeprom.c defines data": two of its functions load an address. Their C had been matched
at -O2. D126 knew this and `AGENTS.md` said it, but no command did.

**Decision.**

- **a.** `I_BUILD_FLAGS_DATA_RANGE`, one info for all the modules `init` or `update` gives -O0 or -O1 that have no
  `data_start`. FE7J's init gives flags to 11 modules, so a line for each would bury the rest.
- **b.** `W_BUILD_FLAGS_DECOMPILED` in its place, one for each such module whose own C file defines functions. Only
  `update` can meet one. It names up to five of them, and says that the C may stop matching and what to do.
- **c.** The proposal stays, and `--write` still applies it: the level is what the ROM's code shows, and the C matched
  without it by chance.

**Consequences.** `update` now reads `src/*.c`, for this warning alone; when it cannot, it gives the note of (a). A
function in a file the module's source includes is not counted.

**Rejected.** Proposing `data_start` too: the range must hold exactly what the module's C defines, which depends on
which functions are C. Refusing `--write`: the user may want the level first and the C after.

## D130. asmlift reads the debug ELF; the owner's words of 27 December 2026

**Context.** `init` gave asmlift the ELF `make` links, with the comment "add DWARF for types". That line is older than
`make debug` (D124), which was added for gba-kit and never connected to it. So asmlift had a project's names and none
of its types, and neither it nor romlift said so: two batches of kl2dct drafts were measured that way before it was
noticed.

**Measured before the decision.** kl2dct at `bb7cae3`, asmlift 0.13.0, 73 functions of at most 200 instructions, 30 s
each, scored with each ELF. Of the 60 scored with both, 4 score better with the debug ELF, 56 the same and none worse.
Drafts gain field names (`gUnk_03004CA0.globalFrameCounter` for a cast and an offset).

**Decision.**

- **a.** `tools.asmlift.elf` is `build/debug/<name>.elf`. `versions[].paths.elf` stays the ELF `make` links.
- **b.** `AGENTS.md` runs `make debug` before asmlift, and says that asmlift stops while the file is missing and reads
  old types when it is stale.
- **c.** `g4.multi-compiler` requires that the ELF `decomp.yaml` gives asmlift is the one `make debug` wrote and that
  it describes a struct of a project header, which the ELF `make` links does not. The gate reads the ELF and does not
  run asmlift, which is no dependency of romlift.

**Consequences.** asmlift needs one more command first, and exits with an unreadable-input error without it, where it
used to run with names alone. A global's type is in the ELF once some C uses that global (seen on a fresh kl2dct
project: declared alone it is not, used by one function it is), so a new project gains with its first functions.
`init` writes `decomp.yaml` once, so a project made before this changes the line by hand.

**Rejected.** Building the C with `-g` in `make`: the flags of the default build are the original's. Making `make
expected` build the debug ELF: it needs a build of the C that compiles, and the targets do not.
