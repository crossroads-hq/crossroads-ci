# AGENTS.md

Guidance for coding agents working in crossroads-ci, the control plane for the
Crossroads fleet: shared workflows, composite actions, and repository
governance. Both AI reviewers apply the review rules below: Codex reads them
from this file directly, and the Claude fallback receives this file as its
review contract (`guidelines-file: AGENTS.md` in `.github/workflows/ci.yml`),
read from the base branch so a pull request cannot change the rules it is
reviewed under.

## Standing approval for assigned stories

crossroads-os ADR-0017 reads accepted on crossroads-os `main` since 2026-12-14. This
section, merged by the owner, is the adoption that record requires, and it covers work in
this public repository. A story the owner assigns as that record defines is the owner's
approval, in this repository, for the actions and limits the record lists, and nothing
more.

- This repository is public, so the record's rules for public repositories apply. The
  story ID, its issue link and the owner's quoted assignment go only in the story's
  tracking issue in a private Crossroads repository. Nothing private appears here: not in
  a branch name, commit message, pull request title or body, label, comment, code or file
  name. The pull request body names that tracking record only by the date of the owner's
  assignment message, and the specialist review checks that the record exists, quotes the
  assignment and links the pull request.
- Almost every file here defines a check, its inputs or the review rules: `.github/`,
  `actions/`, `templates/`, `governance/`, `runner-host/`, `scripts/`, `docs/` and this
  file. Under `docs/`, the trusted-workflow tests check the hashes of files, and the
  `.sha256` files bind the admission sources; only `docs/superpowers/` and `README.md`
  hold none. The record covers changing such a file only when the owner's assignment
  message names it, and some changes never: see "What the approval does not cover" in the
  record. A pin change also needs the owner's assignment message to name it, and follows
  the "Pins" rules below.
- An agent never merges by any means other than the auto-merge that "Auto-merge" below
  allows, and never adds a pull request to a merge queue.
- Reviewers: flag private data in any change here, as the first bullet above describes.
  The rest of this section and the sections after it govern how agents work here; they
  add no review rule.

## Auto-merge

Once crossroads-os ADR-0018 reads accepted on crossroads-os `main`, an agent may turn on
auto-merge for a pull request made under ADR-0017 as that record allows. A change to any
file the section above lists is a major change under ADR-0018 point 4, so almost every
pull request here is marked "Big one, review" and waits for the owner. A merge here
reaches other repositories in two ways: a fleet repository runs it once that repository
bumps its pinned commit, and the scheduled jobs that run from `main`
(`branch-cleanup.yml`, `runner-cleanup.yml`, `fleet-drift-audit.yml`) act on the
repositories in `governance/repositories.txt` at their next run.

## Stacked and single pull requests

This is the owner's rule of 2026-12-14. Use a stack where the work allows, so that an
update of `main` does not restart the checks of every open pull request. Each pull
request in a stack carries its own assigned story, as ADR-0017 allows one branch and one
pull request per story; its branch is built on the branch of the one below and takes
updates by merge, never by rebase. The pull requests in a stack stay draft and are marked
ready from the bottom up, two at a time, or three when no other Crossroads repository has
CI running. A full run takes over two hours, and the count is across all Crossroads
repositories, not per repository, so that a failure does not hold every runner. A stacked
pull request gets auto-merge, where ADR-0018 allows it, only once its base is `main`.
`node scripts/merge-ready.js` reports where each pull request in a stack stands.

A single pull request is marked ready once every review finding on its draft is fixed,
every review comment is answered and the checks that run on drafts pass. Marking it ready
starts the Codex review. Once CI is green and that review reports no open blocking
finding on its head commit, the agent turns on auto-merge where ADR-0018 allows it, and
otherwise hands the pull request to the owner. After each merge, `update-stale-prs.yml`
brings the other ready pull requests based on `main` that have auto-merge on up to date
with `main`. It never updates a draft, a pull request based on another branch, or one
without auto-merge, which here is almost every pull request.

## Code Review Rules

### Review contract
- Read the review contract from the trusted base ref, never from the PR checkout. Validate
  caller-controlled paths so they cannot redirect the read to PR-controlled content.
  Otherwise a PR can change the rules used to review itself.

### Shared fleet surfaces
- `_ai-review.yml`, `_supply-chain.yml`, `_secret-sweep.yml` and `actions/*` are consumed by fleet repositories.
  Flag changes that break an existing caller: inputs, outputs, secrets, defaults, required
  `permissions`, event assumptions, runner requirements, or nested action pins.
  New configurable behaviour defaults to existing behaviour, unless it corrects a
  documented defect or security issue. Incompatible changes need an explicit migration
  plan naming the affected consumers and the rollout order.

### Merge gate
- On profiles `full` and `full+tags` (`governance/repositories.txt`), `PR Validation` is the
  required check. Flag any rename of it.
- Every mandatory job, and the change-filter job that justifies skips, must be in the
  gate's `needs` and in the results it evaluates. A skip is legitimate only when listed in
  `allow-skipped` and when the filter job's output actually authorizes it; a successful
  filter job alone is not enough.
- Flag `continue-on-error` on required work, and any condition other than intentional
  cancellation handling (the gate's `!cancelled()`) that can skip the gate job. GitHub
  treats a skipped required job as passing.

### Unknown state is not absence
- A malformed or missing response, or one fetched incompletely where pagination is
  required, means state is unknown: fail, or take the safer path (run the Claude fallback).
  Single-page and non-list responses are fine.
- For review evidence, a validated empty result means no review was found and must
  trigger review. Evidence counts only when its provenance matches: expected author
  (id, login and type), repository, workflow, and the current head SHA.

### Running after failure
- A step or dependent job meant to run after a failure needs a condition that actually
  allows it: `failure()`, `!cancelled()`, or `always()` when also running after
  cancellation is intended. `success()`, or no status function (implicitly `success() &&`),
  blocks it. Check the rest of the expression for terms that defeat the purpose.

### Trust boundary
- Keep the `head.repo.full_name == github.repository` fork guard, but do not treat it as
  full trust: same-repository PRs can edit workflows. Flag steps that run PR-controlled
  scripts, local actions, or install hooks while credentials are available.
- Pass untrusted text (PR title, body, branch name, comment) through an intermediate
  `env:` variable, never `${{ }}`-interpolated into `run:` script text.
- Credentials may reach trusted commands through scoped `env:`. Flag logging them,
  interpolating them into script text, or exposing more than a boolean in presence checks.

### Pins
- Third-party actions and cross-repository `uses:` pin a full commit SHA. Keep a comment
  naming the release, or the commit's provenance where no release exists. Flag tags,
  branches and `@main`. A version comment alone does not prove the SHA belongs to the
  intended upstream, so check the source when a pin changes.
