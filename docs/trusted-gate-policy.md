# Trusted gate policy: inert normalized-data evaluator

`require("./scripts/trusted-gate-policy").evaluateTrustedGate(expected, observed)`
is a pure CommonJS function. It compares an explicit expected policy with an
explicit observed model. Neither argument is authenticated. It has no CLI,
imports, I/O, timers, credentials, collector, publisher or workflow integration.
Importing the module performs no observable operation beyond exporting the function.

This first policy is fixed to target and source repository ID `1343918015` and
source path `.github/workflows/trusted-pr-validation.yml`. That path describes a
planned workflow; this library does not create or execute it. A future governed
caller must supply the expected full source SHA. There is no hardcoded source
revision, mutable-ref fallback or policy inferred from the observed argument.

## Normalized inputs

Both arguments must be ordinary plain-data records (Object or null prototype),
with exactly the keys below, enumerable own data properties and no extra keys.
Arrays must be ordinary dense arrays without extra properties. Values are explicit;
there are no defaults or coercions. Executable objects, proxies, accessors, altered
JavaScript intrinsics and arbitrary hostile in-process objects are outside this
contract. This function is not a raw provider-byte parser or a normalization adapter.

| Field in both arguments | Shape |
| --- | --- |
| `schema_version` | Number `1` |
| `target_repository_id` | Canonical positive decimal string; fixed value above |
| `source` | Exactly `{ repository_id, path, sha }` |
| `source.repository_id` | Canonical positive decimal string; fixed value above |
| `source.path` | Exact fixed path above |
| `source.sha` | Explicit lowercase 40-hex string |
| `event` | `pull_request` or `merge_group` |
| `run` | Exactly `{ id, attempt }`, both canonical positive decimal strings |
| `candidate` | One event-specific record below |

`observed` additionally requires `jobs`. `expected` must not have that field.
A canonical decimal string matches `[1-9][0-9]*` in its entirety. Numeric IDs,
leading zeroes, signs, whitespace, fractions and exponent notation reject.
Decimal strings are compared directly without conversion, including values beyond
JavaScript's safe integer range. SHA strings must match `[a-f0-9]{40}` in their
entirety; uppercase, abbreviated and trailing-newline values reject.

### Pull request candidate

Exactly `{ kind, pull_request_number, head_sha, base_sha, base_ref, event_sha,
checkout_sha, ref }`:

- `kind` equals `pull_request` and the enclosing event.
- `pull_request_number` is a canonical positive decimal string.
- `head_sha`, `base_sha`, `event_sha` and `checkout_sha` are lowercase 40-hex strings.
- `base_ref` equals `refs/heads/main`.
- `ref` equals `refs/pull/<pull_request_number>/merge` exactly.
- `event_sha` equals `checkout_sha`, the declared immutable merge candidate.

Head, base, event merge candidate and checkout remain separately compared fields.
Head and event SHA are not substituted for each other; no inequality between
those values is required. REST run metadata's `head_sha` is not an input or proof
of actual tested bytes.

### Merge group candidate

Exactly `{ kind, group_sha, base_sha, base_ref, checkout_sha, ref }`:

- `kind` equals `merge_group` and the enclosing event.
- `group_sha`, `base_sha` and `checkout_sha` are lowercase 40-hex strings.
- `base_ref` equals `refs/heads/main`; `checkout_sha` equals `group_sha`.
- `ref` has prefix `refs/heads/gh-readonly-queue/main/` and a nonempty suffix.
  The normalized ref profile uses printable ASCII, excluding Git-ref forbidden
  characters (`~`, `^`, `:`, `?`, `*`, `[`, backslash), `..` and `@{`.
  Slash-separated components must be nonempty, must not begin or end with a dot,
  and must not end in `.lock`.

This group context is compared as a group, never as an individual PR head.
All source, event, run ID, attempt and candidate fields must agree exactly between
expected and observed. Ref shape and equality do not prove provider origin.

### Declared direct groups

`observed.jobs` contains exactly four records, each exactly `{ id, result }`,
with string values. Each ID appears once: `changes`, `workflow-lint`, `scripts`,
`supply-chain`. Array order is immaterial. Every result must equal `success`.
Missing, extra or duplicate identities and every other result reject, including
skipped, cancelled, neutral, timed_out, action_required, stale and unknown.
There is no generic `allow-skipped` exception. Existing CI's legitimate filtered
behavior remains unchanged: this evaluator is not wired to that CI.

## Results and deterministic rejection order

The only matching result is:

```json
{ "state": "consistent_unaccepted", "reason": "POLICY_MATCH_NOT_AUTHENTICATED" }
```

A rejection is exactly `{ "state": "rejected", "reason": "<code>" }`. Reasons
are fixed codes; no raw inputs, candidate text or provider diagnostics are returned.
Each call returns independent result data without modifying either input.
The first applicable rule below wins:

| Code | Condition |
| --- | --- |
| `INVALID_MODEL` | Either argument has missing/extra keys, wrong primitive/record/array shape, wrong schema version or malformed decimal/SHA values; includes malformed job records |
| `INVALID_POLICY` | Expected fixed repository/path, allowed event or candidate invariants do not match this policy |
| `WRONG_REPOSITORY` | Observed target repository differs |
| `WRONG_SOURCE` | Observed source repository, path or SHA differs |
| `WRONG_EVENT` | Observed event differs |
| `WRONG_RUN` | Observed run ID or attempt differs |
| `WRONG_CANDIDATE` | Observed candidate invariants or any candidate field differ |
| `INCOMPLETE_JOB_SET` | Job array length differs from four |
| `DUPLICATE_JOB` | A repeated ID is encountered in the four-record array |
| `UNEXPECTED_JOB` | An unknown ID is encountered in the four-record array |
| `NON_SUCCESS_RESULT` | Any result differs from `success` |

Within the identity loop, duplicate then unknown checks run for each record in
input order. Multiple errors need not produce the same code after array reordering;
all such cases reject. No result means authenticated, passed, mergeable or accepted.

## Required counterexample and limits

A malicious producer can invent matching expected and observed records, including
source SHA, candidate identities, run/attempt and all four success results. Such a
self-consistent forgery can return `consistent_unaccepted`. The test suite expressly
requires this counterexample; the function cannot detect provenance it never receives.
Expected policy must eventually come from an independently governed caller.

This library proves deterministic normalized-data consistency only. It does not
prove selected workflow bytes, job authenticity, complete nested/reusable/matrix
coverage, actual checked-out or tested bytes, fresh isolated execution, merge
freshness, native enforcement or security-finding closure. Four direct groups do
not establish the complete execution graph. A future trusted template and adapter
must account for that graph; a mismatch requires a separately reviewed contract
revision. Source publication, runtime wiring, rule activation, adversarial acceptance
and operational acceptance remain separate work.

Run the finite synthetic in-memory fixtures with
`node --test scripts/trusted-gate-policy.test.js`. They use no provider, host,
operational scripts or real execution receipts.
