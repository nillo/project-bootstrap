# Code Review Taxonomy

12-domain review reference adapted for NestJS/Next.js. Use this as a comprehensive checklist when reviewing code changes.

---

## 1. Correctness

- Does the code do what the acceptance criteria specify?
- Are edge cases handled (null, empty, boundary values)?
- Are return types accurate and complete?
- Do conditional branches cover all cases?

## 2. Security

- Input validation on all endpoints (Zod DTOs)
- Auth guards on protected endpoints (`@UseGuards(JwtAuthGuard, RolesGuard)`)
- No exposed secrets, API keys, or credentials
- No SQL injection vectors (Prisma parameterized queries only)
- Sensitive data not logged or exposed in error messages
- CORS, CSP, and rate limiting configured where needed

## 3. Performance

- No N+1 queries (check Prisma `include` usage)
- Batch operations for bulk data (not row-by-row)
- Streaming for large files (Node.js streams + fast-csv)
- Proper database indexes considered for new queries
- No unnecessary re-renders in React components
- Memoization where appropriate (`useMemo`, `useCallback`)

## 4. DDD Compliance

- Module boundaries respected (upload/insights/admin)
- No cross-module `domain/` imports (bounded context violation)
- No `infrastructure/` imports from `domain/` (dependency inversion violation)
- Proper layering: Controller → Service → Repository
- Domain logic lives in domain layer, not in controllers or infrastructure
- Shared concerns go in `shared/`, not duplicated across modules

## 5. Prisma Patterns

- Normalized 3NF schema — no JSONB escape hatches
- No raw SQL when Prisma queries exist
- No `include` statements inside loops (use single query with nested includes)
- Migrations are clean and reversible
- Batch processing: 5K-10K rows per chunk
- Bulk inserts use `pg-copy-streams` for high-volume data

## 6. API Design

- RESTful conventions (proper HTTP methods, status codes)
- `@ApiTags`, `@ApiOperation({ summary })`, `@ApiResponse` on every endpoint
- `@ApiQuery` for query parameters
- `@ApiProperty({ description, example })` on every DTO field
- Consistent error response format
- Pagination for list endpoints

## 7. Testing

- Tests cover acceptance criteria
- Tests verify behavior, not implementation details
- No `.skip`, `xit`, or TODO-only tests
- Edge cases covered (empty input, null, boundaries)
- Mocks are minimal — prefer testing real behavior
- Test file naming: `*.test.ts` next to source or in `__tests__/`

## 8. Documentation

- Controllers: `@ApiTags`, `@ApiOperation`, `@ApiResponse`, `@ApiQuery`
- DTOs: `@ApiProperty({ description, example })` on every field
- Services: JSDoc with `@param`, `@returns`, `@throws`
- Frontend lib/: JSDoc on exported functions
- UI components: JSDoc on component and props interface
- Stores: file-level and method-level JSDoc

## 9. Error Handling

- Meaningful error messages (not generic "Something went wrong")
- NestJS exceptions used (`NotFoundException`, `BadRequestException`, etc.)
- Async errors properly caught and propagated
- User-facing errors are safe (no stack traces, no internal details)
- Logging at appropriate levels (error vs warn vs info)

## 10. Concurrency

- Database transactions for multi-step operations
- BullMQ job idempotency (safe to retry)
- Race condition awareness in shared state
- Optimistic locking where needed
- Redis operations are atomic where required

## 11. Frontend

- Server components by default, `"use client"` only for interactive components
- Named exports only — no default exports
- React Query for server state, Zustand for client state
- Semantic tokens only (`bg-bg-primary`, `text-fg-secondary`) — no raw hex
- Components from `the project UI package` — don't duplicate
- Accessibility: proper ARIA attributes, keyboard navigation
- Responsive design considerations

## 12. Infrastructure

- Docker configuration is clean and minimal
- Environment variables properly typed and validated
- No hardcoded URLs or ports
- Health checks configured
- Logging structured (JSON) for production
- MinIO/S3 operations handle errors gracefully
