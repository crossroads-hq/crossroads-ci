# Held-only candidate checkout metadata

`scripts/trusted-candidate-checkout.cjs` is an unused, pure diagnostic interface.
It compares bounded metadata supplied as UTF-8 JSON. **Every result is `HELD`.**
It does not acquire a checkout, execute an action or candidate, inspect files,
read credentials or environment variables, contact a provider, or authenticate
policy. It has no operational consumers, workflow wiring or CLI.

Use `diagnoseCandidateCheckout(bytes)` from CommonJS, with a `Buffer` or
`Uint8Array`. Do not pass JavaScript object records. Invalid data produces fixed
metadata, with no input values, exception text or secret diagnostics copied out.
There is no process exit code: this library returns data, never a gate signal.

```js
const { diagnoseCandidateCheckout } = require("./scripts/trusted-candidate-checkout.cjs");
const result = diagnoseCandidateCheckout(Buffer.from("{}"));
// result.status === "HELD", result.reason === "INPUT_ROOT"
```

The caller must obtain expected policy independently of the candidate and its
observations. A JSON field named `expected`, a matching literal or a producer
claim does not establish that origin. This module checks structure and
consistency only and can never establish native authority.

## Input contract

One nonempty UTF-8 JSON object, at most 16,384 bytes including whitespace. The
limit is inclusive. BOMs, invalid UTF-8, malformed JSON, duplicate decoded keys
(including escaped spellings), nonfinite numbers and nesting beyond eight
containers are rejected. The root counts as depth one. Grammar is checked by
`JSON.parse`; a bounded lexical preflight retains duplicate keys and checks
depth before recursive work. Arrays are not accepted by the fixed schema.

All records below are closed: every listed field is required and unknown fields
are rejected. Explicit `null` is allowed only where stated; omission is not null.
IDs are canonical positive decimal strings of at most 16 digits, no greater
than `9007199254740991`. Git identifiers are exactly 40 lowercase hexadecimal
characters; snapshot identifiers are exactly 64. Other strings are nonempty and
at most 256 characters. No numeric/string coercion occurs.

Root: `{schema_version: 1, expected: binding, observed: observationOrNull}`.

| Binding field | Shape |
| --- | --- |
| `repository`, `repository_id` | Repository name and decimal ID |
| `source` | `{repository_id, path, sha, job_key}`; `sha` may be null |
| `graph_version` | Bounded string |
| `action` | `{repository, sha}`; full nonnull Git SHA |
| `run` | `{id, attempt, job_id}`; each decimal ID or null |
| `rule_id` | Decimal ID or null |
| `job` | Candidate job key |
| `candidate` | PR tuple, group tuple, or null |

PR tuple: `{kind: "pull_request", pull_request_number, head_sha, base_sha,
base_ref, event_sha, checkout_sha, ref}`. All SHA fields are nonnull. The PR
number is a decimal ID; refs are bounded strings.

Group tuple: `{kind: "merge_group", action, group_sha, base_sha, base_ref,
checkout_sha, ref}`. All SHA fields are nonnull; action and refs are strings.

| Observation field | Shape |
| --- | --- |
| `binding` | Independently validated binding, with the same shape as expected |
| `main`, `post` | Null or `{run_id, attempt, job_id, candidate_sha, result}`; IDs and SHA nonnull; result `success`, `failed` or `cancelled` |
| `cleanup` | `missing`, `failed` or `claimed_complete` |
| `mode` | `git`, `rest` or `unknown` |
| `history` | `complete`, `shallow` or `unknown` |
| `producer` | `candidate`, `claimed_trusted` or `unknown` |
| `interval` | `missing` or `claimed_complete` |
| `pre_snapshot`, `post_snapshot` | Snapshot identifier or null |

Observation fields are claims, including all outcomes. A claimed complete
cleanup or interval is not an independently qualified receipt. Main and post
records must match the binding's run, attempt, numeric job ID and candidate SHA.
A different or reused tuple yields a binding diagnostic; matching tuples still
lack independently established provenance.

## Fixed profile and separate identities

Both bindings independently require repository `crossroads-hq/crossroads-ci`,
ID `1343918015`, source repository ID `1343918015`, source path
`.github/workflows/trusted-pr-validation.yml`, source job key `context`, graph
`dyr01-s2-v1`, and action `actions/checkout` at
`3d3c42e5aac5ba805825da76410c181273ba90b1` (the inert graph's checkout pin).
The candidate job is `workflow-lint`, `scripts`, `dependency-review` or
`secret-scan`. These literals restrict diagnostics; they grant no authority.

Both events require `base_ref: "refs/heads/main"`. PR checkout must equal
`event_sha`, with ref `refs/pull/<number>/merge`; substituting the PR head is
inconsistent. Group checkout must equal `group_sha`, action must be
`checks_requested`, and ref must have the nonempty prefix
`refs/heads/gh-readonly-queue/main/`. Group refs use the existing conservative
local policy: printable ASCII, no spaces, Git's forbidden ref punctuation,
`..`, `@{`, empty components, components beginning/ending with a dot or ending
in `.lock`. This is not a provider-wide ref guarantee.

Source SHA, action SHA, candidate SHA, source job key and provider numeric job ID
retain distinct roles. Legitimately equal SHA values do not themselves cause an
error. Expected and observed candidate fields must match, independently of JSON
key order. A changed base, group, candidate, rule or run cannot silently reuse
an older binding. Initial diagnostics require attempt `1`; reruns and mixed
phase attempts hold. This does not enforce provider scheduling or currentness.

Future source SHA, rule and run values remain null until externally selected in
a separately governed stage. Nulls produce an incompleteness diagnostic; the
module does not fill them from a branch, action SHA or observed record. These
placeholders do not require running anything to author or test the unused code.

`secret-scan` requires a claim of complete history. Other jobs permit complete
or shallow history. Unknown history and REST mode always hold. None of these
claims establish actual history, checkout settings or scan completeness.

## Output and precedence

Output has exactly `schema_version: 1`, `status: "HELD"`, `class`, `reason` and
`holds`. Its JSON encoding is at most 1,024 UTF-8 bytes. `class` is `input_error`
for `INPUT_*` and `*_SCHEMA` reasons, otherwise `metadata_hold`. Neither class
means acceptance. Each call returns a fresh result, with no retained input.

The first applicable reason in this ordered list is returned. Later conditions
may also be unresolved; a reason is a diagnostic, not a complete findings list.

1. `INPUT_TYPE`, `INPUT_SIZE`, `INPUT_UTF8`, `INPUT_BOM`, `INPUT_DEPTH`,
   `INPUT_JSON`, `INPUT_DUPLICATE`, `INPUT_NONFINITE`, `INPUT_ROOT`.
2. `EXPECTED_SCHEMA`, `OBSERVED_SCHEMA`.
3. `EXPECTED_REPOSITORY`, `EXPECTED_SOURCE`, `EXPECTED_PROFILE`,
   `EXPECTED_ACTION`, `EXPECTED_CANDIDATE`.
4. `OBSERVED_REPOSITORY`, `OBSERVED_SOURCE`, `OBSERVED_PROFILE`,
   `OBSERVED_ACTION`, `OBSERVED_CANDIDATE`.
5. `EXPECTED_INCOMPLETE`, `OBSERVED_MISSING`, `OBSERVED_INCOMPLETE`, `ATTEMPT`.
6. `BINDING_SOURCE`, `BINDING_JOB`, `BINDING_RULE`, `BINDING_RUN`,
   `BINDING_CANDIDATE`.
7. `MAIN_MISSING`, `MAIN_BINDING`, `MAIN_FAILED`, `POST_MISSING`,
   `POST_BINDING`, `POST_FAILED`.
8. `CLEANUP_MISSING`, `CLEANUP_FAILED`, `MODE`, `HISTORY`,
   `PRODUCER_CANDIDATE`, `PRODUCER_UNKNOWN`, `SNAPSHOTS_MISSING`,
   `INTERVAL_MISSING`, `METADATA_ONLY`.

Null observation skips its shape/profile checks. Null candidate skips its
profile semantics until the incompleteness check. Observed shape errors take
precedence over expected-profile errors, even when expected values are null.
Malformed IDs/SHAs are schema errors; well-formed wrong identities are profile
or binding diagnostics. Missing keys are schema errors, while null phase
records produce `MAIN_MISSING` or `POST_MISSING`. Cancelled phases count as
failed. Main binding mismatch precedes its failure outcome.

The same permanent `holds` array accompanies every reason:
`POLICY_ORIGIN`, `SOURCE_AUTHORITY`, `STARTUP`, `CREDENTIALS`, `CANDIDATE_BYTES`,
`INTERVAL`, `CLEANUP`, `PROMOTION`, `CURRENTNESS`, `ATTEMPT_PROVENANCE`,
`GRAPH_CLOSURE`. Nothing in this input contract can clear them.

`claimed_trusted` merely allows later metadata diagnostics to be evaluated;
calling a producer trusted cannot make it authoritative. Candidate receipts,
matching pre/post snapshots and claims of interval completeness cannot prove
which bytes were consumed during evaluation. Differing snapshots also remain
held; no mutation policy is established here. Complete main/post claims cannot
prove cleanup, credential removal, startup isolation, source selection,
promotion, currentness or independent evidence origin.

The inert evaluator's eight prerequisites remain distinct from independent
reconciliation of all nine final jobs and nineteen leaves. This interface
cannot establish suite/leaf closure, merge applicability, native success or
operational readiness. Keep it unused.

Run focused synthetic tests with:

```sh
node --test scripts/trusted-candidate-checkout.test.js
```
