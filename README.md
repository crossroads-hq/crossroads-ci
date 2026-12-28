# crossroads-ci

The [HQ-085 disabled permit/recovery writer](docs/ci-admission-writer.md) adds
transactional write intents and reconciliation fixtures without an executor.

The disabled [HQ-085 durable shadow controller](docs/ci-admission-shadow.md) adds
local SQLite decisions/replay with no production effects.

The inactive [HQ-085 admission contracts](docs/ci-admission-contracts.md) contain
pure model primitives and deterministic fixtures. They introduce no controller,
workflow integration or pilot activation.

The Crossroads fleet's CI control plane. Everything that defines what a
Crossroads repository *is* — its branch protection, its shared workflow
logic, its supply-chain checks — lives here, once, instead of copy-pasted
across the fleet where it drifts.

The prior generation of this tooling lived in `crossroads-agent-system/
governance/` and proved the point: the apply script inlined its payload
instead of reading the checked-in JSON, the live rulesets gained
`require_extra_approval_for_unattributed_changes` while the file did not,
and re-running the script would have silently downgraded the fleet.
Here, the JSON profiles are the only copy.

## Layout

| Path | What it is |
|---|---|
| `governance/repositories.txt` | The reviewed fleet list: repository → profile → branch. |
| `governance/ruleset-full.json` | Protection for repositories with a `PR Validation` gate. |
| `governance/ruleset-minimal.json` | Protection for repositories with no CI — everything except the status check. Exists so "no CI yet" stops meaning "no protection at all". |
| `governance/tag-ruleset.json` | `v*` release tags immutable, for repositories that publish from a tag push. |
| `governance/ruleset-merge-queue.json` | A merge queue on the default branch: the one **repo-level** ruleset the fleet allows, on the repositories in `governance/merge-queue-repositories.txt` — see [Merge queue](#merge-queue). Added on top of the tier ruleset, not instead of it. |
| `scripts/apply-fleet.sh` | Apply every profile. **Dry-run by default**; `APPLY=1` mutates. |
| `scripts/check-gitleaks-pins.sh` | Fail when `_supply-chain.yml` and `_secret-sweep.yml` disagree on the gitleaks version or checksum. Run by CI's "Scripts and profiles" job and by `scripts/validate-local.sh`. |
| `scripts/verify-pins.sh` | Report which control-plane version each fleet repository pins, and what bumping would bring. Exit 1 on anything **uncheckable** — a pin naming a commit this repo lacks, a repository whose workflows could not be read, or a gate-requiring profile with no workflows. `STRICT=1` also fails on anything **not current** — behind, unpinned, or diverged from the base — or still addressing the pre-migration owner, which is counted separately so one pin cannot land in both totals. |
| `scripts/verify-org-rulesets.sh` | Prove the **org** rulesets still match the checked-in profiles: rules, parameters, enforcement, bypass, and what each targets. Exit 1 on drift or on anything uncheckable. Compares substance, not `name`/`conditions` — those differ from the profiles by migration, not drift. |
| `scripts/audit-fleet-drift.sh` | Report what escapes org governance: unclassified or unlisted repositories, repo-level rulesets, merge settings, shadowed secrets, identity runner selectors, abandoned control-plane pins. Exit 1 on any MUST FIX. Runs weekly as `.github/workflows/fleet-drift-audit.yml`; see [Fleet drift audit](#fleet-drift-audit). |
| `scripts/clean-branches.sh` | Delete finished remote branches across the roster: closed pull request with an unchanged head, never the default or an open-PR branch. **Dry-run by default**; `APPLY=1` mutates. Runs weekly as `.github/workflows/branch-cleanup.yml`; see [Weekly cleanup](#weekly-cleanup). |
| `scripts/clean-runners.sh` | List, and with `APPLY=1` remove, offline self-hosted runner registrations. Runs weekly as `.github/workflows/runner-cleanup.yml`; see [Weekly cleanup](#weekly-cleanup). |
| `scripts/clean-worktrees.sh` | For a developer machine, not scheduled: find git worktrees whose remote branch is gone or whose branch is merged, and with `APPLY=1` remove them and their branches. Never touches a dirty, locked, detached, current or main worktree. **Dry-run by default**; see [Weekly cleanup](#weekly-cleanup). |
| `scripts/update-stale-prs.sh` | Update open, non-draft, same-repository PRs that have auto-merge enabled and are behind their base, optionally only the oldest `MAX_UPDATES` of them. Exit 1 if the PR list may be truncated, a PR's state is unreadable, or an update fails for a reason other than a conflict or race. Runs on every push to main as `.github/workflows/update-stale-prs.yml`; see [Stale PR updates](#stale-pr-updates). |
| `scripts/rollout-app-key-environments.sh` | Owner migration wizard for `fleet-audit` only. Refuses `branch-cleaner` and `runner-cleaner` before GitHub access or credential changes: manual reports no longer verify scheduled cleaner keys. Cleaner migrations need a separate acceptance plan; see "Keys of the other three Apps". |
| `scripts/resolve-conflicts.sh` | Resolve the conflicts on a `needs-rebase` PR with Claude, on demand and locally: merge the base into the head in a scratch worktree, validate, push a signed merge commit. Never force-pushes; never touches forks. See [Resolving conflicts](#resolving-conflicts). |
| `scripts/merge-ready.js` | Read-only: is a pull request, or the whole stack it belongs to, ready? `node scripts/merge-ready.js --repo OWNER/NAME --pr N`. For each pull request, on the commit at the top of its branch: it contains the tip of its base (`main` or the pull request below), that exact commit was reviewed (Codex, the Claude fallback, or a person's approval; a usage-limit notice is not a review), every review thread is resolved, and the required check passed. A draft with the first three is `READY TO MARK READY`, so the long build runs once on a reviewed commit; with all four and not a draft it is `MERGEABLE`. A fix pushed after a review is a new commit and needs its own review. Anything GitHub did not answer counts as not ready. Exit 0 only when every pull request in the stack is one of those two. |
| `scripts/validate-local.sh` | Preflight CI checks locally before push (~30s; optional actionlint/zizmor). |
| `actions/gate` | The aggregate-gate logic, with `check.test.js` covering it. Composite, not reusable-workflow, so the caller's `PR Validation` check name survives. |
| `actions/detect-reviewable` | The docs-only filter for AI review, with `.github/` and `.claude/` always reviewable. |
| `actions/await-codex-review` | Verifies that the exact official Codex account produced a formal review or structured clean-review comment for the pull request's current head. Abbreviated reviewed-commit markers are resolved to a unique full Git object ID before comparison; stale, ambiguous, pending, dismissed, or spoofed evidence does not suppress the fallback. |
| `actions/update-stale-prs` | Runs `scripts/update-stale-prs.sh` from the pinned commit of this repository. The vehicle for the reusable updater: the script travels inside an action that callers pin by SHA, so they run exactly the reviewed commit. |
| `actions/setup-node-fleet` | Pinned setup-node + npm cache + `npm ci`. |
| `.github/workflows/_supply-chain.yml` | Reusable: dependency review, OSV scan, gitleaks, optional npm audit. |
| `.github/workflows/_secret-sweep.yml` | Reusable, scheduled: gitleaks over every branch on origin. Reports by a red run and a step summary; never a required check. Called daily here by `.github/workflows/secret-sweep.yml`; see [Secret sweep](#secret-sweep). |
| `.github/workflows/_ai-review.yml` | Reusable: waits for a current-head Codex automatic review, then runs Claude Sonnet only after the bounded wait or when Codex status cannot be verified. Reads the Claude fallback contract from the **base** ref, so a PR cannot rewrite the rules it is judged by. Keeps the model transcript redacted while surfacing a capped, credential-redacted terminal message for pre-inference API failures. This repository does not call it: it is public, and the fleet's `ANTHROPIC_API_KEY` is not shared with it (2026-10-16), so Codex's automatic review is the only reviewer here. |
| `.github/workflows/_ai-review-admission.yml` | Dormant opt-in AI admission entry generated from the unchanged reviewer. Defaults OFF, fixed self-hosted root/heavy selectors, exact Story 6 preflights, no enrolled callers. [Contract and enrollment blocker](docs/ci-admission-ai.md). |
| `.github/workflows/_update-stale-prs.yml` | Reusable: mint the PR-updater App token for the calling repository and run `actions/update-stale-prs`, keeping its auto-merge PRs current. See [Stale PR updates](#stale-pr-updates). |
| `.github/workflows/_workflow-lint.yml` | Reusable: actionlint + zizmor over the caller's workflows. |
| `.github/workflows/_screen-reader.yml` | Reusable: a caller's Playwright tests with the real NVDA screen reader in Chrome, Edge and Firefox, on hosted Windows by default. `screen-reader-smoke.yml` proves it against `fixtures/screen-reader`. [Use, limits and optional self-hosted PC](docs/screen-reader-tests.md). |

A Codex thumbs-up reaction never suppresses Claude: reactions carry no head SHA,
and an older review can finish after a newer push and leave its reaction late.
Verified evidence is either a submitted, non-dismissed formal review for the
current head or the exact official Codex bot's structured clean-review comment
whose reviewed-commit marker resolves uniquely to the current head. Other comments and
reaction-only results take the lower-cost Claude Sonnet fallback path.

## Retired: `verify-fleet.sh`

Removed 2026-09-03. It asked "does every repository carry the repo-level
ruleset its profile prescribes?" Under org rulesets targeting the
`fleet-profile` custom property there is no repo-level ruleset to find, so it
answered `DIVERGED` for every repository in the fleet and exited 1 on a
correctly-configured fleet. `scripts/audit-fleet-drift.sh` asks the question
that replaced it: what is ESCAPING inheritance.

Two things this leaves standing, both of which matter more than the script did:

**`scripts/verify-org-rulesets.sh` asks that question at the level it moved
to.** `verify-fleet.sh` compared each repository against a profile; that became
unanswerable under org rulesets, and for a while nobody asked whether the three
org rulesets THEMSELVES still matched `governance/`. Long enough for
`Fleet — minimal protection` to sit at `enforcement: evaluate` while
`governance/ruleset-minimal.json` said `active` — every `minimal` repository
unprotected, every script reporting clean. Found by hand on 2026-09-03; the new
check is what finds it next time, and it found a second drift on its first run.

**`apply-fleet.sh` is the other half of the same retired generation.** It
writes REPO-LEVEL rulesets to every entry in `governance/repositories.txt`.
Running it against the current fleet would recreate, fleet-wide, exactly the
repo-ruleset-shadows-org condition `audit-fleet-drift.sh` reports as MUST FIX.
It is still here because bootstrapping a repository before the org property is
set is a real case, but it is no longer the way the fleet is governed — read
its output before letting `APPLY=1` near it.

## Usage

```sh
scripts/validate-local.sh           # preflight before push
scripts/apply-fleet.sh              # plan (default; mutates nothing)
APPLY=1 scripts/apply-fleet.sh      # apply
scripts/verify-org-rulesets.sh      # org rulesets vs governance/; nonzero on drift
scripts/verify-pins.sh              # which control-plane version each repo runs
scripts/audit-fleet-drift.sh        # what escapes org governance; nonzero on MUST FIX
```

Caller-side, in any fleet repository:

```yaml
jobs:
  supply-chain:
    uses: crossroads-hq/crossroads-ci/.github/workflows/_supply-chain.yml@main
    with: { npm-audit: true }

  # Enable Codex automatic reviews for the repository in ChatGPT first. This
  # workflow observes the resulting GitHub review; it does not trigger Codex.
  # Requires the caller workflow to fire on `synchronize`, or the reviewers
  # only ever sees a pull request's opening state. GitHub's DEFAULT types are
  # [opened, synchronize, reopened] — synchronize is already there, so a caller
  # with no `types:` needs no change. `ready_for_review` is NOT a default: add
  # the explicit list if a draft being marked ready should trigger a review.
  #   on:
  #     pull_request:
  #       types: [opened, synchronize, reopened, ready_for_review]
  ai-review:
    # Pin a SHA, not @main. The tamper-resistance argument for this workflow
    # rests on a consumer's pull request being unable to move the ref it
    # runs; @main is a ref this repository can move under every consumer.
    uses: crossroads-hq/crossroads-ci/.github/workflows/_ai-review.yml@<commit-sha>
    # A called workflow's jobs may not exceed the CALLER's grant. The review
    # job needs `pull-requests: write` to comment and `id-token: write` for
    # the Claude App token; `id-token` defaults to none and is never
    # inherited, so omitting this block fails the run at startup.
    permissions:
      contents: read
      pull-requests: write
      actions: read         # head-SHA dedup reads /actions/runs and its jobs
      id-token: write
    # Optional: defaults to 300. This is a delivery wait, not a token-exhaustion
    # detector; GitHub does not expose Codex quota state to this workflow.
    with:
      codex-wait-seconds: 300
    # The company Console key (CI workspace), a crossroads-hq org secret
    # delivered by Infisical (crossroads-fleet / prod / ci). The callee no
    # longer accepts `claude-code-oauth-token`: no fleet caller passed it.
    secrets:
      anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}

  gate:
    name: PR Validation            # the name IS the contract — never rename
    if: ${{ !cancelled() }}
    needs: [verify, supply-chain]
    runs-on: ubuntu-latest
    # No checkout when pinning the remote action (crossroads-ui pattern).
    # This repo's ci.yml checks out because it calls ./actions/gate locally.
    steps:
      - uses: crossroads-hq/crossroads-ci/actions/gate@main
        with:
          results: |
            { "Verify": "${{ needs.verify.result }}",
              "Supply chain": "${{ needs.supply-chain.result }}" }
```

### On-demand Claude review (`claude-review` label)

A person can ask for a Claude review at any time by adding the
`claude-review` label to a pull request, from GitHub's Labels menu or from
Linear (••• → Labels). GitHub cannot request a bot as a reviewer, so the label
is the request. A separate caller workflow, in the consumer repository, runs
the same reusable workflow with `codex-first: false`. That run does not wait
for Codex and does not skip a head SHA already reviewed. It reviews drafts as
well. It uses a concurrency group of its own, so it never cancels the
automatic review on the same PR or gets cancelled by it.

Both the automatic and the on-demand review end with the verdict submitted as
a comment-only PR review (`gh pr review --comment`), never an approval, so
Claude appears in GitHub's and Linear's reviewer lists even on a clean diff.
Linear mirrors PR reviews only, not issue comments. A verdict that arrives as
an issue comment, the permitted fallback, is still accepted; the run's
summary notes it.

```yaml
# .github/workflows/claude-review.yml
name: Claude review
on:
  pull_request:
    types: [labeled]
permissions:
  contents: read
jobs:
  review:
    if: github.event.label.name == 'claude-review'
    uses: crossroads-hq/crossroads-ci/.github/workflows/_ai-review.yml@<commit-sha>
    permissions:
      contents: read
      pull-requests: write
      actions: read
      id-token: write
    with:
      codex-first: false
    secrets:
      anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}

  # Removing the label means adding it again requests a fresh review.
  unlabel:
    needs: review
    if: always() && github.event.label.name == 'claude-review'
    runs-on: ubuntu-latest
    permissions:
      pull-requests: write
    steps:
      - env:
          GH_TOKEN: ${{ github.token }}
          REPO: ${{ github.repository }}
          PR: ${{ github.event.pull_request.number }}
        run: gh pr edit "$PR" --repo "$REPO" --remove-label claude-review
```

Never add `labeled` to the workflow that reports `PR Validation`. Its
PR-keyed concurrency would cancel and restart the whole CI run for every
label change. The label is not a required check.

Two limits:

- **The key must be shared with the consumer.** The fleet `ANTHROPIC_API_KEY`
  is shared only with the private repositories, so this repository (public)
  has no on-demand caller.
- **It cannot review its own introduction.** The reviewer action refuses to
  run when the calling workflow differs from the default-branch copy. So the
  label works on pull requests opened after `claude-review.yml` merges, not on
  the pull request that adds it.

### Fleet drift audit

`.github/workflows/fleet-drift-audit.yml` runs `scripts/audit-fleet-drift.sh`
every Monday. It reads the fleet as the **crossroads-ci-fleet-audit** GitHub
App, never a personal token (crossroads-os ADR-0005 rule 4). Each run mints a
read-only installation token from two repository secrets:

| Secret | Kind | Source |
| --- | --- | --- |
| `FLEET_AUDIT_APP_CLIENT_ID` | config | The App's Client ID |
| `FLEET_AUDIT_APP_PRIVATE_KEY` | credential | A private key generated on the App, the whole `.pem` |

Both live in Infisical, project `crossroads-ci`, Production, `/ci`, and reach
this repository only through the sync `ci-ci-prod`. Never set them here by
hand. Without them the run stops at its first step and says so. There is
deliberately no `GITHUB_TOKEN` fallback. That token is scoped to this
repository, so it sees only the fleet's public repositories, and the fallback
reported every private one as missing. Every scheduled run from 2026-09-07 to
2026-10-05 failed on those false findings.

The App is owned by `crossroads-hq`, installed on **all repositories** (the
classification check must see a repository nobody listed), with no webhook
and nothing but read access. It holds no Administration permission: REST
returns the merge settings only to a token with Contents write, so the
audit reads them over GraphQL, which returns them to any reader.

| Scope | Permission | For |
|---|---|---|
| Repository | Metadata | listing the org's repositories, private ones included; repository rulesets; merge settings, read over GraphQL |
| Repository | Contents | workflow files and pin comparisons |
| Repository | Secrets | repository secret names, for the shadowing check |
| Organization | Custom properties | reading `fleet-profile` |
| Organization | Secrets | org secret names, for the shadowing check |

To rotate the key: generate a new one on the App and keep the old one active,
replace the value in Infisical, let `ci-ci-prod` sync, run the audit by hand
(Actions, Fleet drift audit, Run workflow) and check it audits every
repository, then delete the old key on GitHub and the downloaded file.

**What fails the run.** Every finding marked MUST FIX, each a gap someone has to
close: a repository with no protection profile, one whose profile or entry
disagrees with the reviewed list, a repo-level ruleset, a missing or changed
merge queue, a wrong merge setting, a shadowed secret, an abandoned pin, or a
self-hosted runner selector that names a repository, names no capability, or
uses a label missing from the script's `capabilities` list. If the
`fleet-profile` values cannot be read the run fails too, because it could not
have found an unprotected repository. An OS or architecture label beside a
capability label (`[self-hosted, Linux, X64, light]`) is listed as info and does
not fail.

Run by hand with an owner token, the script needs no secret:
`scripts/audit-fleet-drift.sh`. A classic `gh` login without `admin:org`
cannot read org secrets, so that one check reports as skipped.

This repository is public, so fleet repositories can use its actions and
workflows. (It was private when this was written; the check for a private
repository was `gh api repos/crossroads-hq/crossroads-ci/actions/permissions/access`.)

### Secret sweep

Two gitleaks scans, split by what each can afford to cover:

| Scan | When | Scope | Blocks |
|---|---|---|---|
| Secret scan, `_supply-chain.yml` | Every pull request, push and merge-queue run | Full history of `HEAD`: the PR's merge commit, the pushed commit, the queue commit | Yes, through `PR Validation` |
| Secret sweep, `_secret-sweep.yml` | Daily, and on demand | Full history of every branch and tag on origin | No. A red scheduled run and a step summary |

Since crossroads-ci#143 (merge commit `fed441b`, 2026-12-05) the PR-time scan
reads `HEAD` only, for any caller whose pin includes that commit. Before it,
the scan read every branch, which let one branch's false positive fail Secret
scan on every open pull request. Narrowing it means a branch with no open pull
request is never scanned by CI. The sweep
scans those branches again, daily, without gating anyone's pull request.

The step summary lists each finding's rule, file and line, commit and
fingerprint, and **the branches that contain the commit**. A real credential is
revoked and rotated first: deleting the branch does not unleak it. A false
positive goes in `.gitleaksignore` on the default branch, which is the config
the sweep reads. A finished branch can also just be deleted.

A run fails as "scan did not complete" when gitleaks errors, scans only part
of the history, or logs an error: gitleaks 8.30.1 can log a git error (a
malformed `.gitattributes`, for one) and still exit 0 with an empty report.
Exit status alone cannot tell those cases apart from a leak or from a clean
scan, so the workflow also reads gitleaks' report and log.

Both the sweep and the PR-time Secret scan write `* !diff` to
`.git/info/attributes` before gitleaks runs. A valid `.gitattributes` line such
as `*.txt -diff` or `*.txt binary` otherwise makes `git log -p` print "Binary
files differ" in place of the text, so gitleaks would scan nothing, log nothing
and pass. `info/attributes` outranks every `.gitattributes`, and `!diff` leaves
git to decide from the content whether a file is binary.

The sweep always checks out the default branch, even when dispatched from
another ref, so `.gitleaks.toml`, `.gitleaksignore` and `.gitattributes` come
from the default branch and a branch cannot exempt itself.

Caller, in each fleet repository, as its own workflow file. Never add it as a
job of the `PR Validation` workflow, and never make it a required check:

```yaml
# .github/workflows/secret-sweep.yml
name: Secret sweep
on:
  schedule:
    - cron: '17 5 * * *'
  workflow_dispatch:
concurrency:
  group: secret-sweep
  cancel-in-progress: false
permissions:
  contents: read
jobs:
  sweep:
    uses: crossroads-hq/crossroads-ci/.github/workflows/_secret-sweep.yml@<commit-sha> # <release or provenance>
    permissions:
      contents: read
    # Optional. Private repositories may use the self-hosted fleet to save paid
    # minutes; the target must be Linux X64.
    # with:
    #   runner-labels: '["self-hosted","Linux","X64","light"]'
```

GitHub notifies the user who last changed a workflow's `cron` line when a
scheduled run fails. The red run itself is the record. There is no issue
filing, so the workflow needs nothing beyond `contents: read`.

**Rollout.** No consumer may be left with neither scan covering its non-PR
branches:

1. crossroads-ci#143 merged first, as `fed441b`. This repository's own
   PR-time scan has read `HEAD` only since then, and its own sweep starts when
   this workflow merges. It is public with GitHub secret scanning on, so the
   gap here is small. On 2026-12-05 every consumer still pinned
   `_supply-chain.yml` before `fed441b` (crossroads-ui, hq and
   crossroads-evolution at `7fbfa98`), so no consumer had the gap.
2. This workflow merged as crossroads-ci#147 (`9373c1e`). It changed nothing
   for any caller.
3. In each consumer, **one** pull request bumps the `_supply-chain.yml` pin
   **and** adds the sweep caller above, both pinned to a commit that includes
   `041c913` (crossroads-ci#150). That commit already includes #143
   (`fed441b`) and this workflow. #150 makes both scans fail when gitleaks logs
   an error, and stops a `.gitattributes` `-diff` or `binary` line from hiding
   a file from them. A pin without #150 would need a second bump later, which
   costs another full CI run in that consumer. Never bump the
   `_supply-chain.yml` pin past `fed441b` without adding the caller in the
   same pull request. To check a pin:
   `git merge-base --is-ancestor 041c913 <pin>` succeeds once the pin includes
   #150.

Consumer order, decided 2026-12-06. Private repositories come first, the most
branches without an open pull request first. The public ones follow, because
GitHub secret scanning already reads all their branches. crossroads-evolution
goes last because its CI is saturated, and each pin bump costs a full run
there:

1. evolution-icons
2. hq
3. crossroads-ui
4. crossroads-agent-system
5. crossroads-os
6. storybook-live-code-addon
7. storybook-live-code-sandbox
8. crossroads-evolution

Going later loses no coverage. Until a consumer's pin bump lands, its PR-time
scan still reads every branch. What it keeps for longer is the cross-branch
false positive that #143 removes.

### Weekly cleanup

Three jobs keep the fleet tidy. All are dry-run until switched on, and none of
them depends on the self-hosted fleet being up, except the host timer, which
runs on the hosts themselves.

| Job | Where | When | What |
|---|---|---|---|
| Branch cleanup | `.github/workflows/branch-cleanup.yml`, `scripts/clean-branches.sh` | Sundays 06:00 UTC | Deletes finished remote branches on every repository in `governance/repositories.txt`. |
| Runner registration cleanup | `.github/workflows/runner-cleanup.yml`, `scripts/clean-runners.sh` | Sundays 06:30 UTC | Lists, and when enabled removes, offline self-hosted runner registrations. |
| Runner host cleanup | `runner-host/fleet-runner-clean.sh` and its systemd timer | Sundays 04:00 local, idle only | Old `_work` checkouts and `_temp`, merged local branches in the checkouts, an oversized npm cache, Docker leftovers. See [runner-host/README.md](runner-host/README.md). |

**What counts as a deletable branch.** Not the default branch, the roster's
branch, a protected branch or a `gh-readonly-queue/*` branch; no open pull
request has it as its head; and a closed pull request from the same repository
has the branch's current tip as its head commit. A branch with no pull request
is never deleted, however old, and neither is one with commits pushed after its
pull request closed. A merged-into-default test was left out on purpose: a
branch created today from the tip of `main` is "merged" too. Every deletion
prints the branch's tip, so it can be restored with
`git push origin <sha>:refs/heads/<name>`. An unreadable list is an error, and
more than 50 deletable branches in one repository (`MAX_DELETE`) deletes none
there.

**Switching it on.** A scheduled run only deletes when the repository variable
`BRANCH_CLEANUP_APPLY` is `true`, and only removes runner registrations when
`RUNNER_CLEANUP_APPLY` is `true`. Until then each run lists what it would do in
the job summary. Read one summary before the owner enables a scheduled
cleanup. These variables remain the existing scheduled opt-in; this change
does not enable either one.

**Manual runs are report-only.** Run from `main` with `apply=false` (the default).
`apply=true` is rejected in a separate job before the job with maintenance
credentials can start. Missing or malformed manual mode is rejected too. For
example:

```sh
gh workflow run branch-cleanup.yml --ref main -f apply=false
gh workflow run runner-cleanup.yml --ref main -f apply=false
```

Reports use separate read-only GitHub Apps and literal environments:
`maintenance-branch-report` and `maintenance-runner-report`. Both manual reports
and schedules without an apply opt-in enter only the report job, with `APPLY=0`.
Only exact authorized mode `1` on a schedule enters `maintenance-apps`, using the
existing scheduled Apps with write permissions and `APPLY=1`. Unknown mode
starts neither credential path; failed authorization prevents both. The `main`
job condition and the environment's branch restriction protect the ref; they do
not authorize an operator. No operator or team allowlist is defined here.

**Provision before merging this delivery change.** Verify both report
environments use exactly the branch policy `main` (type `branch`, no tags or
wildcards), no reviewers or wait timer, and admin bypass disabled. No reviewers
preserves unattended scheduled reports. Protect the environments before any
run: a workflow reference can otherwise create an empty unprotected environment.
Install two independent read-only Apps over the complete approved roster.

Each report retrieves only its own App pair from a dedicated Infisical project:
`crossroads-ci-branch-report` or `crossroads-ci-runner-report`, environment `prod`,
path `/`. Configure only the corresponding two secret names there; keep the
other default environments empty, with no references or imports. These are
storage and workflow contracts, not evidence that provisioning is complete.
No managed Secret Sync or static Infisical bootstrap secret is used for reports;
existing scheduled delivery stays unchanged.

Create one OIDC-only machine identity per report project, with organization
**No Access** and **Viewer** in that project alone. Built-in Viewer is available
on Free; separate projects avoid depending on paid folder ACLs. Never add a
report identity to the existing scheduled-credential project. In each matching
GitHub report environment, set the nonsecret `INFISICAL_IDENTITY_ID` variable to
that identity's ID. Do not configure the report pair as GitHub secrets.

Bind OIDC discovery/issuer to `https://token.actions.githubusercontent.com`,
audience to `https://app.infisical.com`, and the subject to the repository's
**effective immutable prefix plus its exact report environment**. Read the
prefix from `gh api repos/<owner>/<repo>/actions/oidc/customization/sub` rather
than guessing the legacy name-only format. Require exact `repository_id`,
`repository_owner_id`, `ref: refs/heads/main`, `ref_type: branch`, and the matching
`workflow_ref: <owner>/<repo>/.github/workflows/<kind>-cleanup.yml@refs/heads/main`.
Use no globs or auth template. Set access-token TTL and maximum TTL to 300
seconds, maximum uses to one, and retain the default trusted IP ranges. Each
named-secret action invocation logs in separately and performs one authenticated
secret GET. Remove default Universal Auth without creating a client secret.
See [Infisical's GitHub OIDC guide](https://infisical.com/docs/documentation/platform/identities/oidc-auth/github).

Do not reuse a scheduled App's private key or generate another key on that App:
token downscoping does not reduce the private key's App capabilities. Inventory
repository/organization fallback secrets and all secret-manager consumers before
rollout. Report secret names must have no repository, organization or GitHub
environment copies; write-capable keys must not reach report jobs. Keep the
source draft unmerged until storage/identity capacity and installation coverage
are verified. Do not broaden auth scopes or fall back to scheduled credentials
or `GITHUB_TOKEN`. Preserve `maintenance-apps`, its keys, sync and opt-ins.

Credential jobs receive `id-token: write`; initial authorization does not.
Report retrieval uses the pinned official
Infisical action, exact secret names, no imports and no recursion. Missing or
partial retrieval fails before App token creation. An Infisical outage therefore
fails a new report closed; it does not switch credentials. The action masks and
exports values via `GITHUB_ENV`; an always-run step clears inherited App variables
before the repository reporting script. Runner command files can retain earlier
values until job cleanup, and OIDC permission is job-wide: the entire report job
must remain trusted main code, with no PR checkout, install hooks or untrusted
steps. Do not log or export credentials. App-token post steps attempt
revocation; a failed post hook can leave a token valid until its one-hour expiry.

Scheduled jobs re-read the current organization/repository opt-in inside every
credential-job attempt, including partial retries. The original selected mode is
a ceiling: REPORT cannot upgrade to APPLY. Repository values override visible
organization values, including an explicit empty repository string. Exact `true`
authorizes originally selected APPLY; `false`, empty or validated absence denies
that path. Valid configuration preserves a selected REPORT. Malformed, denied or
incomplete reads fail before role-key use/token mint, with no cached-value or
credential fallback. Environment opt-in overrides are excluded, matching the
initial environment-free selector. Manual false reports skip the policy reader;
manual apply remains denied by initial secret-free authorization.

The dedicated `crossroads-ci-maintenance-policy-reader` App must have only
Variables read and inherent Metadata read, installed only on `crossroads-ci`.
Its pair, `MAINTENANCE_POLICY_APP_CLIENT_ID` / `MAINTENANCE_POLICY_APP_PRIVATE_KEY`,
lives only in the same-named isolated Infisical project, `prod:/`, with no
references/imports or other entries; keep dev/staging empty. It never enters a
report project or GitHub secret scope. Two OIDC-only identities,
`crossroads-ci-branch-policy-oidc` and `crossroads-ci-runner-policy-oidc`, have
organization No Access and Viewer only in this policy project. Bind each to the
immutable CI subject with the finite alternatives for its own report environment
and `maintenance-apps`, exact matching workflow/main/repository/owner/ref claims,
audience `https://app.infisical.com`, and event `schedule`. Keep report identity
bindings unchanged. Use TTL/max TTL300 seconds and one authenticated GET per
Infisical token, as for reports; each named fetch logs in separately.

Set the matching nonsecret `MAINTENANCE_POLICY_IDENTITY_ID` in each report
environment; `maintenance-apps` gets `BRANCH_POLICY_IDENTITY_ID` and
`RUNNER_POLICY_IDENTITY_ID`. The pinned App-token action lacks a Variables input,
so the policy token omits all permission inputs and inherits the dedicated App's
verified exact-minimal grants, explicitly scoped to `crossroads-ci`. Never
broaden that App. Variables read covers all CI and repository-visible organization
variables, not just the two opt-in names. The policy token reaches only the
current-read step, and exported policy keys are always cleared before role
credentials. Scheduled environment secrets are already available to their job;
this check precedes their use, not availability. Clearing does not erase runner
command files; API reads are not atomic with later opt-in changes.

Keep this source draft unmerged until reader provisioning, canonical policy and
separate activation authority are verified. Merging this change can itself start
scheduled reader authentication or break existing schedules if dependencies are
absent, independently of report-OIDC activation. Source/CI approval does not
permit provisioning, key handling, login/token tests, workflow runs or merge.
Preserve existing opt-in values, crons, concurrency, report/cleaner grants and
syncs. Reader key custody and live positive/negative acceptance each require
separate concrete approval; offline fixtures do not prove provider enforcement.

After separate approval of source release and read-only acceptance, use the
report commands above on merged `main`. Confirm authorization completed before
the report credential job, read-only App grants match the table below, and the
report actually enumerated every intended repository/runner scope with `APPLY=0`.
Missing/partial credentials fail; skipped, partial or unreadable enumeration is
not acceptance. Fixture success alone does not prove live isolation. Never test
destructive permissions by deleting a resource. Leave schedules unchanged.

The `rollout-app-key-environments.sh` wizard supports `fleet-audit` only. It
refuses `branch-cleaner` and `runner-cleaner` before any GitHub access or
credential changes, including interactive or saved selections. Manual cleanup
`apply=false` reports exercise report Apps and cannot verify scheduled cleaner
keys. Report provisioning and scheduled-key migration each need their own
approved plan; do not dispatch apply to compensate. A source rollback must retain
manual report-only policy. Returning
reports to shared write-capable keys requires explicit owner risk acceptance;
prefer repairing report configuration. Historical runs rerun their original SHA
and can retain the earlier shared-key path; reconcile those consumers separately.
Fleet drift audit remains in
`maintenance-apps`, so this isolates cleanup reports, not the whole environment.

By hand, `scripts/clean-branches.sh` remains a dry run and
`APPLY=1 scripts/clean-branches.sh` deletes using the caller's own credentials.
The workflow mode gate does not change the local scripts' interface.

**Offline runners are a judgement call.** GitHub reports a runner as offline,
never for how long, and a host that is merely down looks like a retired one;
removing the registration means registering the runner again by hand. GitHub
already removes a runner that has not connected for 14 days. The script never
removes a busy runner, and treats a scope in which every runner is offline as
"the fleet is down" and removes nothing from it. Keep `RUNNER_CLEANUP_APPLY`
unset unless you want that anyway.

**On your own machine.** None of the jobs above touch a developer's clones or
worktrees. `scripts/clean-worktrees.sh ~/code` lists the worktrees under a
folder that are finished with: clean, unlocked, on a branch, and either with a
deleted remote branch (after `git fetch --prune`) or merged into the default
branch with commits of its own. `APPLY=1` removes them with `git worktree
remove` and deletes the branch with `git branch -d`, never `-D`, so a
squash-merged branch keeps its branch and is reported for you to check. It is
run by hand. `runner-host/install-macos.sh` can schedule a weekly **report-only**
run of it, and the weekly runner cleanup, as launchd agents; see
[runner-host/README.md](runner-host/README.md#on-a-mac). It needs only `git` and
runs on macOS's bash 3.2.

**Separate report and scheduled Apps**, one secret pair per App, delivered only
through the approved secret manager. Report App, project, environment and secret
names below are the provisioning contract; their presence here does not prove
that any live resource has been created.

| App / purpose | Environment | Secret prefix (suffixes `_CLIENT_ID`, `_PRIVATE_KEY`) | Permissions | Installation coverage |
|---|---|---|---|---|
| `crossroads-ci-branch-report` (proposed) | `maintenance-branch-report` | `BRANCH_REPORT_APP` | Contents: read, Pull requests: read, Metadata: read | Approved repositories in `governance/repositories.txt` |
| `crossroads-ci-runner-report` (proposed) | `maintenance-runner-report` | `RUNNER_REPORT_APP` | Administration: read (repository), Self-hosted runners: read (organization), Metadata: read | Approved roster repositories and each roster organization runner scope |
| `crossroads-ci-branch-cleaner` (scheduled) | `maintenance-apps` | `BRANCH_CLEANER_APP` | Contents: write, Pull requests: read, Metadata: read | Existing approved roster coverage |
| `crossroads-ci-runner-cleaner` (scheduled) | `maintenance-apps` | `RUNNER_CLEANER_APP` | Administration: write (repository), Self-hosted runners: write (organization), Metadata: read | Existing approved repository and organization coverage |

Branch and runner Apps remain separate because runner administration is broader
than branch access. Both secrets must be configured for any admitted credential
job; missing or partial setup fails before token creation. There is no
`GITHUB_TOKEN` fallback, which would cover only this repository. Report token
requests retain full installation coverage, so the installation allowlist must
be approved and checked against the roster. Organization runner permissions
cannot be narrowed by selecting fewer repositories. The existing branch and
runner cleanup safeguards remain unchanged.

### Stale PR updates

The rulesets require a branch to be current with `main`, so each merge strands
every other open PR until someone clicks "Update branch", and auto-merge
cannot get past that. `.github/workflows/update-stale-prs.yml` clicks it on
every push to `main`, for PRs that are open, not drafts, from this repository,
and have **auto-merge enabled**. Enable auto-merge (`gh pr merge --auto`) to
opt a PR in. PRs without it are left alone, so a merge does not re-run CI and
AI review on every open PR. A PR that conflicts is left to its author, with a
`needs-rebase` label and one comment per head commit; the label comes off once
the PR is current again.

#### Limiting how many PRs are kept current

With strict required checks only one PR can merge before the next merge strands
the others again, so updating all N auto-merge PRs after every merge spends N
validation runs to merge one. A repository with many auto-merge PRs can bound
this: `MAX_UPDATES` (the `max-updates` input of `actions/update-stale-prs`) keeps
at most that many current at once. Unset or empty keeps every one current, as
before; anything other than a positive integer fails the run. A caller of the
reusable workflow sets it with `with: { max-updates: 2 }`.

- The PRs are taken oldest auto-merge first (`autoMergeRequest.enabledAt`, then
  number), and only the first `MAX_UPDATES` count. The rest are left for a later
  run, which the next merge to the base branch starts.
- A PR with a failed check on its head is passed over and does not count: a red
  PR at the front would otherwise stall everything behind it. Cancelled and
  skipped checks are not failures, and a rollup that cannot be read counts as not
  failing. Any failed check counts, required or not, so a PR whose only failure
  is a non-required check is also passed over until it is fixed.
- A PR that conflicts is flagged for its author as before and does not count.
  A PR that is already current counts: it is in flight, so nothing behind it is
  updated until it merges or fails.
- A cap of 1 is the fewest validation runs. 2 or 3 also covers a front PR that
  is green but waiting on a review or a resolved thread, which a cap of 1 would
  let hold the only slot.

It authenticates as a GitHub App, not `GITHUB_TOKEN`: a push made with
`GITHUB_TOKEN` starts no workflows, so the updated PR would never re-run
`PR Validation`.

| Secret (in the environment `pr-updater`) | Kind | Source |
| --- | --- | --- |
| `PR_UPDATER_APP_CLIENT_ID` | config | The App's Client ID |
| `PR_UPDATER_APP_PRIVATE_KEY` | credential | A private key generated on the App, the whole `.pem` |

#### Where the credentials live, and why

They live in an **environment** of each repository, named `pr-updater`, whose
deployment-branch policy allows `main` only. Not in repository or organisation
secrets. A repository or organisation secret is readable by a workflow run from
**any branch** of the repository: anyone, or any integration, that can push a
branch can add a workflow that reads it, and no merge to `main` is needed. This
App's key can mint Contents, Pull requests and Workflows write tokens for every
repository the App is installed on, so reading it in one repository would be
write access to all of them. The people and integrations who can push a branch
today are the owner and the AI integrations that read untrusted text (the
`claude` and Codex GitHub Apps, the Copilot agent), which is why this matters
(found by the Codex security review of crossroads-os#69).

An environment secret is withheld from every ref its policy does not allow:

- A job that names the environment on a branch is refused before it runs a
  step. This holds for a job that calls the shared workflow, since that job
  names the environment too.
- A job that does not name the environment sees an empty value.
- The `main` run reads it normally.

This was tested on 2026-10-12 in a throwaway repository with a dummy secret, one
case each. One requirement came out of it: a called workflow receives
environment secrets only if the caller passes **`secrets: inherit`**; the
calling job cannot name an environment itself, and without `inherit` the
called job saw an empty value.

What it does not stop: anyone who can change `main` (a pull request, signed
commits and a green `PR Validation` are required) or who administers the
repository and can edit the environment. The environment's secrets are written
by hand today (see the inventory in crossroads-os); an Infisical `GH env` sync
per repository is the planned owner, as for the other environment secrets.

App setup (owner action): create a GitHub App owned by `crossroads-hq`, no
webhook, with Repository permissions **Contents: write**, **Pull requests: write**,
**Workflows: write**, **Checks: read** and **Commit statuses: read**, installed
on this repository. Workflows is needed because the merge `update-branch`
creates carries any `.github/workflows` change from `main`, and GitHub rejects
such a commit from an App without it. Checks and Commit statuses (read only)
are needed because the script reads each pull request's check results to skip
those that are failing (`MAX_UPDATES`, crossroads-ci#107); without them the
script fails on every run that has an open pull request, with "Resource not
accessible by integration" naming `statusCheckRollup` (this took
crossroads-evolution's updater down on 2026-10-16). The script asks only for
each check's conclusion and state, because the richer `gh pr list --json
statusCheckRollup` also fetches `checkSuite.workflowRun`, which needs Actions
read (the failure that remained after those two were granted). The workflow requests
exactly these five, so the token fails to mint until the App holds all of them
and the org owner has approved the updated permissions. Put both secrets in each repository's `pr-updater`
environment (below); the fleet-audit App's are delivered through Infisical and
these should be too. Without them the run fails at its first step and says why.

The App's slug, `crossroads-ci-pr-updater`, is also named in `_ai-review.yml`
as the one bot the Claude fallback reviewer accepts (`allowed_bots`). The
action rejects any other bot as a non-human actor, and a re-run keeps the
original actor, so without that entry every updater push would leave its head
without the fallback review. If the App is renamed or recreated under another
slug, change that entry and the test beside it, then bump the `_ai-review.yml`
pin in the consumers.

### Keys of the other three Apps

The fleet-audit, branch-cleaner and runner-cleaner Apps' keys are the same kind
of secret as the PR updater's (see "Where the credentials live, and why"), and
two of them can write: the branch cleaner holds Contents write and the runner
cleaner Administration write, on every fleet repository. This repository is
public, and a repository secret is readable by a workflow run from **any
branch** of it, including one that deletes the `if: github.ref == 'refs/heads/main'`
guard from its own copy of the file. So each job now names an environment,
whose deployment-branch policy allows `main` only. Fleet audit and the two scheduled-apply jobs name
`maintenance-apps`, so one Infisical sync (`ci-maintenance-apps-prod`,
folder `/ci/maintenance-apps`) delivers all six secrets. Infisical's plan limits how
many syncs there can be, and one sync maps one folder to one environment. The
cost is that a job in this environment can read the other two Apps' keys, which
only code on `main` can do:

| Workflow | Environment | Secrets |
| --- | --- | --- |
| `fleet-drift-audit.yml` | `maintenance-apps` | `FLEET_AUDIT_APP_CLIENT_ID`, `FLEET_AUDIT_APP_PRIVATE_KEY` |
| `branch-cleanup.yml` scheduled apply | `maintenance-apps` | `BRANCH_CLEANER_APP_CLIENT_ID`, `BRANCH_CLEANER_APP_PRIVATE_KEY` |
| `runner-cleanup.yml` scheduled apply | `maintenance-apps` | `RUNNER_CLEANER_APP_CLIENT_ID`, `RUNNER_CLEANER_APP_PRIVATE_KEY` |

Cleanup reports use the separate report environments described under "Weekly
cleanup". Fleet audit deliberately retains this shared environment and can still
access its other keys. The wizard and procedure below support **fleet-audit
only**, under a separately approved migration. Cleaner selections are refused
before any GitHub access or credential step because manual cleanup reports no
longer exercise cleaner keys. Scheduled cleaner migrations require their own
acceptance plan; do not rotate or retire their keys using an `apply=false`
report as proof. This is not the report provisioning procedure.

Same-name repository and organization secrets can resolve when an environment
secret is absent. GitHub creates a missing environment empty and with no policy;
inventory these fallbacks before any separately approved migration.

1. For fleet-audit only, create/protect `maintenance-apps` with the `main`-only
   policy before delivering its credentials. Preserve existing cleaner keys,
   environment settings and delivery; changes affecting other consumers need
   their own reviewed approval.
2. Deliver `FLEET_AUDIT_APP_CLIENT_ID` and `FLEET_AUDIT_APP_PRIVATE_KEY` through
   the approved `/ci/maintenance-apps` → `ci-maintenance-apps-prod` →
   `maintenance-apps` sync. Preserve the existing cleaner entries and sync.
   Remove only the fleet-audit pair from the repository-scoped `/ci` delivery
   under the approved migration plan, so it cannot recreate fallback copies.
3. Run **`fleet-drift-audit.yml` only** from `main` and verify actual audit
   enumeration with the fleet-audit App. A manual cleanup report cannot accept
   either scheduled cleaner key.
4. After fleet-audit acceptance and consumer/fallback inventory, retire only
   its approved repository copies and old key, then verify fleet audit again.
   Do not retire branch-cleaner or runner-cleaner credentials through these
   steps. Key retirement and all configuration changes require separate owner
   approval; this source change performs none.

### Merge queue

The stale-PR updater above is one answer to stranded branches; a merge queue
is the other. GitHub tests each queued PR against the latest `main` (plus the
PRs ahead of it) and merges in order, so a merge no longer strands every open
PR and restarts its CI.

GitHub offers the merge-queue rule only in **repository** rulesets ("This rule
is not available for rulesets created at the organization level", Available
rules for rulesets), so it cannot ride the org rulesets the rest of the fleet
uses. It is the one declared exception to "no repo-level rulesets":

- `governance/ruleset-merge-queue.json` is the profile, holding nothing but the
  `merge_queue` rule. The tier ruleset still requires `PR Validation`, signed
  commits and a pull request on top of it.
- `governance/merge-queue-repositories.txt` lists the repositories that carry
  it. `scripts/audit-fleet-drift.sh` accepts a repo-level ruleset only there,
  only under the profile's name and only while `merge_queue` is its sole rule;
  `scripts/verify-org-rulesets.sh` checks each listed repository carries it and
  that it matches the profile.

Opt-in, not a tier: a queued PR is validated by a `merge_group` event, so a
repository whose `PR Validation` workflow does not run on `merge_group` would
queue PRs that never merge.

**Not available to private repositories on the Team plan.** GitHub offers merge
queues to public repositories owned by an organization and to private ones on
GitHub Enterprise Cloud; `crossroads-hq` is on Team. `crossroads-evolution`
(private) was to be the first, and creating its ruleset failed on 2026-10-11
with 422 "Invalid rule 'merge_queue'", so the list is empty. The profile and
the checks stay, ready for a public repository or a plan change; until then
the [stale-PR updater](#stale-pr-updates) is the answer for private ones.

The parameters are sized for the self-hosted fleet: at most two queue groups
build at once (`max_entries_to_build: 2`), so the queue cannot take every
`fast` runner from ordinary PR validation; a group that has not reported in 60
minutes is dropped, above the slowest measured `Validate`. `merge_method:
MERGE` keeps the merge commits the fleet already uses, which GitHub signs, so
`required_signatures` still holds.

To add a repository: list it in `governance/merge-queue-repositories.txt` in a
pull request, and once that merges create the ruleset (repository admin):

```bash
gh api -X POST repos/crossroads-hq/<repo>/rulesets --input governance/ruleset-merge-queue.json
```

### Resolving conflicts

A PR that `update-stale-prs.yml` labels `needs-rebase` conflicts with `main`.
Resolve it with Claude from a checkout of this repository:

```bash
scripts/resolve-conflicts.sh 123          # PR number
scripts/resolve-conflicts.sh --no-push 123 # stop after validation, to look first
```

It merges `main` into the PR branch in a scratch worktree (a merge commit, not a
rebase: the rulesets require signed commits and the PR's history stays intact),
has Claude resolve the conflicted files, runs `scripts/validate-local.sh`, and
only then pushes the merge commit as a plain fast-forward and removes the label.
If anything fails it pushes nothing, leaves the label on, and keeps the scratch
worktree (path printed). It never force-pushes and refuses fork PRs.

Guardrails, because the PR's content is untrusted:

- Claude gets Read, Edit, Glob and Grep only: no shell, no network, no git, no
  settings or hooks from the PR checkout. The script then checks it edited only
  the conflicted files, created none, left no markers, and changed every one.
- It refuses, and leaves the PR to a human, when the conflict touches
  `.github/`, `governance/` or `AGENTS.md` (the gate and the review contract),
  is a delete/modify conflict, or touches a file that defines validation
  (`scripts/validate-local.sh` here), which could not vouch for itself.
- Validation runs the PR's tests, so it runs in a `bwrap` sandbox (no network,
  no view of your home directory, throwaway `HOME`). `sandbox-exec` on macOS
  cannot exec the setuid `ps` that `runner-host/tmp-clean.test.js` needs, so on
  macOS the script refuses unless `RESOLVE_UNSANDBOXED=1`, which runs the tests
  as you with a scrubbed environment but your credentials readable on disk. Use
  Linux or WSL for the sandboxed path.
- Validation is per repository. Defaults suit this one; set these to use the
  tool in another fleet repository:

  | Variable | Default | Meaning |
  | --- | --- | --- |
  | `RESOLVE_VALIDATE` | `bash scripts/validate-local.sh` | Command run in the merged tree. Sandboxed it has no network and an empty `HOME`, so it must pass offline; with `RESOLVE_UNSANDBOXED=1` it may install first. |
  | `RESOLVE_VALIDATE_FILES` | `scripts/validate-local.sh` | Space-separated paths that define validation (script, `package.json`, a lockfile). A conflict in one, or a PR that changes one, is refused: a change cannot vouch for its own checks. |
  | `RESOLVE_VALIDATE_TOOLS` | `bash shellcheck jq ruby node` | Tools put on the sandbox `PATH`, on top of the system directories. |
  | `RESOLVE_PROTECTED` | `.github/`, `governance/`, `AGENTS.md` | Extended regex of paths Claude must not resolve. |

  For example, a Node repository:
  `RESOLVE_UNSANDBOXED=1 RESOLVE_VALIDATE='npm ci && npm test' RESOLVE_VALIDATE_FILES='package.json package-lock.json' RESOLVE_VALIDATE_TOOLS='bash node npm' scripts/resolve-conflicts.sh 123`,
  run from a checkout of that repository.
- The commit is signed with your key (`git -S`); the key must be registered on
  GitHub as a signing key. The push uses your credentials, so it starts the
  PR's workflows (a `GITHUB_TOKEN` push would not).

**Why not a CI workflow.** A `workflow_dispatch` job with an Anthropic API key
would mean a job holding a write token next to a checkout of the PR head, next
to a model reading PR text. Doing that safely takes three jobs (resolve with no
write token, validate with no credentials and no network, push with the token
and no PR code) plus a way to sign the merge commit with the App, for a task
that happens a few times a month and ends with a human watching the PR anyway.
The local tool keeps the model and the PR's code away from every CI credential.
Revisit if conflicts become frequent enough that waiting for someone at a
keyboard hurts.

#### In other fleet repositories

Add a caller on push to the repository's base branch, pinned to a SHA like the
other reusable workflows:

```yaml
name: Update stale PRs
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
jobs:
  update:
    uses: crossroads-hq/crossroads-ci/.github/workflows/_update-stale-prs.yml@<commit-sha>
    secrets: inherit
```

`secrets: inherit` is required, and it is safe only because the credentials are
in an environment (see above): it passes the caller's repository and
organisation secrets to the shared workflow, so none should hold the App's key.
Per repository, once the owner has done the one-time setup:

- Install the App on the repository.
- Create the environment with a `main`-only deployment-branch policy, then put
  the two secrets in it (the second step is the owner's):

  ```bash
  gh api -X PUT repos/crossroads-hq/<repo>/environments/pr-updater --input - <<'JSON'
  {"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
  JSON
  gh api -X POST repos/crossroads-hq/<repo>/environments/pr-updater/deployment-branch-policies -f name=main -f type=branch
  gh secret set PR_UPDATER_APP_CLIENT_ID --env pr-updater --repo crossroads-hq/<repo>
  gh secret set PR_UPDATER_APP_PRIVATE_KEY --env pr-updater --repo crossroads-hq/<repo> < the-key.pem
  ```

  `scripts/rollout-update-stale-prs.sh` does all of it. Do not use organisation
  or repository secrets for these two names: that is the exposure above.
- The base branch is `main` unless the caller passes `with: { base-branch: ... }`.
  The job refuses to run for any other ref, so a manual run from a feature
  branch cannot use the token.
- It always runs on a GitHub-hosted runner, one short job per merge, and has no
  `runner-labels` input. A private repository pays about a minute per merge.
  That is deliberate: the job holds the App's private key, which can write to
  every repository the App is installed on, so it never runs on the shared
  self-hosted fleet (owner decision, 2026-10-12).
- Only repositories whose profile enforces strict up-to-date branches gain
  anything (`full` and `full+tags` in `governance/repositories.txt`); on
  `minimal` there is nothing to click.

The reusable workflow runs the script from this repository through
`actions/update-stale-prs`, pinned by SHA inside it. After changing
`scripts/update-stale-prs.sh`, bump that pin to a commit on `main`; callers then
pick the new script up by bumping their own pin of the workflow.

#### Migrating a caller from repository or organisation secrets

The shared workflow still accepts the old explicit `secrets:` mapping, so
nothing broke when environments were added, and the environment's secrets win
when both exist. The old way leaves the key readable from any branch, so each
consumer migrates, in this order:

1. Inventory consumers and legacy key fingerprints, and generate the replacement
   key as described under "Mandatory App-key migration completion" below.
2. Per repository, create the main-only environment and explicitly set the
   replacement credentials, including destinations whose secrets already exist.
3. Migrate the caller to a reviewed pin with `secrets: inherit`, and drop the
   retired `with: runner-labels` input. Merge through the normal checks.
4. Verify all consumers, remove the old repository/organisation secret copies,
   and revoke every legacy App key on GitHub.
5. Run new post-revocation verification in every consumer and pass the mandatory
   completion check with a private owner receipt. Storage migration alone is
   not key revocation and is never the completion condition.

Consumers: `crossroads-agent-system`, `crossroads-ui`, `hq` and
`crossroads-evolution` (callers merged, pinned to an older commit; evolution's
passes `runner-labels`), `crossroads-os` (crossroads-os#69, open), and
`crossroads-ci` itself, whose own workflow now names the environment: set its
secrets there, then delete its repository-level copies. An environment secret
overrides a repository secret of the same name, so deleting them is cleanup, but
until it is done the old key stays readable from any branch.

#### Mandatory App-key migration completion

Treat preparation and completion as separate operations. A successful
`rollout-update-stale-prs.sh` invocation means that repository was prepared;
it prints **Migration pending**. Existing environment secrets are not replaced
by that helper: explicitly replace their private-key values during rotation.
For first-time setup with no legacy key to retire, pass `--new-install` as the
second argument. That changes preparation guidance only and never certifies a
legacy migration; detected legacy secret copies keep the migration guidance.

1. Before changing credentials, inventory **every App consumer** from the
   installation settings and record the fingerprints of all keys that were
   ever readable from repository or organisation secrets. Keep this evidence
   privately, outside this checkout.
2. Generate a replacement key in the App's **Credentials → Key pairs** page.
   Use the same replacement throughout this migration. Never reuse a
   branch-readable key. Match its public fingerprint to GitHub's display using
   [GitHub's key-verification instructions](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps#verifying-private-keys).
3. Put the replacement key in every consumer's main-only `pr-updater`
   environment, including consumers whose secrets are already present. For
   example, the following reads a local PEM without putting its contents in
   command arguments or output:

   ```bash
   gh secret set PR_UPDATER_APP_PRIVATE_KEY --env pr-updater \
     --repo crossroads-hq/REPOSITORY < /secure/path/replacement.pem
   ```

4. Merge each required caller migration through its normal review/checks and
   verify replacement operation on every consumer before retiring keys.
   Updater runs can update eligible auto-merge PR branches and restart CI.
5. Remove obsolete repository/organisation secret copies and selected-repository
   grants. Delete **every legacy private key on GitHub**, preserving the
   replacement. Deleting a downloaded PEM or a secret container does not revoke
   an App key. Record a UTC timestamp immediately after the last revocation.
6. Start a **new** updater run on `main` in every consumer after that timestamp.
   Successful historical runs and pre-revocation runs do not count. Collect
   their numeric run IDs; check that token minting and updater operation passed.
7. Fill a private receipt using the schema below, then run:

   ```bash
   node scripts/complete-pr-updater-migration.js /private/path/receipt.json
   ```

Only this final command reports migration completion. It exits nonzero on
missing confirmations, missing consumer results, unreadable/incomplete API
responses, failed or skipped authentication, a stale/wrong-context run, or a
run/main revision changing during verification. If `main` advances, use a new
verification run on its current revision.

**What is attested:** the owner identifies the full consumer inventory,
confirms revocation of every legacy key, and confirms the retained key was
never branch-readable. GitHub's supported App API does not expose the private
key inventory; this command cannot independently prove those owner claims.

**What is checked:** each listed repository's current `main`, a completed
successful updater run created after revocation, its complete jobs listing,
successful token-minting/updater steps, and a final recheck of every run attempt/main after all consumers
have been inspected. The command makes GET reads only. It does not run
workflows, rotate keys, or print fingerprints/credential values.

Receipt template (placeholders are intentionally incomplete; set confirmations
to `true` only after the corresponding owner checks):

```json
{
  "schema_version": 1,
  "app": "crossroads-ci-pr-updater",
  "owner": {
    "login": "your-github-login",
    "all_legacy_keys_revoked": false,
    "consumer_inventory_complete": false,
    "retained_key_never_branch_readable": false
  },
  "retained_key_fingerprint": "SHA256:<replacement fingerprint>",
  "revoked_key_fingerprints": ["SHA256:<legacy fingerprint>"],
  "revoked_at": "YYYY-MM-DDTHH:MM:SSZ",
  "consumer_repositories": ["crossroads-hq/REPOSITORY"],
  "verification_runs": [
    { "repository": "crossroads-hq/REPOSITORY", "run_id": 0 }
  ]
}
```

List every consumer exactly once in both arrays, with real positive numeric
run IDs. The revoked list must contain the complete set of legacy fingerprints
and must not contain the retained fingerprint. This completion command applies
to legacy-key migrations, not a first installation with no legacy keys.
Keep the receipt and PEM outside version control; never attach them to a PR.

## Rules that keep this honest

- **The check name `PR Validation` is plain text in every ruleset.** Rename a
  gate job without updating the profile and protection breaks silently.
- **`full` requires a gate to exist.** Applying it to a repository that never
  reports the check blocks every PR permanently — `bypass_actors` is empty and
  administrators are enforced. That is what `minimal` is for.
- **A pull request can rewrite the gate that judges it.** On a `pull_request`
  event the workflow definition comes from the merge ref, so a PR editing
  `ci.yml` changes its own `results` and `needs` and still reports
  `PR Validation` green. Not closable from inside CI. It is why a diff
  touching `.github/` needs human eyes, and why shared logic lives in this
  repository behind a SHA pin, where a consumer's pull request cannot reach
  it — the rules below reduce the blast radius, they do not remove it.
- **Excusing a skip means requiring its filter job.** A job skips when a job
  it `needs` fails, so a path-filter job left out of `results` can fail, skip
  every leg it feeds, and let the gate pass on excused skips alone. List the
  filter job in `results` and keep it out of `allow-skipped`.
- **The daily secret sweep covers what the PR-time scan does not.**
  Since crossroads-ci#143 (`fed441b`) narrowed `_supply-chain.yml` to the
  history of the commit under test, a branch with no open pull request is
  never scanned by CI. `_secret-sweep.yml` scans every branch daily and reports without gating.
  A consumer adds the sweep caller in the same pull request that bumps its
  `_supply-chain.yml` pin past `fed441b`; see [Secret sweep](#secret-sweep).
- **The secret scan is not path-filtered.** Gating `_supply-chain.yml` on
  changed paths skips gitleaks along with everything else, and a credential
  pasted into a README is the ordinary case. Filter the lockfile legs with the
  workflow's own inputs instead.
- **The secret scan reads the checked-out commit's history, not every
  branch.** Scanning `--all` let one branch's false positive fail Secret scan
  on every open pull request, none of which contained it. Each branch is still
  scanned in full by its own runs, and the default branch by its pushes; a
  branch that never runs CI is not scanned by CI at all.
- **Changes to `governance/` are governance decisions**, reviewed as such.
  Exceptions are temporary, owned, and carry an expiry — see
  `repository-protection-policy.yml`.

## Open decisions

- `allowed_merge_methods` stays `["merge", "squash", "rebase"]`, matching live
  fleet behaviour. Narrowing to squash-only was proposed while the control
  plane was being planned (August 2026; that plan was never committed) and
  deliberately not bundled into the drift reconciliation; adopt it, if at all,
  as its own reviewed change.
- `required_approving_review_count` stays 0: a solo owner cannot approve their
  own PR. Recorded with a review date in `repository-protection-policy.yml`.
