# Offline branch/PR list-page capture, version 1

`scripts/report-branch-pages.js` exports `captureBranchPages(config, fixtureTransport)`
and pure `replayBranchPages(savedEvidence)`. Both use only built-in Node facilities
and the unchanged [version-1 receipt core](report-receipt-contract.md). Import is
passive. The wrapper captures **one explicitly supplied synthetic list query** per
invocation. There is no operational consumer or executable CLI.

```js
const { captureBranchPages, replayBranchPages } = require("../scripts/report-branch-pages");
const saved = await captureBranchPages({
  provenance: "synthetic",
  repository: { owner: "fixture-owner", name: "example.repo", id: "12345" },
  query_kind: "branches",
}, async ({ url }) => ({
  url, status: 200, headers: { link: null, request_id: null },
  body_bytes: Buffer.from("[]"),
}));
const replayed = replayBranchPages(saved);
```

The injected fixture transport is **trusted executable test code**, deliberately
invoked sequentially. It may return a direct response record or a native Promise
for a resolved response. Only native promises are awaited; direct non-Promise
thenables are rejected without reading/calling `then`. Resolution inside a native
Promise or async fixture is part of trusted executable transport code, before
resolved response validation. It is neither passive data nor a security sandbox. This
story supplies no HTTP/fetch/gh transport, process runner, timer, auth/credential
handling, persistence, upload or classifier callback. Fixtures stay in memory.

## Inputs and internally constructed requests

Config is a closed own-data record: `provenance`, `repository`, `query_kind`,
optional `bounds`, and `head_branch` only for `branch_pull_requests`. Provenance
must be `synthetic`. Repository is exactly `{owner,name,id}`: owner is 1–39 ASCII
alphanumeric/hyphen characters starting alphanumeric; name is 1–100 ASCII
alphanumeric/underscore/dot/hyphen characters, excluding dot-only names. The
immutable declared ID is a positive canonical decimal string of at most 20 digits.
It comes from the fixture; headers cannot declare or change it. None of these
claims proves roster membership, provider metadata or live identity.

| Query kind | Endpoint | Fixed query data |
| --- | --- | --- |
| `branches` | `/repos/{owner}/{name}/branches` | `per_page=100` |
| `open_pull_requests` | `/repos/{owner}/{name}/pulls` | `state=open`, `per_page=100` |
| `branch_pull_requests` | `/repos/{owner}/{name}/pulls` | `state=all`, `head={owner}:{head_branch}`, `per_page=100` |

The first request uses `https://api.github.com`, the named route, and `page=1`.
Descriptors are frozen records containing exactly `{method:"GET",url}`. There
is no caller URL, method, header or credential option. `URLSearchParams` encodes
head as query data with the declared owner. Branch strings must be nonempty,
losslessly encodable UTF-8 without ASCII controls/DEL. No dynamic query planning
occurs: this wrapper does not decide which conditional branch queries are needed.
All validated config fields are copied before trusted code or the first await.

## Fixture response and bounded Link profile

A response is exactly `{url,status,headers,body_bytes}`. `url` must equal the
request descriptor verbatim and status must be numeric `200`. Headers are exactly
`{link,request_id}`, with explicit `null` for absent fields. Request IDs are
1–128 ASCII alphanumeric/colon/underscore/hyphen characters, starting alphanumeric.
The original Link text and safe request ID are retained only in successful
synthetic evidence. Unknown fields, accessors, non-enumerable metadata, malformed
records and sparse/custom arrays are rejected before reading their data slots.
Records may have Object or null prototypes; arrays must be ordinary dense arrays.
Hostile Proxies, mutation of globals and active concurrent shared-buffer mutation
are outside this passive-data contract. Buffer view bytes are copied through
intrinsic view metadata, ignoring caller decorations such as `length` or `copy`.

Bodies are Node Buffers, copied before any subsequent fixture call or exposure.
E1a validates strict UTF-8, no BOM, exactly one complete JSON array value. Empty
arrays are valid; absent/truncated bytes, scalar/object pages, malformed JSON or
UTF-8, redirects, `304`, `206`, error statuses and thrown/rejected/missing fixture
responses fail incomplete. There is no retry or redirect path.

The deliberately narrow Link profile is a comma-separated sequence of:

```text
<target>; rel="first|prev|next|last"
```

Each entry has exactly one quoted lowercase relation from that set. ASCII spaces
may surround entries, the semicolon and the `rel=` field. Only the exact quoted
form above is supported; extension parameters, escaping, relation lists, duplicate
relations, tabs/controls, trailing commas and unsupported syntax fail incomplete.
The scanner consumes the whole angle-bracket target before a delimiter; commas
inside targets are query data. Commas in unsupported quoted syntax are rejected,
never split into apparent terminal evidence. This is not a general RFC8288 parser.

Targets must resolve to HTTPS `api.github.com` with the exact endpoint and fixed
query data. Absolute URLs (optional default `:443`), root-relative, query-only and
path-relative references are supported. Relative references resolve only against
the validated current request. Userinfo, fragments (even empty), controls, spaces,
backslashes, protocol-relative references, nondefault ports, repaired authorities,
dot-path normalization and percent-encoded paths are rejected. Named routes must
match owner/name literally. `/repositories/{id}/branches` or `/pulls` aliases are
allowed only for the declared ID, never an ID learned from a Link target.

Decoded query keys/values must exactly match the fixed predicates plus one
canonical positive safe-integer `page`; parameter ordering may vary. Duplicate
(including encoded duplicate), extra, missing or changed keys fail. Invalid
percent escapes/UTF-8 fail rather than being repaired. Next advances exactly one
page, prev identifies the preceding page, and first identifies page one. Last
cannot precede the current/next page; without next it must equal the current page.
An observed last-page ordinal is retained across the chain: a later last claim,
next or terminal decision cannot contradict it.

Only explicit `link:null`, or a valid no-next profile consistent with every
observed last claim, ends a transcript. Empty/garbled headers are not absence.
Short or empty array pages still follow next. Missing chain pages never become
an empty successful report.

## Evidence, replay and failure privacy

Wrapper version `crossroads-ci.branch-page-capture/1` returns exactly `version`,
`state`, `failure`, `config`, `exchanges`, `receipt`, and `binding_sha256`. A successful capture is
`capture_complete_unaccepted`, with failure null, normalized copied config,
ordered exchanges and **one unchanged v1 E1a receipt**. Its single query ID is the
query kind, kind is `branch` or `pull_request`, provenance is synthetic and run
reference is `{operation:"branch",repository_id}`. Exchange records bind request,
response metadata, page reference/ordinal, derived terminal/next/last decisions,
body byte length and SHA256 to E1a's original raw pages and aggregate. A wrapper
SHA256 binds the normalized config, ordered exchanges (including original Link
text/request ID) and E1a manifest, using JSON serialization of derived metadata
only. It detects metadata edits that preserve navigation decisions; it does not
prevent someone recomputing a consistent alternative synthetic binding.

Aggregation is E1a's `json-array-of-raw-page-values/1`: literal brackets and commas
around the original page buffers. Parsing only validates; it never supplies
rewritten bytes. Whitespace, large-integer lexemes, duplicate keys, exponent
notation and escape spellings remain byte-for-byte intact. The E1a contract's
66-byte golden aggregate and SHA256 remain unchanged.

Pure replay invokes no transport. It reconstructs requests, metadata decisions,
page bindings and E1a evidence from copied raw pages; compares every saved field
against that reconstruction after descriptor validation; then uses E1a replay.
It rejects altered URLs, links/decisions, page order/references, raw/aggregate
bytes, digests, receipt metadata and forged completeness. Successful replay
returns independent buffers/records. A fully rewritten internally consistent
synthetic transcript can still pass: consistency is **not authenticity**.

Any failure returns `incomplete`, a static failure code, config/receipt null and
empty exchanges and binding null, exposing neither a successful prefix nor any aggregate. Capture
codes are `invalid_config`, `bounds_exceeded`, `invalid_response`, `invalid_link`,
`invalid_page_body`, `fixture_transport_failed` and `invalid_capture`. Replay uses
`invalid_evidence`. Diagnostics never echo arbitrary fixture errors, headers or
bodies. These codes describe synthetic validation only.

## Proposed lower-only bounds and acceptance boundary

| Bound key | Maximum |
| --- | ---: |
| `page_bytes` | 8,388,608 |
| `total_capture_bytes` | 268,435,456 |
| `pages_per_query` | 100 |
| `url_bytes` | 16,384 |
| `link_bytes` | 65,536 |
| `head_branch_bytes` | 4,096 |

Optional bounds may only lower these positive integers. URL/Link/head sizes use
UTF-8 bytes; raw-body limits inherit E1a. Before further fixture calls, exhaustion
of page count, URL length or the minimum two-byte array-body budget fails closed.
Oversized returned data invalidates capture. There is no truncation or successful
prefix. These are proposed limits, not measured workload capacity, a process-memory
ceiling or a timeout guarantee. Metadata, copies and aggregates consume extra memory.

The preserved E1a receipt/aggregation structure is still valid (evidence rank 1:
its version-1 contract). Existing classifiers remain the semantic owner (rank 4:
existing cleaner fixtures); there are zero operational callers of this library.
Putting URL validation into the generic core was rejected because it would widen
the passive receipt contract and mix endpoint policy with raw-byte integrity.

Run `node --test scripts/report-branch-pages.test.js`. The existing fleet-test
glob discovers these synthetic fixtures and their targeted mutation canaries.
Actual provider completeness/header authenticity, repository metadata capture,
dynamic report coverage, real classifier consumption/accounting/privacy, private
delivery, token-post lifecycle and live acceptance remain incomplete.
