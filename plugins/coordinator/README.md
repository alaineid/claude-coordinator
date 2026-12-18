# coordinator

A Claude Code plugin that takes a batch of tickets, or an epic, and splits the work into groups that don't touch the same files. Given an epic, it picks the child tickets that are ready and won't conflict, and saves the rest for a later run. It runs each group in its own worker, all at the same time. Each worker has its own git worktree and branch. Each worker runs on Haiku, Sonnet, Opus or Fable, picked by how much judgment the hardest part of its work needs, at an effort level picked by how well tests would catch its mistakes. Most work goes to Sonnet or Opus; Fable is kept for work Opus can't do. The coordinator checks every result itself. After you approve, it opens one pull request per group, ready for review.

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
/coordinator:coordinate AB#4512
/coordinator:coordinate PROJ-80 --max 5 --sessions
/coordinator:coordinate
```

You can also paste ticket text after the command. `AB#4512` and `PROJ-80` are epics here. The bare command uses the epic or tickets you've been discussing in the session. See "Epics" below.

- `--max N`: the most tickets in one run (default 8 for an epic, no limit for a list of tickets).
- `--parallel N`: the most workers running at once (default 4).
- `--cap <tier>`: the highest tier any group may get, `light`, `standard`, `heavy` or `max` (default `max`). For example, `--cap heavy` never uses Fable.
- `--base <branch>`: the branch the work starts from (default: the branch checked out).
- `--target <branch>`: the branch the PRs go to. By default: the branch your CLAUDE.md or CONTRIBUTING names, else `--base`, else the checked-out branch if work gets merged into it (the default branch, `develop`, `release/*`), else the default branch. A session or feature branch such as `claude/…` is never a target.
- `--sessions`: run each group as its own Claude Code session that you can open, watch and type into, instead of a subagent. See "Sessions instead of subagents".

What happens:

1. **Preflight:** checks the repository, the base branch and the PR target. Works out the git host from the `origin` remote, and finds the build and test commands.
2. **Tickets:** loads each ticket from its tracker. For an epic, it loads the epic's child tickets and their dependencies. A ticket that already has a branch or open PR is in flight, whatever the branch's naming scheme: it looks for the ticket's id in branch names, PRs and linked work.
3. **Triage:** for an epic, picks the wave of tickets to run (see "Epics"). Finds the files each ticket will change, and the steps it needs in a shared environment (see "Shared environments"). Groups tickets that share files or depend on each other, then scores each group and picks its tier, model and effort. Tickets too vague to build, or that need a decision, are left out with a reason.
4. **You approve the plan.** Nothing starts before that. Approving it also lets the coordinator move the tickets to started and set up the PRs to close them (see "Ticket states").
5. **Workers:** each group gets a worker in its own worktree and branch, up to `--parallel` at once. Branches follow your repo's naming rule if its CLAUDE.md or CONTRIBUTING sets one, else `coord/<ticket>-<title>`. As each worker starts, its tickets move to started.
6. **Checks:** the coordinator confirms every branch's commits, reruns the build and tests itself, and reads the diff. It also checks the branch stayed in its files and doesn't conflict with the others. A group that fails gets one retry, one tier up.
7. **You choose what to publish.** If you want, it runs the shared-environment steps first. Then it pushes the branches you pick and opens PRs, ready for review, that link the tickets and close them on merge.
8. **Summary:** one line per group, with how each ticket will close and any environment steps still to run. It offers to post the PR links on the tickets, to move tickets of failed groups back, and to remove the worktrees.

## Sessions instead of subagents

By default each worker is a subagent. You see it only through the coordinator, but it can run on any model and effort, works the same in the CLI and the desktop app, and the coordinator gets its report back to check, retry once a tier up and publish in the same run.

With `--sessions`, each group runs as its own session instead, so you can watch and steer it:

| Where you run it | Each group runs as | Limits |
|---|---|---|
| Claude desktop app | A session in the sidebar, in its own worktree | Only on the coordinator's model family or a cheaper one, at or below its effort. A group that needs more (Fable, say, under an Opus coordinator) runs as a subagent, and the plan says so. |
| A terminal with tmux | A `claude` session in its own tmux window. If you're not already in tmux, the coordinator starts a detached tmux session and tells you to `tmux attach -t coord-<repo>`. | None on model or effort. Tell the coordinator when they're done. |
| A terminal without tmux | A command per group for you to run | The same. |

Each session asks for permissions like any session, so one may be waiting on you rather than working. Sessions aren't retried automatically. For a group that fails, the coordinator offers to send the failure to its session, and you can switch that session to a bigger model first.

## Ticket states

When a group's worker starts, the coordinator moves its tickets to the tracker's started state. Each PR is set up to close its tickets when it merges. The plan lists both, and approving the plan approves them. Tickets already started or further along stay as they are.

| Tracker | Started | Closed on merge |
|---|---|---|
| Azure DevOps, PR on Azure DevOps Repos | The type's In Progress state (Active, Committed, In Progress or Doing) | Work items linked to the PR, with "transition work items" set for completion |
| Azure DevOps, PR on GitHub | Same | `Fixes AB#123` in the PR (the Azure Boards app moves it) |
| Jira | The "In Progress" transition | Only if your site has an automation rule for merged PRs; otherwise by hand |
| GitHub Issues | No started state; nothing changes | `Fixes #123` in the PR |

GitHub, and the Azure Boards app on GitHub, close on merge only into the default branch. If your repo's CLAUDE.md sets its own way, such as a `Developed: #123` line in the PR or a state name, the coordinator follows that.

## Shared environments

Some tickets need steps outside the repository: deploying or registering to a DEV or test environment, exporting from it, testing against it, or reading its secrets. Workers never take those steps, even when the repo's CLAUDE.md says to. Other people use the same environment, and two workers deploying at once overwrite each other. A worker builds and tests locally, then lists the steps it left.

Those steps run after the publish step, only if you say so. Sharing an environment is not a conflict: groups that change different units in it, such as a table each or a Function App each, deploy in any order. Order matters only when two groups replace the same unit, such as one plug-in assembly, one solution or one app bundle. Each branch holds only its own work, so the second deploy removes the first group's work from the environment. Those groups still build side by side, but their deploys run one at a time, each checked before the next. When a step produces files that get committed, such as a solution export, the second group's step waits until the first group is merged, so its export includes both. The plan and the summary list every such step.

## Epics

Give it one epic and it works out which of the epic's tickets to run now. A single item counts as an epic when it has child tickets:

| Tracker | Epic | Its tickets | "Waits on" comes from |
|---|---|---|---|
| Azure DevOps | An Epic or Feature | Child User Stories, PBIs and Bugs (through Features, for an Epic) | Predecessor links |
| Jira | An Epic | Issues with `parent = KEY` (`"Epic Link" = KEY` on Server or Data Center) | "is blocked by" links |
| GitHub | An issue with sub-issues or a task list of issues, or a milestone | The sub-issues, linked issues or milestone issues | "Blocked by" relationships |
| Pasted | Epic text that lists its tickets | Those tickets | The text |

On any tracker, "depends on #12" or "blocked by PROJ-7" in a ticket's text counts too.

From the epic's tickets it picks a **wave**:

1. **Sets aside** tickets that are done, in progress under someone else, already in a branch or PR, waiting on a ticket that isn't done, or too vague to build.
2. **Takes the rest in the epic's order** (backlog order, rank, or sub-issue order) and finds the files each one will change.
3. **Adds each one to the wave** if its files don't overlap the wave's. A ticket that needs another wave ticket's change joins that ticket's group. Any other ticket that overlaps waits for a later wave, and the plan says why ("overlaps PROJ-12 in `src/auth/session.ts`").
4. **Stops** at `--max` tickets (8 by default).

The plan lists the wave, then every ticket that waits or was set aside, with its reason. You can move tickets in or out before anything starts.

When this wave's PRs are merged, pull the base and run the same command again for the next wave. Work merged into the base counts as done even before the tracker catches up, so tickets that waited on it become ready.

With no argument, `/coordinator:coordinate` uses the session's conversation: the epic or tickets you've been discussing. It says which one it picked, or asks if it isn't clear.

## Ticket sources and git hosts

The plugin uses the first tool available in your session:

| For | Uses |
|---|---|
| Azure DevOps work items | An Azure DevOps MCP server, else `az boards` (the `azure-devops` extension for `az`) |
| Jira issues | An Atlassian or Jira MCP server, else `acli` or `jira` (jira-cli) |
| GitHub issues | `gh` (a recent version for sub-issues and "blocked by"; older ones fall back to `gh api`) |
| PRs on GitHub | `gh` |
| PRs on Azure DevOps Repos | An Azure DevOps MCP server, else `az repos` |

You sign in to each tool yourself (`gh auth login`, `az login`, connecting the MCP server in Claude). If nothing can reach a tracker, the coordinator asks you to paste the ticket text.

## How it picks the model and effort

The model and the effort are picked separately. The model is how capable a worker must be to get the hardest part right. The effort is how much it thinks at each step. Size picks neither: a big group of routine work is routine work that takes longer. Nothing is added up into a total.

**The models:**

| Tier | Model | What it does well | Gets | Price per million tokens, in / out |
|---|---|---|---|---|
| Light | Haiku 5.5 | Fast and cheap; follows exact instructions, weak at judgment | Changes that leave behavior unchanged: docs, copy, config values, renames, typos | $0.10 / $0.50 |
| Standard | Sonnet 5.5 | Everyday coding and long agentic work, when the approach is clear or there's a pattern to follow | Most tickets: features in a module or a few, endpoints, screens from existing components, bug fixes with a known cause, tests | $2 / $10 |
| Heavy | Opus 5.5 | Judgment: designing an approach, finding root causes, keeping invariants across modules, care with security and data | A real design decision, a new subsystem, tricky logic, high stakes | $4 / $20 |
| Max | Fable 5.2 | The strongest model, for problems at the edge of what any model can do; long, slow turns | Almost nothing up front: mostly the retry for work Opus failed | $8 / $40 |

**The effort levels:**

| Effort | What changes | For |
|---|---|---|
| low | Few tool calls, little deliberation | Mechanical edits |
| medium | Routine implementation, ordinary checks | Clear changes that tests will check |
| high | Thinks through the design and edge cases | Judgment work |
| xhigh | Much more reasoning per step; slower and noticeably costlier | Hard work where a missed edge case would slip past the tests |
| max | No limit | Only if you set it at the plan checkpoint |

**What it looks at.** It notes six things about each group, 0, 1 or 2, from the code. They show in the plan, so you can see why a group got its model:

| Point | 0 | 1 | 2 |
|---|---|---|---|
| Size | One file, a small change | A few files in one module, or 2 tickets | Several modules or layers, or 3+ tickets |
| Clarity | The exact change is given | Goal clear, and the code shows how | A design decision with real trade-offs left open |
| Risk | Docs, tests, copy, config values | Ordinary logic | Security, money, data or schema migrations, public APIs, hot paths |
| Novelty | Copies an existing pattern | Adapts a pattern, or uses a well-known library the standard way | A new subsystem or pattern later work will build on |
| Test safety net | Good, fast tests | Some tests | None, or hard to test |
| Difficulty | Mechanical | Ordinary logic | Concurrency, algorithms, unknown-cause bugs, cross-cutting refactors |

**The model**, first rule that fits:
1. **Haiku** when the change leaves what the code does unchanged, with size, clarity and risk all 0. Haiku never gets a behavior change.
2. **Fable** only when it expects Opus at `xhigh` to fail: no approach is known at all, or earlier attempts failed. The plan says why. Almost no group qualifies up front.
3. **Opus** when difficulty, clarity or novelty is 2, or risk is 2. Risky work that is exact, copies a pattern and has good tests can stay on Sonnet.
4. **Sonnet** for everything else. Most groups end up on Sonnet or Opus.

**The effort:** Haiku starts at `low`, Sonnet at `medium`, Opus and Fable at `high`. It goes up one step when the test safety net is 2, since careful reasoning is then the only check, and a Sonnet group with risk 2 goes to `high`. It never goes above `xhigh` on its own, and Fable stays at `high` because its gains above that are uneven. `max` is never chosen automatically.

**Retries:** a failed group is retried once, one tier up: Haiku to Sonnet, Sonnet to Opus, Opus to Fable. That retry is where Fable is normally used. A Haiku worker that finds the work isn't mechanical stops and asks for a bigger model.

`--cap` is the ceiling, and a capped group is marked in the plan. The plan shows each group's points and the rule behind its model and effort, and you can change any of them before it starts.

The coordinator itself always runs on Opus, whatever model your session uses, because these choices take judgment: in testing, a coordinator on Sonnet sent a behavior change to Haiku. To run it on Fable instead, change `model: opus` at the top of `skills/coordinate/SKILL.md`.

Higher effort also uses more tokens. On a subscription, the prices show up as usage limits rather than charges.

To change the rules or the model for a tier, edit step 3 of `skills/coordinate/SKILL.md`. Models: `haiku`, `sonnet`, `opus`, `fable`. Effort: `low`, `medium`, `high`, `xhigh`, `max`.

## What it never does

- Push to the base branch, merge a PR, force-push, delete a branch or rewrite history.
- Change anything before you approve the plan: until then it only reads. No installs, edits or branches. If a tool the tests need is missing, the plan says so.
- Push or open a PR before you say which branches to publish.
- Change a ticket beyond what the approved plan lists (started when work begins, closed on merge) without your yes.
- Let a worker deploy to, export from, test against or read secrets for a shared environment. Those steps run only with your yes.
- Put secrets in a worker brief, a command line, a commit or a PR.

## Good to know

- Workers start from the last commit on the base branch, so they don't see uncommitted changes. The coordinator warns you about them.
- Workers read your CLAUDE.md files like any session, so your rules apply to them, such as building with zero warnings before a commit. Two kinds of rules are left to the coordinator: changes to tickets, and steps in a shared environment.
- "No conflicts" is a prediction from the files the coordinator expects each ticket to change. If two branches end up touching the same file, the coordinator reports whether they conflict.
- Claude Code keeps a worktree that has changes until its periodic cleanup. The coordinator offers to remove the ones it pushed. Their branches stay.
- Every worker is a full session's worth of usage, and Fable workers cost the most. `--parallel`, `--cap` and the plan checkpoint are how you control that.
