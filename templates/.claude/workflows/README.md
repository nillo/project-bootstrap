# `.claude/workflows`

**Dynamic workflows** are deterministic `.js` scripts that Claude Code runs as `/<name>` (or via the Workflow tool). Each starts with a pure-literal `export const meta = { name, description, phases }` then a body that orchestrates subagents with `agent()`, `parallel()`, `pipeline()`, `phase()`, and `log()`. They run in the **background**, are **resumable**, and keep intermediate state in script variables — off the main conversation context.

> Script constraints (enforced by the runtime): JavaScript only (no TS types); `Date.now()`, `Math.random()`, and `new Date()` **throw** (they would break resume); no filesystem/Node APIs in the script itself — all I/O happens inside the agents. Concurrency is capped at `min(16, cores − 2)`; a single run can spawn at most 1000 agents.

This folder ships with `project-bootstrap`, so every scaffolded project starts with a working batch implementer.

---

## `/implement-batch`

Batch port of the `/implement` skill. Implements multiple stories in **dependency-ordered waves** and is **autonomous through squash-merge** on green CI.

It is **project-agnostic**: a `detectConfig` step resolves the project key, CI/verify matrix, package manager, base branch, and required status check at runtime — nothing about your stack is hardcoded. Independent stories build in parallel (one git worktree each, `.worktrees/<KEY>`); dependents wait for their blockers to merge first. Within a wave, builds run concurrently but **merges are serialized**. It finishes the current wave, then **fail-stops the batch** on the first QA/review blocker or red CI.

### Invoke

```
/implement-batch ABC-12 ABC-13 ABC-14
/implement-batch "ABC-12,ABC-13"
/implement-batch ["ABC-12","ABC-13"]          # JSON-array string
/implement-batch                              # capped auto-select (≤ 3 unblocked, implementable stories)
/implement-batch --plan-only ABC-12 ABC-13    # compute + log the waves, then STOP (no claims, worktrees, or merges)
/implement-batch --cost-optimized ABC-12      # run all subagents on Sonnet instead of Opus
```

**Args:** array · JSON-array string · space/comma-separated CSV of `KEY-N` keys (any Jira-style key; filtered to the detected project). Empty ⇒ auto-select. The `--plan-only`/`--dry-run` and `--cost-optimized` flags are parsed out before key extraction.

### Phases

1. **Select** — `detectConfig` resolves project key + CI matrix + package manager + base branch + status-check name; then resolve the story list from args or auto-select up to 3 unblocked, implementable stories.
2. **Plan** — build the in-set dependency graph from Jira *"is blocked by"* links (`issuelink` `type.name == "Blocks"` with a populated `inwardIssue`) plus inference, then Kahn-layer into waves. Externally-blocked stories are deferred; a cycle aborts.
3. **Implement** (parallel within a wave) — per story: `git-ops` setup (claim → *In Progress*, worktree from `origin/<base>`, install, strict acceptance-criteria gate, sensitivity triage) → `developer` (TDD) → `qa` (the detected verify matrix) → parallel **review lenses** (`reviewer` always; `security` lens when the story is sensitive) → repair + re-QA **circuit breaker** (2 rounds).
4. **Release** (serialized merge per wave) — per story: commit → push → open PR → poll CI green (in the worktree, never the root checkout); then **serialized squash-merge** on green, transition Jira forward to the project's post-merge status (never a terminal *Done*), and remove the worktree.

### Auto-detection & customization

- **CI / verify matrix** is read from `.github/workflows/*.yml` (preferred) or composed from `package.json` scripts. If the repo has **no CI**, the QA matrix runs locally and the merge proceeds on a green local gate (no status check to poll).
- **`${JIRA_PROJECT}`** and **`${ATLASSIAN_SITE_NAME}`** are substituted at bootstrap time (`bootstrap.sh` `render_tree`). They are written as plain double-quoted strings so JavaScript does not interpolate them; if you copy this file into a non-bootstrapped repo, `detectConfig` falls back to reading `.claude/settings.json` / `.mcp.json`.
- **`SENSITIVE_SIGNALS`** (top of the script) decides when the heavier `security` lens runs — tune it for your domain.
- The `security` lens also **reads your `CLAUDE.md`** and enforces any documented *must-not-violate* / compliance invariants. For a regulated project, document those rules in `CLAUDE.md` and they become a per-rule review gate automatically.

---

## ⚠️ Autonomous-merge prerequisite

The workflow squash-merges automatically on green CI. This only works while branch protection on the base branch requires **no human PR review**.

- **Strict / up-to-date protection:** later PRs in a wave go `BEHIND`; the merge step rebases on the base branch and re-polls CI before retrying.
- **If review-required protection is enabled:** the merge is rejected and the workflow **degrades gracefully** — it fail-stops *that one story* with its green PR left open for a human to merge, and does **not** bypass protection or kill the wave.
- The running identity needs push + merge rights and an authenticated `gh`.
- If your team routes git writes through a coordinator/human, run with `--plan-only` and merge manually instead.

---

## Safety & cost

- One worktree per story under `.worktrees/`; each gets its own dependency install. Installs × N worktrees add time and disk.
- Each story ≈ 7–13 subagents (× up to 2 fix rounds); spend scales with story count — **start with `--plan-only`, then a single low-risk story.** Use `--cost-optimized` for Sonnet when specs are clear.
- The script never touches the root checkout or runs git itself — all git/gh/Jira I/O is done by agents.
- **Resume** a crashed/interrupted run from its run id (see `/workflows`); completed merges are not redone.
