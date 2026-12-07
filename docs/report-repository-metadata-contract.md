# Offline repository metadata-object capture, version 1

`scripts/report-repository-metadata.js` exports asynchronous
`captureRepositoryMetadata(config, fixtureTransport)` and pure
`replayRepositoryMetadata(savedEvidence)`, using only built-in Node facilities.
Import is passive. Each capture validates one supplied synthetic repository
object through exactly one trusted fixture call. There is no operational caller,
CLI, real HTTP/fetch/gh client, process launcher, classifier callback, dynamic
query planning, persistent storage, encryption/upload, sink or credential logic.

```js
const { captureRepositoryMetadata, replayRepositoryMetadata } =
  require("../scripts/report-repository-metadata");
const saved = await captureRepositoryMetadata({
  provenance: "synthetic",
  repository: { owner: "fixture-owner", name: "example.repo", id: "12345" },
}, ({ url }) => ({
  url, status: 200, headers: { link: null, request_id: null },
  body_bytes: Buffer.from('{"id":12345,"name":"example.repo",' +
    '"full_name":"fixture-owner/example.repo",' +
    '"owner":{"login":"fixture-owner"},"default_branch":"main"}'),
}));
const replayed = replayRepositoryMetadata(saved);
```

## Declared inputs and fixture boundary

Config is a closed own-data record containing required `provenance:"synthetic"`
and `repository:{owner,name,id}`, plus optional `bounds`. Owner is 1–39 ASCII
alphanumeric/hyphen characters starting alphanumeric. Name is 1–100 ASCII
alphanumeric/underscore/dot/hyphen characters excluding dot-only names. ID is a
canonical positive decimal **string**, at most `9007199254740991`. The safe-ID
profile is intentionally narrower than E1b's declared-ID grammar; E1b is unchanged.
Unknown config fields, active/accessor or non-enumerable metadata, symbols,
malformed prototypes and arrays are rejected before reading their data slots.
Object and null prototypes are supported. Validated config is copied before the
trusted fixture is invoked or awaited.

The frozen request descriptor is exactly `{method:"GET",url}`, with URL
`https://api.github.com/repos/<declared-owner>/<declared-name>` and no query.
There is no caller URL, header, method, numeric alias, retry, discovery or redirect.
Response fields never select the request or replace the declared identity.

Fixture transport is **trusted executable test code**, not a sandbox. It may
return a direct response record or a native Promise. Only native promises are
awaited. Direct thenables, including accessor `then`, fail the closed response
schema without reading or calling `then`. Promise-internal resolution belongs to
trusted fixture execution before passive response validation. Thrown/rejected
fixtures yield only a static code. Proxies, tampered globals and active concurrent
shared-buffer races are outside this passive-data threat model. A fixture may
allocate or hang before returning; this module is not preemptive.

Response is exactly `{url,status,headers,body_bytes}`. URL must equal the requested
URL verbatim; numeric status must be `200`. Headers are exactly `{link,request_id}`,
with `link:null` and request ID null or 1–128 ASCII alphanumeric/colon/underscore/
hyphen characters starting alphanumeric. Missing/unknown/accessor/non-enumerable
metadata, decorated response records, arrays, redirects, `206`, `304`, auth/error
statuses, non-null Link, alternate routes and missing responses fail closed.

Body must pass both the Node Buffer check and the intrinsic Uint8Array brand
check; wider, signed and clamped typed arrays carrying Buffer.prototype fail.
Intrinsic view metadata determines the view bytes;
caller decorations such as `length`, `buffer`, `copy` and iteration are ignored.
Bytes are copied into dedicated, exact-sized, non-pooled backing storage before
validation or exposure. Successful evidence and replay return independent records
and buffers, including their public backing ArrayBuffers (offset zero, backing
length equal to body length); returned buffers remain caller-mutable.

## Original object and consumed fields

Require strict UTF-8 without BOM and exactly one complete JSON object. Empty,
whitespace-only, truncated, malformed, multiple, scalar, array or null values
fail. `JSON.parse` validates syntax without a reviver. A separate bounded
structural walk of original tokens handles escaped strings, nested objects and
arrays. It decodes keys for duplicate detection and extracts the original root
`id` token; it never reconstructs or rewrites the original bytes.

Required consumed paths are root `id`, `name`, `full_name`, `owner`,
`default_branch`, and `owner.login`. Duplicate consumed keys fail, including
identical values, duplicate owner objects and escape-equivalent key spellings.
Duplicates in unrelated unused fields (including unrelated nested `id` or
`login`) are allowed with JSON.parse's last-key-wins interpretation; those fields
remain only in raw bytes and never become identity or request authority. This
is a focused structural validator, not a general lossless JSON parser.

Root `id` must be a canonical positive decimal **numeric JSON token** in the safe
range and equal the declared ID string. Validate the original lexeme, without
Number conversion: quoted numbers, booleans, null, zero, negative values,
fractions, exponents, leading-zero syntax and unsafe IDs fail. In particular,
`9007199254740991.1` cannot become authority by rounding to a safe integer.

Name, owner.login and full_name must equal the exact declared name, owner and
`owner/name`. Matching ID with contradictory names fails. There is no lowercase,
Unicode normalization, redirect learning or automatic authority reconciliation.
Case-only spelling, transfer or rename drift fails this fixed-route profile.
Default branch must be a nonempty losslessly encodable UTF-8 string without ASCII
controls/DEL. Preserve it without trimming, Git-ref grammar, execution, or claims
that the ref exists or is protected. Extra metadata is retained only in raw bytes.

## Evidence, replay and failure privacy

Version is `crossroads-ci.repository-metadata-capture/1`; states are only
`incomplete` and `capture_complete_unaccepted`. Successful evidence contains exactly:

- `version`, `state`, `failure:null`, and normalized copied `config` (all bounds);
- `exchange:{request,response,body_sha256,byte_length,representation}`, where
  response is `{url,status,headers}` and representation is `raw-json-object/1`;
- `projection:{repository_id,owner,name,full_name,default_branch}`, with string ID;
- copied original `raw_body_bytes` and `binding_sha256`.

SHA256 hashes the original body bytes. Binding is SHA256 of UTF-8 JSON.stringify
of the internally derived record `{version,config,exchange,projection}`, in that
insertion order, including its body digest. Raw bytes are never stringify output:
whitespace, key order, escape spellings, unused fields and numeric lexemes remain
byte-for-byte intact. No brackets, page wrapper or newline are added.

Pure replay invokes no transport or executable callback. It checks closed own-data
schemas before reading supplied slots, copies body bytes, reconstructs normalized
config, the fixed request, validated response, projection, digests and binding,
and compares every saved field. Omitted/defaulted saved bounds, unknown fields,
forged completeness, body/projection/config/headers/length/representation/digest/
binding changes and active nested slots fail. No successful prefix survives.
Successful replay returns independent copied records and body bytes.

Failure returns the same eight top-level fields: version, `state:"incomplete"`,
a fixed `failure` code, and null config, exchange, projection, raw_body_bytes and
binding_sha256. Capture codes are `invalid_config`, `fixture_transport_failed`,
`invalid_response`, `invalid_object_body`, `identity_mismatch`, `bounds_exceeded`.
Replay always uses `invalid_evidence`. No raw URL, identity, branch, body, header
or thrown error is echoed in failure diagnostics.

## Bounds and authority limits

| Optional lower-only bound | Maximum |
| --- | ---: |
| `object_bytes` | 8,388,608 |
| `url_bytes` | 16,384 |
| `default_branch_bytes` | 4,096 |
| `json_nesting` | 64 |

Bounds must be positive safe integers no greater than these maxima. Container
depth counts the root object as one and includes unused nested objects/arrays.
String bounds use UTF-8 bytes. URL budget is checked before the fixture call;
returned body/branch/depth excess invalidates the whole result. These are proposed
profile limits, not measured production capacity, a heap ceiling or a timeout.
JSON syntax parsing, metadata and defensive copies consume additional memory.

Matching a caller-declared ID proves **synthetic consistency, never live roster
or ID authority**. An entirely rewritten, internally consistent synthetic body
and transcript with recomputed unkeyed hashes can pass replay. Tests explicitly
prove this limitation. Neither hashes nor request IDs authenticate a provider,
prove freshness, installation membership/access, accepted scope or change rights.
URL/html_url/node_id/owner.url/Link data never replaces the declared identity.

A future operational adapter needs a separately reviewed approved immutable-ID/
name authority root with provenance, version/hash and freshness/ownership
reconciliation, authenticated provider transport and complete scope validation.
The name/profile/branch roster does not provide immutable IDs; this same response
cannot independently supply missing authority. No trust token, provider-verified,
authorized, accepted or live field is emitted. E1b is never called implicitly.

E1a's array representation, schema, exports and golden vectors, and E1b's list
contract remain unchanged (still valid; evidence rank 1: their versioned contracts).
The existing cleaner reads only default_branch from its singleton request, before
branch/PR lists; it does not use this module or metadata IDs as authority (rank 4:
existing cleaner fixtures). There are zero operational consumers of this library.
A separate module preserves these semantics. Extending E1a, coercing an object
into a one-item branch array, adding a shared core helper or live transport was
rejected because each would broaden the reviewed source boundary.

Run `node --test scripts/report-repository-metadata.test.js`; the existing fleet
glob discovers the synthetic suite and ten deliberate mutation canaries.
Operational coverage, actual classifier consumption/accounting/privacy, private
delivery, provider/auth tests, lifecycle evidence, policy ratification and live
acceptance remain incomplete. This source story changes no workflow, roster,
permission, schedule, opt-in, credential, provisioning or activation setting.
