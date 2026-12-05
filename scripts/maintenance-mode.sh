#!/usr/bin/env bash
# Select a mode before entering the job that can access maintenance credentials.
# Manual runs are report-only: ref protection is not operator authorization.
# DISPATCH_APPLY is toJSON(inputs.apply), so missing/string values fail closed.
# Scheduled deletion retains its existing explicit repository-variable opt-in.
set -euo pipefail

reject() { echo "::error::$*" >&2; exit 1; }

[ "${GITHUB_REF:-}" = "refs/heads/main" ] || reject "Maintenance requires main."

case "${GITHUB_EVENT_NAME:-}" in
  workflow_dispatch)
    [ "${DISPATCH_APPLY:-}" = "false" ] ||
      reject "Manual maintenance is report-only; apply must be false."
    apply=0
    ;;
  schedule)
    [ "${DISPATCH_APPLY:-}" = "null" ] ||
      reject "Scheduled maintenance must not carry a manual apply input."
    case "${SCHEDULE_APPLY:-}" in
      true) apply=1 ;;
      false|'') apply=0 ;;
      *) reject "Unknown scheduled maintenance mode; expected true, false, or unset." ;;
    esac
    ;;
  *) reject "Unsupported maintenance event." ;;
esac

printf 'apply=%s\n' "$apply" >> "$GITHUB_OUTPUT"
