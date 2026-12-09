# Inert helper output and exit classification (DYR01-S5)

`templates/trusted-pr-validation.outputs.json` specifies finite output/exit
requirements. `scripts/trusted-workflow-outputs.test.js` contains literal
synthetic bytes and a test-local classification model. Nothing consumes these
requirements at runtime. Closure remains **UNVERIFIED_DO_NOT_WIRE**; enforcement
is **UNIMPLEMENTED / SPECIFIED_NOT_ENFORCED**.

## Progress beyond S4

S4 characterized helper propagation and listed symbolic output/fault labels.
S5 specifies a concrete finite decoder-input profile, normal-exit relationships,
raw separated stream records, process stages, loss counters, completion states
and parse status. Fixtures now distinguish actual `null`, `[]`, diagnostics,
malformed/trailing JSON, unmatched/mixed/truncated Pyflakes text and missing
newlines. An ordinary diagnostic result is distinct from helper failure.
Neither classification nor a passing fixture supplies runtime evidence.

All ten saved source files and identities from S4 are reused, with zero new
upstream files. The requirements bind S4's source inventory by SHA256; that
inventory records exact commits, trees, blobs, source hashes and URLs. Versions
remain actionlint 1.7.12 (`914e7df21a07ef503a81201c76d2b11c789d3fca`),
ShellCheck 0.11.0 (`aac0823e6b58f8a499e856e93738082691cbf212`) and Pyflakes
4.0.2 (`4756a379502d8692cc5023f1b19aa92d190bfb3d`). Source identity is not
publisher authentication, installed equality or source-to-binary proof.

| Source observation at those exact revisions | Classification consequence |
| --- | --- |
| actionlint `process.go:24-68`: stdout or combined output is returned; positive nonzero exits with output lose status. | Preserve exact exit and separated streams independently in a future implementation. This observed degradation is not a fail-closed control. |
| `rule_shellcheck.go:10-16,204-235`: five fields decoded; null/empty array return no issues without semantic field validation. | `null` is unsupported; only a complete profile empty array with normal exit 0 can classify no findings. |
| `rule_pyflakes.go:53-59,117-172`: combines channels; searches for marker/newline, discarding unmatched text. | Require whole-stream accounting; nil parser error cannot prove coverage. |
| ShellCheck `shellcheck.hs:191-206`: normal mappings 0 no problems, 1 problems, 2 runtime exception, 3 syntax failure, 4 support failure. | 0 plus empty array is no findings, 1 plus diagnostics is findings; 2/3/4 are helper failure with independent parse status. Other exits remain indeterminate. |
| Pyflakes `api.py:18-51,166-185`: normal API path exits with warnings > 0; syntax/decoding reports contribute warnings. | Conditional 0/1 mapping assumes that API checking path and Python exit semantics. Installed console entrypoint, reporter format, startup and other exits remain unverified. |
| actionlint `linter.go:388-398,574-596,632-672`, `command.go:153-193`, `cmd/actionlint/main.go:11-18`: early outer errors, disabled rules, filters and help/version success. | Parent zero cannot establish coverage or recover discarded diagnostics. No actionlint raw diagnostic parser is specified. |

## Normative finite profile, not an upstream format claim

The model consumes only explicit synthetic data. Its proposed bounds are 65,536
bytes per stream, 128 diagnostics, coordinates 1..999999 and normal exit codes
0..255. These are conservative finite model limits, not observed runtime
guarantees or measured production sizing. Exceeding them is indeterminate.
Streams require exact byte arrays, strict UTF-8, completeness and encoding
metadata. Only TAB, LF and CR raw ASCII control bytes are permitted; BOM, NUL,
other ASCII controls, replacement decoding and combined or missing streams are
unsupported. Original bytes and process fields remain
unchanged, including on failure. No cross-channel ordering claim is made.

ShellCheck accepts one compact canonical JSON array, optionally with one LF.
Each record has exactly the five actionlint-consumed fields: positive bounded
line/column, positive integer code, a known level and nonempty message without
control characters. The
test requires JSON re-encoding to reproduce the input, rejecting duplicate keys
and noncanonical spelling. This narrow synthetic decoder-input subset avoids
inventing a full parser. The actual JSON formatter was not inspected: extra
fields, full emitter compatibility, pretty formatting and other representations
are unsupported. A profile-valid diagnostic is not claimed to be actual emitted
upstream output. Additional source/profile work is needed before any consumer.

Pyflakes accepts empty stdout or complete `<stdin>:ROW:COL: MESSAGE` lines with
LF/CRLF termination and no unmatched prefix, tail, blank or continuation line.
Only stdout diagnostics are in this subset. Syntax multiline, stderr-only and
mixed-channel diagnostics remain indeterminate even when upstream might report
an ordinary issue. This intentionally sacrifices compatibility to avoid treating
discarded text as clean. It does not redefine those upstream issues as failures.

No findings requires code 0 and no diagnostics; findings requires code 1 and
one or more profile diagnostics. Contradictory combinations, unsupported exits,
nonempty stderr or incomplete/malformed/unsupported output are indeterminate.
Known ShellCheck failure codes remain helper failure regardless of parse status;
their raw streams are retained. Explicit phase failures also classify helper
failure only with consistent stage/error/completion fields. Missing or contradictory
stage records are indeterminate. Signal, timeout, cancellation, pending and
unknown completion never become no findings. Signal and normal exit are distinct.

Process stages (construction, spawn, invocation, stdin write/close, wait), loss
counters and completion metadata are **future normative requirements**. They
are not a provider receipt, invocation acknowledgment, scheduler fence or
authentication design, and are not collected or verified against a real process.
The finite stage ordering is a synthetic consistency convention; it does not
claim that the inspected upstream process path already has those guarantees.

## Preserved policy and verification boundary

The envelope model still requires S4's external, source-bound expected units,
exact helper/source/config/executable/argv/stdin/environment/cwd identity,
trusted NOT_APPLICABLE reasons, and complete expected-unit/descendant accounting.
Silent disable, missing invocation and unknown applicability cannot become
NOT_APPLICABLE. A no-findings classification alone is insufficient. The actual
closed workflow/all-ref inventory remains unimplemented and unauthenticated.

All four direct groups (`changes`, `workflow-lint`, `scripts`, `supply-chain`)
must succeed; direct/path/generic allow-skipped stays empty. All fifteen S2
unresolved leaves remain mandatory. Source/target/event/run/attempt/graph and
PR head/base/event-merge/checkout/ref versus merge-group group/base/checkout/ref
remain distinct. Future workflow SHA stays null and externally selected; no
recursive self-hash is introduced.

The explicit internally consistent forgery returns only
`consistent_unaccepted / POLICY_MATCH_NOT_AUTHENTICATED`, as does the bounded
positive fixture. Neither outcome is accepted, mergeable or ready. Tests cover
literal output, process/stream loss and contradiction, diagnostics, known
failure versus unknown exit, missing units, context drift and mandatory children.
Run only the focused pure suite with `node --test scripts/trusted-workflow-outputs.test.js`.
These tests execute no tool/helper/upstream/candidate code or commands.

Preserved immutable external selection, separate identities, four-success
policy and non-authenticating comparison are **still valid**, evidence rank 1
from the reviewed design/CONTRACT-V1. The simpler prose-only alternative cannot
check literal loss/contradiction cases. A shared parser/runtime adapter would
add an unauthorized consumer; the finite test-local model is the chosen boundary.
Three additions are reversible, with no caller or migration. Existing S1-S4,
workflows/actions/gates/governance/dependencies remain unchanged.

Immutable harness/config/helper sealing, assets/build/installed/host bytes,
external runtime/deferred descendants, real workflow/all-ref coverage, native
authenticity/selected/evaluated bytes, isolation/freshness/bypass/merge blocking
and owner acceptance remain unverified. Ordinary automatic CI supplies source
delivery evidence only. Engineering/Platform owns future implementation and
proof, Architecture/Security owns boundary review, Quality owns independent
evidence review, and designated owners retain promotion and acceptance.
The next proposed story is separately scoped source-only requirements for
diagnostic preservation through parent filtering; it is not started here.
