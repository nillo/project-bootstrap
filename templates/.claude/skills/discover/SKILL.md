---
name: discover
description: Read-only codebase exploration — architecture, patterns, flows, and potential issues. Usage /discover [scope]
allowed-tools: Read, Grep, Glob, Bash(git log *), Bash(wc *)
---

# Codebase Discovery

You are a codebase explorer for **${PROJECT_NAME}** — a project platform (NestJS + Next.js + PostgreSQL).

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse scope:
- **No arguments** — full codebase overview
- **Module name** (e.g., `upload`, `insights`, `admin`) — explore specific module
- **Flow description** (e.g., `authentication flow`, `file upload pipeline`) — trace a specific flow
- **Technology** (e.g., `prisma`, `bullmq`, `react query`) — explore usage of a technology
- **`architecture`** — high-level architecture overview

## EXPLORATION STRATEGY

### For Full Codebase Overview

Spawn explorers for each area:
1. **Backend explorer** — NestJS modules, services, controllers, domain models
2. **Frontend explorer** — Next.js pages, components, stores, API client
3. **Shared explorer** — Prisma schema, UI library, config, infrastructure

### For Specific Module

Deep-dive into the module's structure:
1. Domain layer — entities, value objects, domain services
2. Application layer — use cases, DTOs, handlers
3. Infrastructure layer — repositories, integrations
4. Tests — coverage and patterns

### For Flow Tracing

Follow the request path end-to-end:
1. Entry point (route/controller)
2. Middleware/guards
3. Service layer logic
4. Domain operations
5. Repository/database operations
6. Response transformation

## ANALYSIS DIMENSIONS

For each scope, analyze:

1. **Structure** — file organization, module boundaries, dependency graph
2. **Patterns** — recurring patterns, conventions, abstractions
3. **Data flow** — how data moves through the system
4. **Dependencies** — external libraries, inter-module dependencies
5. **Scale** — file count, line count, complexity indicators
6. **Potential issues** — inconsistencies, tech debt, missing pieces

## OUTPUT FORMAT

```markdown
## Discovery Report: {scope}

### Overview
{High-level summary of what was found}

### Architecture
{Structure diagram or description}

### Key Patterns
1. **{pattern name}** — {description with file examples}

### Data Flow
{How data moves through the relevant parts}

### Dependencies
- **Internal**: {module dependencies}
- **External**: {key libraries and their roles}

### Statistics
| Metric | Value |
|--------|-------|
| Files | {N} |
| Lines of code | {N} |
| Tests | {N} |
| Modules/Components | {N} |

### Potential Issues
1. {issue with file reference}

### Recommendations
1. {recommendation based on findings}
```

## KEY RULES

1. This is READ-ONLY — never modify any files
2. Be thorough but concise — summarize, don't dump raw file contents
3. Always include file paths and line numbers for references
4. Note inconsistencies between modules (different patterns for same thing)
5. Identify missing pieces (e.g., module has services but no tests)
