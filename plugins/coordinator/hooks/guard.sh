#!/bin/sh
# PreToolUse guard for the coordinator's subagents (Bash only).
# - coordinator:worker may commit on its own branch, but not push, merge, rebase, reset --hard, delete
#   branches or worktrees, tag, or open or merge pull requests.
# - coordinator:reviewer may run only read-only git commands, optionally piped into a text filter.
# Every other caller (the main session, other plugins' agents) passes untouched.
# Exit 2 blocks the call and shows the reason to the agent.

input=$(cat)
case "$input" in
  *'"agent_type"'*'coordinator:'*) ;;
  *) exit 0 ;;
esac

if command -v jq >/dev/null 2>&1; then
  agent=$(printf '%s' "$input" | jq -r '.agent_type // empty')
  cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
else
  agent=$(printf '%s' "$input" | sed -n 's/.*"agent_type"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
  cmd=$input   # no jq: match against the raw JSON, which still holds the command text
fi

# git, with any -C <dir> or -c <key=value> options, then the subcommand.
GIT='(^|[^[:alnum:]_./-])git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+'

deny() { echo "Blocked by the coordinator's guard: $1" >&2; exit 2; }

case "$agent" in
  coordinator:worker)
    printf '%s' "$cmd" | grep -Eq "${GIT}(push|pull|merge|rebase|tag|filter-branch|update-ref|replace)([[:space:]]|\$)" \
      && deny "workers never push, pull, merge, rebase, tag or rewrite history. Commit on your own branch and report; the coordinator publishes."
    printf '%s' "$cmd" | grep -Eq "${GIT}(reset[[:space:]].*--hard|clean[[:space:]].*-[a-zA-Z]*f|branch[[:space:]].*(-D|--delete)|worktree[[:space:]]+(remove|prune|move))" \
      && deny "workers never reset --hard, clean, or delete branches or worktrees. Leave them; the coordinator cleans up."
    printf '%s' "$cmd" | grep -Eq "(^|[^[:alnum:]_-])(gh[[:space:]]+(pr|release)[[:space:]]+(create|merge|edit|close|ready)|az[[:space:]]+repos[[:space:]]+pr)" \
      && deny "workers never open or change pull requests. The coordinator does that after the user's go-ahead."
    exit 0 ;;
  coordinator:reviewer)
    # No command chaining, redirection or substitution; each piped part is read-only git or a text filter.
    printf '%s' "$cmd" | grep -Eq '(;|&&|\|\||>|<|`|\$\()' \
      && deny "the reviewer runs one read-only git command at a time, without ;, &&, ||, redirection or substitution."
    old_ifs=$IFS; IFS='|'
    for part in $cmd; do
      part=$(printf '%s' "$part" | sed 's/^[[:space:]]*//')
      printf '%s' "$part" | grep -Eq "^git([[:space:]]+-[cC][[:space:]]+[^[:space:]]+)*[[:space:]]+(diff|log|show|status|ls-files|rev-parse|merge-base|blame|grep|cat-file)([[:space:]]|\$)" && continue
      printf '%s' "$part" | grep -Eq '^(head|tail|grep|wc|sort|uniq|cut)([[:space:]]|$)' && continue
      IFS=$old_ifs
      deny "the reviewer may run only read-only git commands (diff, log, show, status, ls-files, rev-parse, merge-base, blame, grep, cat-file), optionally piped into head, tail, grep, wc, sort, uniq or cut."
    done
    exit 0 ;;
esac
exit 0
