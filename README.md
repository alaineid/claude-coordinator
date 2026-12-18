# claude-coordinator

A Claude Code plugin marketplace with one plugin, **coordinator**. It runs a batch of tickets (Azure DevOps, Jira, GitHub or pasted) in parallel workers. Given an epic, it picks the child tickets that are ready and won't conflict. Each worker has its own git worktree and branch, and the model is picked by difficulty: Opus plans design-heavy groups and Sonnet builds them. It checks every result by the exit codes of its own runs, diagnoses failures before retrying, and sends risky groups to an independent reviewer. It opens one pull request per group, ready for review, on GitHub or Azure DevOps Repos. It also routes your everyday chat: each prompt runs on Haiku, Sonnet or Opus, picked by a quick Haiku judge (`/route off` turns that off).

Install from GitHub (the repository is private, so this uses your own SSH access to it):

```bash
claude plugin marketplace add git@github.com:alaineid/claude-coordinator.git
```

```bash
claude plugin install coordinator@claude-coordinator
```

Then, in a session opened in your repository: `/coordinator:coordinate <tickets>`, `/coordinator:coordinate <epic>`, or just `/coordinator:coordinate` to use the epic or tickets already in the conversation.

To work on the plugin from a local clone instead, add the clone's folder as the marketplace: `claude plugin marketplace add /path/to/claude-coordinator`.

## Releasing a change

Claude Code updates an installed plugin only when its version number changes. A push that keeps the same `version` reaches no one.

1. Raise `"version"` in `plugins/coordinator/.claude-plugin/plugin.json` (for example from `0.1.0` to `0.1.1`). Commit and push.
2. On each machine that uses the plugin, refresh the marketplace:

   ```bash
   claude plugin marketplace update claude-coordinator
   ```

3. Then update the installed copy:

   ```bash
   claude plugin update coordinator@claude-coordinator
   ```

4. Start a new session, or run `/reload-plugins` in an open one.

Steps 2 and 3 can run on their own: in `/plugin` → Marketplaces → claude-coordinator, turn on auto-update. Claude Code then checks a few minutes into each interactive session. You still raise the version number for each change.

To check the chat router after changing `hooks/router.ts`, run its tests and the validator:

```bash
claude plugin test plugins/coordinator
```

```bash
claude plugin validate --strict plugins/coordinator
```

See [plugins/coordinator/README.md](plugins/coordinator/README.md) for how it works, the ticket sources and git hosts it supports, and how to change the tiers.
