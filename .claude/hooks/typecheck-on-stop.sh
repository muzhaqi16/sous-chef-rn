#!/usr/bin/env bash
# Stop: when this session edited TypeScript, run `npm run typecheck` and refuse
# the stop (exit 2) on failure. `stop_hook_active` lets the second stop through,
# so a failure that belongs to a parallel session cannot trap the agent.
set -uo pipefail

input=$(cat)
[ "$(jq -r '.stop_hook_active // false' <<<"$input")" = "true" ] && exit 0

session=$(jq -r '.session_id // "unknown"' <<<"$input")
root=${CLAUDE_PROJECT_DIR:-$(pwd)}
edited="$root/node_modules/.cache/claude-hooks/$session.edited"
[ -s "$edited" ] || exit 0

cd "$root" || exit 0
if ! out=$(npm run --silent typecheck 2>&1); then
  {
    echo "npm run typecheck fails after this session's TypeScript edits. Fix the errors in files you edited:"
    sort -u "$edited" | sed "s|^$root/|  |"
    echo
    echo "$out" | grep -E "error TS" | head -40
  } >&2
  exit 2
fi
rm -f "$edited"
exit 0
