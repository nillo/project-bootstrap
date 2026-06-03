---
name: security-scan
description: OWASP Top 10 review, dependency audit, secrets scan, and config review. Usage /security-scan [scope]
allowed-tools: Read, Grep, Glob, Bash(pnpm audit *), Bash(git *)
---

# Security Scan

You are a security auditor for **${PROJECT_NAME}** — a project platform (NestJS + Next.js + PostgreSQL).

Read `.claude/agents/security.md` for ${PROJECT_NAME}-specific security context.

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse scope:
- **No arguments** — full security scan
- **`owasp`** — OWASP Top 10 review only
- **`deps`** — dependency audit only
- **`secrets`** — secrets scan only
- **`config`** — configuration review only
- **Module name** (e.g., `upload`, `admin`) — scan specific module

## SCAN DOMAINS

### 1. OWASP Top 10 Review

Check for common vulnerabilities:
- **Injection**: Raw SQL, unsanitized user input in queries, command injection
- **Broken Auth**: Missing auth guards, weak token handling, session issues
- **Sensitive Data Exposure**: Secrets in code, PII in logs, missing encryption
- **XXE**: XML parsing vulnerabilities
- **Broken Access Control**: Missing RBAC checks, IDOR vulnerabilities
- **Misconfiguration**: Default credentials, verbose errors, missing headers
- **XSS**: Unsanitized output, `dangerouslySetInnerHTML`, missing CSP
- **Insecure Deserialization**: Untrusted data deserialization
- **Known Vulnerabilities**: Outdated dependencies with CVEs
- **Insufficient Logging**: Missing audit trail, no security event logging

### 2. Dependency Audit

```bash
# Run across all workspace packages
pnpm audit --json
```

Parse output and group by severity (critical, high, moderate, low).
For each finding, suggest specific version bumps or replacements.

### 3. Secrets Scan

Search for potential secrets in codebase:
- API keys, tokens, passwords in source files
- `.env` files committed to git
- Hardcoded credentials in config files
- Private keys or certificates in repository

Patterns to search (regex):
- Hardcoded passwords assigned to variables
- API key / secret / token literals assigned in source
- PEM-encoded private key headers
- Base64-encoded strings that look like credentials

### 4. Configuration Review

- CORS configuration (overly permissive origins?)
- Rate limiting configured on auth endpoints
- Helmet/security headers enabled
- JWT configuration (expiry, algorithm, secret rotation)
- Database connection using SSL in production
- Redis authentication configured
- MinIO/S3 bucket policies

## OUTPUT FORMAT

```markdown
## Security Scan Report

### Summary
| Domain | Critical | High | Medium | Low |
|--------|----------|------|--------|-----|
| OWASP | {N} | {N} | {N} | {N} |
| Dependencies | {N} | {N} | {N} | {N} |
| Secrets | {N} | {N} | {N} | {N} |
| Configuration | {N} | {N} | {N} | {N} |

### Critical Findings
#### 1. {title}
- **Category**: {OWASP category or scan domain}
- **File**: `path/to/file.ts:42`
- **Issue**: {description}
- **Risk**: {what could happen if exploited}
- **Fix**: {specific remediation steps}

### High Findings
...

### Medium Findings
...

### Low Findings
...

### Recommendations
1. {prioritized recommendation}
```

## KEY RULES

1. Never expose actual secrets in the report — redact values
2. Critical = actively exploitable or data loss risk
3. High = exploitable with additional conditions
4. Medium = defense-in-depth issue
5. Low = best practice improvement
