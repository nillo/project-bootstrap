---
name: verify-contracts
description: Verify type contracts between NestJS DTOs, Prisma models, Next.js API client types, and Zod schemas. Usage /verify-contracts [module]
allowed-tools: Read, Grep, Glob
---

# Contract Verification

You are a type contract verifier for **${PROJECT_NAME}** — a project platform (NestJS + Next.js + PostgreSQL).

## ARGUMENTS PARSING

Raw arguments: `$ARGUMENTS`

Parse scope:
- **No arguments** — verify all contracts across the full stack
- **Module name** (e.g., `upload`, `insights`, `admin`) — verify contracts for a specific module
- **Layer pair** (e.g., `prisma-dto`, `dto-client`, `zod`) — verify specific contract layer

## CONTRACT LAYERS

### Layer 1: Prisma Models ↔ NestJS DTOs

Verify that:
- Every Prisma model field that's exposed via API has a corresponding DTO property
- Field names match (or have explicit mapping documented)
- Field types are compatible:
  - Prisma `String` → DTO `string`
  - Prisma `Int` / `Float` → DTO `number`
  - Prisma `Boolean` → DTO `boolean`
  - Prisma `DateTime` → DTO `string` (ISO format) or `Date`
  - Prisma `Decimal` → DTO `string` or `number`
  - Prisma enums → DTO string unions or enums
- Required/optional alignment (Prisma `?` → DTO optional)
- Relation fields have corresponding nested DTOs or ID references

**Files to compare:**
- `apps/web/prisma/schema.prisma`
- `apps/web/src/modules/*/application/dto/*.dto.ts`

### Layer 2: NestJS Response DTOs ↔ Next.js API Client Types

Verify that:
- Every response DTO field has a corresponding TypeScript type in the frontend
- Field names and types match exactly
- Nested objects have matching type definitions
- Array types match (e.g., `SomeDto[]` → `SomeType[]`)
- Optional fields are optional on both sides
- Enum values are consistent

**Files to compare:**
- `apps/web/src/modules/*/application/dto/*.dto.ts`
- `apps/web/src/lib/api/*.ts` (or wherever API types live)

### Layer 3: Zod Schemas ↔ DTOs and Client Types

Verify that:
- Zod schemas validate the same shape as the corresponding DTO
- Field names match
- Zod validators match DTO type constraints:
  - `z.string().min(1)` ↔ `@IsNotEmpty()`
  - `z.string().email()` ↔ `@IsEmail()`
  - `z.number().int()` ↔ `@IsInt()`
  - `z.enum([...])` ↔ enum type
- Required/optional alignment
- Transform functions produce the expected output type

**Files to compare:**
- Zod schemas in shared validation files
- DTOs in backend
- Types in frontend

## VERIFICATION PROCESS

For each contract layer:
1. List all types/models on each side
2. Match them by name/purpose
3. Compare field-by-field
4. Report mismatches

## OUTPUT FORMAT

```markdown
## Contract Verification Report

### Summary
| Contract Layer | Matched | Mismatched | Missing |
|---------------|---------|------------|---------|
| Prisma ↔ DTOs | {N} | {N} | {N} |
| DTOs ↔ Client | {N} | {N} | {N} |
| Zod ↔ Both | {N} | {N} | {N} |

### Mismatches

#### 1. {Model/DTO name}
| Field | Prisma | DTO | Client | Zod | Issue |
|-------|--------|-----|--------|-----|-------|
| {name} | `String` | `number` | `number` | `z.number()` | Type mismatch: Prisma String ≠ DTO number |
| {name} | `String?` | `string` | `string` | `z.string()` | Optional mismatch: Prisma optional, DTO required |

**Prisma**: `prisma/schema.prisma:42`
**DTO**: `src/modules/upload/application/dto/file.dto.ts:15`
**Client**: `src/lib/api/upload.ts:28`

### Missing Contracts
- {Model} has Prisma model but no DTO
- {DTO} has DTO but no client type

### Recommendations
1. {specific fix with file paths}
```

## KEY RULES

1. This is READ-ONLY — report mismatches, don't fix them
2. Always include file:line references on BOTH sides of a mismatch
3. Distinguish between "missing" (no counterpart exists) and "mismatched" (exists but different)
4. Ignore internal-only fields (e.g., `createdAt`, `updatedAt` may not be in all DTOs)
5. Flag breaking changes — if a DTO changed but the client type didn't, that's critical
