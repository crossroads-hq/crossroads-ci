# Inert serialization dependency evidence (DYR01-S8)

S8 separates declared dependencies, a named resolution record, readable library
source identity, actual build/asset linkage and runtime compatibility. The
requirements JSON and finite test-local model add no runtime consumer. Closure
is **UNVERIFIED_DO_NOT_WIRE**, implementation **UNIMPLEMENTED**, requirements
**SPECIFIED_NOT_ENFORCED**. Wire compatibility remains **UNKNOWN**.

## Bounded source result

All ShellCheck metadata uses commit `aac0823e6b58f8a499e856e93738082691cbf212`
(recorded 0.11.0). S7's saved CLI, JSON/JSON1 emitters, types, Format and
actionlint caller were reused. Exactly eight additional metadata files and one
directly referenced primary snapshot were inspected as text. The JSON records
collection time, exact refs/URLs, blobs, SHA256s, sizes and line counts. Saved
raw commits and nonrecursive tree proofs bind these paths; identity is not
publisher authentication. No source/package archive, binary, tool, build or
upstream test was downloaded or executed.

| Observed text | Established fact and limit |
| --- | --- |
| [ShellCheck.cabal](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/ShellCheck.cabal#L40-L70) | Library declares `aeson >=1.4.0 && <2.3`, `base >=4.8.0.0 && <5`, `bytestring >=0.10.6 && <0.13`; `semigroups` is conditional on `ghc <8.0`. Bound-baseline comments name GHC 7.10.3/9.12.1; they select no compiler. Executable/test components also list dependencies without these local ranges. Haskell98 is a language label. |
| [stack.yaml](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/stack.yaml#L1-L20) | Names `lts-18.15`, local package `.` and empty extra-deps/flags/databases. This is a declared Stack configuration, not an observed build. |
| [Snapshot Aeson entry](https://github.com/commercialhaskell/stackage-snapshots/blob/eba969f3f797b4518ee0820398a0ea5a4b58c040/lts/18/15.yaml#L500-L503), [compiler](https://github.com/commercialhaskell/stackage-snapshots/blob/eba969f3f797b4518ee0820398a0ea5a4b58c040/lts/18/15.yaml#L11012-L11013) | Named snapshot records Aeson 1.5.6.0, Hackage metadata SHA256 `72c170b9fa0a4d1eaf47098902c621d0d95331cda1ebc4d86582bd557756b3ff`/6791 bytes, Pantry-tree SHA256 `dc71dc020cfa2fccccf08587a4dae43dbe09884978a243ea727ff2288529b78f`/37981 bytes, and `ghc-8.10.7`. Publish-time is 2021-11-03T08:52:49.08142115Z. These are saved record claims, not retrieved package-source bytes. No exact `base` or `bytestring` package entry was found in this one snapshot. A compiler label supplies neither inventory. |
| [Workflow](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/.github/workflows/build.yml#L68-L114), [builder contract](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/builders/README.md#L1-L15) | Workflow text packages source and calls `builders/run_builder` for a seven-platform matrix. That helper, actual image selection and other platform builders were not inspected. No execution or cross-platform inventory follows from this text. |
| [Linux Dockerfile](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/builders/linux.x86_64/Dockerfile#L1-L30), [build text](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/builders/linux.x86_64/build#L1-L15) | Recipe uses `alpine:3.22`, unversioned package installation and Cabal update/build. GHC comments and the OS label are not library inventories. The recipe does not establish that a release used the named Stack snapshot. |
| [Packaging](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/.prepare_deploy#L1-L54), [upload](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/.github_deploy#L10-L28) | Packaging text computes SHA512 sidecars; upload text selects archives and uses `--clobber`. Neither text is a saved build invocation, material inventory, attestation or immutable source-to-release link. No release asset was retrieved. |

Derived relationship: Stack names that snapshot. No assumption that a particular
build used it is made. No exact readable library-source bridge or actual
build/material-to-asset record was established. That stops library/wire proof;
an arbitrary Aeson tag satisfying the range cannot fill the gap. No lock found
in these bounded paths is **not** proof no lock exists elsewhere. No repository,
all-ref, Nix/Hackage/Cabal/transitive crawl or version survey was performed.

## Finite evidence and compatibility contract

Declaration proof binds the exact component/source bytes and literal ranges.
Resolution requires an immutable referenced record, unambiguous package
name/version/revision/content-tree identities, compiler identity and an externally
expected complete relevant material inventory. A matching range is insufficient.
Resolved-source proof additionally binds readable primary source bytes and the
relevant transitive instances/output dependencies to that resolution. The saved
snapshot's metadata/Pantry claims alone do not supply that bridge.

Build/asset proof separately binds actual selected source, libraries, compiler,
flags/configuration and complete materials to the build invocation and immutable
asset digest. A recipe, runner/compiler/OS label or matching version string cannot
substitute. Installed/host/evaluated bytes, invocation, separated streams,
completion and native authenticity remain further independent obligations.

S7 observes `encode list`, explicit PositionedComment `toJSON`/`toEncoding`,
Fix/Replacement `toJSON`, String/Integer/Int/Maybe/list fields and
`Data.ByteString.Lazy.Char8.putStrLn`. Proving bytes requires the exact Aeson
dispatch/default/instance paths and relevant transitive primitives, list/Maybe/
String/integer/object/pairs behavior. Key order, whitespace, escaping, numeric
spelling/precision, Unicode and null/omission behavior must be established at
each nested level. Exact bytestring/base/compiler/handle behavior must establish
termination, encoding, flushing, platform effects and errors. Nine member names
and an encode/putStrLn call establish none of those guarantees alone.

Missing, malformed, incomplete, ambiguous/conflicting, range-only or mismatched
records fail closed. Raw metadata duplicate members must be rejected before
materialization by any future separately reviewed collector; this model accepts
only already constructed synthetic objects and is not a metadata parser.
No supported wire claim is admitted here. All results retain UNKNOWN wire
compatibility, including a separately linked synthetic build/asset example.

## Fixtures and retained boundaries

Literal fabricated versions/digests distinguish declaration-only, resolved-source
and linked-build/asset cases. A finite three-package inventory is a toy external
expectation, never the real transitive dependency closure. The model checks
closed shapes, complete inventory flags, package/compiler/source/build/asset
cross-links and exact external expected context. It is not a range solver,
collector, publisher, authenticator, runtime validator or shared API.

Concrete mutations remove identity layers/fields/materials, substitute package
and compiler versions/digests, add conflicting/duplicate package records, change
event/run/attempt/graph/PR/merge-group identities and assert unsupported wire
claims. Literal full diagnostic/fix/replacement data, repeated occurrences,
Unicode escapes, key order and CRLF variants distinguish raw representation,
decoded values and multiplicity. These are hand-written strings, never captured
emitter output. S7's unchanged duplicate-aware decoder retains ownership of its
synthetic format restrictions. Matching fabricated context and evidence remains
only `consistent_unaccepted / POLICY_MATCH_NOT_AUTHENTICATED`; the explicit
self-consistent forgery example proves why. This is no provider receipt,
invocation acknowledgment or scheduler fence.

All S1–S7 source remains unchanged. Preserve S7's entire nine-field diagnostic,
seven-field replacement, fix and serialized multiplicity profile and normative
versus observed distinction; S5's narrow five-field canonical synthetic subset,
exit/output/stream/loss/stage/completion obligations and separate no_findings,
findings, helper_failure and indeterminate; S4 expected helper/workflow/all-ref
coverage; and S6 source-bound original occurrence/error/extraction/filter/forward/
parent/descendant accounting with empty exemptions and deduplication policy.

Four direct groups changes/workflow-lint/scripts/supply-chain still require
success with no direct/path/generic allow-skipped. Trusted source-bound
NOT_APPLICABLE is distinct from missing/disabled work; unknown applicability
rejects. Source/target/event/run/attempt/graph and distinct PR head/base/event-merge/
checkout/ref versus merge-group group/base/checkout/ref remain mandatory. Future
workflow SHA stays null/external; all fifteen S2 leaves stay mandatory.

External immutable selection, separate identities and non-authenticating
comparison remain **still valid**, evidence rank 1 from design/CONTRACT-V1.
S5's narrow profile remains **still valid** within its documented purpose, rank
4 from predecessor tests. Zero runtime consumers exist to migrate. Prose alone
lacks concrete mutation checks; a shared runtime validator exceeds this story.
Three inert additions keep the change bounded and reversible.

Unknowns still include exact dependency source/build/binary/host equality,
immutable harness/config/helper sealing, full graph/all-ref inventory, actual
invocation/output, external runtime/deferred descendants, native authenticity/
evaluated bytes, isolation/freshness/bypass/merge blocking, semantic correctness
and owner acceptance. Engineering/Platform owns future proof, Architecture and
Security boundary review, Quality independent evidence review, and designated
owners promotion/acceptance. No browser/runtime acceptance or operational control
is implied. Ordinary automatic PR CI is source-delivery evidence only.

Run only the focused pure model with
`node --test scripts/trusted-workflow-serialization-dependencies.test.js`.
Next proposed story: a separately bounded text-only dependency material/source
bridge qualification, with an explicit collection cap and UNKNOWN stopping rule.
No runtime consumer, S5 migration, activation or new chat is started here.
