#!/usr/bin/env bash
# Recheck the original org/repository policy inside each credential-job attempt.
# admit is credential-free; check needs only the dedicated CI Variables reader.
# Never fall back to a job's vars snapshot, a cached output or local gh auth.
set -euo pipefail
reject() { echo "::error::$*" >&2; exit 1; }

policy_operation="${1:-}" kind="${2:-}" mode="${3:-}"
case "$policy_operation" in admit|check) ;; *) reject "Unknown policy operation." ;; esac
case "$kind" in
  branch) variable=BRANCH_CLEANUP_APPLY ;;
  runner) variable=RUNNER_CLEANUP_APPLY ;;
  *) reject "Unknown maintenance operation." ;;
esac
case "$mode" in 0|1) ;; *) reject "Unknown credential mode." ;; esac
[ "${SELECTED_APPLY:-}" = "$mode" ] || reject "Credential mode differs from the authorized ceiling."
[ "${GITHUB_REF:-}" = refs/heads/main ] || reject "Maintenance requires main."
[ "${GITHUB_REPOSITORY:-}" = crossroads-hq/crossroads-ci ] &&
[ "${GITHUB_REPOSITORY_ID:-}" = 1343918015 ] &&
[ "${GITHUB_REPOSITORY_OWNER_ID:-}" = 324063205 ] || reject "Unexpected policy repository identity."

case "${GITHUB_EVENT_NAME:-}" in
  workflow_dispatch)
    [ "$policy_operation" = admit ] && [ "$mode" = 0 ] && [ "${DISPATCH_APPLY:-}" = false ] ||
      reject "Manual maintenance is report-only and cannot use the policy reader."
    printf 'scheduled=false\nmanual=true\n' >> "$GITHUB_OUTPUT"
    exit 0
    ;;
  schedule)
    [ "${DISPATCH_APPLY:-}" = null ] || reject "Scheduled maintenance must not carry a manual input."
    [ "${POLICY_IDENTITY_ID_SET:-}" = true ] || reject "The maintenance policy identity is not configured."
    ;;
  *) reject "Unsupported maintenance event." ;;
esac
if [ "$policy_operation" = admit ]; then
  printf 'scheduled=true\nmanual=false\n' >> "$GITHUB_OUTPUT"
  exit 0
fi

[ "${POLICY_APP_SLUG:-}" = crossroads-ci-maintenance-policy-reader ] || reject "Unexpected maintenance policy App."
[ -n "${GH_TOKEN:-}" ] || reject "The maintenance policy token is unavailable."
GH="${GH:-gh}"
command -v "$GH" >/dev/null || reject "gh CLI is required."
command -v jq >/dev/null || reject "jq is required."

variables() {
  local out
  # Fixed host/path, GET only, no cache or conditional-response fallback.
  out="$("$GH" api --hostname github.com --method GET --paginate --slurp \
    -H 'Cache-Control: no-cache' "repos/crossroads-hq/crossroads-ci/actions/$1?per_page=30" </dev/null 2>/dev/null)" || return 1
  jq -cse '
    def uint: type == "number" and . >= 0 and . <= 9007199254740991 and floor == .;
    if length == 1 and (.[0] | type == "array" and length > 0)
    then .[0] else error("envelope") end
    | if all(.[]; type == "object" and (.total_count | uint) and (.variables | type == "array"))
      then . else error("page") end
    | length as $pages | .[0].total_count as $total
    | if all(.[]; .total_count == $total and
        ((.variables | length) > 0 or ($pages == 1 and $total == 0)))
      then [.[].variables[]] else error("pages") end
    | if all(.[]; type == "object" and
        (.name | type == "string" and test("^[A-Za-z_][A-Za-z0-9_]*$")) and
        (.value | type == "string")) then . else error("variable") end
    | if length == $total and (unique_by(.name | ascii_upcase) | length) == $total
      then . else error("coverage") end
  ' <<<"$out" 2>/dev/null
}
repo="$(variables variables)" || reject "Cannot read current repository policy in full."
org="$(variables organization-variables)" || reject "Cannot read current organization policy in full."
# Resolve within each validated scope. A present empty repository value shadows
# org true. Keep the JSON encoding so trailing newlines cannot turn into true.
current="$(jq -cn --arg name "$variable" --argjson repo "$repo" --argjson org "$org" '
  ($repo | map(select((.name | ascii_upcase) == $name))) as $r
  | ($org | map(select((.name | ascii_upcase) == $name))) as $o
  | if ($r | length) == 1 then $r[0].value
    elif ($o | length) == 1 then $o[0].value else null end
')" || reject "Cannot resolve current maintenance policy."
case "$current" in
  '"true"') ;; # A valid opt-in cannot raise the original credential ceiling.
  '"false"'|'""'|null)
    [ "$mode" = 0 ] || reject "Current policy no longer authorizes scheduled apply."
    ;;
  *) reject "Current maintenance policy is malformed." ;;
esac
printf 'authorized=true\n' >> "$GITHUB_OUTPUT"
