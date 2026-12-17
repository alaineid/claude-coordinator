# claude-coordinator

A Claude Code plugin marketplace with one plugin, **coordinator**. It runs a batch of tickets (Azure DevOps, Jira, GitHub or pasted) in parallel workers. Each worker has its own git worktree and branch, and the model is picked by difficulty. It opens one draft pull request per group on GitHub or Azure DevOps Repos.

Install from GitHub (the repository is private, so this uses your own SSH access to it):

```bash
claude plugin marketplace add git@github.com:alaineid/claude-coordinator.git
```

```bash
claude plugin install coordinator@claude-coordinator
```

Then, in a session opened in your repository: `/coordinator:coordinate <tickets>`.

To get changes you've pushed, run `claude plugin marketplace update claude-coordinator`, then start a new session.

To work on the plugin from a local clone instead, add the clone's folder as the marketplace: `claude plugin marketplace add /path/to/claude-coordinator`.

See [plugins/coordinator/README.md](plugins/coordinator/README.md) for how it works, the ticket sources and git hosts it supports, and how to change the tiers.
