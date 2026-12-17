# coordinator

A Claude Code plugin that takes a batch of tickets and splits them into groups that don't touch the same files. It runs each group in its own worker, all at the same time. Each worker has its own git worktree and branch. It runs on Haiku, Sonnet, Opus or Fable at an effort level picked from a score of the group's size, clarity, risk, novelty, test coverage and difficulty. The coordinator checks every result itself. After you approve, it opens one draft pull request per group.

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
/coordinator:coordinate PROJ-88 PROJ-91 PROJ-97 --parallel 3
/coordinator:coordinate #42 #57 --base develop --cap heavy
/coordinator:coordinate my active bugs in the current sprint
/coordinator:coordinate tickets.md
```

You can also paste ticket text after the command.

- `--parallel N`: the most workers running at once (default 4).
- `--cap <tier>`: the highest tier any group may get, `light`, `standard`, `heavy` or `max` (default `max`). For example, `--cap heavy` never uses Fable.
- `--base <branch>`: the branch the work starts from and the PRs target (default: the branch checked out).

What happens:

1. **Preflight:** checks the repository and the base branch. Works out the git host from the `origin` remote, and finds the build and test commands.
2. **Tickets:** loads each ticket from its tracker.
3. **Triage:** finds the files each ticket will change. Groups tickets that share files or depend on each other, then scores each group and picks its tier, model and effort. Tickets too vague to build, or that need a decision, are left out with a reason.
4. **You approve the plan.** Nothing starts before that.
5. **Workers:** each group gets a worker in its own worktree and branch (`coord/<ticket>-<title>`), up to `--parallel` at once.
6. **Checks:** the coordinator confirms every branch's commits, reruns the build and tests itself, and reads the diff. It also checks the branch stayed in its files and doesn't conflict with the others. A group that fails gets one retry, one tier up.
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

## How it picks the model and effort

The coordinator scores each group 0, 1 or 2 on six points, from what it reads in the code:

| Point | 0 | 1 | 2 |
|---|---|---|---|
| Size | One file, a small change | A few files in one module, or 2 tickets | Several modules or layers, or 3+ tickets |
| Clarity | The exact change is given | Goal clear, approach open | Gaps the code can answer, or a technical design decision |
| Risk | Docs, tests, copy, config values | Ordinary logic | Security, money, data or schema migrations, public APIs, hot paths |
| Novelty | Copies an existing pattern | Adapts a pattern | No precedent in the repo |
| Test safety net | Good, fast tests | Some tests | None, or hard to test |
| Difficulty | Mechanical | Ordinary logic | Concurrency, algorithms, unknown-cause bugs, cross-cutting refactors |

The total (0 to 12) picks the tier:

| Total | Tier | Model | Base effort | Typical work |
|---|---|---|---|---|
| 0–2 | Light | Haiku 5.5 | low | Typos, copy, config values, renames, docs |
| 3–5 | Standard | Sonnet 5.5 | medium | A bug fix or small feature in one module |
| 6–8 | Heavy | Opus 5.5 | high | Cross-module changes, security-sensitive code, tricky logic |
| 9–12 | Max | Fable 5.2 | high | Risky, unclear, cross-cutting work with little test coverage |

Rules that override the total:
- Light only for changes that leave what the code does unchanged (docs, copy, config values, renames, typos), with size, clarity and risk all 0. Haiku never gets a behavior change, or anything ambiguous or risky.
- Risk 2 means at least Heavy. Risk 2 with clarity 2 means Max.
- Max is for broad or open-ended work. Small but hard work (size and clarity below 2) gets Heavy at one step more effort instead of Fable.
- Effort goes up one step (to at most `xhigh`) when clarity or the test safety net scores 2.
- `max` effort is never chosen automatically. Set it on a group at the plan checkpoint if you want it.
- `--cap` is the ceiling. A capped group is marked in the plan.
- A failed group is retried once, one tier up. A Light worker that finds the work isn't mechanical stops and asks for a bigger model.

The plan shows each group's scores and why it got its tier, and you can change any group's tier, model or effort before it starts.

The coordinator itself always runs on Opus, whatever model your session uses, because scoring takes judgment: in testing, a coordinator on Sonnet sent a behavior change to Haiku. To run it on Fable instead, change `model: opus` at the top of `skills/coordinate/SKILL.md`.

Price per million tokens (input / output): Haiku 5.5 $0.10 / $0.50, Sonnet 5.5 $2 / $10, Opus 5.5 $4 / $20, Fable 5.2 $8 / $40. Higher effort also uses more tokens. On a subscription, these show up as usage limits rather than charges.

To change the rubric, the thresholds or the model for a tier, edit step 3 of `skills/coordinate/SKILL.md`. Models: `haiku`, `sonnet`, `opus`, `fable`. Effort: `low`, `medium`, `high`, `xhigh`, `max`.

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
- Every worker is a full session's worth of usage, and Fable workers cost the most. `--parallel`, `--cap` and the plan checkpoint are how you control that.
