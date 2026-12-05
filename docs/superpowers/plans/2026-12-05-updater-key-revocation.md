# Updater Key Revocation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this approved
> single story and obtain one fresh whole-branch review before publication.

**Goal:** Require old-key revocation and fresh verification before declaring
an updater migration complete.

**Architecture:** Keep preparation separate from a read-only completion
verifier using a private owner receipt and GitHub run evidence.

**Tech Stack:** Bash 3.2, Node built-ins, GitHub CLI; no new dependencies.

**Spec:** ../specs/2026-12-05-updater-key-revocation-design.md

## Global Constraints

- Preserve the wizard library above STAGES.
- Distinguish owner-attested revocation/inventory from machine-checked runs.
- Keep real fingerprints, receipts, and security evidence private.
- No live key changes, workflow dispatches, permission changes, or merge.
- Sign locally, push through Git, and open a draft PR only.

## Review Focus

- A green run may skip authentication; require successful token/update steps.
- Same-name PR evidence or stale main cannot establish completion.
- Partial jobs pages and API errors are unknown.
- Reruns and base updates during verification invalidate evidence.
- Consumer inventory completeness is an owner claim.

**Status:** Implemented; independent review findings fixed; 440 local tests and lint/syntax checks passed; draft publication in progress.

## Story 1: Require a migration completion receipt

**Files:** Create scripts/complete-pr-updater-migration.js and its .test.js;
modify scripts/rollout-update-stale-prs.sh and README.md; add a preparation
regression in scripts/rollout-update-stale-prs.test.js.

**Interfaces:** CLI node scripts/complete-pr-updater-migration.js RECEIPT;
export verifyReceipt(receipt, api, now) for deterministic tests. The API
adapter performs GET reads only and slurps every jobs page.

- [x] Write refusal/success fixtures and a preparation-wizard regression.
- [x] Observe the existing premature-completion regression fail.
- [x] Implement strict receipt/run checks and pending preparation output.
- [x] Document inventory, distribution, revocation, fresh runs, and receipts.
- [x] Pass focused tests, shell lint/syntax, and all Node test tiers.
- [x] Obtain independent review and fix material findings with tests.
- [ ] Sign, push one batch, open/attach a draft PR, verify its GitHub signature,
      and report actual remote check state.

Expected: completion succeeds only with all evidence; wider checks stay green.
CI can take up to two hours after the push.
