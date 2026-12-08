# Inert actionlint helper requirements (DYR01-S4)

This source story characterizes actionlint 1.7.12's ShellCheck/Pyflakes call
paths and specifies future fail-closed coverage. The requirements live in
`templates/trusted-pr-validation.helpers.json`; finite static/model fixtures live
in `scripts/trusted-workflow-helpers.test.js`. There is no wrapper, executable
harness, CLI, workflow entrypoint, native authenticator or integration here.
Closure remains **UNVERIFIED_DO_NOT_WIRE**; requirements are specified, not enforced.

## Exact source and progress from S3

Ten source files were inspected within a twelve-file bound: eight actionlint
files at `914e7df21a07ef503a81201c76d2b11c789d3fca`, ShellCheck's `shellcheck.hs`
at `aac0823e6b58f8a499e856e93738082691cbf212` (0.11.0), and Pyflakes'
`pyflakes/api.py` at `4756a379502d8692cc5023f1b19aa92d190bfb3d` (4.0.2).
Five files reuse S3's saved bytes; five add the two rules, process manager,
visitor and main. The JSON records exact commit/root-tree/blob/SHA256/byte
identities, source URLs and line ranges for eleven bounded findings. Private
commit/tree reconstruction and excerpts support source identity, not publisher
authentication, installed bytes or source-to-release-binary equality.

S3 left helper propagation uninspected. S4 now source-characterizes selection,
prefix arguments, generated argv, script transformation, applicability,
process I/O, asynchronous error aggregation and command exit mapping:

| Source finding | Consequence for future coverage |
| --- | --- |
| `command.go:137-138`, `linter.go:574-596`: empty selection omits checks; constructor errors only log disabled; a library hook can replace rules. | Require enabled exact helpers and construction proof independently of exit zero or log silence. |
| `process.go:127-169`: entire-string lookup precedes command-string parsing; parsed trailing args precede generated args. | Seal executable identity and the complete final vector. Parser dependency internals remain uninspected. |
| `rule_shellcheck.go:193`: generated argv already includes `--norc -f json -x --shell <bash-or-sh> -e SC1091,SC2194,SC2050,SC2153,SC2154,SC2157,SC2043 -`. | S4 establishes nested `--norc` at this source revision. A separate direct command's flags do not propagate. The exclusions and external-source access still limit coverage. |
| `process.go:24-44`: no explicit Env, Dir, CommandContext or deadline; stdin pipe is written/closed before Output/CombinedOutput. | Environment/cwd inheritance is an API-level inference; actual runtime behavior, cancellation and pipe completion are unverified. No seal is implemented. |
| `shellcheck.hs:184-206,295-301,370-380`: `SHELLCHECK_OPTS` is prepended; exclusions accumulate; `--norc` sets `csIgnoreRC`. | `--norc` does not clear ambient options. A future environment must independently exclude them. Full directive/config/read isolation remains unresolved. |
| `rule_pyflakes.go:117-172`, `api.py:166-185`: generated argv is empty; no CLI paths selects stdin. | Configured prefix args still reach the helper and may change its mode. Python interpreter/import/startup/console-entrypoint behavior stays unknown. |
| `process.go:46-68`: positive nonzero exit with output is passed onward as output with nil error. | The parser loses the exact exit code. Require a supported explicit mapping; do not infer that every exit was a diagnostic result. |
| ShellCheck unmarshals JSON, accepting null/empty arrays as no issues. Pyflakes discards remaining output with no `<stdin>:` marker; marked lines need newline. | Malformed, incomplete or swallowed output must not satisfy future mandatory coverage. These are observed upstream paths, not implemented fail-closed controls. |
| Workflow-post callbacks wait on per-command errgroups; visitor/linter propagate errors. Multi-file outer errors can return before `proc.wait()`. | Require completion for every expected invocation even across earlier failure, cancellation or timeout. Exit zero and a parent result do not supply that evidence. |
| `linter.go:632-672` filters errors; `command.go:184-193` maps fatal error/issues/no issues to 3/1/0. Help/version return 0 without linting. | Bind the actual checking mode and diagnostic policy; discarded errors cannot become success. |

## Applicability and fail-closed contract

The expected inventory must later be derived outside candidate control from
closed, source-bound workflow/job/step/helper identities and original plus
transformed bytes. S4 does **not** derive that real inventory or define a
provider receipt. Every applicable pair requires the selected helper,
construction, spawn, invocation and terminal completion, with exact source,
executable, argv, stdin, configuration, environment and cwd identity.

ShellCheck considers run data and resolves shell by step, job, workflow,
Windows-label default, then bash. Only bash/sh and their space-prefixed command
forms reach it. Pyflakes recognizes python or python followed by space, with
step/job/workflow precedence. Non-run steps and other shells may be legitimate
NOT_APPLICABLE only when the trusted expected inventory proves that reason.
Dynamic/unknown applicability, parser failure, silent disable and an absent
invocation cannot manufacture that classification. These source rules do not
prove all-ref workflow discovery, expression resolution or actual runner semantics.

The JSON enumerates rejection obligations for missing, empty, disabled,
unresolved or wrong helpers; constructor/spawn/pipe/wait failures; missing or
pending invocation/completion; cancellation/timeout; unsupported/unknown exits;
malformed/incomplete/swallowed output or errors; mismatched identities; and
missing/extra/duplicate inventory units. A future wrapper/harness would need to
preserve exit/output/completion information lost by the inspected upstream paths.
No such adaptation is implemented or tested here.

Expression sanitization replaces `${{ ... }}` with underscores. ShellCheck adds
a setup line; Pyflakes does not. Diagnostics refer to this extracted data;
multiline replacements and YAML block styles can distort source positions.
Generated exclusions, `-x`, inline directives, filters and Pyflakes's partial
parser prevent a claim of complete script coverage. Source linting establishes
neither candidate semantic correctness nor native execution authenticity.

## Finite verification and retained boundaries

The test-local model compares explicit finite synthetic expectations and
observations; it does not parse helpers, execute code, collect workflows or
authenticate results. It uses the unchanged S1 comparator for distinct
source/target/event/run/attempt and PR head/base/event-merge/checkout/ref versus
merge-group group/base/checkout/ref identities. Graph version stays separately
bound. Missing helper coverage and descendant accounting reject even when all
four direct groups report success. No direct/path/generic skip exception exists.

Tests include each declared failure, actual missing fields, changed arguments
and environment identities, unknown applicability, incomplete completion and
cross-context negatives. A fabricated matching pair deliberately yields only
`consistent_unaccepted / POLICY_MATCH_NOT_AUTHENTICATED`, as does the bounded
positive fixture. Synthetic labels do not supply native proof or acceptance.

All fifteen unresolved S2 leaves remain mandatory. Immutable harness/config/
helper implementation and sealing; tool assets/build/installed/host bytes;
external runtime and deferred descendants; native context/authentication,
selected/evaluated bytes, isolation/freshness/bypass/merge blocking; and owner
acceptance remain unverified. Future workflow SHA is unallocated and externally
selected. S1/S2/S3, existing workflows/actions/gates/governance and dependencies
are unchanged. Ordinary automatic PR CI does not exercise a proposed control.

Preserved design decisions remain **still valid**, evidence rank 1 from the
reviewed design/CONTRACT-V1: immutable external selection, separate identities,
four-success policy and non-authenticating comparisons. Three additive files
are reversible. A shared runtime model was rejected in favor of a test-local
model because no caller is authorized. Engineering/Platform owns future source
work, Architecture/Security reviews boundaries, Quality verifies evidence, and
designated owners retain promotion and acceptance. The next proposed story is a
separately authorized inert helper-output/exit classification specification;
no runtime adapter or operational follow-up starts here.
