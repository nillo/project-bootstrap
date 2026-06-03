# Project Bootstrap

Reusable scaffold for new Proof of Work projects that need Claude project automation, Jira MCP configuration, and a starter agent framework.

## Usage

Run the script from the project directory you want to scaffold:

```bash
/path/to/project-bootstrap/bootstrap.sh \
  --project-name "Example Project" \
  --jira-project EX \
  --atlassian-site example-site \
  --github-repo your-org/example-project
```

The script writes:

- `.claude/` from `templates/.claude/`
- `.mcp.json` from `templates/.mcp.json.template`
- `.env.example`
- `.gitignore`
- `CLAUDE.md`

Existing files are not overwritten unless `--force` is passed.

## Inputs

- `PROJECT_NAME` — human-readable project name.
- `JIRA_PROJECT` — Jira project key used in Claude settings and examples.
- `ATLASSIAN_SITE_NAME` — Atlassian Cloud site slug used by the Jira MCP server.
- `GITHUB_REPO` — repository name in `owner/repo` format.

Inputs can be passed as flags, environment variables, or entered interactively.

## After Scaffolding

Create a local `.env` with real Jira credentials, review `.claude/settings.json`, and let the current repo coordinator handle git operations.
