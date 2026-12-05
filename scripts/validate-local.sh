#!/usr/bin/env bash
#
# Preflight the same checks the CI "Scripts and profiles" job runs, plus optional
# workflow lint when actionlint and/or zizmor are installed locally. Run from
# the repository root before pushing:
#
#   scripts/validate-local.sh
#
# Required tools: bash, shellcheck, jq, ruby (with psych/yaml), node.
# Optional tools: docker (actionlint image), pipx + zizmor.

set -euo pipefail

cd "$(dirname "$0")/.."

# Collect every missing tool before exiting, so one run reports the full
# install list instead of failing again on the next tool after each install.
missing=()
require() {
  command -v "$1" >/dev/null || missing+=("$1")
}

require bash
require shellcheck
require jq
require ruby
require node

if [ "${#missing[@]}" -gt 0 ]; then
  printf '%s is required but not installed\n' "${missing[@]}" >&2
  exit 1
fi

# runner-host/ too, as ci.yml does. The preflight once checked scripts/
# alone, so a runner-host change could pass here and fail in CI.
echo "Shell syntax"
n=0
for f in scripts/*.sh runner-host/*.sh; do bash -n "$f"; n=$((n + 1)); done
echo "  bash -n clean on ${n} scripts"

echo "shellcheck"
shellcheck scripts/*.sh runner-host/*.sh
echo "  shellcheck clean"

echo "Runner host tests"
node --test runner-host/*.test.js
echo "  runner host tests pass"

# ci.yml runs these right after the runner host tests; the preflight once
# skipped them, so a scripts/ change could pass here and fail in CI.
echo "Fleet script tests"
node --test scripts/*.test.js
echo "  fleet script tests pass"

echo "Governance profiles parse and render"
for f in governance/*.json; do jq empty "$f"; done
while read -r repo profile branch _; do
  case "$repo" in ''|'#'*) continue ;; esac
  case "$profile" in
    full|full+tags) pf=governance/ruleset-full.json ;;
    minimal)        pf=governance/ruleset-minimal.json ;;
    *) echo "unknown profile '$profile' for $repo" >&2; exit 1 ;;
  esac
  jq --arg name "Crossroads ${branch} protection" \
     --arg ref "refs/heads/${branch}" \
     '.name = $name | .conditions.ref_name.include = [$ref]' \
     "$pf" | jq empty
done < governance/repositories.txt
echo "  all fleet entries render"

echo "gitleaks pins agree"
scripts/check-gitleaks-pins.sh | sed 's/^/  /'

echo "Composite actions parse"
ruby -ryaml -e 'ARGV.each { |f| YAML.safe_load(File.read(f)) }' actions/*/action.yml
# One file per invocation -- see the matching note in ci.yml: `node --check`
# parses only its first argument and exits 0 on a broken second file.
n=0
for f in actions/*/*.js; do node --check "$f"; n=$((n + 1)); done
echo "  action.yml files parse; ${n} action scripts parse"

echo "Action logic tests"
node --test actions/*/*.test.js
echo "  action logic passes"

if command -v docker >/dev/null; then
  echo "actionlint (docker)"
  docker run --rm -v "${PWD}:/repo" --workdir /repo \
    rhysd/actionlint:1.7.12 -color
  echo "  actionlint clean"
else
  echo "actionlint: skipped (docker not installed)"
fi

if command -v pipx >/dev/null; then
  echo "zizmor (pipx)"
  pipx run zizmor==1.11.0 --min-severity=high .github/workflows/
  echo "  zizmor clean"
else
  echo "zizmor: skipped (pipx not installed)"
fi

echo
echo "validate-local: all required checks passed"
