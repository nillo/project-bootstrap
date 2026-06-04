#!/usr/bin/env bash
# Legacy static compatibility entrypoint. The supported Node CLI path is bin/cli.js
# and is the only entrypoint with optional pack/profile support.
set -euo pipefail

FORCE=0
PROJECT_NAME="${PROJECT_NAME:-}"
JIRA_PROJECT="${JIRA_PROJECT:-}"
ATLASSIAN_SITE_NAME="${ATLASSIAN_SITE_NAME:-}"
GITHUB_REPO="${GITHUB_REPO:-}"

usage() {
  cat <<'USAGE'
Usage: ./bootstrap.sh [--force] [--project-name NAME] [--jira-project KEY] [--atlassian-site NAME] [--github-repo OWNER/REPO]

Scaffolds Claude project automation, MCP templates, environment examples, and a starter CLAUDE.md into the current directory.
Existing target files are not overwritten unless --force is passed.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)
      FORCE=1
      shift
      ;;
    --project-name)
      PROJECT_NAME="${2:-}"
      shift 2
      ;;
    --jira-project)
      JIRA_PROJECT="${2:-}"
      shift 2
      ;;
    --atlassian-site)
      ATLASSIAN_SITE_NAME="${2:-}"
      shift 2
      ;;
    --github-repo)
      GITHUB_REPO="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

prompt_if_empty() {
  local var_name="$1"
  local label="$2"
  local current="${!var_name:-}"
  if [[ -z "$current" ]]; then
    read -r -p "$label: " current
    printf -v "$var_name" '%s' "$current"
  fi
}

prompt_if_empty PROJECT_NAME "Project name"
prompt_if_empty JIRA_PROJECT "Jira project key"
prompt_if_empty ATLASSIAN_SITE_NAME "Atlassian site name"
prompt_if_empty GITHUB_REPO "GitHub repository (owner/repo)"

if [[ -z "$PROJECT_NAME" || -z "$JIRA_PROJECT" || -z "$ATLASSIAN_SITE_NAME" || -z "$GITHUB_REPO" ]]; then
  echo "All inputs are required." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE_DIR="$SCRIPT_DIR/templates"
TARGET_DIR="$PWD"

targets=(
  "$TARGET_DIR/.claude"
  "$TARGET_DIR/.mcp.json"
  "$TARGET_DIR/.env.example"
  "$TARGET_DIR/.gitignore"
  "$TARGET_DIR/CLAUDE.md"
)

if [[ "$FORCE" -eq 0 ]]; then
  for target in "${targets[@]}"; do
    if [[ -e "$target" ]]; then
      echo "Refusing to overwrite existing path: $target" >&2
      echo "Re-run with --force to replace scaffold-managed files." >&2
      exit 1
    fi
  done
else
  rm -rf "${targets[@]}"
fi

render_file() {
  local src="$1"
  local dest="$2"
  mkdir -p "$(dirname "$dest")"
  PROJECT_NAME="$PROJECT_NAME" \
  JIRA_PROJECT="$JIRA_PROJECT" \
  ATLASSIAN_SITE_NAME="$ATLASSIAN_SITE_NAME" \
  GITHUB_REPO="$GITHUB_REPO" \
    perl -pe 's/\$\{PROJECT_NAME\}/$ENV{PROJECT_NAME}/g; s/\$\{JIRA_PROJECT\}/$ENV{JIRA_PROJECT}/g; s/\$\{ATLASSIAN_SITE_NAME\}/$ENV{ATLASSIAN_SITE_NAME}/g; s/\$\{GITHUB_REPO\}/$ENV{GITHUB_REPO}/g' \
    "$src" > "$dest"
}

render_tree() {
  local src_dir="$1"
  local dest_dir="$2"
  while IFS= read -r -d '' src; do
    local rel="${src#$src_dir/}"
    render_file "$src" "$dest_dir/$rel"
  done < <(find "$src_dir" -type f -print0)
}

render_tree "$TEMPLATE_DIR/.claude" "$TARGET_DIR/.claude"
render_file "$TEMPLATE_DIR/.mcp.json.template" "$TARGET_DIR/.mcp.json"
render_file "$TEMPLATE_DIR/.env.example" "$TARGET_DIR/.env.example"
render_file "$TEMPLATE_DIR/gitignore" "$TARGET_DIR/.gitignore"
render_file "$TEMPLATE_DIR/CLAUDE.md.template" "$TARGET_DIR/CLAUDE.md"

cat <<NEXT_STEPS
Scaffold complete for $PROJECT_NAME.

Next steps:
1. Fill JIRA_EMAIL and JIRA_API_TOKEN in your local .env file.
2. Verify .mcp.json uses ATLASSIAN_SITE_NAME=$ATLASSIAN_SITE_NAME.
3. Review .claude/settings.json before enabling project automation.
4. Connect the repository remote when ready: $GITHUB_REPO.
NEXT_STEPS
