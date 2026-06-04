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

`bootstrap.sh` is kept as a compatibility entrypoint:

```bash
/path/to/project-bootstrap/bootstrap.sh \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

## After Scaffolding

Create a local `.env` with real Jira credentials, review `.claude/settings.json`, and let the current repo coordinator handle git operations.
