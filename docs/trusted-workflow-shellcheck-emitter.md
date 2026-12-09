# Inert ShellCheck emitter compatibility (DYR01-S7)

The requirements in `templates/trusted-pr-validation.shellcheck-emitter.json`
and finite test-local model in `scripts/trusted-workflow-shellcheck-emitter.test.js`
characterize a bounded source-shaped profile. No runtime consumer exists.
Closure remains **UNVERIFIED_DO_NOT_WIRE**, implementation **UNIMPLEMENTED**,
requirements **SPECIFIED_NOT_ENFORCED**. Synthetic agreement remains only
`consistent_unaccepted / POLICY_MATCH_NOT_AUTHENTICATED`.

## Concrete progress and exact source

S5 deliberately described five-field canonical synthetic decoder input. S6
specified occurrence accounting after classification, leaving emitter
compatibility open. S7 now inspects the owning emitter, selection and types:
five ShellCheck files (one saved CLI plus four new files), below the eight-file
cap. The JSON records exact paths, commit, blobs, SHA256s and byte sizes. All
ShellCheck reads use recorded 0.11.0 commit
`aac0823e6b58f8a499e856e93738082691cbf212`; the saved actionlint caller uses
1.7.12 commit `914e7df21a07ef503a81201c76d2b11c789d3fca`.
Saved commit/tree/blob identity is not publisher authentication or source-to-binary
equality. No emitter, helper, upstream test suite or binary was executed.

| Observed source | Consequence and limit |
| --- | --- |
| [Caller](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/rule_shellcheck.go#L10-L16) declares line, column, level, code, message; [argv/decoder](https://github.com/rhysd/actionlint/blob/914e7df21a07ef503a81201c76d2b11c789d3fca/rule_shellcheck.go#L193-L235) requests `-f json`, decodes, then shifts line and trims a period. | Those five members match emitter names. The struct has no file, end location or fix storage. This is not permission to build a lossy consumer. Go library behavior is not newly proved. |
| [CLI](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/shellcheck.hs#L151-L168) maps `json` and `json1` separately; [main/process](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/shellcheck.hs#L184-L259) prepends environment options, uses first format flag and calls formatter header/results/footer. | Caller-selected format is `json` in source. Actual environment, invoked format/version and completion remain unknown; an environment format flag could precede caller argv. |
| [JSON emitter](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Formatter/JSON.hs#L44-L98) names nine diagnostic members in both `toJSON` and `toEncoding`: file, line, endLine, column, endColumn, level, code, message, fix. Fix names replacements; each replacement names precedence, insertionPoint, line, column, endLine, endColumn, replacement. | Definitions have no conditional omission. Wire optionality and primitive/list/Maybe encoding depend on uninspected Aeson. Replacement and end-position filenames are not serialized; do not invent them. |
| [Types](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Interface.hs#L222-L298) declare String text, Integer code/coordinates, Int precedence, Maybe Fix and lists of replacements. [Severity](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Formatter/Format.hs#L42-L62) maps error/warning/info/style. | Coordinates are documented 1-based, with tabstop 8. Bounds, nonempty strings, range consistency and wire null spelling below are normative restrictions, not observed emitter guarantees. |
| [Collection/footer](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Formatter/JSON.hs#L100-L111) groups by sourceFile but prepends the entire comments list once per group, then calls `BL.putStrLn $ encode list`. Failure writes stderr. | Preserve array order and every serialized occurrence, including identical repeats. Later results prepend. Group/library semantics and actual duplication counts were not executed. JSON alone cannot prove absence of errors or complete scanning. |
| [JSON1](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Formatter/JSON1.hs#L44-L128) wraps `comments`, reads source and calls `makeNonVirtual`; [Format](https://github.com/koalaman/shellcheck/blob/aac0823e6b58f8a499e856e93738082691cbf212/src/ShellCheck/Formatter/Format.hs#L57-L68) describes realignment. | Wrapper and column path differ. This profile rejects JSON1; Fixer/dependency semantics remain uninspected. |

Source requests `encode` and `putStrLn`; this does not establish exact member
order, whitespace, escaping, numeric encoding, Unicode spelling, newline/platform
encoding, flushing or failure behavior. Aeson/base/GHC primitive/list/Maybe
instances are outside this finite inspection. In particular, `fix:null` below
is a chosen synthetic representation of absent fix, not captured emitter proof.

## Explicit synthetic profile

Accept one array with exactly the nine diagnostic members, a required fix key
holding null or a closed replacements object, and all seven replacement members.
Preserve original bytes and every decoded field, ordered occurrence, location,
severity, code, message and fix. Equal records remain separate occurrences.
Do not overwrite originals with mapped actionlint display text or fill absent
provenance from guesses. Data the emitter never serializes needs independent
source-bound preservation before formatting.

The profile normatively accepts strict UTF-8 scalar strings, JSON whitespace,
arbitrary member order, JSON escapes, literal Unicode and escaped newlines in
messages. No final newline, LF and CRLF variants are allowed. These are selected
acceptance rules, not observed upstream spelling guarantees. Finite policy
requires nonempty file/message; coordinate/code integers 1..999999; ordered end
location; precedence -999999..999999; known severities and insertionPoint values.
Replacement text may be empty. Plain integer tokens exclude fractions, exponents
and negative zero. Maximum 65,536 bytes, 128 diagnostics, 128 replacements per
fix and nesting depth 8 are synthetic bounds, not production sizing.

Unknown keys, duplicate decoded keys (equal or conflicting, including escaped
names), malformed/trailing/incomplete documents, null/wrapper roots, invalid
types/ranges, BOM, invalid UTF-8, lone surrogates and exceeded bounds produce
indeterminate format evidence while retaining raw input. Nothing becomes an
empty finding set by discarding unfamiliar data. The local duplicate-aware
model runs only inside its test file and exports no API.

Literal empty, diagnostic, optional-fix, replacement, multiple-file, repeated,
Unicode/escape/newline/whitespace/key-order fixtures are hand-written from the
inspected definitions. They are **synthetic examples, never captured tool output**.
Concrete mutations check loss, repetition, location/severity/code/message/fix
changes and unsupported forms. A fabricated matching empty array yields only
unaccepted consistency: no actual process or invocation exists.

## Compatibility and retained obligations

S5 stays unchanged and deliberately narrow. Its exact-five-key canonical
subset rejects these source-shaped nine-field records and representation
variants. Neither profile proves a production consumer. No shared parser,
collector, wrapper, authenticator, workflow, adapter or activation is introduced.
There are zero runtime consumers to migrate today. A separately authorized
follow-up must first resolve serialization/runtime proof, then review a lossless
consumer and S5 profile change, then integrate S6 preservation, then pass full
coverage/authentication/activation gates. Actionlint's independent lossy path
is observed context, not an affected consumer being changed here.

The model checks format only. A compatible empty array proves neither invocation
nor no findings. Preserve S5's output/exit/stage/loss/separated-stream/completion
proof and distinct `no_findings`, `findings`, `helper_failure`, `indeterminate`
states; S4's externally expected per-unit/helper/workflow/all-ref coverage; and
S6's original occurrence/provenance, extraction/filter/sort/forward, error and
child/parent/descendant accounting with no exemptions or deduplication.

Four direct groups (`changes`, `workflow-lint`, `scripts`, `supply-chain`) still
require success with no direct/path/generic allow-skipped. Trusted source-bound
NOT_APPLICABLE differs from missing/disabled work; unknown applicability rejects.
Source/target/event/run/attempt/graph and distinct PR head/base/event-merge/checkout/ref
versus merge-group group/base/checkout/ref identities remain mandatory. Future
workflow SHA stays null/external, without recursive self-hashing. All fifteen
unresolved S2 leaves remain mandatory in the JSON.

External immutable selection, separate identities, four-success policy and
non-authenticating comparison are **still valid**, evidence rank 1 from the
design/CONTRACT-V1. S5's narrow profile remains **still valid** as documented
synthetic input, evidence rank 4 from its tests; it is not promoted to emitter
compatibility. A prose-only alternative cannot check concrete data loss. A
shared runtime decoder adds unauthorized consumers; finite local checks keep
this one three-file story reversible. Existing S1–S6 source stays byte-identical.

Full graph closure; immutable harness/config/helper sealing; source-to-release,
asset/build/installed/host equality; dependency serialization; actual invocation;
external runtime/deferred descendants; closed workflow/all-ref coverage; native
authenticity/evaluated bytes; isolation/freshness/bypass/merge blocking; semantic
correctness and owner acceptance remain unverified. Engineering/Platform owns
future implementation/proof, Architecture/Security boundary review, Quality
independent evidence review, and designated owners promotion/acceptance.

Run the focused pure suite with
`node --test scripts/trusted-workflow-shellcheck-emitter.test.js`.
Ordinary automatic PR CI is separate source-delivery evidence. No browser or
runtime acceptance is claimed. The next proposed source story is a finite,
separately bounded serialization-dependency evidence contract; it is not begun.
