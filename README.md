# Project Bootstrap

Reusable scaffold for new Proof of Work projects that need Claude project automation, Jira MCP configuration, and a starter agent framework.

## Usage

Run the bootstrapper from the project directory you want to scaffold:

```bash
npx github:proofofwork-agency/project-bootstrap \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

For reproducible scaffolding, pin the GitHub spec to a tag:

```bash
npx github:proofofwork-agency/project-bootstrap#<tag> \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

The CLI writes:

- `.claude/` from `templates/.claude/`
- `.mcp.json` from `templates/.mcp.json.template`
- `.env.example`
- `.gitignore`
- `CLAUDE.md`

Existing files are not overwritten unless `--force` is passed.

## Optional Packs & Profiles

By default the CLI behavior is unchanged — it writes the base scaffold only. Extra agents, skills, and workflows are **opt-in** through *packs* (bundles of `.claude/` files) and *profiles* (named groups of packs). None of this runs unless you pass one of the flags below.

| Flag | Effect |
|------|--------|
| `--detect` (alias `--auto-detect`) | Inspect the target project (package.json dependencies, framework marker files, lockfiles, `.github/workflows`) and auto-select packs whose catalog rules match. |
| `--pack NAME` | Add a specific pack. Repeatable, and accepts a comma-separated list (`--pack a,b`). |
| `--profile NAME` | Select a named pack bundle from the catalog (e.g. `minimal`, `nextjs`). |
| `--list-packs` | Print available packs and profiles, then exit (writes nothing). |

Example — scaffold and auto-detect packs for the current project:

```bash
npx github:proofofwork-agency/project-bootstrap \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project \
  --detect
```

When any pack flag is used, the CLI also writes `.claude/.bootstrap-manifest.json` recording the detection signals, the selected packs, and *why* each was chosen — a reviewable, reproducible record. A pack file that would overwrite a base file fails the run unless its rendered content is byte-identical (no silent overrides), and packs may additively patch `.claude/settings.json` (e.g. extra permissions or enabled plugins).

### Built-in packs and profiles

- **Packs:** `security` (baseline security guidance + audit permissions; selected by `--detect`), `nextjs` (Next.js guidance + skill; selected when a `next` dependency or Next marker files are present).
- **Profiles:** `minimal` (base scaffold only, detection off), `nextjs` (`nextjs` + `security`).

Run `pow-bootstrap --list-packs` for the current list.

### Adding your own pack

1. Create `templates/packs/<name>/` mirroring the `.claude/` layout (e.g. `templates/packs/<name>/.claude/skills/<skill>/SKILL.md`) plus a `pack.json` (`name`, `description`, optional `provides[]`, optional `settingsPatch`).
2. Add a rule to `templates/catalog.json` under `packs` (`when`: `always`, `anyDep`, or `anyFile`) and/or reference it from a `profiles` entry.
3. Keep pack files additive — they must not collide with base `.claude/` files unless byte-identical.

## Skills from a source (Claude + Codex)

Skills are an open, cross-agent standard (`SKILL.md`), so the CLI can fetch skills from a public repository and install them for **both** Claude and Codex in one step. This is opt-in — nothing is fetched unless you pass a skill flag.

| Flag | Effect |
|------|--------|
| `--skill-source <spec>` | Where to fetch from: `owner/repo`, a full git URL, a `#ref` suffix (e.g. `owner/repo#v1`), or a local path. Defaults to [`anthropics/skills`](https://github.com/anthropics/skills). |
| `--skill NAME` | Which skill(s) to install. Repeatable; comma-separated allowed. |
| `--agents LIST` | Which agents to install into. Default `claude,codex` → Claude reads `.claude/skills/`, Codex reads `.agents/skills/`. |
| `--list-skills` | Read the source, print available skills + licenses, then exit (writes nothing). |
| `--allow-nonfree` | Install skills whose license isn't recognized as OSS (off by default). |

Example — install two skills from the default public source into both agents:

```bash
npx github:proofofwork-agency/project-bootstrap \
  --project-name "Example Project" --jira-project EX \
  --atlassian-site example-site --github-repo your-org/example-project \
  --skill pdf --skill mcp-builder
```

How it works:

- **Source:** an `owner/repo`/URL is shallow-cloned (`git clone --depth 1`, honoring `#ref`); a local path is read directly. Private git sources use your existing git credentials.
- **Discovery:** finds `skills/<name>/SKILL.md` and `skills/<category>/<name>/SKILL.md` (handles catalogs like [`openai/skills`](https://github.com/openai/skills)).
- **License guard:** only Apache-2.0/MIT/BSD/ISC install by default; source-available or unknown licenses are skipped with a warning unless `--allow-nonfree`.
- **Dual install:** each selected skill is copied into every target agent's skills dir (`.claude/skills/<name>/` for Claude, `.agents/skills/<name>/` for Codex), collision-safe (byte-identical allowed, otherwise the run fails).
- **Lock record:** `.claude/.bootstrap-manifest.json` gains a `skills[]` entry per install with `source`, `ref`, `resolvedCommit`, `license`, and `installedInto` for reproducibility.

Browse a source first with `--list-skills --skill-source <spec>`.

## Plugin marketplaces (optional)

Pass `--marketplace` to declare Claude Code plugin marketplaces in the scaffolded `.claude/settings.json` (opt-in; omitted by default):

- `claude-plugins-official` → `anthropics/claude-plugins-official` — Anthropic's official, curated marketplace.
- `claude-code-plugins` → `anthropics/claude-code` — backs the plugins already listed in `enabledPlugins`.

```bash
npx github:proofofwork-agency/project-bootstrap \
  --project-name "Example Project" --jira-project EX \
  --atlassian-site example-site --github-repo your-org/example-project \
  --marketplace
```

Declaring a marketplace does **not** install anything automatically — Claude Code prompts each teammate to trust and install after they trust the repo. Enable specific plugins yourself via `enabledPlugins` (e.g. `"github@claude-plugins-official": true`).

## Codex instructions (optional)

Pass `--agents-md` to also scaffold an `AGENTS.md` — the Codex (and other AGENTS.md-aware tools) analog of `CLAUDE.md`, carrying the same project context. Opt-in; omitted by default.

```bash
npx github:proofofwork-agency/project-bootstrap \
  --project-name "Example Project" --jira-project EX \
  --atlassian-site example-site --github-repo your-org/example-project \
  --agents-md
```

## Optional Global Install

Install once if you prefer a local command:

```bash
npm i -g github:proofofwork-agency/project-bootstrap
pow-bootstrap \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

## Inputs

- `PROJECT_NAME` — human-readable project name.
- `JIRA_PROJECT` — Jira project key used in Claude settings and examples.
- `ATLASSIAN_SITE_NAME` — Atlassian Cloud site slug used by the Jira MCP server.
- `GITHUB_REPO` — repository name in `owner/repo` format.

Inputs can be passed as flags, environment variables, or entered interactively. Non-interactive mode requires all four inputs as flags or environment variables.

## Legacy Bash Usage

`bootstrap.sh` is kept as a legacy/static compatibility entrypoint. It writes the base scaffold only — optional packs, profiles, and detection are available exclusively through the Node CLI (`bin/cli.js`):

```bash
/path/to/project-bootstrap/bootstrap.sh \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

## After Scaffolding

Create a local `.env` with real Jira credentials, review `.claude/settings.json`, and let the current repo coordinator handle git operations.
