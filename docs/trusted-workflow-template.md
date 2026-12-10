# Inert trusted validation blueprint

DYR01-S2 specifies proposed jobs as data in
`templates/trusted-pr-validation.template.json`. It is deliberately not GitHub
workflow syntax. No executor, generator, reusable entrypoint or live caller exists.
Pushing or merging these files cannot discover this blueprint as a workflow.
Never copy it into `.github/workflows` or infer permission to implement it.

`templates/trusted-pr-validation.graph.json` binds the template bytes with SHA256,
lists every declared job, direct need, singleton matrix instance, operation and
recursive operation dependency, and records immutable reference source identities.
The final reviewed commit binds both files externally; neither embeds its own hash.
The future workflow source SHA remains unallocated. Selecting it requires an
external governed repository/path/full-SHA policy; moving `main` cannot select it.

The declared job/operation inventory is finite. **Transitive executable closure is
UNVERIFIED_DO_NOT_WIRE.** Reference bytes are not installed/runtime equality.
Unresolved leaves are mandatory, not empty or covered. This is useful source and
graph preparation, not a complete executable dependency proof or finding closure.

```mermaid
flowchart LR
  context --> changes
  changes --> workflow-lint
  changes --> scripts
  changes --> dependency-review
  changes --> lockfile-applicability
  changes --> secret-scan
  dependency-review --> supply-chain
  lockfile-applicability --> supply-chain
  secret-scan --> supply-chain
  context --> evaluator
  changes --> evaluator
  workflow-lint --> evaluator
  scripts --> evaluator
  supply-chain --> evaluator
  dependency-review --> evaluator
  lockfile-applicability --> evaluator
  secret-scan --> evaluator
```

The blueprint expands reference reusable-workflow roles into explicit jobs; it
does not call those workflows. Their original runner defaults, candidate config,
token plumbing and helper execution do not become trusted by citation. The graph
records exact reference commit/path/Git blob/SHA256 values and upstream action
metadata pins. Bundled action main/post code, tool assets and hosted toolchain
bytes remain unverified. Tool checksums are reference declarations, not fetched
or independently authenticated publisher assets. No tool installation is needed
to inspect this artifact.

All four direct IDs (`changes`, `workflow-lint`, `scripts`, `supply-chain`) must
succeed, including on documentation-only PRs. There is no path skip or generic
allow-skipped rule. Only the evaluator, the gate, uses `!cancelled()`, so it runs
after any failed, skipped or cancelled need and rejects it. Every other job uses
`success()`: a failed need skips it, so a context that rejects an unknown source,
event, target or run never reaches candidate checkout or execution. A skip does
not hide a failure, because the evaluator rejects every non-success result,
skipped included. A cancelled, skipped, missing or unknown mandatory descendant
cannot produce group success.
No `continue-on-error` or dynamic matrix is permitted. The evaluator additionally
depends directly on each declared child job; parent success alone is insufficient.

The dependency-review job succeeds with an explicit trusted NOT_APPLICABLE branch
on merge groups because that reference API leg is PR-only. It still runs as a job.
The lockfile job checks the fixed initial disabled OSV/npm profile and succeeds
only while the governed no-lockfile assumption holds; a new lockfile blocks the
profile, rather than authorizing a candidate-selected skip. Neither case changes
CONTRACT-V1's four-success requirement. Any adapter mismatch needs a separately
reviewed revision.

Every job proposes a separate fresh standard `ubuntu-24.04` hosted VM. This is a
requirement, not observed isolation. No self-hosted, WSL, Mac or `ubuntu-slim` job
is admitted. Explicit read-only capabilities are upper bounds; no persisted
checkout credentials, inherited secrets, App keys, write, OIDC, environments or
credential fallback is allowed. No credential is provisioned by this story.
Candidate code/data is intentionally untrusted. Validation commands, configuration,
tools and applicability authority must be separately governed. The sealed paths,
hook/plugin/config controls and exact harness have not been implemented.

Trusted context and evaluator jobs execute only reviewed immutable source, never
candidate code, local actions, hooks, caches, artifacts or workspace. Candidate
outputs, printed SHAs and receipts cannot supply expected policy or authority.
Event text must enter any future shell as data through environment variables.
The native adapter must authenticate the source tuple, target, event, run/attempt,
graph version, complete descendant membership/results and event-specific candidate:
PR number/head/base/ref/event merge candidate/checkout, or merge-group ref/SHA/base/
checkout. REST `run.head_sha` and matching fabricated JSON do not prove tested bytes.

The unchanged comparator at the recorded source returns only
`consistent_unaccepted` / `POLICY_MATCH_NOT_AUTHENTICATED` for matching data.
It is not the native adapter, a child verifier or an authoritative merge attestation.
Missing native selection, evaluated-byte, isolation, freshness, bypass and actual
merge-blocking evidence remain future acceptance gates. Existing `PR Validation`
and shared rule 22148341 are preserved.

The smallest follow-up is a separately reviewed source-only inventory of the
permitted fixed harness/configuration and remaining executable dependencies.
The broad script/helper and scan-semantic leaves require their deferred review
boundary to be resolved before graph closure; this story does not inspect them.
Native adapter implementation, runnable publication, binding and runtime acceptance
remain separate authorizations. A source-only draft PR and its ordinary CI cannot
satisfy those gates. Plain-text independent source reviews are not typed acceptance.
