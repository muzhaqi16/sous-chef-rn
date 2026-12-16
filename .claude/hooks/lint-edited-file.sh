#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit): lint the file an agent just wrote and hand
# the findings back (exit 2), so a violation is fixed in the same turn instead
# of surfacing at pre-commit. Also records the file for typecheck-on-stop.sh,
# and in this turn's record (keyed by prompt_id) for the review Stop hook.
set -uo pipefail

input=$(cat)
file=$(jq -r '.tool_input.file_path // .tool_response.filePath // empty' <<<"$input")
session=$(jq -r '.session_id // "unknown"' <<<"$input")
prompt=$(jq -r '.prompt_id // "unknown"' <<<"$input")
root=${CLAUDE_PROJECT_DIR:-$(pwd)}

case "$file" in
  "$root"/*) ;;
  *) exit 0 ;;
esac
[ -f "$file" ] || exit 0
cd "$root" || exit 0

# The review takes every file the turn edits, whatever its type; one git
# ignores (a generated file, local notes) is no part of a change.
state="$root/node_modules/.cache/claude-hooks"
mkdir -p "$state"
find "$state" -maxdepth 1 -name "$session.*.review" ! -name "$session.$prompt.review" -delete
if ! git check-ignore -q "$file"; then
  grep -qxF "$file" "$state/$session.$prompt.review" 2>/dev/null ||
    echo "$file" >>"$state/$session.$prompt.review"
fi

case "$file" in
  *.generated.ts) exit 0 ;;
  *.ts | *.tsx | *.js | *.mjs | *.graphql) ;;
  *) exit 0 ;;
esac
case "$file" in
  *.ts | *.tsx) echo "$file" >>"$state/$session.edited" ;;
esac

report=$(node --max-old-space-size=6144 node_modules/eslint/bin/eslint.js \
  --cache --format json "$file" 2>/dev/null)

# ESLint reports an ignored file as a warning; only real findings count.
findings=$(node -e '
  const results = JSON.parse(process.argv[1] || "[]");
  const lines = [];
  for (const r of results)
    for (const m of r.messages) {
      if (!m.ruleId && /^File ignored/.test(m.message)) continue;
      lines.push(`${r.filePath}:${m.line}:${m.column}  ${m.ruleId ?? "parse"}  ${m.message}`);
    }
  process.stdout.write(lines.join("\n"));
' "$report")

if [ -n "$findings" ]; then
  {
    echo "ESLint findings in the file just edited (every rule blocks; fix each at its defect, and disable a rule only as docs/rules/README.md allows):"
    echo "$findings"
  } >&2
  exit 2
fi
exit 0
