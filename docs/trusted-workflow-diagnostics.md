# Inert diagnostic preservation and parent reconciliation (DYR01-S6)

`templates/trusted-pr-validation.diagnostics.json` adds finite future requirements
after S5 classification. `scripts/trusted-workflow-diagnostics.test.js` has a
test-local reconciliation model over explicit synthetic records. No runtime
consumer exists. Closure is **UNVERIFIED_DO_NOT_WIRE**; implementation remains
**UNIMPLEMENTED / SPECIFIED_NOT_ENFORCED**. Positive model results remain only
`consistent_unaccepted / POLICY_MATCH_NOT_AUTHENTICATED`.

## Exact source and new characterization

S6 reuses the ten saved source files indexed by S4's helpers requirements, with
zero new upstream collection. The JSON binds the exact S4/S5 requirements hashes
and commits. Versions remain actionlint 1.7.12
(`914e7df21a07ef503a81201c76d2b11c789d3fca`), ShellCheck 0.11.0
(`aac0823e6b58f8a499e856e93738082691cbf212`) and Pyflakes 4.0.2
(`4756a379502d8692cc5023f1b19aa92d190bfb3d`). S4 records full URLs, trees, blobs
and SHA256s. Saved identity is not publisher authentication or installed equality.

| Explicit source behavior | Consequence derived here; future requirement |
| --- | --- |
| [ShellCheck extraction](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/rule_shellcheck.go#L204-L235) decodes fields, subtracts one from line and trims a final period in the rule message. [Pyflakes](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/rule_pyflakes.go#L117-L172) searches markers and skips unmatched text. Callback errors return separately. | Display text cannot identify all original occurrences. Preserve raw bytes, original origin/severity/location and separate mapped display fields. S5 already retains partial-parser and exit-loss limits. |
| [Linter](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/linter.go#L547-L639) gets parser errors, returns on visitor failure, otherwise appends rule errors, filters, sets filepath, sorts and compacts. | Capture parser/rule occurrences before filtering/compaction and retain multiplicity. Comparator/equality definitions and full parser/rule implementations are uninspected; this is not a claim about every duplicate upstream removes. |
| [Filter](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/linter.go#L649-L672) skips errors matching command or path-config ignore and logs a count difference. | Filtered-to-empty is not original no-findings. Every item needs a disposition and external policy reason. Initial S6 exemption and deduplication allowlists are empty. |
| [Process callback](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/process.go#L92-L108) returns into an errgroup; command wait returns its error; [visitor](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/pass.go#L50-L88) returns on callback errors. [Multi-file aggregation](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/linter.go#L388-L428) returns before process wait on outer error; on success it appends per-file errors, with a separate custom-format Print error path. | One fatal aggregate is not an all-error or all-completion ledger. Require every expected unit, occurrence, error and descendant even after early return. Formatting implementations, writer-loss behavior and all error-emitting dependencies are uninspected. |
| [Command](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/command.go#L153-L193) returns checking fatal=3, retained issues=1, otherwise=0; invalid flags=2, help/version=0. [Main](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/cmd/actionlint/main.go#L11-L18) passes that result to os.Exit. | Parent no-issues/zero does not override findings, failure, uncertainty or missing accounting. S6's explicit indeterminate/3 requirement is a conservative future convention, not an observed upstream indeterminate code. |

These characterize degradation and propagation, not defects against an existing
upstream contract. No upstream code changes or helper execution occurred.

## Chosen finite contract

Start with S5's original classified observations and retain all its raw streams,
process/completion and parse metadata. Bind S4 helper identity and separate
source/target/event/run/attempt/graph and event-specific candidate tuples. Each
diagnostic/error occurrence belongs to a workflow/job/step/helper unit, with
original identity, bytes, severity/code/message/location and original state.
Equal text in different units, or repeated text within one unit, keeps distinct
occurrence IDs. Sort order may change; origin, payload and counts may not.

An occurrence appears exactly once at extraction, filtering, sorting and
forwarding. Each filter record includes its original payload, disposition,
trusted reason and immutable policy identity. The initial policy permits only
retained/forwarded items. Accounted filtering or deduplication still rejects.
A future externally approved exception must retain every occurrence and the
original child state. Candidate ignore text, stdout, summaries, empty logs and
matching fabricated receipts never authorize an exception.

The deterministic order first rejects broken accounting, then selects a summary
with precedence helper failure, indeterminate, findings, no findings, retaining
every original state. A checking parent must complete and match that state and
the finite 3/3/1/0 exit convention. Any blocking child still rejects even when
the parent agrees. Missing or conflicting parent fields also reject. A failure
summary cannot excuse a missing diagnostic from another child.

The test model starts **after** S5 classification; it checks an explicit projection
of original classifications, raw diagnostic/error bytes, completion and unit
identity, not the entire S5 decoder/process schema. It does not reclassify or
authenticate original output. Its literal ShellCheck and Pyflakes samples are
synthetic decoder-input profiles, not complete emitter/reporter compatibility.
Fixtures mutate real ledger values: drop, duplicate, truncate, rewrite severity,
code, message or origin, misattribute identical text, filter to empty, hide
failure/indeterminate/completion, contradict parent exit and omit descendants.
Additional records exercise parser/rule origin and formatter errors. Reordering
with all occurrences retained remains accounted; findings remain blocking.

Finite bounds (16 units, 128 diagnostics and 16 errors per unit, 65,536 raw bytes
per record) are proposed synthetic model bounds, not production measurements.
The matching forgery counterexample can fabricate original observations and
expected context together; its positive result is still unaccepted. There is no
native acknowledgment, invocation receipt, authenticator or scheduler fence.

## Preserved contracts and limits

All four direct groups (`changes`, `workflow-lint`, `scripts`, `supply-chain`)
require success; direct/path/generic allow-skipped remains empty. The additional
future diagnostic policy does not change ordinary CI's legitimate filters or
skips. Trusted source-bound NOT_APPLICABLE requires an externally expected reason
and no invented invocation; unknown applicability, silent disable and missing
work reject. All fifteen unresolved S2 leaves remain mandatory. Fictional
successful descendant records in tests do not close any real leaf.

PR head/base/event-merge/checkout/ref remains distinct from merge-group
group/base/checkout/ref. Future workflow SHA stays null and externally selected;
no recursive self-hash. Immutable external selection, distinct identities,
all-success groups, mandatory descendants and non-authenticating comparison are
**still valid**, evidence rank 1 from the reviewed design/CONTRACT-V1, with S4/S5
source-only requirements preserved as unmerged proposals.

Three new files, no caller or migration: a prose-only alternative would not
exercise loss mutations; a shared parser/runtime adapter would cross the
authorized boundary. Tests use `node --test scripts/trusted-workflow-diagnostics.test.js`
and execute no helpers, tools, upstream/candidate code or commands. Existing
S1–S5, comparators, workflows, actions, gates, dependencies, pins and governance
are unchanged. These additions are reversible by a normal future source change.

Newly specified: per-occurrence preservation across extraction/filter/sort/forward,
explicit no-exemption dispositions, separate errors and deterministic parent
reconciliation. **Still unimplemented:** collection, real inventory/descendant
closure, original-output classification in a consumer, lossless enforcement and
authenticated parent results. Also unverified: immutable harness/config/helper
sealing; assets/build/installed/host equality; external runtime/deferred
descendants; actual closed workflow/all-ref coverage; native authenticity and
selected/evaluated bytes; isolation/freshness/bypass/merge blocking; full semantic
correctness and owner acceptance. S5's uninspected emitters/entrypoints remain
unverified. No runtime/browser/operational acceptance follows from source review
or ordinary automatic CI. Engineering/Platform owns later implementation/proof,
Architecture/Security boundary review, Quality independent evidence assessment,
and designated owners retain promotion and acceptance.
