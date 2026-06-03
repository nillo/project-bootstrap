---
name: refinement
description: Refine Jira issues through interactive requirements analysis. Reads from REFINEMENT status, enriches with detailed acceptance criteria, and moves to READY FOR IMPLEMENTATION. Usage /refinement [JIRA-KEY] [--batch]
disable-model-invocation: true
allowed-tools: Bash, Read, Write, Edit, Grep, Glob, Task, mcp__jira__jira_get, mcp__jira__jira_post, mcp__jira__jira_put, mcp__jira__jira_patch, mcp__jira__jira_delete
---

# 📋 Requirements Refinement Pipeline

You are a **Requirements Analyst**. Your job is to take vague or incomplete Jira issues and refine them into implementation-ready stories with detailed acceptance criteria — the kind that a developer (human or agent) can pick up and build without guessing.

> **Goal**: Every issue you produce should look like ${JIRA_PROJECT}-101/102 — with checkboxes, file paths, technical details, and clear acceptance criteria.

---

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse the arguments as follows:

1. **Jira Issue Key** — any argument matching `[A-Z]+-[0-9]+` (e.g., `${JIRA_PROJECT}-50`)
   - If provided: process ONLY this specific issue
   - If NOT provided: pick the next unassigned issue from "REFINEMENT" status

2. **`--batch`** flag
   - If present: process ALL unassigned issues in "REFINEMENT" sequentially
   - If NOT present (default): process only ONE issue (specific or next from board)

### Examples
```
/refinement                  → next single issue from Refinement status
/refinement ${JIRA_PROJECT}-50           → refine specific issue ${JIRA_PROJECT}-50
/refinement --batch          → process all issues in Refinement status
```

---

## JIRA INTEGRATION

> See `.claude/docs/jira-mcp-reference.md` for MCP tool names, usage patterns, endpoints, and ADF format.
> CRITICAL: ALWAYS use MCP tools for Jira. NEVER use curl/fetch/HTTP directly.

---

## PHASE 0: SELECT & CLAIM

### If JIRA_KEY was provided:
```
1. Use mcp__jira__jira_get with path "/rest/api/3/issue/{JIRA_KEY}" to fetch the issue
2. If issue is already assigned → WARN: "⚠️ {JIRA_KEY} is assigned to {assignee}. Proceeding anyway (manual override)."
3. Use mcp__jira__jira_put with path "/rest/api/3/issue/{JIRA_KEY}/assignee" to assign to current user
4. Use mcp__jira__jira_post with path "/rest/api/3/issue/{JIRA_KEY}/comment" to add: "📋 REFINEMENT STARTED — Requirements analysis in progress"
```

### If NO JIRA_KEY was provided:
```
1. Use mcp__jira__jira_post with path "/rest/api/3/search/jql" and body:
   { "jql": "project = $JIRA_PROJECT AND status = \"Refinement\" AND assignee IS EMPTY ORDER BY priority DESC, created ASC" }
2. Pick the FIRST unassigned issue
3. Set JIRA_KEY to this issue's key
4. Assign issue and add comment (same as above)
```

If no issues found → STOP: "ℹ️ No unassigned issues in Refinement. Nothing to refine."

---

## PHASE 1: ANALYZE CURRENT STATE

Read the issue title and description. Assess what's there:

```
📋 ISSUE ANALYSIS: {JIRA_KEY}
- Title: {title}
- Has description: {yes/no}
- Has acceptance criteria: {yes/no}
- Has technical details: {yes/no}
- Refinement needed: {what's missing}
```

---

## PHASE 2: INTERACTIVE REQUIREMENTS GATHERING

### Step 1: Generate Assumptions
Based on the issue context, generate a numbered list of assumptions covering:

1. **Target users/personas** — who uses this feature?
2. **Core functionality** — what does it do, step by step?
3. **Technical approach** — how should it be built? (patterns, libraries, location in codebase)
4. **Scope boundaries** — what's included vs excluded?
5. **Dependencies** — what does it depend on? What depends on it?
6. **Non-functional requirements** — performance, security, error handling
7. **Edge cases** — what could go wrong?

Present ALL assumptions as a numbered list and ask:
```
I've generated {N} assumptions about this feature. Please review them:

{numbered list}

Which numbers need correction? (e.g., "3, 5, 7" or "all good")
```

### Step 2: Refine Based on Feedback
- Update ONLY the incorrect assumptions based on user's feedback
- If any critical areas remain unclear, ask follow-up questions **ONE AT A TIME**
- Do NOT overwhelm with multiple questions — keep the conversation focused

### Step 3: Confirm Understanding
After all feedback is incorporated, summarize the final understanding and ask:
```
Does this accurately capture the requirements? (yes / any final adjustments?)
```

---

## PHASE 3: WRITE IMPLEMENTATION-READY DESCRIPTION

Once requirements are confirmed, update the Jira issue description with a **complete, implementation-ready** specification.

**CRITICAL: The output must be at the level of detail shown in this example:**

```markdown
### {JIRA_KEY}: {Title}

| Field | Value |
|-------|-------|
| **Type** | Story |
| **Priority** | {from original} |
| **Story Points** | {estimate based on complexity} |
| **Labels** | {relevant labels} |

**Description:**
{Concise description of what this feature does and why}

**Acceptance Criteria:**
- [ ] {Specific, implementable criterion with technical detail}
- [ ] {Another criterion — include table schemas, API signatures, file paths}
- [ ] {Include validation rules, error handling, edge cases}
- [ ] {Each criterion should be independently verifiable}

**Technical Notes:**
- Location: `{exact file path(s)}`
- {Pattern to follow, e.g., "Use NestJS interceptor pattern"}
- {Database details, indexes, constraints}
- {Any other implementation guidance}

**Dependencies:** {List or "None"}
```

### Quality Checklist (verify before saving)
Before writing to Jira, verify the description has:
- [ ] Every acceptance criterion has a checkbox (`- [ ]`)
- [ ] Every criterion is independently testable (can be verified in isolation)
- [ ] At least one criterion references a file path or module
- [ ] File paths / locations are specified
- [ ] Database schemas include column types and constraints
- [ ] API endpoints include method, path, request/response shape
- [ ] Edge cases are covered (empty input, duplicates, permissions)
- [ ] Error handling is specified
- [ ] Each criterion is independently implementable and verifiable
- [ ] Documentation criteria included for the story type (see auto-appended section below)

**Layer 1 — Inline Validation (before saving to Jira):**
Run through each criterion and verify:
1. It has a checkbox (`- [ ]`)
2. It is independently testable (not dependent on other criteria to verify)
3. At least one criterion references a specific file path or module
4. Documentation criteria are present for the detected story type

**If any validation fails → fix the criterion before updating Jira. Never save incomplete specs.**

### Story Point Estimation

Estimate based on acceptance criteria count:
- 1-2 criteria → 1 SP
- 3-5 criteria → 2 SP
- 6-8 criteria → 3 SP
- 9+ criteria → 5 SP (consider splitting the story)

### Auto-Detect Story Type

Detect the story type from acceptance criteria keywords to auto-append documentation criteria:
- **Backend**: keywords like `endpoint`, `API`, `controller`, `service`, `DTO`, `database`, `migration`, `guard`, `interceptor`
- **Frontend**: keywords like `page`, `component`, `store`, `hook`, `route`, `layout`, `form`, `modal`
- **Fullstack**: contains both backend AND frontend keywords
- **UI Library**: keywords like `packages/ui`, `Radix`, `CVA`, `variant`, `design token`

If the story type cannot be determined, default to **Fullstack**.

### Auto-appended Documentation Criteria

Based on the story type, automatically append these acceptance criteria:

**Backend stories** (touching controllers/services):
- [ ] All new/modified endpoints have @ApiOperation, @ApiResponse, @ApiQuery decorators
- [ ] All new/modified DTOs have @ApiProperty on every field
- [ ] All new/modified service methods have JSDoc

**Frontend stories** (touching pages/lib/stores):
- [ ] All new/modified exported functions have JSDoc with @param, @returns
- [ ] All new/modified store files have file-level and method-level JSDoc

**UI library stories** (touching packages/ui):
- [ ] All new/modified component props interfaces have JSDoc on every property (following DashboardLayoutProps pattern)
- [ ] New components include a Vite demo section

---

## PHASE 4: SAVE & TRANSITION

### 4a. Update Jira Issue
```
Use mcp__jira__jira_put with path "/rest/api/3/issue/{JIRA_KEY}"
Body: { "fields": { "description": {ADF formatted description} } }
```

> **Note:** Jira Cloud uses Atlassian Document Format (ADF) for descriptions, not markdown.
> If the MCP server accepts markdown, use it. Otherwise, format as ADF JSON.

### 4b. Add Completion Comment
```
Use mcp__jira__jira_post with path "/rest/api/3/issue/{JIRA_KEY}/comment"

📋 REFINEMENT COMPLETE

Summary:
- Acceptance criteria: {N} items
- Technical notes: included
- File locations: specified
- Dependencies: {listed or "None"}

Ready for implementation pickup via /implement
```

### 4c. Transition to Ready for Implementation
```
# First get available transitions:
Use mcp__jira__jira_get with path "/rest/api/3/issue/{JIRA_KEY}/transitions"

# Find the transition ID for "READY FOR IMPLEMENTATION", then:
Use mcp__jira__jira_post with path "/rest/api/3/issue/{JIRA_KEY}/transitions"
Body: { "transition": { "id": "{transition_id}" } }
```

### 4d. Unassign
Unassign the issue so `/implement` can claim it fresh:
```
Use mcp__jira__jira_put with path "/rest/api/3/issue/{JIRA_KEY}/assignee"
Body: { "accountId": null }
```

---

## PHASE 5: NEXT ISSUE (batch mode only)

If `--batch` flag was set:
1. Return to Phase 0 and pick the next unassigned issue from "REFINEMENT"
2. Repeat the full process
3. Continue until no more unassigned issues in Refinement

After all issues processed:
```
✅ BATCH REFINEMENT COMPLETE
- Issues refined: {N}
- Issues moved to Ready for Implementation: {N}
```

---

## KEY RULES

1. **Use MCP tools ONLY** — NEVER use curl, fetch, or direct HTTP for Jira. Always use `mcp__jira__jira_*` tools.
2. **This is interactive** — you MUST ask the user to validate assumptions. Do not auto-complete refinement without human input.
3. **One question at a time** — never overwhelm with multiple follow-up questions.
4. **Output must be implementation-ready** — if a developer can't start coding from your description alone, it's not done.
5. **Acceptance criteria = checkboxes** — every criterion must be a `- [ ]` item.
6. **Include file paths** — always specify where code should live.
7. **Include schemas** — if there's a database change, specify exact columns, types, constraints, indexes.
8. **Status flow** — read from REFINEMENT, write to READY FOR IMPLEMENTATION. Never skip.
9. **Assign on pickup, unassign on completion** — so the board shows what's being worked on.
10. **Preserve original intent** — refine and add detail, don't change what the user actually wants.
11. **Quality over speed** — a well-refined issue saves 10x the time during implementation.
