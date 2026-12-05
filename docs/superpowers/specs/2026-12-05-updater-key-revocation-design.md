# Updater key migration completion

## Intent and approval

An App-key migration is incomplete until legacy keys are revoked and every
affected repository authenticates successfully afterwards. The owner approved
owner-confirmed revocation with automatically checked post-revocation updater
runs on 2026-12-05.

## Approach

Separate per-repository preparation from fleet migration completion.
Preparation reports pending work instead of the shared wizard's setup-complete
message. Its existing PEM offer requires explicit confirmation that the file
is the replacement key and was never branch-readable. A filename alone proves
no rotation; completion requires the private receipt.

A read-only Node command checks a private JSON receipt containing the retained
fingerprint, revoked fingerprints, UTC revocation time, complete consumer
inventory, owner confirmations, and verification runs for every consumer.
Revocation and inventory completeness remain explicitly owner-attested:
GitHub's supported App API does not expose the private-key inventory.

Check completed successful updater runs on each repository's current main,
created after revocation, with successful token-minting and updater steps.
Fetch all jobs pages; reject missing, malformed, failed, stale, wrong-context,
or concurrently superseded evidence. Recheck the entire consumer cohort after
all jobs have been inspected, before any completion claim. The command never dispatches workflows,
changes credentials, or deletes keys. Private receipts stay outside Git.

## Alternatives and limits

A documentation-only checklist cannot prevent misleading completion claims.
Automatic deletion or unsupported GitHub settings APIs add unsafe authority.
The approved gate combines owner attestations with machine-checked run
evidence; it does not replace an independent merge attester.

## Acceptance

Cover missing/false attestations, key overlap, missing consumers, bad times,
stale/failed/wrong-context runs, incomplete pagination, API failures, rerun
races, and a valid complete receipt. Preserve updater runtime behavior and
the shared wizard library above STAGES. Deliver one signed draft PR.

## First installation and cleanup

An explicit --new-install option changes preparation guidance only; it never
certifies legacy-key retirement. Detected legacy copies retain the migration
path. Pending preparation always prints each outstanding cleanup instruction.
