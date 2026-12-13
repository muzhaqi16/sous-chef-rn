#!/usr/bin/env bash
# PreToolUse (Bash): refuse commands that skip the git hooks. Pre-commit and
# pre-push are where lint, typecheck and the whole-tree gates run locally.
set -uo pipefail

# Quoted text (a commit message) is dropped so a `-n` inside it cannot match;
# a quoted HUSKY value is checked on the raw command.
raw=$(jq -r '.tool_input.command // empty')
cmd=$(sed -E "s/\"[^\"]*\"//g; s/'[^']*'//g" <<<"$raw")

# The subcommand is the first word after `git` and its global options
# (`-c key=value`, `-C path`, `--flag[=value]`), so `git log --grep commit -n 5`
# is not a commit.
subcommand='\bgit((\s+-[cC]\s+\S+)|(\s+--?[A-Za-z][A-Za-z-]*(=\S+)?))*\s+'

if grep -Eq '(^|[^A-Za-z0-9_])HUSKY=0([^A-Za-z0-9_]|$)' <<<"$cmd" ||
  grep -Eq "(^|[^A-Za-z0-9_])HUSKY=[\"']0[\"']" <<<"$raw" ||
  grep -Eq '\bgit\b[^;&|]*\s--no-verify\b' <<<"$cmd" ||
  # `-n` is --no-verify only for commit and am (`git <cmd> -h`); push's is
  # --dry-run, merge's and rebase's --no-stat, cherry-pick's --no-commit.
  grep -Eq "${subcommand}(commit|am)\b[^;&|]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)" <<<"$cmd" ||
  grep -Eq 'core\.hooksPath' <<<"$cmd"; then
  echo "Blocked: this command bypasses the git hooks (--no-verify / commit -n / HUSKY=0 / core.hooksPath). Fix the failing check instead." >&2
  exit 2
fi
exit 0
