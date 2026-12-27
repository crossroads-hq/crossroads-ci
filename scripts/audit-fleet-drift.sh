#!/usr/bin/env bash
#
# Ask what is ESCAPING inheritance.
#
# The retired verify-fleet.sh asked "does every repository carry the ruleset
# its profile prescribes?" Under org rulesets targeting a custom property that
# stopped being answerable -- the org answers it, there is no per-repository
# ruleset to compare, and the script reported DIVERGED for the whole fleet. It
# was removed 2026-09-03; this is the question that replaced it.
#
# Each check below exists because the thing it looks for actually happened
# during the 2026-09 migration, and each was invisible until someone looked:
#
#   - Seven of eleven runners were UNSELECTABLE. Their labels could not satisfy
#     any job's runs-on. They reported online and healthy for weeks.
#   - A repo-level ruleset silently overrode the org's, because rulesets are
#     ADDITIVE and the stricter rule wins. Adding the org ruleset changed
#     nothing and looked finished.
#   - A repo secret shadowed the org secret of the same name. Rotating the org
#     copy would have appeared to work and changed nothing.
#   - A production deploy failed `gh: command not found` after moving to a
#     capability label: the step assumed tooling one host happened to have.
#   - The reviewed fleet list and the org disagreed in BOTH directions, and
#     every script reported clean. Four entries named repositories the org
#     does not hold -- still owned by the pre-migration account -- and
#     verify-pins.sh read each 404 as "no workflows (minimal: expected)".
#     Two repositories the org governs by custom property were absent from
#     the reviewed list, so apply-fleet.sh and verify-pins.sh both skipped
#     them. Neither list could see either fault alone.
#
# Which list drives what: governance/repositories.txt, the REVIEWED fleet, is
# what every check below the classification section walks -- taking that list
# from the org API made this script a second, unreviewed roster beside the
# checked-in one, which is the drift it exists to find. The org listing is read
# only so the classification section can reconcile the two.
#
# Exit 1 on anything in the MUST section, 0 otherwise. INFO findings are
# printed but never fail the run -- a check that cries wolf gets muted, and a
# muted audit is worse than none.

set -euo pipefail

ORG="${FLEET_ORG:-crossroads-hq}"
CONTROL_PLANE="${FLEET_CONTROL_PLANE:-crossroads-ci}"

command -v gh >/dev/null || { echo "gh CLI is required" >&2; exit 1; }
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

must=0
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"

say()  { printf '%s\n' "$*"; printf '%s\n' "$*" >> "$summary"; }
fail() { must=1; say "- **MUST FIX** $*"; }
info() { say "- info — $*"; }

# `gh api` returns non-zero on 403, which `set -e` would turn into a silent
# abort halfway through the audit. Every org-scoped read is wrapped so a
# missing permission degrades that ONE check instead of killing the run: an
# audit that stops early while reporting success is the failure mode this
# whole script exists to catch.
try() { gh api "$@" 2>/dev/null || return 1; }

# Paginated variant. `gh api` fetches ONE page unless told otherwise, so a
# `?per_page=100` list silently truncates at 100 and the audit reports "no
# drift" for everything past it -- the same failure as aborting early, just
# quiet instead of loud. --slurp yields an array of pages, flattened with
# `.[][]` by callers, the house pattern the fleet scripts share.
tryp() { gh api --paginate --slurp "$@" 2>/dev/null || return 1; }

# Both runs-on spellings must be seen. Only the flow form was scanned at
# first, so a job written as a YAML block sequence --
#
#   runs-on:
#     - self-hosted
#     - some-repo-name
#
# -- escaped the identity check entirely. A selector style invisible to the
# audit is the same failure as the drift it looks for.
normalise_runs_on() {
  awk '
    # First shrink each expression to "${{}}", because one can hold commas,
    # brackets and # of its own. Then drop comments, so that neither a bracket
    # nor an expression in a comment is read as part of the selector.
    { gsub(/[$][{][{]([^}]|[}][^}])*[}][}]/, "${{}}"); sub(/(^|[[:space:]])#.*$/, "") }
    # A flow list may span lines: join it up to the bracket.
    flow { buf=buf $0; if ($0 ~ /\]/) { print buf; flow=0 } next }
    /^[[:space:]]*runs-on:[[:space:]]*\[/ {
      if ($0 ~ /\]/) { print; next }
      buf=$0; flow=1; next
    }
    /^[[:space:]]*runs-on:[[:space:]]*$/   { collecting=1; n=0; next }
    collecting && /^[[:space:]]*$/ { next }
    collecting && /^[[:space:]]*-[[:space:]]*/ {
      item=$0; sub(/^[[:space:]]*-[[:space:]]*/,"",item); gsub(/["'"'"']/,"",item)
      items[n++]=item; next
    }
    collecting {
      if (n>0) { out=""; for(i=0;i<n;i++) out=out (i?", ":"") items[i]; print "runs-on: [" out "]" }
      collecting=0; n=0
    }
    END { if (collecting && n>0) { out=""; for(i=0;i<n;i++) out=out (i?", ":"") items[i]; print "runs-on: [" out "]" } }
  ' <<<"$1"
}

say "## Fleet drift audit — \`$ORG\`"
say ""

# ---------------------------------------------------------------- repositories
#
# TWO lists, deliberately, and the difference between them is a finding.
#
# governance/repositories.txt is the REVIEWED fleet: the list apply-fleet.sh
# and verify-pins.sh already read, and the one a change has to
# pass a governance decision to reach. Every check below the classification
# section asks a question about the GOVERNED fleet, so it walks that list.
# Taking the roster from the org API instead made this script a second,
# unreviewed fleet roster beside the checked-in one -- the exact drift it
# exists to find, in itself -- and it silently disagreed with the reviewed one
# in both directions (see the classification section).
#
# The org listing is still read, because reconciling the two IS the
# classification check. Neither list can answer "what is escaping governance?"
# alone: the roster cannot name a repository nobody added to it, and the org
# cannot say which repositories were reviewed.
fleet_file="${1:-governance/repositories.txt}"
[ -r "$fleet_file" ] || { echo "cannot read fleet list: $fleet_file" >&2; exit 1; }

repos_json="$(tryp "orgs/$ORG/repos?per_page=100" | jq '[.[][]]')" || {
  say "Could not list repositories for \`$ORG\`. The token needs org read access."
  exit 1
}
org_live="$(jq -r '.[] | select(.archived == false) | .name' <<<"$repos_json")"
org_all="$(jq -r '.[] | .name' <<<"$repos_json")"

# Parsed the way apply-fleet.sh and verify-pins.sh already parse it, so the
# scripts cannot disagree about what the file means. Held as a
# tab-separated string rather than an associative array: those are bash 4+,
# macOS ships 3.2, and this script is meant to run by hand as well as in CI.
roster=""
roster_foreign=""
while read -r repo profile branch _; do
  case "$repo" in ''|'#'*) continue ;; esac
  case "$repo" in
    "$ORG"/*) roster="${roster}${repo#"$ORG"/}	${profile}
" ;;
    # An entry owned by someone else is not auditable here and must not be
    # silently skipped: it is either a genuine cross-org entry this audit
    # cannot see, or a roster line the migration missed.
    *) roster_foreign="${roster_foreign}${repo}
" ;;
  esac
done < "$fleet_file"

roster_names="$(printf '%s' "$roster" | cut -f1)"
roster_profile() { printf '%s' "$roster" | awk -F'\t' -v n="$1" '$1==n {print $2; exit}'; }

# The auditable set: reviewed AND actually present, non-archived, in this org.
# Roster entries that fail either half are reported below rather than walked --
# every per-repository check would only 404 on them.
repos=()
while IFS= read -r _r; do
  [ -n "$_r" ] || continue
  grep -qxF "$_r" <<<"$org_live" && repos+=("$_r")
done <<<"$roster_names"

say "Auditing ${#repos[@]} of $(grep -c . <<<"$roster_names") reviewed repositories; \`$ORG\` holds $(grep -c . <<<"$org_live") non-archived."
say ""

# --------------------------------------- 1. the two lists must name one fleet
say "### Classification"

while IFS= read -r _r; do
  [ -n "$_r" ] || continue
  if grep -qxF "$_r" <<<"$org_live"; then continue; fi
  if grep -qxF "$_r" <<<"$org_all"; then
    fail "\`$_r\` is on the reviewed list but ARCHIVED. Archiving supersedes any ruleset; unarchive before governing it, or remove the entry."
  else
    # The org listing holds only what this token can see, so absence from it
    # means "missing OR invisible", never "missing" alone: a repository-scoped
    # GITHUB_TOKEN lists the public repositories only, and once reported every
    # private one as nonexistent.
    fail "\`$_r\` is on the reviewed list but no repository by that name in \`$ORG\` is visible to this token: either it does not exist, or it is private and the token cannot read it. Every per-repository check keys on gh's exit status, and a 404 for a name that does not exist is indistinguishable from \"nothing to check here\" -- verify-pins.sh reports such an entry as \"no workflows (minimal: expected)\" and exits 0."
  fi
done <<<"$roster_names"

while IFS= read -r _r; do
  [ -n "$_r" ] || continue
  fail "\`$_r\` is on the reviewed list under another owner, so this audit cannot see it. Either the migration missed the line, or it belongs to an org this run does not audit."
done <<<"$roster_foreign"

props="$(tryp "orgs/$ORG/properties/values?per_page=100" | jq '[.[][]]')" || props=""
if [ -z "$props" ]; then
  # Unknown is not compliant. This is the check that finds a new repository
  # nobody protected; as an info line it let the run pass without looking.
  fail "custom property values unreadable (token lacks org read), so no repository's \`fleet-profile\` was checked. An unprotected repository would not be found."
else
  while IFS= read -r _r; do
    [ -n "$_r" ] || continue
    profile="$(jq -r --arg r "$_r" '.[] | select(.repository_name==$r) | .properties[] | select(.property_name=="fleet-profile") | .value // "none"' <<<"$props")"
    [ -z "$profile" ] && profile="unset"

    if [ "$profile" = "none" ] || [ "$profile" = "unset" ]; then
      fail "\`$_r\` has \`fleet-profile=$profile\` — no org ruleset targets it, so it is ungoverned."
      continue
    fi

    # Governed by the org, absent from the reviewed list. The org ruleset
    # protects it, so nothing looks wrong from GitHub's side -- but
    # apply-fleet.sh and verify-pins.sh both walk the reviewed list, so no
    # script this repository ships ever checks it.
    if ! grep -qxF "$_r" <<<"$roster_names"; then
      fail "\`$_r\` carries \`fleet-profile=$profile\` but is not in ${fleet_file}, so every script that walks the reviewed list skips it. Add it with a profile, or set the property to \`none\` if it is deliberately ungoverned."
      continue
    fi

    # `full+tags` is how the roster spells what the custom property calls
    # `full-tags`; the property is a single-select and its allowed values
    # cannot carry the `+`. Any other disagreement is two sources of truth
    # prescribing different rulesets for one repository.
    want="$(roster_profile "$_r")"
    case "$want" in full+tags) want="full-tags" ;; esac
    if [ "$want" != "$profile" ]; then
      fail "\`$_r\` is \`$(roster_profile "$_r")\` in ${fleet_file} but \`fleet-profile=$profile\` in the org. The org property decides which ruleset applies; the file decides what apply-fleet.sh writes."
    fi
  done <<<"$org_live"
fi

# ------------------------------------- 2. repo rulesets escape org governance
mq_name="$(jq -r .name governance/ruleset-merge-queue.json)"
say ""
say "### Rulesets"
for r in "${repos[@]}"; do
  # source_type filters out the INHERITED org ruleset, which this endpoint
  # also returns. Without the filter every repository looks like a violation.
  rs_raw="$(try "repos/$ORG/$r/rulesets")" || { info "\`$r\` rulesets unreadable — NOT checked for local overrides."; continue; }
  # One exception, declared in governance/merge-queue-repositories.txt: GitHub
  # offers the merge_queue rule only in repository rulesets. It is accepted
  # under the profile's name and only while merge_queue is its ONLY rule, so
  # the exception cannot carry any other rule past the org's.
  while IFS=$'\t' read -r rs_id rs_name; do
    [ -n "${rs_id:-}" ] || continue
    if [ "$rs_name" = "$mq_name" ] && grep -qxF "$ORG/$r" <(grep -v '^#' governance/merge-queue-repositories.txt); then
      rs_types="$(try "repos/$ORG/$r/rulesets/$rs_id" | jq -r '[.rules[].type] | sort | join(",")')" || {
        fail "\`$r\` merge-queue ruleset unreadable — NOT checked for rules beyond merge_queue."
        continue
      }
      if [ "$rs_types" = "merge_queue" ]; then
        info "\`$r\` carries the declared merge-queue ruleset."
      else
        fail "\`$r\` merge-queue ruleset holds rules beyond merge_queue: ${rs_types}. Only the queue may live at repo level."
      fi
    else
      fail "\`$r\` carries repo-level ruleset ${rs_name}. Rulesets are additive and the stricter rule wins, so this silently overrides the org."
    fi
  done < <(jq -r '.[] | select(.source_type != "Organization") | "\(.id)\t\(.name)"' <<<"$rs_raw" 2>/dev/null || true)
done

# ------------------------------- 2a. the declared merge queue is present
# Section 2 only stops a repo-level ruleset from carrying more than the queue.
# This checks the queue is THERE and works: one ruleset per listed repository,
# under the profile's name, matching it in enforcement, target, refs and every
# queue parameter. A deleted, disabled, retargeted or retuned queue leaves the
# repository merging the old way with every other check still green.
#
# bypass_actors is compared only when the response carries it: GitHub omits
# it unless the reader has write access, which the scheduled audit's read-only
# token does not. scripts/verify-org-rulesets.sh, run with an admin token,
# checks it in full.
say ""
say "### Merge queue"
mq_want="$(jq -S '{target, enforcement, refs: .conditions.ref_name, rules: [.rules[] | {type, parameters}]}' governance/ruleset-merge-queue.json)"
while IFS= read -r mq_repo; do
  case "$mq_repo" in ''|'#'*) continue ;; esac
  r="${mq_repo#"$ORG"/}"
  # Paginated: a duplicate past the first page of 30 must still count.
  mq_list="$(try --paginate --slurp "repos/$ORG/$r/rulesets" | jq '[.[][]]')" || { fail "\`$r\` rulesets unreadable — its declared merge queue was NOT checked."; continue; }
  mq_ids="$(jq -r --arg n "$mq_name" '[.[] | select(.source_type == "Repository" and .name == $n) | .id] | join(" ")' <<<"$mq_list")"
  case "$(wc -w <<<"$mq_ids" | tr -d ' ')" in
    0) fail "\`$r\` is listed in governance/merge-queue-repositories.txt but has no ruleset named ${mq_name}: it has no merge queue."; continue ;;
    1) ;;
    *) fail "\`$r\` has more than one ruleset named ${mq_name} (${mq_ids})."; continue ;;
  esac
  mq_live="$(try "repos/$ORG/$r/rulesets/$mq_ids")" || { fail "\`$r\` merge-queue ruleset unreadable — NOT checked."; continue; }
  mq_got="$(jq -S '{target, enforcement, refs: .conditions.ref_name, rules: [.rules[] | {type, parameters}]}' <<<"$mq_live")"
  if [ "$mq_got" != "$mq_want" ]; then
    fail "\`$r\` merge-queue ruleset differs from governance/ruleset-merge-queue.json (enforcement, target, refs or queue parameters)."
  elif jq -e 'has("bypass_actors") and (.bypass_actors | length > 0)' <<<"$mq_live" >/dev/null; then
    fail "\`$r\` merge-queue ruleset has bypass actors; the profile has none."
  else
    info "\`$r\` merge queue matches the profile."
  fi
  # The queue merges with the profile's method; a repository that disallows
  # it queues PRs that can never merge, with the ruleset itself still exact.
  # GraphQL, as in 2b, so the read-only audit token can see it.
  mq_method="$(jq -r '.rules[] | select(.type == "merge_queue") | .parameters.merge_method' governance/ruleset-merge-queue.json)"
  case "$mq_method" in
    MERGE) mq_field=mergeCommitAllowed ;;
    SQUASH) mq_field=squashMergeAllowed ;;
    REBASE) mq_field=rebaseMergeAllowed ;;
    *) fail "governance/ruleset-merge-queue.json has an unknown merge_method ${mq_method}."; continue ;;
  esac
  mq_allowed="$(try graphql -f query="{ repository(owner: \"$ORG\", name: \"$r\") { $mq_field } }" | jq -r ".data.repository.$mq_field")" || mq_allowed=unknown
  [ "$mq_allowed" = "true" ] || fail "\`$r\` has $mq_field=${mq_allowed}, but its merge queue merges with ${mq_method}: queued PRs cannot merge."
done < governance/merge-queue-repositories.txt

# ---------------------------- 2b. merge settings on gate-enabled repositories
# Repository settings rather than ruleset rules, so section 2 cannot see them.
# governance/repository-protection-policy.yml, repository_settings, records the
# values and why. Checked only where a gate exists (full, full+tags): minimal
# repositories carry no required check for auto-merge to wait on.
say ""
say "### Merge settings"
for r in "${repos[@]}"; do
  case "$(roster_profile "$r")" in full|full+tags) ;; *) continue ;; esac
  # Unknown is not compliant: fail rather than inform, or an unreadable
  # repository would leave the audit green with its settings never checked
  # (AGENTS.md, "Unknown state is not absence").
  #
  # GraphQL, not REST. GET /repos/{owner}/{repo} returns these fields only to
  # a token with Contents WRITE ("To view merge-related settings, you must
  # have the contents:read and contents:write permissions", Get a repository)
  # and omits them otherwise -- the scheduled audit's read-only App token
  # would have reported every compliant repository as unverified. GraphQL
  # returns the same three values to any token that can read the repository:
  # checked 2026-10-08 against REST on all eight gated fleet repositories
  # (identical) and on a public repository readable but not writable.
  # shellcheck disable=SC2016  # $owner and $name are GraphQL variables
  meta="$(try graphql \
    -f query='query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { autoMergeAllowed allowUpdateBranch deleteBranchOnMerge } }' \
    -f owner="$ORG" -f name="$r")" || { fail "\`$r\` merge settings unreadable, so they could not be verified."; continue; }
  # Reported under the policy's names (repository_settings uses REST's).
  for pair in allow_auto_merge:autoMergeAllowed allow_update_branch:allowUpdateBranch delete_branch_on_merge:deleteBranchOnMerge; do
    setting="${pair%%:*}"; field="${pair#*:}"
    # Not `.[$f] // "unset"`: jq's `//` treats false as absent, so it would
    # report a setting that is plainly off as missing.
    value="$(jq -r --arg f "$field" '.data.repository // {} | if has($f) and .[$f] != null then .[$f] | tostring else "unset" end' <<<"$meta")"
    if [ "$value" = "unset" ]; then
      fail "\`$r\` did not return \`$setting\` (GraphQL \`$field\`), so it could not be verified."
    elif [ "$value" != "true" ]; then
      fail "\`$r\` has \`$setting=$value\`; the policy's repository_settings require \`true\` on gate-enabled repositories."
    fi
  done
done

# --------------------------------------------- 3. repo secrets shadow org ones
say ""
say "### Secrets"
# Paginated, like every other org list read. This endpoint returns an object
# rather than a bare array, so --slurp yields one object per page and the names
# are flattened out of each page's `.secrets` -- an unpaginated read stopped at
# 30 and reported the fleet clean of shadowing past it.
org_secrets="$(tryp "orgs/$ORG/actions/secrets" | jq -r '[.[].secrets[].name] | join("\n")' 2>/dev/null || true)"
if [ -z "${org_secrets:-}" ]; then
  info "org secrets unreadable; shadowing unchecked"
else
  for r in "${repos[@]}"; do
    # Paginated for the same reason as the org read above: this is the other
    # half of the same comparison, and truncating either side hides shadowing.
    repo_secrets="$(tryp "repos/$ORG/$r/actions/secrets" | jq -r '[.[].secrets[].name] | join("\n")' 2>/dev/null || true)"
    [ -z "${repo_secrets:-}" ] && continue
    while IFS= read -r name; do
      [ -z "$name" ] && continue
      if grep -qxF "$name" <<<"$org_secrets"; then
        fail "\`$r\` has a repo secret \`$name\` that shadows the org secret of the same name. The repo value wins; rotating the org copy would change nothing."
      fi
    done <<<"$repo_secrets"
  done
fi

# ------------------------------ 4. runs-on must name capability, not identity
say ""
say "### Runner selectors"
# The capability labels the fleet's runners carry. A new one is added here in
# the same change that starts using it. Anything else in a self-hosted selector
# fails: a host name or a typo reads like a capability, and a label no runner
# carries leaves the job queued without an error.
capabilities="fast light prod-deploy mac-light"
for r in "${repos[@]}"; do
  platform_files=""
  branch="$(try "repos/$ORG/$r" | jq -r .default_branch)" || { info "\`$r\` metadata unreadable — selectors NOT checked."; continue; }
  files="$(try "repos/$ORG/$r/contents/.github/workflows?ref=$branch" | jq -r '.[]?.name' 2>/dev/null || true)"
  [ -z "${files:-}" ] && continue
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    body="$(try "repos/$ORG/$r/contents/.github/workflows/$f?ref=$branch" | jq -r '.content' | base64 -d 2>/dev/null || true)"
    [ -z "${body:-}" ] && { info "\`$r/$f\` unreadable — selectors NOT checked."; continue; }
    # A repository name in runs-on re-pins a job to one lane and defeats the
    # shared pool: MUST FIX.
    #
    # An OS or architecture label (Linux/Windows/macOS/X64/ARM/ARM64) beside a
    # capability label is a platform requirement, and the fleet's own documented
    # selector: README's secret-sweep caller is told to use
    # `["self-hosted","Linux","X64","light"]`. It still excludes every other
    # host, so it is reported, once per repository, as info. Failing on it kept
    # this audit red every week from 2026-10-26, which hid the real findings.
    #
    # With no capability label at all, a job takes any matching host, whatever
    # the host is for. That is MUST FIX.
    #
    # Compared as TOKENS, not substrings. `case $sel in *"$bad"*` would flag
    # every `[self-hosted, light]` in the fleet the day someone creates a
    # repository named `light` -- crying wolf on the whole fleet, which is the
    # failure this script's INFO/MUST split exists to avoid.
    while IFS= read -r sel; do
      [ -z "$sel" ] && continue
      inner="${sel#*[}"; inner="${inner%%]*}"
      old_ifs="$IFS"; IFS=','
      # shellcheck disable=SC2086  # deliberate split on the comma-separated list
      set -- $inner
      IFS="$old_ifs"
      shown="runs-on: [${inner}]"
      platform=""; capability=""; self=""; hosted=""; computed=""
      for tok in "$@"; do
        tok="$(printf '%s' "$tok" | tr -d "[:space:]\"'")"
        [ -z "$tok" ] && continue
        # Runner labels are case-insensitive, so compare them that way.
        low="$(printf '%s' "$tok" | tr '[:upper:]' '[:lower:]')"
        case "$low" in
          self-hosted) self=1; continue ;;
          linux|windows|macos|x64|arm|arm64) platform=1; continue ;;
          # Only this label is unknown. The ones beside it are still checked.
          *"\${{"*) computed=1; continue ;;
          ubuntu-*|windows-*|macos-*) hosted="$tok"; continue ;;
        esac
        if grep -qixF -- "$tok" <<<"$org_all"; then
          capability=1
          fail "\`$r/$f\`: \`$shown\` names the repository \`$tok\`. Selectors should name capability (\`fast\`, \`light\`), not identity."
          continue
        fi
        capability=1
        case " $capabilities " in
          *" $low "*) ;;
          *) fail "\`$r/$f\`: \`$shown\` names \`$tok\`, which is not a known capability label (${capabilities}). A host name pins the job to one machine and a misspelt label never finds one. If it is a new capability, add it to scripts/audit-fleet-drift.sh." ;;
        esac
      done
      if [ -n "$hosted" ]; then
        # A GitHub-hosted image name. Beside self-hosted no runner carries it.
        [ -z "$self" ] || fail "\`$r/$f\`: \`$shown\` names the GitHub-hosted image \`$hosted\` beside \`self-hosted\`. Use one or the other."
        continue
      fi
      if [ -n "$computed" ]; then
        info "\`$r/$f\`: \`$shown\` has a label that is computed when the job runs. That label was NOT checked."
        continue
      fi
      if [ -z "$capability" ]; then
        fail "\`$r/$f\`: \`$shown\` names no capability, so it takes any matching host, whatever that host is for. Add a capability label (\`fast\`, \`light\`)."
      elif [ -n "$platform" ]; then
        case " $platform_files " in *" $f "*) ;; *) platform_files="${platform_files:+$platform_files }$f" ;; esac
      fi
    done < <(normalise_runs_on "$body")
  done <<<"$files"
  [ -z "$platform_files" ] || info "\`$r\` names an OS or architecture beside a capability label in: ${platform_files}. Fine where the job needs that platform."
done

# ----------------------------- 5. control-plane pins pointing at abandoned SHAs
say ""
say "### Control-plane pins"
cp_main="$(try "repos/$ORG/$CONTROL_PLANE/commits/main" | jq -r .sha)" || cp_main=""
if [ -z "$cp_main" ]; then
  info "could not read \`$CONTROL_PLANE\` main; pins unchecked"
else
  for r in "${repos[@]}"; do
    [ "$r" = "$CONTROL_PLANE" ] && continue
    branch="$(try "repos/$ORG/$r" | jq -r .default_branch)" || continue
    files="$(try "repos/$ORG/$r/contents/.github/workflows?ref=$branch" | jq -r '.[]?.name' 2>/dev/null || true)"
    [ -z "${files:-}" ] && continue
    while IFS= read -r f; do
      [ -z "$f" ] && continue
      body="$(try "repos/$ORG/$r/contents/.github/workflows/$f?ref=$branch" | jq -r '.content' | base64 -d 2>/dev/null || true)"
      while IFS= read -r sha; do
        [ -z "$sha" ] && continue
        # An ANCESTOR of main is a deliberate pin and fine. A SHA that is not
        # an ancestor points at an abandoned or rewritten commit -- which is
        # how one repository ended up pinned to a revision predating a fix
        # every other repository already had.
        st="$(try "repos/$ORG/$CONTROL_PLANE/compare/$sha...$cp_main" | jq -r '.status' 2>/dev/null || echo unknown)"
        case "$st" in
          ahead|identical) : ;;
          unknown) info "\`$r/$f\` pins \`${sha:0:8}\` — could not compare against \`$CONTROL_PLANE\` main." ;;
          *) fail "\`$r/$f\` pins \`${sha:0:8}\`, which is not an ancestor of \`$CONTROL_PLANE\` main (status: $st). Abandoned or rewritten pin." ;;
        esac
      done < <(grep -oE "${ORG}/${CONTROL_PLANE}[^@]*@[0-9a-f]{40}" <<<"${body:-}" | grep -oE "[0-9a-f]{40}$" | sort -u || true)
    done <<<"$files"
  done
fi

# ------------------------------------------- 6. host-tool assumptions (INFO)
say ""
say "### Host tooling on self-hosted jobs"
# Not a MUST: a tool may legitimately be present on every lane. But `gh` and
# `jq` were BOTH absent from the WSL lanes while present on the Mac, and the
# fleet moved from one to the other -- so any such call is worth a second look.
for r in "${repos[@]}"; do
  branch="$(try "repos/$ORG/$r" | jq -r .default_branch)" || continue
  files="$(try "repos/$ORG/$r/contents/.github/workflows?ref=$branch" | jq -r '.[]?.name' 2>/dev/null || true)"
  [ -z "${files:-}" ] && continue
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    body="$(try "repos/$ORG/$r/contents/.github/workflows/$f?ref=$branch" | jq -r '.content' | base64 -d 2>/dev/null || true)"
    normalise_runs_on "${body:-}" | grep -q "runs-on: \[self-hosted" || continue
    for tool in gh jq yq shellcheck; do
      if grep -qE "^\s+.*[^a-zA-Z-]${tool} (api|pr|run|release|-r|-e|--version)" <<<"$body"; then
        info "\`$r/$f\` runs on self-hosted lanes and invokes \`$tool\`. Confirm every lane provides it."
      fi
    done
  done <<<"$files"
done

say ""
if [ "$must" -eq 0 ]; then
  say "**No must-fix drift.**"
else
  say "**Drift found.** Each MUST FIX above is something inheritance is not covering."
fi
exit "$must"
