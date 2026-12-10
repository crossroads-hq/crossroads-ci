# Permitted inventory and governed configuration

DYR01-S3 adds inert data outside workflow discovery. The inventory binds the exact
S2 graph/template bytes at `e7310be1e8636bc48108c729505750379043196c`.
The configuration is a specification, with no harness, loader, generator, workflow,
installer, authenticator or live adapter. Neither file is an execution interface.
The final reviewed commit externally binds both; no recursive self-hash or future
workflow SHA is invented. `scripts/trusted-workflow-inventory-history.test.js`
requires each bound commit to exist, be an ancestor of the checked-out `HEAD` and
hold the declared blob at its path, so a squash or rebase merge that drops it from
history fails CI. It needs full history and fails on a shallow clone. A policy owner must separately govern any future promotion.

The collection is finite: two existing action commits, their root and `dist` tree
paths, action metadata and two unique declared entrypoint blobs (three roles),
five existing tool declarations, and seven version-specific configuration source
files. Tree siblings are identity links, not inspected dependency behavior. No
recursive package crawl, vendored bundle, tool asset or actual host bytes are added.
Exact URLs, Git blob IDs, SHA256 and byte sizes are in the inventory. Raw third-party
source and reconstructible commit/tree evidence are retained privately by delivery.

| Evidence | Established | Still unresolved |
|---|---|---|
| checkout main and post; dependency-review main | Saved bytes reproduce Git commit/tree/blob linkage and SHA256 | Behavior, implicit/default post scheduling, external runtime and complete transitive closure |
| Five pinned tools | Exact release/PyPI metadata digest matches the S2 declaration | Asset bytes, build/source equality, installation, runtime and host equality |
| Configuration source | Exact-version primary source bytes and bounded settings below | Actual configuration, helper/harness implementation and sealing |

Byte reconstruction proves consistency with the named object IDs. It does not
independently authenticate the publisher or audit bundled behavior. Checkout's
post role uses the same bundle as main and remains mandatory in the inventory.
Dependency-review metadata declares no post role; that says nothing about other
runtime callbacks. Source records are exact-ref reads; tool tag observations do
not establish release-binary equality. Metadata digests are publisher/API reports,
not recomputed asset digests. No action, tool, binary, archive or candidate was run.

The configuration specifies governed immutable command/config/helper origins,
absolute paths outside candidate writes, parent/symlink checks, a constructed
environment, sealed config/plugin/hook/import lookup and fail-closed missing proof.
These are requirements with status `SPECIFIED_NOT_ENFORCED`, not working controls.
Candidate workflow/script text is data to linters; intentionally executed candidate
tests would remain untrusted. Trusted jobs must never load candidate code, actions,
hooks, caches, artifacts or workspace. Candidate output cannot supply authority.

Version-specific settings are deliberately partial:

- actionlint 1.7.12 supports `-config-file` and explicit `-shellcheck`/`-pyflakes`
  paths. A nonempty explicit config takes priority over repository config. Empty
  helper paths or helper-construction failures can disable checks. Immutable
  config/helpers and a future fail-closed coverage check are absent.
- ShellCheck 0.11.0 offers `--norc`; its CLI prepends `SHELLCHECK_OPTS`. Direct
  invocation requires a constructed environment. Actionlint helper propagation,
  sourced files, directives and ignore behavior remain unverified.
- zizmor 1.11.0 `--no-config` returns the default config without discovery.
  `--offline` clears its token and disables online audits; this specification does
  not select that coverage change. Network/token, inline-ignore and collection
  behavior remain unresolved.
- pyflakes 4.0.2's CLI API reads paths/stdin. That narrow source does not establish
  all import/startup/environment/config/plugin behavior or a sealed Python wrapper.
- gitleaks 8.30.1 has metadata evidence only. Scan/config/ignore/helper semantics
  remain deferred; no setting is invented from another version or tool.

Each setting cites exact source records and lines in the JSON. No tool-wide
plugin/hook-disable claim follows from one flag. Deferred helper expansion,
scan semantics, E1a/E1b, actual host toolchain and broad tests remain untouched.
The fifteen S2 unresolved leaves remain mandatory and unchanged. This story adds
partial byte/configuration evidence; it does not mark those leaves complete.

**Closure remains `UNVERIFIED_DO_NOT_WIRE`.** CONTRACT-V1, the four all-success
groups and S2 PR/merge-group identities are unchanged. Missing, unknown, extra,
duplicate, failed, skipped or cancelled mandatory work cannot be hidden by a
successful parent. Matching fabricated proof labels still yield only
`consistent_unaccepted` / `POLICY_MATCH_NOT_AUTHENTICATED`.

The finite tests inspect JSON/source hashes and synthetic negatives only. They
cannot authenticate network collection or future native results. Ordinary automatic
CI validates this source addition under its existing rules; it does not execute
this proposed harness. Runtime/source selection, evaluated bytes, isolation,
freshness, bypass, merge blocking and owner acceptance remain separate gates.
Next smallest proposed story: inert fail-closed helper/configuration requirements
for actionlint's two helpers, using only an explicitly permitted source subset.
Deferred audit access and runnable/native/operational work require separate scope.
