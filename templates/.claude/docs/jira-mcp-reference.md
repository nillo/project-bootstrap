# Jira MCP Integration Reference

Shared reference for working with the ${JIRA_PROJECT} Jira project via MCP.

> **CRITICAL: ALWAYS use MCP tools for ALL Jira interactions. NEVER use curl, fetch, or direct HTTP requests.**
> The MCP server handles authentication automatically. Do NOT read or use JIRA_API_TOKEN directly.

---

## MCP Tools

| Tool | HTTP Method | Use For |
|------|------------|---------|
| `mcp__jira__jira_get` | GET | Fetch issues, search, transitions |
| `mcp__jira__jira_post` | POST | Comments, create issues, transitions, JQL search |
| `mcp__jira__jira_put` | PUT | Update issue fields, assignee |
| `mcp__jira__jira_patch` | PATCH | Partial updates |
| `mcp__jira__jira_delete` | DELETE | Remove resources |

---

## Usage Examples

### Fetch a specific issue
```
Tool: mcp__jira__jira_get
Path: /rest/api/3/issue/${JIRA_PROJECT}-124
```

### Search issues with JQL (POST required — GET search is deprecated)
```
Tool: mcp__jira__jira_post
Path: /rest/api/3/search/jql
Body: { "jql": "project = ${JIRA_PROJECT} AND status = \"To Do\" ORDER BY priority DESC, created ASC" }
```

### Add a comment
```
Tool: mcp__jira__jira_post
Path: /rest/api/3/issue/${JIRA_PROJECT}-124/comment
Body: {
  "body": {
    "type": "doc",
    "version": 1,
    "content": [{
      "type": "paragraph",
      "content": [{ "type": "text", "text": "Comment text here" }]
    }]
  }
}
```

### Transition issue status
```
# First, get available transitions:
Tool: mcp__jira__jira_get
Path: /rest/api/3/issue/${JIRA_PROJECT}-124/transitions

# Then transition:
Tool: mcp__jira__jira_post
Path: /rest/api/3/issue/${JIRA_PROJECT}-124/transitions
Body: { "transition": { "id": "{transition_id}" } }
```

### Assign issue
```
Tool: mcp__jira__jira_put
Path: /rest/api/3/issue/${JIRA_PROJECT}-124/assignee
Body: { "accountId": "{accountId}" }
```

### Unassign issue
```
Tool: mcp__jira__jira_put
Path: /rest/api/3/issue/${JIRA_PROJECT}-124/assignee
Body: { "accountId": null }
```

---

## Key Endpoints

| Endpoint | Description |
|----------|-------------|
| `POST /rest/api/3/search/jql` | Search issues (GET search is deprecated, always use POST) |
| `GET /rest/api/3/issue/{key}` | Issue details |
| `GET /rest/api/3/issue/{key}/transitions` | Available status transitions |
| `PUT /rest/api/3/issue/{key}` | Update description/fields |
| `PUT /rest/api/3/issue/{key}/assignee` | Assign/unassign issue |
| `POST /rest/api/3/issue/{key}/comment` | Add comment |
| `POST /rest/api/3/issue/{key}/transitions` | Move between statuses |

---

## Issue Links

The `issuelinks` field on a fetched issue contains relationship data.

### Structure (reading)
Each link object has:
- `type`: `{ name: "Blocks", inward: "is blocked by", outward: "blocks" }`
- `inwardIssue`: the issue described by the **inward** label ("is blocked by") — i.e., the **blocker**
- `outwardIssue`: the issue described by the **outward** label ("blocks") — i.e., the **blocked** issue

> **Creation semantics note**: When creating a link with `outwardIssue: A, inwardIssue: B`,
> the result is "B blocks A" (not "A blocks B"). The creation API parameter names are
> inverted relative to the reading semantics.

### Checking if issue X is blocked
Filter `issuelinks` for: `type.name == "Blocks"` AND `inwardIssue` populated.
Each matching `inwardIssue` is a blocker of X.

---

## ADF Body Format

Jira Cloud uses Atlassian Document Format (ADF) for rich text. Basic patterns:

### Paragraph
```json
{
  "type": "doc",
  "version": 1,
  "content": [{
    "type": "paragraph",
    "content": [{ "type": "text", "text": "Plain text here" }]
  }]
}
```

### Bold text
```json
{
  "type": "text",
  "text": "Bold text",
  "marks": [{ "type": "strong" }]
}
```

### Bullet list
```json
{
  "type": "bulletList",
  "content": [{
    "type": "listItem",
    "content": [{
      "type": "paragraph",
      "content": [{ "type": "text", "text": "Item 1" }]
    }]
  }]
}
```

### Code block
```json
{
  "type": "codeBlock",
  "attrs": { "language": "bash" },
  "content": [{ "type": "text", "text": "pnpm test" }]
}
```

---

## Board Status Flow (${JIRA_PROJECT} — Kanban)

```
To Do → In Progress → Done
```

> Status names above are the Jira Cloud defaults for a Kanban board. Verify the exact spelling in your project — JQL is case-insensitive on operators but the status string must match (`"In Progress"`, `"Done"`, `"To Do"`).
>
> To list the actual transitions and their IDs for a given issue:
> ```
> Tool: mcp__jira__jira_get
> Path: /rest/api/3/issue/${JIRA_PROJECT}-124/transitions
> ```
