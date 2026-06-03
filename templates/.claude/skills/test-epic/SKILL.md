---
description: "Generate and run Playwright E2E tests for a specific epic against the running app. Use when the user wants to test an epic, verify an epic is done, or run E2E tests."
---

# /test-epic

Run the E2E test suite for the given epic number. This skill reads the test scenarios, generates a Playwright spec on the fly, runs it against the app, and reports results.

## Input

The argument is the epic number (e.g., `14` for Epic 14 — Intent Registration + Lead Transmission).

## Instructions

### Step 1 — Resolve the test scenarios

Test scenarios can come from two sources. Try them in this order:

**Source A: Jira (preferred when available).** Check if a Jira project key is configured in `.env` or `apps/web/.env.local` as `JIRA_PROJECT_KEY`. If set:
- Use the Jira API (`jira-mcp` or `curl` to the Jira REST API) to fetch the epic by number.
- Find the test story within the epic — it will be the last story, titled "E2E test suite".
- Extract the test scenarios from the story description. Each checkbox item (`- [ ] ...`) is a test case.
- If the Jira connection fails or the epic isn't found, fall back to Source B.

**Source B: Local story files (fallback).** Look in `stories/` for the file matching the epic number (e.g., `stories/14-intent-registration.md`). Find the last story with "E2E test suite" in its title. Extract the "Test scenarios" section with checkboxes.

If neither source has test scenarios, report: "Epic {n} has no test scenarios defined yet."

### Step 2 — Check the dev server

Verify the app is running on `localhost:3000` (or the configured port). If not, start it with `pnpm dev` in the background and wait for it to be ready.

### Step 3 — Check Playwright is installed

Run `npx playwright --version`. If not installed, run `npx playwright install chromium`.

### Step 4 — Generate the Playwright spec

Read the test scenarios from step 1. Each checkbox item becomes a test case. Generate a complete, runnable Playwright spec file at `apps/web/e2e/_generated/epic-{n}.spec.ts`. Use these conventions:
- Import `{ test, expect } from '@playwright/test'`
- Group tests in `test.describe('Epic {n} — {title}', () => { ... })`
- Each scenario checkbox becomes a `test('{scenario text}', async ({ page }) => { ... })`
- Write real Playwright assertions — navigate to pages, click elements, check visibility, fill forms, verify text
- For scenarios that need authenticated users, use `storageState` or login via the magic-link flow
- For scenarios that need specific data states (e.g., "investor with 3 intents"), note them as test.skip with a comment explaining the required seed data
- For axe-core checks, use `@axe-core/playwright`
- Use `test.slow()` for tests involving email verification or multi-step flows

### Step 5 — Run the tests

Execute: `npx playwright test apps/web/e2e/_generated/epic-{n}.spec.ts --reporter=list`

### Step 6 — Report results

Summarize:
- Source used (Jira or local file)
- Total tests, passed, failed, skipped
- For each failure: the test name, what was expected, what actually happened
- For skipped tests: why they were skipped (missing seed data, etc.)
- A clear verdict: "Epic {n}: {passed}/{total} tests passing. {verdict}."

## Notes

- The generated spec file is written to `apps/web/e2e/_generated/` (gitignored) so it doesn't pollute the repo.
- Each run regenerates the spec from the source, so the tests always reflect the latest scenarios.
- If specific tests require authenticated sessions, database seeds, or external services (email interceptor), note what's missing rather than failing silently.
- Do NOT modify story files or Jira tickets. The story is the spec; this skill only generates and runs the Playwright implementation.
- When Jira becomes the primary source, the local story files may become stale. Always prefer Jira when the connection is available.
