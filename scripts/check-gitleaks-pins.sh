#!/usr/bin/env bash
#
# Fail when the workflows that install gitleaks disagree on its version or
# checksum. _supply-chain.yml (the blocking PR-time scan) and _secret-sweep.yml
# (the daily sweep of every branch) each download the same pinned binary; a
# bump to one alone would leave the two scans on different rule sets, and a
# finding fixed for one could still fail the other. Run by ci.yml's "Scripts
# and profiles" job and by scripts/validate-local.sh:
#
#   scripts/check-gitleaks-pins.sh
#
# Each listed file must set GITLEAKS_VERSION and GITLEAKS_SHA256 exactly once,
# so a rename or a refactor cannot make the check pass by matching nothing.

set -euo pipefail

cd "$(dirname "$0")/.."

files=(
  .github/workflows/_supply-chain.yml
  .github/workflows/_secret-sweep.yml
)

fail=0
# value KEY FILE: print the single value of `KEY: value` in FILE, or fail.
value() {
  local key=$1 file=$2 found
  found=$(sed -n "s/^[[:space:]]*${key}:[[:space:]]*\([^[:space:]#]*\).*/\1/p" "$file")
  if [ "$(printf '%s' "$found" | grep -c .)" != 1 ]; then
    echo "${file}: expected exactly one ${key}, found $(printf '%s' "$found" | grep -c . || true)" >&2
    return 1
  fi
  printf '%s\n' "$found"
}

for key in GITLEAKS_VERSION GITLEAKS_SHA256; do
  first=""
  for f in "${files[@]}"; do
    if [ ! -f "$f" ]; then
      echo "${f}: missing" >&2
      fail=1
      continue
    fi
    v=$(value "$key" "$f") || { fail=1; continue; }
    if [ -z "$first" ]; then
      first=$v
      first_file=$f
    elif [ "$v" != "$first" ]; then
      echo "${key} differs: ${first_file} has ${first}, ${f} has ${v}. Bump both together." >&2
      fail=1
    fi
  done
done

if [ "$fail" != 0 ]; then
  exit 1
fi
echo "gitleaks version and checksum match in ${#files[@]} workflows"
