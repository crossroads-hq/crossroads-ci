# Offline report receipt contract, version 1

`scripts/report-receipt.js` exports `createReceipt(config)` and
`replayReceipt(evidence)` using built-in Node facilities. It is a passive library
over supplied **synthetic** buffers and explicit metadata. Importing it does not
start work. No existing report, cleanup, classifier or workflow calls it.

The receipt version is `crossroads-ci.report-receipt/1`. Its only states are
`incomplete` and `capture_complete_unaccepted`. Neither state asserts operational
acceptance, token revocation, runtime provenance or live provider completeness.

## Capture API

```js
const { createReceipt, replayReceipt } = require("../scripts/report-receipt");
const { createHash } = require("node:crypto");
const receipt = createReceipt({
  provenance: "synthetic",
  run_reference: { operation: "branch" },
  queries: [{ query_id: "fixture-branches", kind: "branch" }],
});
const bytes = Buffer.from("[]");
receipt.capturePage({
  query_id: "fixture-branches", capture_sequence: 1, page_ordinal: 1,
  raw_body_bytes: bytes, byte_length: bytes.length,
  body_sha256: createHash("sha256").update(bytes).digest("hex"),
  terminal: true, next_page_ordinal: null,
});
const evidence = receipt.snapshot();
const replayed = replayReceipt(evidence);
```

Configuration requires `provenance: "synthetic"`, `run_reference` and a nonempty
`queries` array. Each unique `query_id` is an opaque reference of 1–128 ASCII
letters, digits, dots, underscores, colons or hyphens, starting with a letter or
digit. `kind` is `branch`, `pull_request` or `runner`. The declared query set is
fixed at construction; every query needs at least one page and a terminal page.
It is supplied coverage, not verified roster coverage.

The run reference requires `operation` (`branch` or `runner`). Optional fields
are `repository_id`, `run_id`, `job_id` (positive decimal strings, at most 20
digits), `run_attempt` (positive safe integer), `workflow_sha`, `checkout_sha`,
`script_blob`, `roster_blob` (40 lowercase hex characters), `workflow_path`
(`.github/workflows/` plus an ASCII letter/digit/underscore/hyphen filename and
`.yml` or `.yaml`), and `environment` (the same opaque-reference syntax).
Omitted provenance references remain omitted: fixtures do not invent observed
runtime evidence. Supplied references do not authorize fetching or execution.
Unknown metadata fields and accessor or non-enumerable metadata properties are
rejected; arbitrary configuration, headers and logs are not serialized.
Supplied arrays must be ordinary dense arrays of own enumerable data slots,
without custom properties or iteration methods. Nested replay metadata is
validated before comparison. Active objects such as Proxies and mutation of
JavaScript globals are outside this passive-data contract.

Every page requires exactly the eight fields in the example. The receipt-wide
`capture_sequence` and each query's `page_ordinal` start at one and increase by
one. Queries may interleave; page references are global capture-sequence numbers.
`terminal` is an explicit boolean. Terminal pages require
`next_page_ordinal: null`; other pages require the next consecutive ordinal.
Duplicate pages, gaps, reordering, unknown queries, pages following terminal
pages, length/digest mismatches and bound excesses fail closed.

Page bodies must be Node `Buffer`s containing exactly one JSON object/array in
strict UTF-8, without a BOM. Branch and pull-request pages require arrays; runner
pages require an object with a `runners` array and a safe-integer `total_count`
at least as large as that page's array. A missing body, empty bytes, whitespace
alone, scalar, malformed JSON/UTF-8, or missing runner envelope is incomplete.
`[]` and `{"total_count":0,"runners":[]}` are genuine empty pages. Resource
contents, cross-page provider counts and candidate decisions remain the existing
classifiers' responsibility; this core does not replace their semantics.

`capturePage` returns `{ state, failure }`; a rejection permanently invalidates
that receipt. No later valid page can erase it. `snapshot()` returns:

- `manifest`: version, synthetic provenance, copied run reference, bounds,
  declared queries, ordered page metadata (without raw bodies), derived state,
  a static failure code or `null`, and aggregate records;
- `raw_pages`: independently copied original page buffers in capture order;
- `aggregate_bytes`: one newly constructed buffer per declared query, in query
  declaration order, only when the whole receipt is capture-complete.

An incomplete snapshot retains only its successfully captured prefix and emits
no aggregates. Missing chains can be incomplete with a `null` failure; explicit
rejections use static codes without echoing caller data. Input metadata/bytes and
every snapshot/replay result are isolated: mutating them cannot change retained
evidence. Buffers themselves remain mutable for the caller.

## Lossless replay

Construction `json-array-of-raw-page-values/1` validates the original page bytes,
then concatenates literal `[` + **original page buffers in order**, separated by
literal `,` + literal `]`. Parsing serves syntax/type validation only. There is no
parse/stringify byte source, trimming, numeric conversion, Unicode normalization,
escape rewrite, key sorting or key de-duplication. The final byte is `]`, with no
trailing newline. Original page whitespace remains inside the aggregate.

Each aggregate binds `query_id`, `ordered_page_refs`, `construction_version`,
`aggregate_sha256` and `byte_length`; each referenced page binds query, sequence,
ordinal, digest, length and chain metadata. Replay reconstructs from copied raw
pages and checks the entire manifest and every supplied aggregate buffer against
that reconstruction. An incomplete or inconsistent input returns an incomplete
result with no aggregates. Caller-supplied completeness is never sufficient.
Digests establish internal byte consistency, not authenticity: a caller can
construct another internally valid synthetic receipt.

The golden pages are `" []\n"` (4 bytes, SHA256
`2f94202d54c40d31672f37d8ae33d957d6babb457cefa14565ee2713284b4280`) and
the literal UTF-8 bytes below (59 bytes, excluding the code-fence newline):

```json
[{"id":9007199254740993,"n":-0,"s":"\u05d0","path":"a\/b"}]
```

The second page SHA256 is
`d03b2890820dc3aa0b5bc06bb1e6f388184165be4763b12a9c6afde884f47e1f`.
Their aggregate is **66 bytes**, SHA256
`eb9aa31716f27cd8b326bb4ddd42aeb5b667e2337dfcf5e036d2aed3173deff9`.
Tests additionally preserve exponent notation, duplicate-key tokens, escape
variants and page whitespace. The resulting JSON may still have classifier
semantics that differ from its original numeric/string lexemes; the core makes
no classifier-consumption claim.

## Proposed fail-closed bounds

| Bound | Maximum |
| --- | ---: |
| Page bytes | 8,388,608 |
| Total captured raw bytes | 268,435,456 |
| Pages per query | 100 |
| Queries per receipt | 10,000 |

`bounds` can lower these named positive-integer limits for fixtures; raising them
or supplying unknown limits is rejected. Excess invalidates capture without
truncation. These are proposed implementation limits, **not measured workload
capacity or retention policy**. Memory also includes metadata, defensive copies
and constructed aggregates; total raw bytes is not a process-memory ceiling.

## Completion boundary

This delivers an offline receipt/replay contract and synthetic integrity fixtures.
It has no network client, process runner, live-source reader, cleaner callback,
storage sink, encryption, upload or workflow integration. Core chain validation
checks supplied metadata; independently validated provider terminal evidence and
actual consumed-byte proof require a later integration story.

Operational capture/accounting/privacy, selected private delivery, token-post
lifecycle evidence and live acceptance remain incomplete. Run the focused
fixtures with `node --test scripts/report-receipt.test.js`; the repository's
existing fleet-test glob discovers them automatically.
