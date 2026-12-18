# coordinator

A Claude Code plugin that takes a batch of tickets, or an epic, and splits the work into groups that don't touch the same files. Given an epic, it picks the child tickets that are ready and won't conflict, and saves the rest for a later run. It runs each group in its own worker, all at the same time. Each worker has its own git worktree and branch.

Each group gets the model its hardest part needs: Sonnet for most work, Opus when the code itself is hard, Haiku for changes that don't alter behavior, and Fable only after Opus has failed. When the hard part is a design decision, Opus plans it and Sonnet builds it. A risky change doesn't get a bigger builder; it gets an independent review. The coordinator decides pass or fail from the exit codes of checks it runs itself, and diagnoses a failure before it retries. After you approve, it opens one pull request per group, ready for review.

It also routes your everyday chat: for each prompt you type, a quick Haiku call picks Haiku, Sonnet or Opus and an effort level, and the prompt runs there. See "Chat routing".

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
- `--review <policy>`: `risk` (default) reviews groups whose risk is critical (on Opus) or elevated (on Sonnet); `always` reviews every group; `off` reviews none, and marks critical groups unreviewed.
- `--sessions`: run each group as its own Claude Code session that you can open, watch and type into, instead of a subagent. See "Sessions instead of subagents". Without it, the coordinator never starts sessions.

What happens:

1. **Preflight:** checks the repository, the base branch and the PR target. Works out the git host from the `origin` remote, and finds the build and test commands.
2. **Tickets:** loads each ticket from its tracker. For an epic, it loads the epic's child tickets and their dependencies. A ticket that already has a branch or open PR is in flight, whatever the branch's naming scheme: it looks for the ticket's id in branch names, PRs and linked work.
3. **Triage:** for an epic, picks the wave of tickets to run (see "Epics"). Haiku explorers find the files each ticket will change, the tests around them, and the steps it needs in a shared environment (see "Shared environments"). It groups tickets that share files or depend on each other, then picks each group's model, effort and risk, and whether it gets an Opus plan and a review. Tickets too vague to build, or that need a decision, are left out with a reason.
4. **You approve the plan.** Nothing starts before that. Approving it also lets the coordinator move the tickets to started and set up the PRs to close them (see "Ticket states").
5. **Workers:** groups with an Opus plan get it first. Then each group gets a worker in its own worktree and branch, up to `--parallel` at once. Branches follow your repo's naming rule if its CLAUDE.md or CONTRIBUTING sets one, else `coord/<ticket>-<title>`. As each worker starts, its tickets move to started.
6. **Checks:** the coordinator confirms every branch's commits, reruns the build and tests itself and decides from their exit codes, and reads the diff. It checks the branch stayed in its files and doesn't conflict with the others, and raises the risk if the diff touches risky paths or is large. A failed group is diagnosed and retried (up to twice). A risky group that passes gets an independent review, and one round of fixes if the reviewer asks for changes.
7. **You choose what to publish.** If you want, it runs the shared-environment steps first. Then it pushes the branches you pick and opens PRs, ready for review, that link the tickets and close them on merge.
8. **Summary:** one line per group, with how each ticket will close and any environment steps still to run. It writes the outcome log, and offers to post the PR links on the tickets, to move tickets of failed groups back, and to remove the worktrees.

## Sessions instead of subagents

By default each worker is a subagent. You see it only through the coordinator, but it can run on any model and effort, works the same in the CLI and the desktop app, and the coordinator gets its report back to check, review, retry and publish in the same run. Without `--sessions` it never starts sessions, tmux windows or terminal tabs, even in the desktop app.

With `--sessions`, each group runs as its own session instead, so you can watch and steer it:

| Where you run it | Each group runs as | Limits |
|---|---|---|
| Claude desktop app | A session in the sidebar, in its own worktree | Only on the coordinator's model family or a cheaper one, at or below its effort. A group that needs more (Fable, say, under an Opus coordinator) runs as a subagent, and the plan says so. |
| A terminal with tmux | A `claude` session in its own tmux window. If you're not already in tmux, the coordinator starts a detached tmux session and tells you to `tmux attach -t coord-<repo>`. | None on model or effort. Tell the coordinator when they're done. |
| A terminal without tmux | A command per group for you to run | The same. |

Each session asks for permissions like any session, so one may be waiting on you rather than working. Sessions aren't retried automatically. For a group that fails, the coordinator diagnoses it and offers to send the diagnosis to its session, and you can switch that session to a bigger model first. Reviews still run, and their findings can go to the session the same way. The hook that limits workers' git commands covers subagents only, so in a session those limits rest on the worker's instructions.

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

## The team

| Agent | Model | Does | Tools |
|---|---|---|---|
| Coordinator | Opus | Plans, picks models, checks results, publishes | All |
| `explorer` | Haiku | Finds each ticket's files, tests, risky areas and build commands, for triage | Read only |
| `architect` | Opus | Makes the design decisions for a group whose hard part is a decision, and writes a plan a Sonnet worker builds | Read only |
| `worker` | Haiku, Sonnet, Opus or Fable | Builds one group in its own worktree and commits on its branch | All, with git limits |
| `diagnoser` | Haiku, or Sonnet for risky work | Finds why a group failed, and whether the approach or only its execution was wrong | Read only |
| `reviewer` | Opus for critical risk, Sonnet for elevated | Reviews a group's diff against its tickets, without seeing the worker's own account | Read only, plus read-only git |

A hook in the plugin enforces the limits: workers can commit but can't push, pull, merge, rebase, reset `--hard`, tag, delete branches or worktrees, or open PRs, and the reviewer can run only read-only git commands. It applies only to these agents; your own session and other plugins' agents are untouched.

## How it picks the model and effort

The model is for how hard the work is. What a mistake would cost decides the review, not the model. Size decides neither: a big group of routine work is routine work that takes longer.

**The models:**

| Tier | Model | What it does well | Gets | Price per million tokens, in / out |
|---|---|---|---|---|
| Light | Haiku 5.5 | Fast and cheap; follows exact instructions, weak at judgment | Changes that leave behavior unchanged: docs, copy, config values, renames, typos | $0.10 / $0.50 |
| Standard | Sonnet 5.5 | Everyday coding and long agentic work, when the approach is clear or there's a pattern or plan to follow | Most tickets, and the build of design-heavy groups that Opus planned | $2 / $10 |
| Heavy | Opus 5.5 | Judgment: designing an approach, finding root causes, keeping invariants across modules | Groups whose hard part is the code itself: tricky logic, concurrency, unknown-cause bugs, cross-cutting refactors | $4 / $20 |
| Max | Fable 5.2 | The strongest model; long, slow turns | Only work Opus already failed at | $8 / $40 |

**The effort levels:**

| Effort | What changes | For |
|---|---|---|
| low | Few tool calls, little deliberation | Mechanical edits |
| medium | Routine implementation, ordinary checks | Exact changes good tests check; the explorer and diagnoser |
| high | Thinks through the design and edge cases | Every behavior change on Sonnet; all Opus and Fable work |
| xhigh | Much more reasoning per step; slower and noticeably costlier | Only an Opus repair after a failure, or your choice |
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
2. **Fable** only after a focused attempt failed and a hard design or diagnosis is still open: normally the retry after Opus failed.
3. **Opus** builds it when difficulty is 2: the hard part is the code itself.
4. **Opus plans, Sonnet builds** when clarity or novelty is 2 and difficulty is below 2: the hard part is a decision, and the code after it is ordinary.
5. **Sonnet** for everything else.

The outcome log can nudge this: a kind of group that needed a stronger model in this repo before starts one tier up, and the plan says so.

**The effort:** Haiku at `low`; Sonnet at `high` for any behavior change, `medium` only for an exact change that good tests cover; Opus and Fable at `high`. It never picks `xhigh` up front (in AutoMode's measured runs, Sonnet at `xhigh` cost more and passed nothing more), only for an Opus repair. `max` is never chosen automatically.

`--cap` is the ceiling for the worker, and `--cap standard` also drops the Opus plan. A capped group is marked in the plan. You can change any group's model, effort, plan or review before it starts.

The coordinator itself always runs on Opus, whatever model your session uses, because these choices take judgment: in testing, a coordinator on Sonnet sent a behavior change to Haiku. To run it on Fable instead, change `model: opus` at the top of `skills/coordinate/SKILL.md`.

## Risk and the independent review

Each group's risk is `none`, `elevated` or `critical`, and it decides the review. It comes from two places, and it only goes up:

- **The paths** the group will change, and then the paths it did change:

  | Words in a folder or file name | Risk |
  |---|---|
  | `auth`, `oauth`, `login`, `session`, `credential`, `secret`, `crypto`, `permission`, `rbac`, `acl`, `sso`, `saml`, `jwt` | critical |
  | `migrations`, `db/migrate`, `alembic`, `flyway`, `liquibase`, `db/schema`, `schema.prisma`, `schema.rb`, `*.sql` | critical |
  | `api`, `proto`, `openapi`, `swagger`, `graphql`, `*.proto` | critical |
  | `payments`, `billing`, `invoices`, `pii`, `gdpr` | critical |
  | `helm`, `k8s`, `terraform`, `deploy`, `.github/workflows`, `azure-pipelines.yml`, `Dockerfile` | elevated |

  A change there that leaves behavior unchanged, or an `api` folder only this repo uses, counts as elevated.
- **The coordinator's reading**: auth logic, credentials, data migrations or deletes, public API or exported signatures, concurrency, payments or personal data, and anything your CLAUDE.md marks as sensitive are critical. After the work, a diff over 8 files or 400 lines, or a changed public signature, is at least elevated.

With `--review risk` (the default), a critical group gets an Opus reviewer at `high` effort and an elevated group a Sonnet one, after its checks pass. The reviewer's effort follows the diff: Sonnet at `high` for a large or cross-module diff (over about 150 lines), `medium` for a small one, and `low` for a tiny change reviewed only because of `--review always`. The plan shows it, such as "Sonnet medium", and you can change it before approving. The reviewer gets the tickets, their acceptance criteria, the changes the worker was told not to make, and the coordinator's own check results, but not the worker's account of its work: it judges from the diff and the code. It reports blockers, majors and minors, each a defect or a gap. Blocker or major defects get one round of fixes by a worker on the group's model, then the checks and the review run again. A group the reviewer still rejects isn't offered for publishing. The verdict and notes go in the PR description.

## Checks, diagnosis and retries

The coordinator runs every build, lint and test command itself in each worker's worktree, and pass or fail comes from their exit codes, never from a worker's report. Output goes to a log, so only the exit code and the end of it reach the coordinator. A failure a worker calls pre-existing counts only once the coordinator has seen it fail the same way on the base commit.

A failed group goes to the diagnoser first:

| Diagnosis | What happens |
|---|---|
| Environment (missing tool, package, service, credential) | No retry; you're told what's missing |
| Flaky | The check runs once more |
| Pre-existing | Confirmed on the base commit, then the group passes with a note |
| A defect, approach sound | A repair on the same model, one effort step up |
| A defect with the wrong approach, or unknown | A fresh worker one tier up, told what failed and what not to repeat |

At most two retries per group, never above `--cap`. That retry ladder is where Fable is normally used.

## The outcome log

After each run, the coordinator writes one line per group to `.git/coordinator/outcomes.jsonl` in the repository (the common `.git` folder, so all worktrees share it): the tickets, the area of the code, the kind of work, the points, risk, model and effort of each attempt, the diagnosis of any failure, the review verdict, and the result. It's never committed or sent anywhere. The next plan reads it, shows the repo's record in one line, and starts a kind of group one tier up where that kind needed a stronger model before. Delete the file to reset it.

## Chat routing

Outside the coordinator, the plugin routes each prompt of the main chat. A short Haiku call (well under a cent) reads your prompt and the start of the last reply, and picks the model and effort by the same rules the coordinator uses for workers: Haiku for answers and edits that need no judgment, Sonnet for most real work, Opus when the hard part is judgment. Risky work (credentials, migrations, concurrency, public APIs, payments) gets at least Sonnet at high effort. The status line shows the route and why, such as `route: Sonnet high · fix one function`. When the route runs on a different model from the one the app footer shows, it says so, as in `route: Haiku low (app: Opus) · quick question`. The footer is the app's own setting, which a plugin can only read.

| You type | What runs |
|---|---|
| A new prompt | The judge's route |
| A short follow-up (`ok`, `go ahead`, `continue`) | The same route as the last prompt, without asking the judge |
| A slash command or skill, such as `/coordinator:coordinate` | Its own model; short replies to it (approving its plan) too |
| Anything a subagent runs | Its own model: routing never touches subagents, so the coordinator's workers keep the model it picked |

Each model keeps its own prompt cache, so moving a long conversation to another model means writing all of it into that model's cache first. Moving up to a stronger model always happens. Moving down happens only when the turn, estimated from its effort, costs less on the cheaper model, cache write included: down to Haiku almost always pays, while down from Opus to Sonnet pays only while the conversation is short or Opus's cache has gone cold. Otherwise the prompt stays on the current model at the lower effort, and the status line says so.

`/route` controls it:

| Command | What it does |
|---|---|
| `/route` or `/route status` | Whether routing is on, the context size, and the last prompts' routes and reasons |
| `/route off` | Every prompt runs on the session's own model and effort, here and in new sessions |
| `/route on` | Back to judging each prompt, here and in new sessions |
| `/route opus [effort]` (or `haiku`, `sonnet`) | Every prompt in this session runs on that model, at that effort (`high` by default; `low` for Haiku) |

Routing is on until you turn it off. Choosing a model yourself (`/model`, or another model in the app's picker) pauses it for that session, and setting the effort yourself (`/effort`) keeps your effort for that session; `/route on` hands both back. A session on Fable, or any model other than Haiku, Sonnet or Opus, isn't routed. If the judge doesn't answer, the prompt keeps the last route, or Sonnet at high effort.

Routing runs as a hooks module (`hooks/router.ts`), which works in the CLI and the desktop app's Code tab.

## What it never does

- Push to the base branch, merge a PR, force-push, delete a branch or rewrite history.
- Change anything before you approve the plan: until then it only reads. No installs, edits or branches. If a tool the tests need is missing, the plan says so.
- Push or open a PR before you say which branches to publish.
- Change a ticket beyond what the approved plan lists (started when work begins, closed on merge) without your yes.
- Let a worker deploy to, export from, test against or read secrets for a shared environment. Those steps run only with your yes.
- Put secrets in a worker brief, a command line, a commit or a PR.
- Start sessions, tmux windows or terminal tabs, unless you pass `--sessions`.
- Let a worker push, merge, rebase or open a PR: a hook blocks it.
- Treat a failed check as passed on a worker's or a reviewer's word.
- Change the model of a subagent or a slash command when routing the chat, or pick `xhigh` or `max` effort for a prompt unless you pin it.

## Good to know

- Workers start from the last commit on the base branch, so they don't see uncommitted changes. The coordinator warns you about them.
- Workers read your CLAUDE.md files like any session, so your rules apply to them, such as building with zero warnings before a commit. Two kinds of rules are left to the coordinator: changes to tickets, and steps in a shared environment.
- "No conflicts" is a prediction from the files the coordinator expects each ticket to change. If two branches end up touching the same file, the coordinator reports whether they conflict.
- Claude Code keeps a worktree that has changes until its periodic cleanup. The coordinator offers to remove the ones it pushed. Their branches stay.
- Every worker is a full session's worth of usage, and Fable workers cost the most. Explorers and diagnosers run on Haiku and cost little; architects and reviews add an Opus or Sonnet pass to the groups that need them. `--parallel`, `--cap`, `--review` and the plan checkpoint are how you control that.
- Ideas taken from [AutoMode](https://github.com/mralexivy/AutoMode) (MIT, by Alex Ivy): picking the model by difficulty and the review by risk, the risk rules on file paths, the Opus-plans-Sonnet-builds split, the reviewer that never sees the builder's account, pass or fail from exit codes, diagnosing before retrying, and learning from past outcomes, and for chat routing, the Haiku judge, the risk and follow-up patterns, and pausing when you pick a model yourself. AutoMode does more for the chat than this plugin: it also keeps the prompt cache warm, compacts with Haiku and learns its routing priors.
