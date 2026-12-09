# Inert dependency material/source bridge qualification (DYR01-S9)

S8 established declared constraints and a named snapshot record. S9 specifies the
missing typed identity/path/material bridge and finite counterexamples. Exactly
three inert additions; S1–S8 remain byte-identical. No runtime consumer, shared API,
resolver, collector, parser integration, authenticator, publisher or activation.

`UNVERIFIED_DO_NOT_WIRE`; `SPECIFIED_NOT_ENFORCED`; implementation `UNIMPLEMENTED`.
Every positive synthetic comparison remains `consistent_unaccepted` /
`POLICY_MATCH_NOT_AUTHENTICATED`. Wire compatibility is `UNKNOWN` in every outcome.

## Bounded evidence and stopping outcome

Saved S8 evidence was checksum-verified before use, including its 633-entry package
and 197-entry final source-review package. No library source was retrieved in S8.
The saved [ShellCheck stack.yaml](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/stack.yaml)
names `lts-18.15`. The saved [snapshot](https://github.com/commercialhaskell/stackage-snapshots/blob/eba969f3f797b4518ee0820398a0ea5a4b58c040/lts/18/15.yaml)
records Aeson `1.5.6.0`, Hackage Cabal metadata SHA256
`72c170b9fa0a4d1eaf47098902c621d0d95331cda1ebc4d86582bd557756b3ff`
with length `6791`, Pantry-tree SHA256
`dc71dc020cfa2fccccf08587a4dae43dbe09884978a243ea727ff2288529b78f`
with recorded size `37981`, and compiler label `ghc-8.10.7`. These are record claims.
The Pantry size is attached to its serialized-tree identity; it is not an assertion
about archive size, extracted package size or one source file's byte length.

Before collection, the additional primary plain-text record cap was set to **four**.
One finite metadata path was selected from the explicitly named package:
`https://hackage.haskell.org/package/aeson-1.5.6.0/aeson.cabal`. This is a mutable
metadata locator, not an exact revision or package-source receipt. The single
`web.open` request returned “URL is not accessible via this tool.” No record bytes,
digest or revision were obtained. No alternate route, identity-metadata request or
further collection occurred; three slots remained unused. No new primary text
record was retrieved. This access outcome establishes neither remote absence nor
the current contents of the URL.

Affected metadata/source proof stops **UNKNOWN**. The smallest missing evidence is
the exact named Cabal revision bytes plus an authoritative typed package/tree to
readable-source mapping and complete path-membership receipt. The named record does
not supply that receipt. An arbitrary Aeson version, allowed range, repository tag
or familiar source path would not repair it. No base/bytestring/compiler source,
package archive or implementation was selected or surveyed.

The saved [Linux build recipe](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/builders/linux.x86_64/build)
calls `cabal update` and `cabal build`; the saved
[Dockerfile](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/builders/linux.x86_64/Dockerfile)
uses `alpine:3.22` and unversioned package names. This text is separate from the
named Stack snapshot and proves no actual build selection. None of it was executed.
No actual resolved materials inventory, source/compiler/build-to-asset receipt,
released asset bytes or installed/executed bytes were obtained. Compiler labels do
not identify base/bytestring inventory or compiler bytes. Matching versions do not
prove source or build equality. Missing locks in inspected paths never establish
absence elsewhere.

## Required bridge and distinct material identities

| Evidence | What it identifies | Still separately required |
| --- | --- | --- |
| Declared range | Allowed version constraint text | Actual selected package/revision and content |
| Named snapshot | Package/version/compiler and hash claims | Actual use, exact revision and source bridge |
| Hackage Cabal metadata | Specified revision's Cabal file bytes, typed digest and length | Package content and mapping receipt |
| Pantry tree | Typed serialized package-tree identity/size | Verified tree contents and readable-source mapping |
| Package/source tree | Exact package root and complete content membership | Repository/commit/path mapping and build use |
| Git commit/tree/blob | Typed Git objects in one repository with exact membership | Ordinary readable file bytes and package mapping |
| Archive digest | A specified archive byte representation | Extraction/tree mapping, never inferred from hash spelling |
| Actual resolved build inventory | Selected materials, compiler/config/platform/invocation | Verified source membership and output receipt |
| Released asset | Exact release byte representation | Build provenance and installed/executed linkage |
| Installed/executed bytes | Actual bytes at a host/invocation | Native authenticity, completion and acceptance |

The metadata/package edge must bind name, selected version, exact metadata
revision/digest/length, typed package-tree identity/format/completeness and an
authoritative mapping receipt. Pantry-tree hashes, Hackage Cabal file hashes and
ordinary file hashes are distinct domains even when each says SHA256. Git object
IDs additionally bind object type and object framing; commit, tree and blob are
distinct. A blob alone supplies no repository or path. Archive, inventory, asset
and installed/executed representations each need their own identity and receipt.

The readable-source edge must bind repository, exact commit/root tree, exact package
root path/tree, relative source path, regular-file mode, blob and separately hashed
readable file bytes/length. Missing, incomplete, conflicting or multiply matched
membership is unknown. Matching only a filename, version, tag, tree or blob does
not establish the edge. A complete externally expected inventory is separately
needed before any build claim; snapshot membership and recipe text cannot supply
it. Each subsequent build/asset/installation/execution edge requires independent
evidence. None is authenticated by this story.

## Finite synthetic qualification

The test-local pure model consumes only already constructed fabricated metadata
and values. It checks closed shapes and exact equality against a separately
supplied fabricated expected tuple. It does not parse upstream metadata, traverse
real trees, verify source membership, solve constraints or authenticate receipts.
Any future raw reader must address duplicate metadata members before materializing
values; no raw reader is added here. This finite fixture is not a general package
schema or proof of inventory completeness.

Counterexamples include material-kind/hash-domain substitution even on both sides;
same-version content and metadata-revision mismatch; missing/incomplete/ambiguous
paths; symlink substitution; package/source/snapshot/compiler/recipe/build/asset and
event/run/attempt/graph context mismatch; and forged matching records. Hand-written
synthetic strings have equal decoded values but different raw representation
digests. Changed values, duplicate occurrence loss and false counts fail separate
expectations. There is no deduplication. Hashes here identify fixture representations,
never actual ShellCheck output compatibility.

Matching both sides can fabricate every receipt and still yield only unaccepted
consistency. No provider receipt, invocation acknowledgment, scheduler fence or
native authenticity is established. No accepted state, exemption, escape path,
supported wire claim or readiness promotion exists.

## Preserved obligations and ownership

S8 evidence limits and every remaining proof obligation carry forward unchanged.
S7's full serialized diagnostic/fix profile and normative/observed distinction,
S5's narrow profile and stream/exit/loss/stage/completion/process distinctions,
S4's expected coverage and S6's original occurrence/error/filter/forward/parent/
descendant accounting remain unchanged. All fifteen S2 leaves stay mandatory:
native-context, candidate-checkout, lint-tools, actionlint, zizmor, script-checks,
dependency-diff, gitleaks, native-evaluator, action-bundles, tool-assets, fixed-config,
suite-expansion, host-toolchain and scan-semantics.

The four direct groups (changes, workflow-lint, scripts, supply-chain) require
success with no skips. Trusted source-bound `NOT_APPLICABLE` remains distinct from
missing or disabled work; unknown applicability rejects. No exemption or
deduplication is added. Source/target/event/run/attempt/graph, PR and merge-group
tuples remain separate; PR event checkout and merge-group checkout are never head
substitutions. Future workflow SHA remains null/external.

Engineering/Platform owns future source/build proof; Architecture/Security owns
boundary review; independent nonauthor Quality reviews evidence; the designated
owner retains promotion and acceptance. Author local tests, four independent saved
source reviews, signatures, GitHub publication and ordinary automatic CI are
separate delivery evidence. Runtime/native/owner acceptance, all-ref/full-graph
closure, immutable sealing, isolation/freshness/bypass/merge blocking, library and
output semantics, actual invocation/emitted bytes and source/build/asset/host
equality remain unverified. No operational or blocked audit work is reopened.
