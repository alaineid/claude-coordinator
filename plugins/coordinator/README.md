# coordinator

A Claude Code plugin that takes a batch of tickets and splits them into groups that don't touch the same files. It runs each group in its own worker, all at the same time. Each worker has its own git worktree and branch, and runs on Sonnet or Opus depending on how hard its group is. The coordinator checks every result itself. After you approve, it opens one draft pull request per group.

## Where it works

Claude Code: the CLI and the Code tab of the Claude desktop app. Both use the same installed plugins. It does not work in regular Claude chat, and cloud sessions don't load plugins installed on your machine.

## Install

From GitHub:

```bash
claude plugin marketplace add git@github.com:alaineid/claude-coordinator.git
```

```bash
claude plugin install coordinator@claude-coordinator
```

The same works inside a session with `/plugin marketplace add …` and `/plugin install …`. Start a new session afterwards. Anyone with access to the repository can install it the same way.

To pick up a new version pushed to the repository, run `claude plugin marketplace update claude-coordinator`, then `claude plugin update coordinator@claude-coordinator`, then start a new session. A change arrives only if its `"version"` in `.claude-plugin/plugin.json` was raised. See "Releasing a change" in the repository README.

To work on the plugin from a local clone, add the clone's folder as the marketplace instead: `claude plugin marketplace add /path/to/claude-coordinator`.

To try it once without installing it:

```bash
claude --plugin-dir /path/to/claude-coordinator/plugins/coordinator
```

## Use

Open a session in the repository the tickets are for, check out the branch to start from, and run:

```
/coordinator:coordinate AB#1234 AB#1240 AB#1251
/coordinator:coordinate PROJ-88 PROJ-91 PROJ-97 --max 3
/coordinator:coordinate #42 #57 --base develop
/coordinator:coordinate my active bugs in the current sprint
/coordinator:coordinate tickets.md
```

You can also paste ticket text after the command.

- `--max N`: the most workers running at once (default 4).
- `--base <branch>`: the branch the work starts from and the PRs target (default: the branch checked out).

What happens:

1. **Preflight:** checks the repository and the base branch. Works out the git host from the `origin` remote, and finds the build and test commands.
2. **Tickets:** loads each ticket from its tracker.
3. **Triage:** finds the files each ticket will change. Groups tickets that share files or depend on each other, and picks a tier per group. Tickets too vague to build, or that need a decision, are left out with a reason.
4. **You approve the plan.** Nothing starts before that.
5. **Workers:** each group gets a worker in its own worktree and branch (`coord/<ticket>-<title>`), up to `--max` at once.
6. **Checks:** the coordinator confirms every branch's commits, reruns the build and tests itself, and reads the diff. It also checks the branch stayed in its files and doesn't conflict with the others. A group that failed on Sonnet gets one retry on Opus.
7. **You choose what to publish.** It pushes the branches you pick and opens draft PRs that link the tickets.
8. **Summary:** one line per group. It offers to post the PR links on the tickets and to remove the worktrees.

## Ticket sources and git hosts

The plugin uses the first tool available in your session:

| For | Uses |
|---|---|
| Azure DevOps work items | An Azure DevOps MCP server, else `az boards` (the `azure-devops` extension for `az`) |
| Jira issues | An Atlassian or Jira MCP server, else `acli` or `jira` (jira-cli) |
| GitHub issues | `gh` |
| PRs on GitHub | `gh` |
| PRs on Azure DevOps Repos | An Azure DevOps MCP server, else `az repos` |

You sign in to each tool yourself (`gh auth login`, `az login`, connecting the MCP server in Claude). If nothing can reach a tracker, the coordinator asks you to paste the ticket text.

## Tiers

| Tier | Worker | Model and effort | For |
|---|---|---|---|
| Standard | `coordinator:worker` | Sonnet, medium | Clear scope, one module, an existing pattern to follow |
| Heavy | `coordinator:heavy-worker` | Opus, high | Changes across modules, public API or schema changes, concurrency, security, unclear requirements, retries |

To change the model or effort of a tier, edit `model:` and `effort:` at the top of `agents/worker.md` or `agents/heavy-worker.md`. Models: `haiku`, `sonnet`, `opus`, `fable`. Effort: `low`, `medium`, `high`, `xhigh`, `max`. To change which tickets go where, edit the tier table in `skills/coordinate/SKILL.md` (step 3), and update the model names in that table if you changed them.

## What it never does

- Push to the base branch, merge a PR, force-push, delete a branch or rewrite history.
- Push or open a PR before you say which branches to publish.
- Change a ticket (state, fields, comments) without your yes.
- Put secrets in a worker brief, a command line, a commit or a PR.

## Good to know

- Workers start from the last commit on the base branch, so they don't see uncommitted changes. The coordinator warns you about them.
- Workers read your CLAUDE.md files like any session, so your rules apply to them, such as building with zero warnings before a commit.
- "No conflicts" is a prediction from the files the coordinator expects each ticket to change. If two branches end up touching the same file, the coordinator reports whether they conflict.
- Claude Code keeps a worktree that has changes until its periodic cleanup. The coordinator offers to remove the ones it pushed. Their branches stay.
- Every worker is a full session's worth of usage, and Opus workers cost the most. `--max` and the tiers are how you control that.
