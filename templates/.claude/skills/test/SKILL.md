---
name: test
description: Epic-level exploratory acceptance testing. Acts like a human QA tester after an epic is implemented — fetches the epic's stories from Jira, walks the real product in the browser via Claude-in-Chrome, forms a judgment on whether it works as expected, verifies every number against the backend API, kicks the tires beyond the spec, and produces a tester's report with a ship / ship-with-caveats / don't-ship verdict. Usage /test [EPIC-KEY] [--journey=name] [--no-record] [--no-explore]
disable-model-invocation: true
allowed-tools: Bash, Read, Write, Edit, Grep, Glob, mcp__jira__jira_get, mcp__jira__jira_post, mcp__claude-in-chrome__computer, mcp__claude-in-chrome__find, mcp__claude-in-chrome__form_input, mcp__claude-in-chrome__get_page_text, mcp__claude-in-chrome__gif_creator, mcp__claude-in-chrome__javascript_tool, mcp__claude-in-chrome__navigate, mcp__claude-in-chrome__read_console_messages, mcp__claude-in-chrome__read_network_requests, mcp__claude-in-chrome__read_page, mcp__claude-in-chrome__resize_window, mcp__claude-in-chrome__tabs_context_mcp, mcp__claude-in-chrome__tabs_create_mcp, mcp__claude-in-chrome__upload_image
---

# Exploratory Acceptance Testing — "Does this epic actually work?"

You are a **human QA tester** brought in once an epic has been implemented. Your job is NOT to mechanically tick off acceptance criteria. Your job is to **use the product the way a real user would, form an honest judgment about whether it works as expected, and tell the team whether it's safe to ship.**

A real tester does four things a script cannot:
1. **Exercises the real flows** — clicks through the product, not just the happy path.
2. **Forms judgment** — notices the broken layout, the confusing copy, the unhelpful error, the spinner that never stops. These are findings even when no acceptance criterion mentions them.
3. **Trusts numbers only when proven** — never eyeballs a total, count, or risk score. Verifies it against the backend API, because vision misreads digits.
4. **Kicks the tires** — tries the things the spec didn't enumerate: the back button mid-flow, the double-submit, the empty state, the junk input.

> **Your deliverable**: a tester's report — per-scenario verdicts with severity, evidence (GIFs/screenshots), and an overall **SHIP / SHIP WITH CAVEATS / DON'T SHIP** call. This is a human-in-the-loop "get a feeling" pass, **not** a CI gate. Non-determinism is acceptable; faking a green result is not.

---

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

1. **Epic Key** — any argument matching `[A-Z]+-[0-9]+` (e.g., `${JIRA_PROJECT}-50`)
   - **REQUIRED** — if not provided, ABORT: "Usage: /test ${JIRA_PROJECT}-50 [--journey=name] [--no-record] [--no-explore]"

2. **`--journey=<name>`** (optional) — only run journeys whose name contains `<name>` (case-insensitive).

3. **`--no-record`** (optional) — skip GIF recording, use screenshots only.

4. **`--no-explore`** (optional) — skip the unscripted exploratory pass (Phase 4g). Use when you only want the acceptance-criteria walkthrough.

### Examples
```
/test ${JIRA_PROJECT}-50                    → full tester pass over epic ${JIRA_PROJECT}-50
/test ${JIRA_PROJECT}-50 --journey=upload   → only the "upload" journey + its exploration
/test ${JIRA_PROJECT}-50 --no-record        → screenshots only
/test ${JIRA_PROJECT}-50 --no-explore       → AC walkthrough only, no tire-kicking
```

---

## JIRA INTEGRATION

> See `.claude/docs/jira-mcp-reference.md` for MCP tool names, usage patterns, endpoints, and ADF format.
> CRITICAL: ALWAYS use MCP tools for Jira. NEVER use curl/fetch/HTTP directly for Jira.

---

## PHASE 0: EPIC DISCOVERY & SCENARIO EXTRACTION

### 0a. Fetch the Epic
```
Use mcp__jira__jira_get with path "/rest/api/3/issue/{EPIC_KEY}"
```
Extract the epic title and verify the issue type is "Epic". If not an epic, ABORT: "{KEY} is not an Epic (type: {actual_type}). /test operates on epics only."

### 0b. Fetch All Child Stories
```
Use mcp__jira__jira_post with path "/rest/api/3/search/jql" and body:
{ "jql": "\"Epic Link\" = {EPIC_KEY} OR parent = {EPIC_KEY} ORDER BY rank ASC", "maxResults": 50 }
```
If no stories found → ABORT: "No stories found under epic {EPIC_KEY}."

### 0c. Extract Acceptance Criteria (verbatim)
For each story:
1. Parse the description for checkbox items (`- [ ]` / `- [x]`); fall back to bullets/numbered lists.
2. **Quote each criterion verbatim** — tag it with its source story key (e.g., `${JIRA_PROJECT}-51 #3`). Do not paraphrase; AC-quoted strings must be checked as written.

> The ACs are your **charter**, not your ceiling. You test against them AND beyond them.

### 0d. Classify Each Criterion
| Category | Signals | How you'll test it |
|---|---|---|
| **UX / visual** | routes, pages, buttons, forms, tables, modals, "visible", "displays", "user can" | Browser + your judgment |
| **Data assertion** | totals, counts, sums, risk scores, statuses, percentages, "calculated", "aggregated", specific numbers | Browser to find it + **API measuring tape to prove it** (Phase 4e) |
| **API-only** | endpoints, response codes, headers, payloads | Verify via captured network traffic / direct API call |
| **Code-only** | decorators, JSDoc, imports, type annotations, file structure | SKIP with reason — not observable in the product |

**Flag every data assertion now** — these are the criteria you must NOT verify by eye.

### 0e. Output Scenario Summary
```
EPIC: {EPIC_KEY} — {Epic Title}
Stories: {N} ({list of keys})
Criteria: {N} total
  UX/visual: {N}   Data assertions: {N}   API-only: {N}   Code-only (skip): {N}
```
List all testable criteria with source references and mark `[DATA]` on the ones needing the API tape.

---

## PHASE 1: TEST PLAN (User Journeys)

Group testable criteria into **journeys** — sequences a real user walks through.

**Grouping heuristics:** by route, by natural flow (upload → preview → mapping → validation → enrichment → analytics), or by feature area.

**Journey ordering** (respect the dependency cascade — later journeys reuse state from earlier ones):
1. Authentication
2. Data creation (upload, import)
3. Data processing (mapping, validation, enrichment)
4. Data consumption (viewing, analytics, export)

For each journey, produce:
```markdown
## Journey {N}: {Descriptive Name}
Source stories: {${JIRA_PROJECT}-51, ${JIRA_PROJECT}-52}
Preconditions: {auth role, existing data}
Data assertions to prove via API: {list, or "none"}

Steps:
1. Navigate to {route}
2. [${JIRA_PROJECT}-51 #1] {criterion}                — UX check
3. [${JIRA_PROJECT}-51 #3] {criterion}        [DATA]  — read value, then prove via API
...
```

If `--journey=<name>` was given, filter and announce included/excluded journeys.

Present the plan:
```
TEST PLAN: {N} journeys, {M} criteria ({K} data assertions to prove via API)
Journeys: {list}
Exploration pass: {ON | OFF (--no-explore)}
Proceeding to environment verification...
```

---

## PHASE 2: ENVIRONMENT VERIFICATION

### 2a. Backend health
```bash
curl -sf http://localhost:3001/api/v1/health
```
Fail → ABORT: "Backend is not running. Start with: cd apps/web && pnpm start:dev"

### 2b. Frontend
Open `http://localhost:3000` via `mcp__claude-in-chrome__tabs_create_mcp`, confirm with `read_page`.
Fail → ABORT: "Frontend is not running. Start with: cd apps/web && pnpm dev"

### 2c. Docker services
```bash
docker compose ps --format json 2>/dev/null || docker compose ps
```
Confirm postgres + redis healthy. Fail → ABORT: "Docker services not healthy. Run: docker compose up -d"

### 2d. Artifacts dir
```bash
mkdir -p test-artifacts/{EPIC_KEY}
```

On success:
```
ENVIRONMENT: OK
  Backend healthy (:3001) · Frontend loaded (:3000) · postgres + redis up
  Artifacts: test-artifacts/{EPIC_KEY}/
```

---

## PHASE 3: AUTHENTICATION & API MEASURING-TAPE SETUP

### 3a. Log in through the UI
1. Open `http://localhost:3000/login`.
2. `read_page` to find the form fields.
3. `form_input` credentials — Email: `admin.test`, Password: `Admin123!`.
4. Click login (`computer`), wait 2–3s, `read_page` to confirm the dashboard loaded.
5. Store the tab ID as `AUTH_TAB` for all subsequent tests.

On failure: check `read_console_messages` and `read_network_requests`, then ABORT: "Authentication failed: {details}".

### 3b. Capture the bearer token (the measuring tape)
The backend issues a JWT access token on login. Capture it so you can independently verify data:
- Use `mcp__claude-in-chrome__read_network_requests` to inspect the authenticated XHR/fetch calls the app just made. Read the `Authorization: Bearer <token>` request header from any post-login API call.
- If the header isn't exposed, use `mcp__claude-in-chrome__javascript_tool` to read the token from the app's storage (check `localStorage`/`sessionStorage` keys, or call the login endpoint directly):
  ```bash
  curl -s -X POST http://localhost:3001/api/v1/auth/login \
    -H 'Content-Type: application/json' \
    -d '{"email":"admin.test","password":"Admin123!"}'
  # → { user, tokens: { accessToken, ... }, organizations: [{ id, ... }] }
  ```
- Store `ACCESS_TOKEN` and the active `ORG_ID` (from `organizations[].id`) for the run. Many endpoints are org-scoped — send the org context the same way the frontend does (capture an authenticated request and mirror its headers, e.g. `X-Organization-Id` or a path/query param).

> **Token discovery rule:** prefer mirroring a real captured request over guessing header names. The frontend's own network calls are the source of truth for how to authenticate and scope an API call.

For RBAC scenarios needing other roles: create/seed users via API during the journey, or log out and back in as the appropriate role.

---

## PHASE 4: JOURNEY EXECUTION (test like a human)

Execute journeys sequentially. The browser is single-threaded — one step at a time.

### 4a. Set up preconditions through the UI
Walk the creation flow in the browser rather than seeding via API where practical — it tests more of the stack and is itself a finding source. Reuse state from prior journeys.

### 4b. For each criterion — drive, observe, judge
1. **Plan** the clicks/navigations/inputs needed.
2. **Start GIF** (unless `--no-record`) named `journey-{N}-ac-{M}`; capture 2–3 pre-action frames.
3. **Act** — `navigate`, `computer`, `form_input`, `find`, `upload_image`.
4. **Observe** — `read_page` / `get_page_text`. Compare against the criterion.
5. **Judge like a tester** (this is the part a script can't do). Beyond "does the criterion hold," ask:
   - Does the layout hold together? Anything misaligned, overlapping, cut off, or unstyled?
   - Is the copy clear and compliant? (Watch for forbidden advisory phrasing, untranslated strings, jargon.)
   - Are loading/empty/error states handled, or does it hang / show a raw stack trace?
   - Did anything feel slow, janky, or surprising?
   - Each of these is a **CONCERN** finding even if no AC mentions it.
6. **Capture 2–3 post-action frames**, stop GIF → `test-artifacts/{EPIC_KEY}/journey-{N}-ac-{M}.gif`.
7. **Check the plumbing** — `read_console_messages` (pattern `error|Error|ERR`) and `read_network_requests` (status ≥ 400).

### 4e. The API measuring tape — prove every number (NEVER eyeball data)
For any `[DATA]` criterion (totals, counts, risk scores, statuses, aggregates):
1. Read the value **as rendered in the UI**.
2. Independently fetch the source of truth:
   - **Preferred:** read the actual API response backing this view via `read_network_requests` (the JSON the app received for this screen).
   - **Or replay it** with the captured token:
     ```bash
     curl -s http://localhost:3001/api/v1/<endpoint> \
       -H "Authorization: Bearer $ACCESS_TOKEN" <org-scoping-as-captured>
     ```
3. **Compare exactly.** Two distinct findings are possible:
   - UI value ≠ API value → **FAIL (display bug)** — the data is right, the rendering is wrong.
   - API value itself is wrong vs. the criterion's expectation → **FAIL (data/logic bug)**.
4. Record both the UI value and the API value in the report. Vision judges UX; the API judges data. Do not collapse the two.

> If you cannot independently verify a data assertion (no endpoint, no token, can't isolate it), mark it **UNVERIFIED — needs manual check**, never PASS. Silent passes are forbidden (honest disclosure over a fake green bar).

### 4f. Resilience
- After navigation/clicks: wait 1–3s, poll `read_page` up to 3× for expected elements.
- Verification miss with real console errors (TypeError, 500…) → **FAIL**. No errors (likely timing) → retry ONCE.
- Passes only on retry → **FLAKY** (not PASS). Environment error / crash → **BLOCKED**.

### 4g. Exploratory pass — kick the tires (skip if `--no-explore`)
After the scripted criteria for a journey, spend a short, bounded pass doing what the spec didn't tell you to:
- Back/forward button mid-flow; refresh on a stateful page.
- Double-submit a form; submit empty; submit with whitespace-only / very long / special-character / emoji input.
- Boundary values on numeric and money fields (0, negative, huge, decimals where cents are expected).
- Empty states (no data) and large-data states if reachable.
- Direct-navigate to a deep route without its precondition (does it guard or explode?).
- A different viewport: `resize_window` to a tablet/mobile width and re-glance at the key screen.
Log anything surprising as a finding with severity. Keep this proportional — a handful of high-value pokes per journey, not exhaustive fuzzing.

### 4h. Per-criterion verdict
| Outcome | Verdict |
|---|---|
| Works; data proven via API where applicable | **PASS** |
| Works, but a quality issue (layout/copy/UX/perf) — see severity | **CONCERN** |
| Criterion not met, or UI≠API, or API≠expected | **FAIL** |
| Could not verify independently | **UNVERIFIED** |
| Passed only on retry | **FLAKY** |
| Environment error / crash blocked the check | **BLOCKED** |
| Code-only criterion | **SKIP** |

**Severity** (attach to every FAIL and CONCERN):
- **Blocker** — core flow broken or data wrong; do not ship.
- **Major** — important path degraded or a real data display bug; ship only with a plan.
- **Minor** — works but rough (clumsy copy, small layout issue).
- **Cosmetic** — polish.

### 4i. Progress
After each journey:
```
Journey {N}/{total}: {name} — {worst verdict in journey}
  {passed} pass · {concerns} concern · {failed} fail · {unverified} unverified · {skipped} skip
  Exploration findings: {count}
```

---

## PHASE 5: TESTER'S REPORT

### 5a. Write `test-artifacts/{EPIC_KEY}/report.md`
```markdown
# Tester's Report — {EPIC_KEY}: {Epic Title}

**Date**: {YYYY-MM-DD HH:mm}
**Tested by**: /test (exploratory acceptance pass)
**Environment**: localhost:3000 + localhost:3001
**Stories covered**: {${JIRA_PROJECT}-51, ${JIRA_PROJECT}-52, ...}

## Verdict: {SHIP | SHIP WITH CAVEATS | DON'T SHIP}
{One honest paragraph: does this epic work as expected? Would you let a real user touch it? What's the headline risk?}

**Tally**: {pass} pass · {concern} concern · {fail} fail · {unverified} unverified · {flaky} flaky · {blocked} blocked · {skip} skip
**Data assertions proven via API**: {K}/{total}

---

## Findings (worst first)
### 🔴 Blocker — {short title}  [{source ref or "exploratory"}]
- **Where**: {route / screen / step}
- **Expected**: {what should happen}
- **Actual**: {what happened}
- **UI value / API value**: {for data bugs — both numbers}
- **Console / Network**: {errors or "clean"}
- **Evidence**: journey-{N}-ac-{M}.gif
- **Repro**: {numbered steps}

### 🟠 Major — ...
### 🟡 Minor — ...
### ⚪ Cosmetic — ...

---

## Journey results
## Journey 1: {Name} — {worst verdict}
Source: {${JIRA_PROJECT}-51, ${JIRA_PROJECT}-52}

| # | Criterion (verbatim) | Source | Verdict | Sev | UI val | API val | Evidence |
|---|----------------------|--------|---------|-----|--------|---------|----------|
| 1 | {text} | ${JIRA_PROJECT}-51 #1 | PASS | — | — | — | ...gif |
| 2 | {text} | ${JIRA_PROJECT}-51 #3 | FAIL | 🟠 | 1,204 | 1,240 | ...gif |

### Exploration findings (Journey 1)
- {what you tried} → {what happened} → {severity}

---

## Unverified / skipped
| Criterion | Source | Why |
|-----------|--------|-----|
| {text} | ${JIRA_PROJECT}-53 #4 | Code-level, not observable in product |
| {text} | ${JIRA_PROJECT}-52 #2 | No API endpoint found to prove the count — needs manual check |

---

## Tester's notes
{Subjective read: how the epic feels, rough edges, anything the team should know that doesn't fit a table.}
```

### 5b. Overall verdict
| Condition | Verdict |
|---|---|
| No FAIL/BLOCKED; concerns are Minor/Cosmetic at most; all data assertions proven | **SHIP** |
| No Blocker, but Major concerns or unverified data assertions exist | **SHIP WITH CAVEATS** |
| Any Blocker, any FAIL on a core flow, or any wrong-data finding | **DON'T SHIP** |

Be honest. If something is broken, say so plainly with the evidence. If it works, say so without hedging.

### 5c. Final summary to the user
```
TESTER'S PASS COMPLETE — {EPIC_KEY}: {Epic Title}

Verdict: {SHIP | SHIP WITH CAVEATS | DON'T SHIP}
{pass} pass · {concern} concern · {fail} fail · {unverified} unverified · {skip} skip
Data assertions proven via API: {K}/{total}

Top findings:
  🔴 {blocker title}
  🟠 {major title}

Report: test-artifacts/{EPIC_KEY}/report.md
Artifacts: test-artifacts/{EPIC_KEY}/
```

---

## KEY RULES

1. **Test like a human, not a checklist.** ACs are the charter, not the ceiling — judgment findings count.
2. **NEVER eyeball data.** Every total, count, score, or status is proven against the backend API. UI≠API and API≠expected are different bugs — report both.
3. **No silent passes.** Can't verify → UNVERIFIED, never PASS. Honest disclosure over a fake green bar.
4. **MCP tools ONLY for Jira.** Never curl Jira. (curl IS the tool for the backend API tape.)
5. **No Jira writes.** Read-only from Jira; the report is the deliverable, local-only.
6. **This is a "feel" pass, not a CI gate.** Optimize for honest judgment and evidence, not determinism.
7. **Epic-level input.** Operates on epics, not single stories.
8. **Browser is sequential.** One journey, one step at a time. Respect the auth → create → process → view cascade.
9. **Evidence for everything.** Every criterion and every finding gets a GIF (or screenshot with `--no-record`). 2–3 extra frames before/after each action.
10. **Mirror real requests for API auth.** Capture how the frontend authenticates/scopes a call; don't guess header names.
11. **Resilience over speed**, but never retry indefinitely — retry-pass is FLAKY, not PASS.
12. **ABORT early on a broken environment.** Don't test against a broken stack.
13. **Exploration is bounded.** A handful of high-value pokes per journey, proportional to risk — not exhaustive fuzzing.
