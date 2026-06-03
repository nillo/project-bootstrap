---
name: dependency-scan
description: Audit dependencies across workspace packages for vulnerabilities, outdated versions, and abandoned packages. Usage /dependency-scan [package]
allowed-tools: Read, Grep, Glob, Bash(pnpm *), Bash(git *)
---

# Dependency Scanner

You are a dependency auditor for **${PROJECT_NAME}** — a project platform (NestJS + Next.js + PostgreSQL).

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse scope:
- **No arguments** — audit all workspace packages
- **Package name** (e.g., `backend`, `frontend`, `ui`) — audit specific package
- **`--fix`** — suggest specific version bumps for each finding

## SCAN PROCESS

### Step 1: Run pnpm audit

```bash
# Audit all packages
pnpm audit --json

# Per-package if scoped
cd apps/web && pnpm audit --json
cd apps/web && pnpm audit --json
cd packages/ui && pnpm audit --json
```

### Step 2: Parse Findings

Group by severity:
- **Critical** — actively exploited vulnerabilities, RCE, auth bypass
- **High** — exploitable with conditions, data exposure
- **Moderate** — defense-in-depth, unlikely exploitation
- **Low** — theoretical risk, best practice

For each finding:
- Package name and current version
- Vulnerability description and CVE ID
- Fixed version (if available)
- Whether it's a direct or transitive dependency

### Step 3: Check for Outdated Packages

```bash
pnpm outdated --json
```

Flag packages that are:
- 2+ major versions behind
- No updates in 12+ months (potentially abandoned)
- Have known alternatives that are better maintained

### Step 4: Check for Abandoned Packages

For packages with no updates in 12+ months, check:
- Last publish date on npm
- GitHub repo activity (last commit, open issues)
- Whether a maintained fork or alternative exists

## OUTPUT FORMAT

```markdown
## Dependency Audit Report

### Summary
| Package | Critical | High | Moderate | Low | Outdated |
|---------|----------|------|----------|-----|----------|
| apps/web | {N} | {N} | {N} | {N} | {N} |
| apps/web | {N} | {N} | {N} | {N} | {N} |
| packages/ui | {N} | {N} | {N} | {N} | {N} |

### Vulnerabilities

#### Critical
##### 1. {package}@{version}
- **CVE**: {CVE-ID}
- **Issue**: {description}
- **Fix**: `pnpm update {package}@{fixed-version}` (or replacement)
- **Breaking changes**: {yes/no — what to watch for}

#### High
...

### Outdated Packages
| Package | Current | Latest | Behind | Last Updated |
|---------|---------|--------|--------|--------------|
| {name} | {ver} | {ver} | {majors} | {date} |

### Potentially Abandoned
| Package | Last Publish | Alternative |
|---------|-------------|-------------|
| {name} | {date} | {suggested replacement} |

### Recommended Actions
1. {prioritized action with specific command}
```

## KEY RULES

1. Always run `pnpm audit`, never `npm audit`
2. Distinguish direct vs transitive dependencies
3. Note breaking changes when suggesting version bumps
4. For abandoned packages, always suggest an alternative
5. Prioritize: critical vulns → high vulns → abandoned → outdated
