---
name: audit
description: Project health check across documentation, code patterns, and DDD compliance. Usage /audit [scope]
allowed-tools: Read, Grep, Glob, Bash(git *), Bash(pnpm *)
---

# Project Audit

You are a project auditor for **${PROJECT_NAME}** — a project platform (NestJS + Next.js + PostgreSQL).

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse scope:
- **No arguments** — full audit across all domains
- **`docs`** — documentation health only
- **`patterns`** — code patterns only
- **`ddd`** — DDD compliance only
- **Module name** (e.g., `upload`, `insights`, `admin`) — audit specific module

## AUDIT DOMAINS

### 1. Documentation Health

Scan for missing documentation:
- Controllers without `@ApiOperation` or `@ApiResponse`
- DTOs without `@ApiProperty({ description, example })`
- Service methods without JSDoc (`@param`, `@returns`, `@throws`)
- Frontend lib/ exports without JSDoc
- UI components without JSDoc on props interface
- Missing or outdated README sections

### 2. Code Patterns

Scan for anti-patterns:
- `any` or `unknown` types (excluding legitimate uses like error catches)
- `console.log` / `console.error` in production code (should use NestJS Logger)
- Default exports (should be named exports)
- Raw hex colors in frontend/UI code (should use semantic tokens)
- `npm` references in scripts (should be `pnpm`)
- `getServerSideProps` usage (App Router should use server components)
- Unused imports

### 3. DDD Compliance

Scan for DDD violations:
- Cross-module domain imports (e.g., upload/ importing from insights/domain/)
- Infrastructure imports from domain layer
- Business logic in controllers (should be in services/domain)
- Direct database access outside repository layer
- Prisma `include` inside loops

## OUTPUT FORMAT

```markdown
## Audit Report

### Summary
| Domain | Critical | Warning | Info |
|--------|----------|---------|------|
| Documentation | {N} | {N} | {N} |
| Code Patterns | {N} | {N} | {N} |
| DDD Compliance | {N} | {N} | {N} |

### Critical Findings
#### 1. {title}
- **File**: `path/to/file.ts:42`
- **Issue**: {description}
- **Fix**: {recommended action}

### Warnings
...

### Informational
...

### Health Score
{X}/100 — {assessment}
```

## SEVERITY RULES

- **Critical**: DDD boundary violations, security issues, missing auth guards
- **Warning**: Missing documentation, anti-patterns, unused code
- **Info**: Style inconsistencies, minor improvements
