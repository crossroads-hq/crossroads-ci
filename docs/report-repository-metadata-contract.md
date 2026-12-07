# Offline repository metadata-object contract

`scripts/report-repository-metadata.js` is an unused, passive, synthetic-only
library. It captures a supplied singleton repository object with original bytes
and checks it against a caller-declared identity. Import starts no work. Only
Node built-ins are used; there is no HTTP client, process runner, persistence,
upload, credential handling or operational consumer.

`clean-branches.sh` currently reads `.default_branch` from the singleton
`GET repos/$repo` response before its branch/PR list queries. This module does
not change that script or prove it consumed this evidence. E1a's receipt core,
array schemas, versions and classifiers, and E1b's list-page contract stay
unchanged. An object-as-array wrapper would misrepresent the consumed response;
this separate contract preserves the actual object representation.

## API and passive data boundary

```js
const { captureRepositoryMetadata, replayRepositoryMetadata } =
  require("./scripts/report-repository-metadata");

const evidence = await captureRepositoryMetadata({
  provenance: "synthetic",
  repository: { owner: "fixture-owner", name: "example.repo", id: "12345" },
}, (request) => ({
  url: request.url,
  status: 200,
  headers: { link: null, request_id: "FIXTURE:123" },
  body_bytes: Buffer.from('{"id":12345,"name":"example.repo",' +
    '"full_name":"fixture-owner/example.repo",' +
    '"owner":{"login":"fixture-owner"},"default_branch":"main"}'),
}));
const independentCopy = replayRepositoryMetadata(evidence);
```

Exports are exactly `captureRepositoryMetadata(config, fixtureTransport)`
(async) and `replayRepositoryMetadata(savedEvidence)` (synchronous and pure).
Config is validated and copied before calling the fixture. With valid config
and a function fixture, capture calls it once with a frozen descriptor exactly
`{method:"GET",url:"https://api.github.com/repos/<owner>/<name>"}`.
A URL budget failure stops before the call. No caller URL/method/headers,
query, numeric alias, discovery, redirect or retry is supported.

Config is a closed own-data record: required `provenance:"synthetic"` and
`repository:{owner,name,id}`, optional `bounds`. E1b's owner/name profile applies:
owner matches `[A-Za-z0-9][A-Za-z0-9-]{0,38}`; name matches
`[A-Za-z0-9_.-]{1,100}` and is not solely dots. Matching is case-sensitive.
ID is a canonical positive decimal string within `1..9007199254740991`.
Unlike E1b's broader declared-string grammar, unsupported IDs fail before the
fixture call; there is no lossless large-ID claim or learned ID alias.

The fixture is trusted executable code, not a sandbox. Only a native Promise
is awaited. A directly returned thenable is rejected without reading/calling
its `then`. Native Promise resolution and any internal thenable assimilation
belong to trusted fixture execution. Thrown/rejected fixture errors are replaced
with a static code, never echoed. Proxies, tampered globals, active shared-buffer
races and malicious/hanging trusted fixture code are outside the passive-data
threat model.

The response is exactly `{url,status,headers,body_bytes}`. URL must equal the
constructed URL verbatim, status must be numeric `200`, and headers must be
exactly `{link:null,request_id}`. Request ID is null or matches
`[A-Za-z0-9][A-Za-z0-9:_-]{0,127}`. Missing/unknown fields, accessors,
non-enumerable properties, symbols, arrays and custom record prototypes fail.
Ordinary and null-prototype records are allowed. No getter/iterator/toJSON is
invoked. Bodies must be Node Buffers: their intrinsic view offset/length/backing
store selects the bytes, ignoring caller decorations; those bytes are copied.
Forged Buffer-shaped non-views fail. Input and output buffers/records do not alias.

## Object validation

The bounded bytes must be strict UTF-8 without a BOM, containing exactly one
complete JSON object. Whitespace, field order, unused metadata, valid escape
spellings and numeric lexemes remain byte-for-byte unchanged. No stringify,
array wrapper, synthetic envelope or newline reconstructs the raw body.

Required fields are `id`, `name`, `full_name`, `owner.login`, `default_branch`.
The original top-level ID must be a canonical positive **numeric JSON token**
within the safe range and equal the declared string. A safe `JSON.parse` Number
alone is insufficient: a long fractional token may round to a safe integer.
Quoted, boolean, null, zero/negative, fractional, exponent and unsafe IDs fail.
Name, owner.login and full_name must exactly equal the declared name, owner and
`owner/name`. Contradictory IDs/path fields, case drift, renames and transfers
fail; returned URLs, node_id or headers never choose the endpoint or identity.

Default branch is a nonempty losslessly UTF-8-encodable string, without ASCII
controls or DEL, within its byte bound. It is preserved without trimming or
execution. This deliberately does not add a Git ref grammar or prove the branch
exists, is current or is protected.

A structural token walk understands strings, escapes, nested arrays/objects,
JSON syntax and container depth. It records the original top-level ID token and
rejects duplicate consumed/identity keys: top-level `id`, `name`, `full_name`,
`owner`, `default_branch`, and `login` inside the top-level owner object.
Escape-equivalent and identical duplicates fail. Deceptive strings/nested
unrelated IDs do not count as top-level keys. Duplicate unused fields are allowed
and remain in raw bytes; they are never projected or used as authority. This is
not a general lossless JSON parser. JSON.parse supplies the projection after the
bounded structural/duplicate checks.

## Evidence, binding and replay

Version is `crossroads-ci.repository-metadata-capture/1`. States are only
`incomplete` and `capture_complete_unaccepted`; no provider/live/accepted flag
is emitted. Successful evidence has exactly:

- `version`, `state`, `failure:null`;
- `config`: copied normalized config, with all four effective bounds;
- `exchange`: `request`, `response:{url,status,headers}`, representation
  `"raw-json-object/1"`, `byte_length`, `body_sha256`;
- `projection:{repository_id,owner,name,full_name,default_branch}` (ID is a string);
- `raw_body_bytes`: independent Buffer of the original object bytes;
- `binding_sha256`: lowercase SHA-256 over UTF-8 JSON.stringify of the metadata
  record `{version,state,failure,config,exchange,projection}` in that insertion
  order, with each nested record ordered as listed here and config ordered
  `provenance,repository,bounds`, repository `owner,name,id`, bounds as below,
  request `method,url`, headers `link,request_id`.

The body digest binds every original byte. The binding covers every closed
normalized metadata field plus that digest. Only newly constructed passive data
is stringified for metadata; original body bytes are never stringified.

Pure replay checks saved descriptors/schema before reading slots, copies raw
bytes, reconstructs normalized config, fixed request, response, projection,
length/digest/binding, and compares **every** saved field with the reconstruction.
Any changed body, projection, request ID, URL/status/Link, request, bounds,
config, version, length, representation, digest, binding or completeness fails.
Unknown/missing/accessor fields fail. Replay returns independent records/Buffers,
invokes no transport or executable callback and accepts complete evidence only.

Failure has the same eight top-level fields, with `state:"incomplete"`, one
static failure code, and `config`, `exchange`, `projection`, `raw_body_bytes`,
`binding_sha256` all null. No successful prefix or raw diagnostic data escapes.
Capture codes are `invalid_config`, `fixture_transport_failed`, `invalid_response`,
`invalid_object_body`, `identity_mismatch`, `bounds_exceeded`.
Replay failure is always `invalid_evidence`.

## Bounds and authority limits

Optional bounds are positive safe integers and may only lower these defaults:

| Bound | Default maximum |
| --- | ---: |
| object_bytes | 8,388,608 |
| url_bytes | 16,384 |
| default_branch_bytes | 4,096 |
| json_depth | 64 |

Depth counts containers, with the root object at one. Bounds are conservative
synthetic profile limits, not measured production capacity, a heap ceiling,
workload guarantee, timeout or preemption of trusted fixture code.

Hashes prove internal consistency, not authenticity. A deliberate test rewrites
the default branch, body, projection, digest, length and binding consistently;
replay accepts that alternative synthetic transcript. A fixture author can also
invent a matching ID/path. Matching a caller-declared immutable ID supplies no
independent provider or roster authority, freshness, installation membership,
access rights or permission to change resources.

`governance/repositories.txt` supplies names/profile/branch, not immutable IDs.
Never populate an authority mapping by trusting the same response being checked.
A future live adapter needs separately reviewed approved ID/name provenance,
version/hash/freshness/ownership reconciliation, authenticated transport/provider
and complete scope validation. This module does not mint trusted-authority tokens
or silently invoke E1b. Runtime planning, classifier consumption/accounting,
private delivery, operational privacy, provider/auth tests, provisioning, keys,
settings, dispatch, merge, activation and live acceptance remain separate work.

Run focused offline verification with:

```sh
node --check scripts/report-repository-metadata.js
node --check scripts/report-repository-metadata.test.js
node --test scripts/report-repository-metadata.test.js scripts/report-receipt.test.js scripts/report-branch-pages.test.js
```

The repository's existing full local gate remains `scripts/validate-local.sh`.
No workflow, schema or existing classifier integration is introduced here.
